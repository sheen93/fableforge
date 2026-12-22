import { NextResponse } from 'next/server';
import { requireAuthenticatedRequest } from '@/lib/forge/ownership';
import {
  getSparkEnvReadiness,
  reapExpiredSparkHoldsRpc,
} from '@/lib/forge/spark-credit-server';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  SparkLedgerEntryType,
  SparkLedgerRow,
  SparkWalletApiResponse,
} from '@/lib/types/spark-credits.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_LEDGER_TYPES = new Set<SparkLedgerEntryType>([
  'welcome_grant',
  'pack_purchase',
  'pack_refund',
  'render_hold',
  'render_settle',
  'render_release',
  'curator_grant',
]);

function asInt(val: unknown): number {
  const num = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(num) ? Math.trunc(num) : 0;
}

function normalizeLedgerRow(raw: Record<string, unknown>): SparkLedgerRow | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  const entryTypeRaw = typeof raw.entry_type === 'string' ? raw.entry_type : '';
  if (!id || !VALID_LEDGER_TYPES.has(entryTypeRaw as SparkLedgerEntryType)) {
    return null;
  }
  return {
    id,
    entry_type: entryTypeRaw as SparkLedgerEntryType,
    credits_delta: asInt(raw.credits_delta),
    available_after: asInt(raw.available_after),
    held_after: asInt(raw.held_after),
    reference_id: typeof raw.reference_id === 'string' ? raw.reference_id : null,
    note: typeof raw.note === 'string' ? raw.note : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
  };
}

export async function GET() {
  const auth = await requireAuthenticatedRequest();
  if (!auth.ok) return auth.response;

  await reapExpiredSparkHoldsRpc(auth.user.id, 10);

  const welcomeEligible =
    auth.user.app_metadata?.provider === 'google' ||
    Boolean(auth.user.identities?.some((identity) => identity.provider === 'google'));

  const readiness = getSparkEnvReadiness();
  const publicFlags = {
    managedGeminiAvailable: readiness.managedGeminiAvailable,
    managedSeedanceAvailable: readiness.managedSeedanceAvailable,
    checkoutConfigured: readiness.checkoutConfigured,
    paymentProvider: readiness.paymentProvider,
    isSandboxMode: readiness.isSandboxMode,
  };

  const [walletRes, ledgerRes] = await Promise.all([
    auth.supabase
      .from('spark_credit_wallets')
      .select(
        'available_credits, held_credits, lifetime_purchased_credits, lifetime_spent_credits, welcome_grant_claimed'
      )
      .eq('user_id', auth.user.id)
      .maybeSingle(),
    auth.supabase
      .from('spark_credit_ledger')
      .select(
        'id, entry_type, credits_delta, available_after, held_after, reference_id, note, created_at'
      )
      .eq('user_id', auth.user.id)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);

  if (
    (walletRes.error && isMissingSchemaError(walletRes.error)) ||
    (ledgerRes.error && isMissingSchemaError(ledgerRes.error))
  ) {
    const pendingPayload: SparkWalletApiResponse = {
      ok: true,
      availableCredits: 0,
      heldCredits: 0,
      lifetimePurchasedCredits: 0,
      lifetimeSpentCredits: 0,
      welcomeGrantClaimed: false,
      welcomeEligible,
      schemaApplied: false,
      ...publicFlags,
      ledger: [],
    };
    return NextResponse.json(pendingPayload, {
      status: 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  if (walletRes.error || ledgerRes.error) {
    console.warn(
      '[api/maker/spark-wallet] query error:',
      walletRes.error?.message ?? ledgerRes.error?.message
    );
    return NextResponse.json(
      { ok: false, error: 'Unable to load Spark Credits wallet right now.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const walletRow = (walletRes.data ?? null) as Record<string, unknown> | null;
  const rawLedger = Array.isArray(ledgerRes.data)
    ? (ledgerRes.data as Array<Record<string, unknown>>)
    : [];

  const ledger: SparkLedgerRow[] = [];
  for (const row of rawLedger) {
    const normalized = normalizeLedgerRow(row);
    if (normalized) ledger.push(normalized);
  }

  const payload: SparkWalletApiResponse = {
    ok: true,
    availableCredits: walletRow ? asInt(walletRow.available_credits) : 0,
    heldCredits: walletRow ? asInt(walletRow.held_credits) : 0,
    lifetimePurchasedCredits: walletRow ? asInt(walletRow.lifetime_purchased_credits) : 0,
    lifetimeSpentCredits: walletRow ? asInt(walletRow.lifetime_spent_credits) : 0,
    welcomeGrantClaimed: walletRow ? Boolean(walletRow.welcome_grant_claimed) : false,
    welcomeEligible,
    schemaApplied: true,
    ...publicFlags,
    ledger,
  };

  return NextResponse.json(payload, {
    status: 200,
    headers: { 'Cache-Control': 'no-store' },
  });
}
