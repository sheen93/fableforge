import { NextRequest, NextResponse } from 'next/server';
import { logStaffAudit, requireStaffCapability } from '@/lib/auth/staff-rbac';
import {
  parseJsonBodyObject,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import {
  getSparkEnvReadiness,
  grantSparkCreditsRpc,
} from '@/lib/forge/spark-credit-server';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  CuratorSparkFinOpsSnapshot,
  CuratorSparkRecentHoldRow,
  CuratorSparkRecentPurchaseRow,
} from '@/lib/types/spark-credits.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function asNumber(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? num : 0;
}

function asInt(val: unknown): number {
  return Math.trunc(asNumber(val));
}

function normalizeHoldStatus(raw: unknown): 'held' | 'settled' | 'released' {
  if (raw === 'settled') return 'settled';
  if (raw === 'released') return 'released';
  return 'held';
}

function normalizeHoldRow(raw: Record<string, unknown>): CuratorSparkRecentHoldRow | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const userId = typeof raw.user_id === 'string' ? raw.user_id : '';
  if (!id || !userId) return null;

  return {
    id,
    user_id: userId,
    engine_slug: typeof raw.engine_slug === 'string' ? raw.engine_slug : 'unknown',
    model_variant: typeof raw.model_variant === 'string' ? raw.model_variant : '',
    resolution: typeof raw.resolution === 'string' ? raw.resolution : '',
    duration_seconds: asNumber(raw.duration_seconds),
    credits_held: asInt(raw.credits_held),
    estimated_wholesale_usd: Number(asNumber(raw.estimated_wholesale_usd).toFixed(4)),
    status: normalizeHoldStatus(raw.status),
    release_reason: typeof raw.release_reason === 'string' ? raw.release_reason : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : '',
    resolved_at: typeof raw.resolved_at === 'string' ? raw.resolved_at : null,
  };
}

function normalizePurchaseRow(
  raw: Record<string, unknown>
): CuratorSparkRecentPurchaseRow | null {
  const eventId = typeof raw.event_id === 'string' ? raw.event_id : '';
  const eventName = typeof raw.event_name === 'string' ? raw.event_name : '';
  if (!eventId || !eventName) return null;

  return {
    event_id: eventId,
    event_name: eventName,
    user_id: typeof raw.user_id === 'string' ? raw.user_id : null,
    pack_slug: typeof raw.pack_slug === 'string' ? raw.pack_slug : null,
    credits_delta: asInt(raw.credits_delta),
    amount_cents: asInt(raw.amount_cents),
    is_test_mode: Boolean(raw.is_test_mode),
    processed_at: typeof raw.processed_at === 'string' ? raw.processed_at : '',
  };
}

export async function GET() {
  const guard = await requireStaffCapability(['system:gpu_finops', 'guild:promote_maker']);
  if (!guard.ok) return guard.response;

  const cutoffMs = Date.now() - 7 * 86400_000;
  const readiness = getSparkEnvReadiness();

  const [walletsRes, holdsRes, purchasesRes] = await Promise.all([
    guard.adminClient
      .from('spark_credit_wallets')
      .select('available_credits, held_credits'),
    guard.adminClient
      .from('spark_credit_holds')
      .select(
        'id, user_id, engine_slug, model_variant, resolution, duration_seconds, credits_held, estimated_wholesale_usd, status, release_reason, created_at, resolved_at'
      )
      .order('created_at', { ascending: false })
      .limit(100),
    guard.adminClient
      .from('payment_webhook_events')
      .select(
        'event_id, event_name, user_id, pack_slug, credits_delta, amount_cents, is_test_mode, processed_at'
      )
      .order('processed_at', { ascending: false })
      .limit(100),
  ]);

  if (
    (walletsRes.error && isMissingSchemaError(walletsRes.error)) ||
    (holdsRes.error && isMissingSchemaError(holdsRes.error)) ||
    (purchasesRes.error && isMissingSchemaError(purchasesRes.error))
  ) {
    const emptySnapshot: CuratorSparkFinOpsSnapshot & { ok: true } = {
      ok: true,
      schemaApplied: false,
      totalAvailableCredits: 0,
      totalHeldCredits: 0,
      totalCreditsInCirculation: 0,
      spentCredits7d: 0,
      wholesaleCostUsd7d: 0,
      packRevenueCents7d: 0,
      activeHoldsCount: 0,
      readiness,
      recentHolds: [],
      recentPurchases: [],
    };
    return NextResponse.json(emptySnapshot, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  if (walletsRes.error || holdsRes.error || purchasesRes.error) {
    console.warn(
      '[api/curator/spark-credits] query error:',
      walletsRes.error?.message ?? holdsRes.error?.message ?? purchasesRes.error?.message
    );
    return NextResponse.json(
      { ok: false, error: 'Unable to load Spark FinOps metrics right now.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const walletRows = Array.isArray(walletsRes.data)
    ? (walletsRes.data as Array<Record<string, unknown>>)
    : [];
  let totalAvailableCredits = 0;
  let totalHeldCredits = 0;
  for (const row of walletRows) {
    totalAvailableCredits += asInt(row.available_credits);
    totalHeldCredits += asInt(row.held_credits);
  }

  const holdRows = Array.isArray(holdsRes.data)
    ? (holdsRes.data as Array<Record<string, unknown>>)
    : [];
  let spentCredits7d = 0;
  let wholesaleCostUsd7dRaw = 0;
  let activeHoldsCount = 0;
  const recentHolds: CuratorSparkRecentHoldRow[] = [];

  for (const rawRow of holdRows) {
    const row = normalizeHoldRow(rawRow);
    if (!row) continue;

    if (recentHolds.length < 15) {
      recentHolds.push(row);
    }

    if (row.status === 'held') {
      activeHoldsCount += 1;
    } else if (row.status === 'settled') {
      const resolvedMs = Date.parse(row.resolved_at || row.created_at);
      if (Number.isFinite(resolvedMs) && resolvedMs >= cutoffMs) {
        spentCredits7d += row.credits_held;
        wholesaleCostUsd7dRaw += row.estimated_wholesale_usd;
      }
    }
  }

  const purchaseRows = Array.isArray(purchasesRes.data)
    ? (purchasesRes.data as Array<Record<string, unknown>>)
    : [];
  let packRevenueCents7d = 0;
  const recentPurchases: CuratorSparkRecentPurchaseRow[] = [];

  for (const rawRow of purchaseRows) {
    const row = normalizePurchaseRow(rawRow);
    if (!row) continue;

    if (recentPurchases.length < 15) {
      recentPurchases.push(row);
    }

    const processedMs = Date.parse(row.processed_at);
    if (Number.isFinite(processedMs) && processedMs >= cutoffMs) {
      if (
        row.event_name === 'order_created' ||
        row.event_name === 'checkout.session.completed'
      ) {
        packRevenueCents7d += row.amount_cents;
      } else if (
        row.event_name === 'order_refunded' ||
        row.event_name === 'charge.refunded'
      ) {
        packRevenueCents7d -= row.amount_cents;
      }
    }
  }

  const snapshot: CuratorSparkFinOpsSnapshot & { ok: true } = {
    ok: true,
    schemaApplied: true,
    totalAvailableCredits,
    totalHeldCredits,
    totalCreditsInCirculation: totalAvailableCredits + totalHeldCredits,
    spentCredits7d,
    wholesaleCostUsd7d: Number(wholesaleCostUsd7dRaw.toFixed(4)),
    packRevenueCents7d,
    activeHoldsCount,
    readiness,
    recentHolds,
    recentPurchases,
  };

  return NextResponse.json(snapshot, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export async function POST(request: NextRequest) {
  const guard = await requireStaffCapability(['system:gpu_finops', 'guild:promote_maker']);
  if (!guard.ok) return guard.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const rawCredits = Number(body.creditsDelta ?? body.credits_delta);
  if (!Number.isInteger(rawCredits) || rawCredits < 10 || rawCredits > 10000) {
    return NextResponse.json(
      { ok: false, error: 'creditsDelta must be an integer between 10 and 10,000.' },
      { status: 400 }
    );
  }

  const note = trimText(body.note, 240);
  const rawUserId =
    typeof body.userId === 'string'
      ? body.userId.trim()
      : typeof body.user_id === 'string'
        ? body.user_id.trim()
        : '';
  const rawEmail =
    typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';

  let targetUserId = '';
  let resolvedEmail: string | null = null;

  if (rawUserId) {
    if (!UUID_RE.test(rawUserId)) {
      return NextResponse.json(
        { ok: false, error: 'Provided userId must be a valid UUID.' },
        { status: 400 }
      );
    }
    const { data: userData, error: userErr } =
      await guard.adminClient.auth.admin.getUserById(rawUserId);
    if (userErr || !userData?.user) {
      return NextResponse.json(
        { ok: false, error: 'Target user account was not found.' },
        { status: 404 }
      );
    }
    targetUserId = userData.user.id;
    resolvedEmail = userData.user.email?.toLowerCase() ?? null;
  } else if (rawEmail) {
    if (!rawEmail.includes('@') || rawEmail.length > 320) {
      return NextResponse.json(
        { ok: false, error: 'Provide a valid email address.' },
        { status: 400 }
      );
    }

    for (let page = 1; page <= 5; page += 1) {
      const { data: listData, error: listErr } =
        await guard.adminClient.auth.admin.listUsers({ page, perPage: 200 });
      if (listErr) {
        console.warn('[api/curator/spark-credits] listUsers error:', listErr.message);
        return NextResponse.json(
          { ok: false, error: 'Unable to look up target account right now.' },
          { status: 500 }
        );
      }

      const users = listData?.users ?? [];
      const match = users.find(
        (candidate) => candidate.email?.trim().toLowerCase() === rawEmail
      );
      if (match) {
        targetUserId = match.id;
        resolvedEmail = match.email?.trim().toLowerCase() ?? rawEmail;
        break;
      }

      if (users.length < 200) {
        break;
      }
    }

    if (!targetUserId) {
      return NextResponse.json(
        { ok: false, error: 'No account found for that email address.' },
        { status: 404 }
      );
    }
  } else {
    return NextResponse.json(
      { ok: false, error: 'Provide either a target userId or email address.' },
      { status: 400 }
    );
  }

  const grantResult = await grantSparkCreditsRpc(
    {
      userId: targetUserId,
      creditsDelta: rawCredits,
      entryType: 'curator_grant',
      referenceId: guard.session.email ?? guard.session.userId,
      note: note || 'Curator bonus Spark grant',
    },
    guard.adminClient
  );

  if (grantResult.schemaMissing) {
    return NextResponse.json(
      {
        ok: false,
        code: 'spark_schema_pending',
        error: 'Spark Credits database tables are not active yet.',
      },
      { status: 503 }
    );
  }

  if (!grantResult.ok) {
    return NextResponse.json(
      { ok: false, error: 'Unable to grant Spark Credits right now.' },
      { status: 500 }
    );
  }

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: 'system:gpu_finops',
      action: 'spark_credits_grant',
      targetType: 'spark_wallet',
      targetId: targetUserId,
      metadata: {
        creditsDelta: rawCredits,
        targetEmail: resolvedEmail,
        note,
      },
    },
    guard.adminClient
  );

  return NextResponse.json({
    ok: true,
    targetUserId,
    targetEmail: resolvedEmail,
    creditsDelta: rawCredits,
    availableCredits: grantResult.availableCredits,
    heldCredits: grantResult.heldCredits,
  });
}
