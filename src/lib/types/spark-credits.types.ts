/**
 * Pure isomorphic types and verbatim SQL migration text for Phase 12.1:
 * Bifrost Pre-Paid Spark Credits Wallet, Atomic Hold/Settle/Refund Saga RPCs,
 * and Managed Dual-Rail Rendering.
 * ZERO server imports.
 */
import type { SeedanceResolution, SeedanceVariant, GeminiVideoResolution } from '@/lib/types/phase6-odin-bridge.types';

export type BifrostBillingMode = 'spark_credits' | 'byok';

export type ShotTakeBillingMode = 'byok' | 'spark_credits' | 'launchpad' | 'local_gpu';

export type SparkPaymentProvider = 'stripe' | 'lemonsqueezy' | 'none';

export type SparkManagedEngineSlug =
  | 'gemini_veo'
  | 'seedance'
  | 'odin_counsel'
  | 'world_asset_stylize';

export type SparkHoldEngineSlug =
  | SparkManagedEngineSlug
  | 'ffmpeg_assemble'
  | 'keyframe_still'
  | 'odin_watch'
  | 'odin_research'
  | 'odin_tts'
  | 'odin_lyria'
  | 'runware'
  | 'vertex_veo'
  | 'fal_queue'
  | 'nidavellir_pass';

export type SparkPackSlug =
  | 'spark_starter_10'
  | 'spark_director_25'
  | 'spark_showrunner_50';

export type SparkLedgerEntryType =
  | 'welcome_grant'
  | 'pack_purchase'
  | 'pack_refund'
  | 'render_hold'
  | 'render_settle'
  | 'render_release'
  | 'curator_grant';

export interface SparkCreditPack {
  slug: SparkPackSlug;
  label: string;
  priceCents: number;
  priceUsdLabel: string;
  credits: number;
  bonusLabel: string | null;
  shotYieldLabel: string;
  badgeText?: string;
}

export interface SparkLedgerRow {
  id: string;
  entry_type: SparkLedgerEntryType;
  credits_delta: number;
  available_after: number;
  held_after: number;
  reference_id: string | null;
  note: string | null;
  created_at: string;
}

export interface SparkCreditWalletSummary {
  availableCredits: number;
  heldCredits: number;
  lifetimePurchasedCredits: number;
  lifetimeSpentCredits: number;
  welcomeGrantClaimed: boolean;
  welcomeEligible: boolean;
  schemaApplied: boolean;
  managedGeminiAvailable: boolean;
  managedSeedanceAvailable: boolean;
  checkoutConfigured: boolean;
  paymentProvider?: SparkPaymentProvider;
  isSandboxMode?: boolean;
  ledger: SparkLedgerRow[];
}

export interface SparkWalletApiResponse extends SparkCreditWalletSummary {
  ok: boolean;
  error?: string;
}

export interface SparkEnvReadiness {
  managedGeminiAvailable: boolean;
  managedSeedanceAvailable: boolean;
  checkoutConfigured: boolean;
  webhookConfigured: boolean;
  paymentProvider?: SparkPaymentProvider;
  stripeWebhookConfigured?: boolean;
  isSandboxMode?: boolean;
  ffmpegWorkerAvailable?: boolean;
}

export interface SparkCostCalculationInput {
  engineSlug: SparkManagedEngineSlug;
  variant?: SeedanceVariant | null;
  resolution?: GeminiVideoResolution | SeedanceResolution | string | null;
  durationSeconds: number;
}

export interface SparkCostCalculation {
  credits: number;
  ratePerSecond: number;
  wholesaleUsdPerSecond: number;
  estimatedWholesaleUsd: number;
  clampedDurationSeconds: number;
  normalizedResolution: string;
  normalizedVariant: string;
}

export interface TrialPolicyInput {
  lifetimePurchasedCredits: number;
  isCurator: boolean;
  engineSlug: SparkManagedEngineSlug;
  variant?: SeedanceVariant | null;
  resolution?: GeminiVideoResolution | SeedanceResolution | string | null;
  durationSeconds: number;
}

export interface TrialPolicyResult {
  allowed: boolean;
  upgradeRequired: boolean;
  reason?: string;
}

export interface CuratorSparkRecentHoldRow {
  id: string;
  user_id: string;
  engine_slug: string;
  model_variant: string;
  resolution: string;
  duration_seconds: number;
  credits_held: number;
  estimated_wholesale_usd: number;
  status: 'held' | 'settled' | 'released';
  release_reason: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface CuratorSparkRecentPurchaseRow {
  event_id: string;
  event_name: string;
  user_id: string | null;
  pack_slug: string | null;
  credits_delta: number;
  amount_cents: number;
  is_test_mode: boolean;
  processed_at: string;
}

export interface CuratorSparkFinOpsSnapshot {
  schemaApplied: boolean;
  totalAvailableCredits: number;
  totalHeldCredits: number;
  totalCreditsInCirculation: number;
  spentCredits7d: number;
  wholesaleCostUsd7d: number;
  packRevenueCents7d: number;
  activeHoldsCount: number;
  readiness: SparkEnvReadiness;
  recentHolds: CuratorSparkRecentHoldRow[];
  recentPurchases: CuratorSparkRecentPurchaseRow[];
}

export const MIGRATION_0013_SPARK_CREDITS_SQL = `-- 0013_bifrost_spark_credits.sql
-- Additive, idempotent migration for Phase 12.1:
--   Bifrost Pre-Paid Spark Credits Wallet, Atomic Hold/Settle/Refund Saga RPCs,
--   Payment Webhook Idempotency Ledger & forge_shot_takes billing metadata.
-- Safe & idempotent: preserves migrations 0001 through 0012 untouched.

-- 1. SPARK CREDIT WALLETS
CREATE TABLE IF NOT EXISTS public.spark_credit_wallets (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  available_credits INTEGER NOT NULL DEFAULT 0 CHECK (available_credits >= 0),
  held_credits INTEGER NOT NULL DEFAULT 0 CHECK (held_credits >= 0),
  lifetime_purchased_credits INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_purchased_credits >= 0),
  lifetime_spent_credits INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_spent_credits >= 0),
  welcome_grant_claimed BOOLEAN NOT NULL DEFAULT FALSE,
  welcome_claim_ip_subnet TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. SPARK CREDIT HOLDS (IN-FLIGHT RESERVATIONS)
CREATE TABLE IF NOT EXISTS public.spark_credit_holds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID REFERENCES public.series(id) ON DELETE SET NULL,
  shot_card_id UUID,
  shot_take_id UUID UNIQUE REFERENCES public.forge_shot_takes(id) ON DELETE SET NULL,
  idempotency_key TEXT NOT NULL,
  engine_slug TEXT NOT NULL,
  model_variant TEXT NOT NULL,
  resolution TEXT NOT NULL,
  duration_seconds NUMERIC(5,2) NOT NULL CHECK (duration_seconds > 0 AND duration_seconds <= 30),
  credits_held INTEGER NOT NULL CHECK (credits_held > 0),
  estimated_wholesale_usd NUMERIC(8,4) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'settled', 'released')),
  release_reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ,
  UNIQUE (user_id, idempotency_key)
);

-- 3. IMMUTABLE SPARK CREDIT LEDGER
CREATE TABLE IF NOT EXISTS public.spark_credit_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  entry_type TEXT NOT NULL CHECK (
    entry_type IN (
      'welcome_grant',
      'pack_purchase',
      'pack_refund',
      'render_hold',
      'render_settle',
      'render_release',
      'curator_grant'
    )
  ),
  credits_delta INTEGER NOT NULL,
  available_after INTEGER NOT NULL CHECK (available_after >= 0),
  held_after INTEGER NOT NULL CHECK (held_after >= 0),
  reference_id TEXT,
  note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. PAYMENT WEBHOOK IDEMPOTENCY EVENTS (SERVICE_ROLE ONLY)
CREATE TABLE IF NOT EXISTS public.payment_webhook_events (
  event_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'lemonsqueezy',
  event_name TEXT NOT NULL,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  pack_slug TEXT,
  credits_delta INTEGER NOT NULL DEFAULT 0,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  is_test_mode BOOLEAN NOT NULL DEFAULT FALSE,
  payload_sha256 CHAR(64) NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. ADDITIVE BILLING COLUMNS ON public.forge_shot_takes
ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS billing_mode TEXT NOT NULL DEFAULT 'byok';

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS spark_credits_charged INTEGER NOT NULL DEFAULT 0;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS spark_hold_id UUID REFERENCES public.spark_credit_holds(id) ON DELETE SET NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_takes'::regclass
      AND conname = 'forge_shot_takes_billing_mode_check'
  ) THEN
    ALTER TABLE public.forge_shot_takes
      ADD CONSTRAINT forge_shot_takes_billing_mode_check CHECK (
        billing_mode IN ('byok', 'spark_credits', 'launchpad', 'local_gpu')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_takes'::regclass
      AND conname = 'forge_shot_takes_spark_credits_charged_check'
  ) THEN
    ALTER TABLE public.forge_shot_takes
      ADD CONSTRAINT forge_shot_takes_spark_credits_charged_check CHECK (
        spark_credits_charged >= 0
      );
  END IF;
END
$$;

-- 6. INDEXES
CREATE INDEX IF NOT EXISTS idx_spark_holds_user_status_exp
  ON public.spark_credit_holds (user_id, status, expires_at);

CREATE INDEX IF NOT EXISTS idx_spark_holds_active_exp
  ON public.spark_credit_holds (expires_at)
  WHERE status = 'held';

CREATE INDEX IF NOT EXISTS idx_spark_ledger_user_created
  ON public.spark_credit_ledger (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_spark_ledger_type_created
  ON public.spark_credit_ledger (entry_type, created_at DESC);

-- 7. STRICT ROW-LEVEL SECURITY (SELECT-ONLY FOR OWNER; ZERO CLIENT WRITES)
ALTER TABLE public.spark_credit_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spark_credit_holds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spark_credit_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_webhook_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "spark_wallets_owner_select" ON public.spark_credit_wallets;
CREATE POLICY "spark_wallets_owner_select"
  ON public.spark_credit_wallets
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "spark_holds_owner_select" ON public.spark_credit_holds;
CREATE POLICY "spark_holds_owner_select"
  ON public.spark_credit_holds
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "spark_ledger_owner_select" ON public.spark_credit_ledger;
CREATE POLICY "spark_ledger_owner_select"
  ON public.spark_credit_ledger
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Zero anon/authenticated policies on payment_webhook_events (service_role only).

-- 8. ATOMIC SECURITY DEFINER RPCS (SERVICE_ROLE ONLY)

CREATE OR REPLACE FUNCTION public.reserve_spark_credits(
  p_user_id UUID,
  p_series_id UUID,
  p_shot_card_id UUID,
  p_idempotency_key TEXT,
  p_engine_slug TEXT,
  p_model_variant TEXT,
  p_resolution TEXT,
  p_duration_seconds NUMERIC,
  p_credits INTEGER,
  p_wholesale_usd NUMERIC,
  p_max_concurrent INTEGER DEFAULT 2,
  p_ttl_minutes INTEGER DEFAULT 20
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.spark_credit_wallets%ROWTYPE;
  v_existing_hold public.spark_credit_holds%ROWTYPE;
  v_active_holds INTEGER;
  v_new_hold_id UUID;
  v_safe_ttl INTEGER;
  v_safe_max INTEGER;
BEGIN
  IF p_user_id IS NULL OR p_credits IS NULL OR p_credits <= 0 THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'hold_id', NULL,
      'already_existed', FALSE,
      'available_credits', 0,
      'held_credits', 0,
      'error_code', 'invalid_request'
    );
  END IF;

  INSERT INTO public.spark_credit_wallets (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_wallet
  FROM public.spark_credit_wallets
  WHERE user_id = p_user_id
  FOR UPDATE;

  SELECT * INTO v_existing_hold
  FROM public.spark_credit_holds
  WHERE user_id = p_user_id
    AND idempotency_key = p_idempotency_key
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', TRUE,
      'hold_id', v_existing_hold.id,
      'already_existed', TRUE,
      'available_credits', v_wallet.available_credits,
      'held_credits', v_wallet.held_credits,
      'error_code', NULL
    );
  END IF;

  v_safe_max := GREATEST(1, LEAST(COALESCE(p_max_concurrent, 2), 10));
  v_safe_ttl := GREATEST(5, LEAST(COALESCE(p_ttl_minutes, 20), 60));

  SELECT COUNT(*)::INTEGER INTO v_active_holds
  FROM public.spark_credit_holds
  WHERE user_id = p_user_id
    AND status = 'held'
    AND expires_at > NOW();

  IF v_active_holds >= v_safe_max THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'hold_id', NULL,
      'already_existed', FALSE,
      'available_credits', v_wallet.available_credits,
      'held_credits', v_wallet.held_credits,
      'error_code', 'max_concurrent_holds'
    );
  END IF;

  IF v_wallet.available_credits < p_credits THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'hold_id', NULL,
      'already_existed', FALSE,
      'available_credits', v_wallet.available_credits,
      'held_credits', v_wallet.held_credits,
      'error_code', 'insufficient_credits'
    );
  END IF;

  UPDATE public.spark_credit_wallets
  SET available_credits = available_credits - p_credits,
      held_credits = held_credits + p_credits,
      updated_at = NOW()
  WHERE user_id = p_user_id
  RETURNING * INTO v_wallet;

  INSERT INTO public.spark_credit_holds (
    user_id,
    series_id,
    shot_card_id,
    idempotency_key,
    engine_slug,
    model_variant,
    resolution,
    duration_seconds,
    credits_held,
    estimated_wholesale_usd,
    status,
    expires_at
  )
  VALUES (
    p_user_id,
    p_series_id,
    p_shot_card_id,
    p_idempotency_key,
    p_engine_slug,
    p_model_variant,
    p_resolution,
    p_duration_seconds,
    p_credits,
    GREATEST(0, COALESCE(p_wholesale_usd, 0)),
    'held',
    NOW() + make_interval(mins => v_safe_ttl)
  )
  RETURNING id INTO v_new_hold_id;

  INSERT INTO public.spark_credit_ledger (
    user_id,
    entry_type,
    credits_delta,
    available_after,
    held_after,
    reference_id,
    note
  )
  VALUES (
    p_user_id,
    'render_hold',
    -p_credits,
    v_wallet.available_credits,
    v_wallet.held_credits,
    v_new_hold_id::TEXT,
    'Reserved for ' || p_engine_slug || ' ' || p_resolution
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'hold_id', v_new_hold_id,
    'already_existed', FALSE,
    'available_credits', v_wallet.available_credits,
    'held_credits', v_wallet.held_credits,
    'error_code', NULL
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_spark_hold(
  p_hold_id UUID,
  p_shot_take_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hold public.spark_credit_holds%ROWTYPE;
  v_wallet public.spark_credit_wallets%ROWTYPE;
BEGIN
  IF p_hold_id IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_hold_id');
  END IF;

  SELECT * INTO v_hold
  FROM public.spark_credit_holds
  WHERE id = p_hold_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'hold_not_found');
  END IF;

  SELECT * INTO v_wallet
  FROM public.spark_credit_wallets
  WHERE user_id = v_hold.user_id
  FOR UPDATE;

  IF v_hold.status = 'settled' THEN
    RETURN jsonb_build_object(
      'ok', TRUE,
      'already_settled', TRUE,
      'available_credits', v_wallet.available_credits,
      'held_credits', v_wallet.held_credits,
      'credits_settled', v_hold.credits_held
    );
  END IF;

  IF v_hold.status = 'released' THEN
    RETURN jsonb_build_object(
      'ok', FALSE,
      'error_code', 'hold_already_released',
      'available_credits', v_wallet.available_credits,
      'held_credits', v_wallet.held_credits
    );
  END IF;

  UPDATE public.spark_credit_holds
  SET status = 'settled',
      shot_take_id = COALESCE(p_shot_take_id, shot_take_id),
      resolved_at = NOW()
  WHERE id = v_hold.id;

  UPDATE public.spark_credit_wallets
  SET held_credits = GREATEST(0, held_credits - v_hold.credits_held),
      lifetime_spent_credits = lifetime_spent_credits + v_hold.credits_held,
      updated_at = NOW()
  WHERE user_id = v_hold.user_id
  RETURNING * INTO v_wallet;

  INSERT INTO public.spark_credit_ledger (
    user_id,
    entry_type,
    credits_delta,
    available_after,
    held_after,
    reference_id,
    note
  )
  VALUES (
    v_hold.user_id,
    'render_settle',
    0,
    v_wallet.available_credits,
    v_wallet.held_credits,
    v_hold.id::TEXT,
    'Settled ' || v_hold.engine_slug || ' ' || v_hold.resolution || ' render'
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'already_settled', FALSE,
    'available_credits', v_wallet.available_credits,
    'held_credits', v_wallet.held_credits,
    'credits_settled', v_hold.credits_held
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.release_spark_hold(
  p_hold_id UUID,
  p_reason TEXT DEFAULT 'upstream_failed'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hold public.spark_credit_holds%ROWTYPE;
  v_wallet public.spark_credit_wallets%ROWTYPE;
BEGIN
  IF p_hold_id IS NULL THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_hold_id');
  END IF;

  SELECT * INTO v_hold
  FROM public.spark_credit_holds
  WHERE id = p_hold_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'hold_not_found');
  END IF;

  SELECT * INTO v_wallet
  FROM public.spark_credit_wallets
  WHERE user_id = v_hold.user_id
  FOR UPDATE;

  IF v_hold.status = 'released' THEN
    RETURN jsonb_build_object(
      'ok', TRUE,
      'already_released', TRUE,
      'status', 'released',
      'available_credits', v_wallet.available_credits,
      'held_credits', v_wallet.held_credits,
      'credits_refunded', 0
    );
  END IF;

  IF v_hold.status = 'settled' THEN
    RETURN jsonb_build_object(
      'ok', TRUE,
      'already_settled', TRUE,
      'status', 'settled',
      'available_credits', v_wallet.available_credits,
      'held_credits', v_wallet.held_credits,
      'credits_refunded', 0
    );
  END IF;

  UPDATE public.spark_credit_holds
  SET status = 'released',
      release_reason = LEFT(COALESCE(NULLIF(TRIM(p_reason), ''), 'upstream_failed'), 120),
      resolved_at = NOW()
  WHERE id = v_hold.id;

  UPDATE public.spark_credit_wallets
  SET held_credits = GREATEST(0, held_credits - v_hold.credits_held),
      available_credits = available_credits + v_hold.credits_held,
      updated_at = NOW()
  WHERE user_id = v_hold.user_id
  RETURNING * INTO v_wallet;

  INSERT INTO public.spark_credit_ledger (
    user_id,
    entry_type,
    credits_delta,
    available_after,
    held_after,
    reference_id,
    note
  )
  VALUES (
    v_hold.user_id,
    'render_release',
    v_hold.credits_held,
    v_wallet.available_credits,
    v_wallet.held_credits,
    v_hold.id::TEXT,
    'Auto-refunded (' || LEFT(COALESCE(NULLIF(TRIM(p_reason), ''), 'upstream_failed'), 80) || ')'
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'already_released', FALSE,
    'status', 'released',
    'available_credits', v_wallet.available_credits,
    'held_credits', v_wallet.held_credits,
    'credits_refunded', v_hold.credits_held
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.grant_spark_credits(
  p_user_id UUID,
  p_credits_delta INTEGER,
  p_entry_type TEXT,
  p_reference_id TEXT,
  p_note TEXT,
  p_is_paid_purchase BOOLEAN DEFAULT FALSE,
  p_ip_subnet TEXT DEFAULT NULL,
  p_daily_free_cap INTEGER DEFAULT 2000,
  p_webhook_event_id TEXT DEFAULT NULL,
  p_webhook_event_name TEXT DEFAULT NULL,
  p_pack_slug TEXT DEFAULT NULL,
  p_amount_cents INTEGER DEFAULT 0,
  p_is_test_mode BOOLEAN DEFAULT FALSE,
  p_payload_sha256 TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_wallet public.spark_credit_wallets%ROWTYPE;
  v_inserted_event TEXT;
  v_subnet_claims INTEGER;
  v_daily_welcome_total INTEGER;
  v_abs_delta INTEGER;
  v_applied_delta INTEGER;
  v_safe_cap INTEGER;
BEGIN
  IF p_user_id IS NULL OR p_credits_delta IS NULL OR p_credits_delta = 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_grant_params');
  END IF;

  IF p_entry_type NOT IN ('welcome_grant', 'pack_purchase', 'pack_refund', 'curator_grant') THEN
    RETURN jsonb_build_object('ok', FALSE, 'error_code', 'invalid_entry_type');
  END IF;

  IF p_webhook_event_id IS NOT NULL AND LENGTH(TRIM(p_webhook_event_id)) > 0 THEN
    INSERT INTO public.payment_webhook_events (
      event_id,
      provider,
      event_name,
      user_id,
      pack_slug,
      credits_delta,
      amount_cents,
      is_test_mode,
      payload_sha256
    )
    VALUES (
      LEFT(TRIM(p_webhook_event_id), 160),
      'lemonsqueezy',
      LEFT(COALESCE(NULLIF(TRIM(p_webhook_event_name), ''), p_entry_type), 80),
      p_user_id,
      LEFT(p_pack_slug, 64),
      p_credits_delta,
      GREATEST(0, COALESCE(p_amount_cents, 0)),
      COALESCE(p_is_test_mode, FALSE),
      RPAD(LEFT(COALESCE(p_payload_sha256, ''), 64), 64, '0')
    )
    ON CONFLICT (event_id) DO NOTHING
    RETURNING event_id INTO v_inserted_event;

    IF v_inserted_event IS NULL THEN
      SELECT * INTO v_wallet
      FROM public.spark_credit_wallets
      WHERE user_id = p_user_id;

      RETURN jsonb_build_object(
        'ok', TRUE,
        'already_processed', TRUE,
        'available_credits', COALESCE(v_wallet.available_credits, 0),
        'held_credits', COALESCE(v_wallet.held_credits, 0),
        'credits_delta', 0
      );
    END IF;
  END IF;

  INSERT INTO public.spark_credit_wallets (user_id)
  VALUES (p_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT * INTO v_wallet
  FROM public.spark_credit_wallets
  WHERE user_id = p_user_id
  FOR UPDATE;

  IF p_entry_type = 'welcome_grant' THEN
    IF v_wallet.welcome_grant_claimed THEN
      RETURN jsonb_build_object(
        'ok', FALSE,
        'error_code', 'welcome_already_claimed',
        'available_credits', v_wallet.available_credits,
        'held_credits', v_wallet.held_credits
      );
    END IF;

    IF p_ip_subnet IS NOT NULL AND LENGTH(TRIM(p_ip_subnet)) > 0 THEN
      SELECT COUNT(*)::INTEGER INTO v_subnet_claims
      FROM public.spark_credit_wallets w
      INNER JOIN public.spark_credit_ledger l
        ON l.user_id = w.user_id
       AND l.entry_type = 'welcome_grant'
       AND l.created_at >= NOW() - INTERVAL '24 hours'
      WHERE w.welcome_claim_ip_subnet = TRIM(p_ip_subnet);

      IF v_subnet_claims >= 2 THEN
        RETURN jsonb_build_object(
          'ok', FALSE,
          'error_code', 'welcome_subnet_limit',
          'available_credits', v_wallet.available_credits,
          'held_credits', v_wallet.held_credits
        );
      END IF;
    END IF;

    v_safe_cap := GREATEST(40, COALESCE(p_daily_free_cap, 2000));
    SELECT COALESCE(SUM(GREATEST(credits_delta, 0)), 0)::INTEGER INTO v_daily_welcome_total
    FROM public.spark_credit_ledger
    WHERE entry_type = 'welcome_grant'
      AND created_at >= NOW() - INTERVAL '24 hours';

    IF v_daily_welcome_total + ABS(p_credits_delta) > v_safe_cap THEN
      RETURN jsonb_build_object(
        'ok', FALSE,
        'error_code', 'welcome_daily_cap_reached',
        'available_credits', v_wallet.available_credits,
        'held_credits', v_wallet.held_credits
      );
    END IF;

    v_applied_delta := ABS(p_credits_delta);
    UPDATE public.spark_credit_wallets
    SET available_credits = available_credits + v_applied_delta,
        welcome_grant_claimed = TRUE,
        welcome_claim_ip_subnet = NULLIF(TRIM(COALESCE(p_ip_subnet, '')), ''),
        updated_at = NOW()
    WHERE user_id = p_user_id
    RETURNING * INTO v_wallet;

  ELSIF p_entry_type = 'pack_refund' THEN
    v_abs_delta := ABS(p_credits_delta);
    v_applied_delta := -LEAST(v_wallet.available_credits, v_abs_delta);

    UPDATE public.spark_credit_wallets
    SET available_credits = GREATEST(0, available_credits - v_abs_delta),
        updated_at = NOW()
    WHERE user_id = p_user_id
    RETURNING * INTO v_wallet;

  ELSE
    v_applied_delta := ABS(p_credits_delta);
    UPDATE public.spark_credit_wallets
    SET available_credits = available_credits + v_applied_delta,
        lifetime_purchased_credits = lifetime_purchased_credits +
          CASE WHEN p_entry_type = 'pack_purchase' OR COALESCE(p_is_paid_purchase, FALSE)
            THEN v_applied_delta
            ELSE 0
          END,
        updated_at = NOW()
    WHERE user_id = p_user_id
    RETURNING * INTO v_wallet;
  END IF;

  INSERT INTO public.spark_credit_ledger (
    user_id,
    entry_type,
    credits_delta,
    available_after,
    held_after,
    reference_id,
    note
  )
  VALUES (
    p_user_id,
    p_entry_type,
    v_applied_delta,
    v_wallet.available_credits,
    v_wallet.held_credits,
    LEFT(NULLIF(TRIM(COALESCE(p_reference_id, '')), ''), 160),
    LEFT(NULLIF(TRIM(COALESCE(p_note, '')), ''), 240)
  );

  RETURN jsonb_build_object(
    'ok', TRUE,
    'already_processed', FALSE,
    'available_credits', v_wallet.available_credits,
    'held_credits', v_wallet.held_credits,
    'lifetime_purchased_credits', v_wallet.lifetime_purchased_credits,
    'welcome_grant_claimed', v_wallet.welcome_grant_claimed,
    'credits_delta', v_applied_delta
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.reap_expired_spark_holds(
  p_user_id UUID DEFAULT NULL,
  p_limit INTEGER DEFAULT 25
)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hold_rec RECORD;
  v_reaped INTEGER := 0;
  v_safe_limit INTEGER;
BEGIN
  v_safe_limit := GREATEST(1, LEAST(COALESCE(p_limit, 25), 200));

  FOR v_hold_rec IN
    SELECT id
    FROM public.spark_credit_holds
    WHERE status = 'held'
      AND expires_at <= NOW()
      AND (p_user_id IS NULL OR user_id = p_user_id)
    ORDER BY expires_at ASC
    LIMIT v_safe_limit
    FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM public.release_spark_hold(v_hold_rec.id, 'hold_timeout_refund');
    v_reaped := v_reaped + 1;
  END LOOP;

  RETURN v_reaped;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_spark_credits(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, INTEGER, NUMERIC, INTEGER, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_spark_credits(UUID, UUID, UUID, TEXT, TEXT, TEXT, TEXT, NUMERIC, INTEGER, NUMERIC, INTEGER, INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.settle_spark_hold(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_spark_hold(UUID, UUID) TO service_role;

REVOKE ALL ON FUNCTION public.release_spark_hold(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.release_spark_hold(UUID, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.grant_spark_credits(UUID, INTEGER, TEXT, TEXT, TEXT, BOOLEAN, TEXT, INTEGER, TEXT, TEXT, TEXT, INTEGER, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_spark_credits(UUID, INTEGER, TEXT, TEXT, TEXT, BOOLEAN, TEXT, INTEGER, TEXT, TEXT, TEXT, INTEGER, BOOLEAN, TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.reap_expired_spark_holds(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reap_expired_spark_holds(UUID, INTEGER) TO service_role;`;
