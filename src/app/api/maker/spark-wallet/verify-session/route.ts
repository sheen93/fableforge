import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  UUID_RE,
} from '@/lib/forge/ownership';
import { getSparkCreditPack } from '@/lib/forge/spark-credit-pricing';
import {
  grantSparkCreditsRpc,
  verifyCheckoutCustomToken,
} from '@/lib/forge/spark-credit-server';
import {
  fetchStripeCheckoutSession,
  isStripeTestEventAllowed,
  STRIPE_SESSION_ID_RE,
} from '@/lib/forge/spark-stripe-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX_REQUESTS = 15;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_PRUNE_THRESHOLD = 500;

const verifyRateLimitStore = new Map<string, number[]>();

function asInt(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? Math.trunc(num) : 0;
}

function checkVerifyRateLimit(userId: string): boolean {
  const now = Date.now();
  const cutoff = now - RATE_LIMIT_WINDOW_MS;

  if (verifyRateLimitStore.size > RATE_LIMIT_PRUNE_THRESHOLD) {
    for (const [key, timestamps] of verifyRateLimitStore.entries()) {
      const fresh = timestamps.filter((ts) => ts > cutoff);
      if (fresh.length === 0) {
        verifyRateLimitStore.delete(key);
      } else {
        verifyRateLimitStore.set(key, fresh);
      }
    }
    if (verifyRateLimitStore.size > RATE_LIMIT_PRUNE_THRESHOLD) {
      const oldestKey = verifyRateLimitStore.keys().next().value;
      if (typeof oldestKey === 'string') {
        verifyRateLimitStore.delete(oldestKey);
      }
    }
  }

  const existing = verifyRateLimitStore.get(userId) ?? [];
  const active = existing.filter((ts) => ts > cutoff);
  if (active.length >= RATE_LIMIT_MAX_REQUESTS) {
    verifyRateLimitStore.set(userId, active);
    return false;
  }

  active.push(now);
  verifyRateLimitStore.set(userId, active);
  return true;
}

export async function POST(request: NextRequest) {
  const auth = await requireAuthenticatedRequest();
  if (!auth.ok) return auth.response;

  if (!checkVerifyRateLimit(auth.user.id)) {
    return NextResponse.json(
      {
        ok: false,
        code: 'rate_limited',
        error: 'Too many verification attempts. Please try again in a few minutes.',
      },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const rawSessionId = parsedBody.data.sessionId ?? parsedBody.data.session_id;
  const sessionId = typeof rawSessionId === 'string' ? rawSessionId.trim() : '';
  if (!STRIPE_SESSION_ID_RE.test(sessionId)) {
    return NextResponse.json(
      { ok: false, error: 'A valid checkout session identifier is required.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const result = await fetchStripeCheckoutSession(sessionId);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.error },
      { status: result.statusCode, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const session = result.session;
  if (!isStripeTestEventAllowed(session.livemode)) {
    return NextResponse.json(
      { ok: false, error: 'Test-mode checkout sessions are not accepted.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const metaUserId = (session.metadata.user_id ?? '').trim();
  if (!UUID_RE.test(metaUserId) || metaUserId !== auth.user.id) {
    return NextResponse.json(
      { ok: false, error: 'This checkout session does not belong to your account.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const pack = getSparkCreditPack(session.metadata.pack_slug);
  if (!pack) {
    return NextResponse.json(
      { ok: false, error: 'Checkout session references an invalid Spark pack.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!verifyCheckoutCustomToken(auth.user.id, pack.slug, session.metadata.sig ?? '')) {
    return NextResponse.json(
      { ok: false, error: 'Checkout session signature verification failed.' },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (session.paymentStatus !== 'paid') {
    let availableCredits = 0;
    let heldCredits = 0;
    const { data: walletRow, error: walletErr } = await auth.supabase
      .from('spark_credit_wallets')
      .select('available_credits, held_credits')
      .eq('user_id', auth.user.id)
      .maybeSingle();

    if (walletErr) {
      console.warn(
        '[api/maker/spark-wallet/verify-session] wallet lookup warning:',
        walletErr.message
      );
    } else if (walletRow) {
      const rec = walletRow as Record<string, unknown>;
      availableCredits = asInt(rec.available_credits);
      heldCredits = asInt(rec.held_credits);
    }

    return NextResponse.json(
      {
        ok: true,
        status: 'pending_payment',
        creditsGranted: 0,
        availableCredits,
        heldCredits,
      },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const payloadSha256 = createHash('sha256')
    .update(
      JSON.stringify({
        id: session.id,
        pi: session.paymentIntent,
        amt: session.amountTotal,
      })
    )
    .digest('hex');

  const grantRes = await grantSparkCreditsRpc({
    userId: auth.user.id,
    creditsDelta: pack.credits,
    entryType: 'pack_purchase',
    referenceId: String(session.paymentIntent || session.id),
    note: `Stripe ${pack.label}`,
    isPaidPurchase: true,
    webhookEventId: `stripe_checkout:${session.id}`,
    webhookEventName: 'checkout.session.completed',
    packSlug: pack.slug,
    amountCents: session.amountTotal > 0 ? session.amountTotal : pack.priceCents,
    isTestMode: !session.livemode,
    payloadSha256,
  });

  if (grantRes.schemaMissing) {
    return NextResponse.json(
      { ok: false, error: 'Spark wallet schema is pending deployment.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!grantRes.ok) {
    return NextResponse.json(
      { ok: false, error: 'Could not reconcile Spark credits right now.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      status: grantRes.alreadyProcessed ? 'already_credited' : 'credited',
      creditsGranted: grantRes.alreadyProcessed ? 0 : pack.credits,
      packCredits: pack.credits,
      packLabel: pack.label,
      availableCredits: grantRes.availableCredits,
      heldCredits: grantRes.heldCredits,
    },
    { status: 200, headers: { 'Cache-Control': 'no-store' } }
  );
}
