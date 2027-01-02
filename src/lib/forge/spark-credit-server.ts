/**
 * Server-only Spark Credits treasury, HMAC webhook verification,
 * checkout token signing, managed engine key resolution & atomic RPC wrappers.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { resolveFfmpegWorkerConfig } from '@/lib/forge/ffmpeg-worker-protocol';
import { isValidGeminiApiKeyFormat } from '@/lib/forge/gemini-omni-protocol';
import { isValidSeedanceEndpointId } from '@/lib/forge/bifrost-engines';
import {
  computeSparkCheckoutToken,
  getSparkCheckoutSigningSecret,
  resolveStripeSparkConfig,
} from '@/lib/forge/spark-stripe-server';
import type { RenderCapableByokProvider } from '@/lib/forge/bifrost-server-adapters';
import type {
  ByokProviderConfig,
  SeedanceRegion,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  SparkEnvReadiness,
  SparkHoldEngineSlug,
  SparkLedgerEntryType,
  SparkPackSlug,
  SparkPaymentProvider,
} from '@/lib/types/spark-credits.types';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/forge/spark-credit-server.ts is server-only and must never be imported into client components.'
  );
}

const HEX_RE = /^[0-9a-f]+$/i;

function timingSafeHexEqual(expectedBuf: Buffer, candidateHex: string): boolean {
  const clean = candidateHex.trim();
  if (!clean || clean.length % 2 !== 0 || !HEX_RE.test(clean)) {
    return false;
  }
  const candidateBuf = Buffer.from(clean, 'hex');
  if (candidateBuf.byteLength !== expectedBuf.byteLength) {
    return false;
  }
  return timingSafeEqual(expectedBuf, candidateBuf);
}

export function verifyLemonSqueezySignature(
  rawBody: string,
  signatureHex: string,
  secret: string
): boolean {
  if (
    typeof rawBody !== 'string' ||
    typeof signatureHex !== 'string' ||
    typeof secret !== 'string'
  ) {
    return false;
  }
  const trimmedSecret = secret.trim();
  const trimmedSig = signatureHex.trim();
  if (!trimmedSecret || !trimmedSig) {
    return false;
  }
  const expectedDigest = createHmac('sha256', trimmedSecret)
    .update(rawBody, 'utf8')
    .digest();
  return timingSafeHexEqual(expectedDigest, trimmedSig);
}

export function signCheckoutCustomToken(
  userId: string,
  packSlug: string,
  secretOverride?: string
): string {
  const secret = secretOverride?.trim() || getSparkCheckoutSigningSecret();
  if (!secret) {
    throw new Error('Checkout token signing secret is unavailable.');
  }
  return computeSparkCheckoutToken(userId, packSlug, secret);
}

export function verifyCheckoutCustomToken(
  userId: string,
  packSlug: string,
  token: string,
  secretOverride?: string
): boolean {
  if (!userId?.trim() || !packSlug?.trim() || !token?.trim()) {
    return false;
  }
  const secret = secretOverride?.trim() || getSparkCheckoutSigningSecret();
  if (!secret) {
    return false;
  }
  const expectedBuf = Buffer.from(
    computeSparkCheckoutToken(userId, packSlug, secret),
    'hex'
  );
  return timingSafeHexEqual(expectedBuf, token);
}

export interface ManagedEngineResolution {
  configured: boolean;
  byokProvider: RenderCapableByokProvider | null;
  apiKey: string | null;
  providerConfig: ByokProviderConfig;
}

export function resolveManagedEngineKey(
  engineSlug: SparkHoldEngineSlug
): ManagedEngineResolution {
  if (engineSlug === 'runware') {
    const rwKey = (
      process.env.BIFROST_MANAGED_RUNWARE_KEY ??
      process.env.RUNWARE_API_KEY ??
      ''
    ).trim();
    if (rwKey.length >= 6) {
      return {
        configured: true,
        byokProvider: 'runware',
        apiKey: rwKey,
        providerConfig: {},
      };
    }
    return { configured: false, byokProvider: null, apiKey: null, providerConfig: {} };
  }

  if (engineSlug === 'vertex_veo') {
    const saJson = (
      process.env.BIFROST_MANAGED_VERTEX_SA_JSON ??
      process.env.VERTEX_SERVICE_ACCOUNT_JSON ??
      ''
    ).trim();
    if (saJson.startsWith('{') && saJson.includes('private_key')) {
      return {
        configured: true,
        byokProvider: 'vertex_veo',
        apiKey: saJson,
        providerConfig: {},
      };
    }
    return { configured: false, byokProvider: null, apiKey: null, providerConfig: {} };
  }

  if (engineSlug === 'fal_queue') {
    const falQueueKey = (
      process.env.BIFROST_MANAGED_FAL_KEY ??
      process.env.FAL_KEY ??
      ''
    ).trim();
    if (falQueueKey.length >= 6) {
      return {
        configured: true,
        byokProvider: 'fal_ai',
        apiKey: falQueueKey,
        providerConfig: { falTier: 'flash_default' },
      };
    }
    return { configured: false, byokProvider: null, apiKey: null, providerConfig: {} };
  }

  if (engineSlug === 'nidavellir_pass') {
    const workerUrl = (process.env.NIDAVELLIR_WORKER_URL ?? '').trim();
    const workerKey = (process.env.NIDAVELLIR_WORKER_API_KEY ?? '').trim();
    if (workerUrl.startsWith('https://') && workerKey.length >= 8) {
      return {
        configured: true,
        byokProvider: null,
        apiKey: workerKey,
        providerConfig: { modalEndpointUrl: workerUrl },
      };
    }
    return { configured: false, byokProvider: null, apiKey: null, providerConfig: {} };
  }

  if (
    engineSlug === 'gemini_veo' ||
    engineSlug === 'odin_counsel' ||
    engineSlug === 'world_asset_stylize'
  ) {
    const dedicated = process.env.BIFROST_MANAGED_GEMINI_KEY?.trim() ?? '';
    if (dedicated && isValidGeminiApiKeyFormat(dedicated)) {
      return {
        configured: true,
        byokProvider: 'gemini_veo',
        apiKey: dedicated,
        providerConfig: {},
      };
    }

    const allowFallback = process.env.BIFROST_ALLOW_GEMINI_ENV_FALLBACK !== 'false';
    if (allowFallback) {
      const sharedGemini = process.env.GEMINI_API_KEY?.trim() ?? '';
      if (sharedGemini && isValidGeminiApiKeyFormat(sharedGemini)) {
        return {
          configured: true,
          byokProvider: 'gemini_veo',
          apiKey: sharedGemini,
          providerConfig: {},
        };
      }
    }

    return {
      configured: false,
      byokProvider: null,
      apiKey: null,
      providerConfig: {},
    };
  }

  // seedance: prefer direct BytePlus ModelArk, fall back to managed fal.ai hub
  const arkKey = process.env.BIFROST_MANAGED_SEEDANCE_ARK_KEY?.trim() ?? '';
  if (arkKey.length >= 6) {
    const rawRegion = process.env.BIFROST_MANAGED_SEEDANCE_REGION?.trim() ?? '';
    const region: SeedanceRegion =
      rawRegion === 'cn-beijing' ? 'cn-beijing' : 'ap-southeast';
    const rawEndpoint = process.env.BIFROST_MANAGED_SEEDANCE_ENDPOINT_ID?.trim() ?? '';
    const providerConfig: ByokProviderConfig = { region };
    if (rawEndpoint && isValidSeedanceEndpointId(rawEndpoint)) {
      providerConfig.endpointId = rawEndpoint;
    }
    return {
      configured: true,
      byokProvider: 'seedance',
      apiKey: arkKey,
      providerConfig,
    };
  }

  const falKey = process.env.BIFROST_MANAGED_FAL_KEY?.trim() ?? '';
  if (falKey.length >= 6) {
    return {
      configured: true,
      byokProvider: 'fal_ai',
      apiKey: falKey,
      providerConfig: {},
    };
  }

  return {
    configured: false,
    byokProvider: null,
    apiKey: null,
    providerConfig: {},
  };
}

export function getSparkCheckoutUrlForPack(packSlug: SparkPackSlug): string | null {
  let raw = '';
  switch (packSlug) {
    case 'spark_starter_10':
      raw = process.env.LEMON_SQUEEZY_SPARK_10_URL?.trim() ?? '';
      break;
    case 'spark_director_25':
      raw = process.env.LEMON_SQUEEZY_SPARK_25_URL?.trim() ?? '';
      break;
    case 'spark_showrunner_50':
      raw = process.env.LEMON_SQUEEZY_SPARK_50_URL?.trim() ?? '';
      break;
    default:
      return null;
  }
  if (!raw || !raw.startsWith('https://')) {
    return null;
  }
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch (err) {
    console.warn('[spark-credit-server] Invalid checkout URL format:', err);
    return null;
  }
}

export function getSparkEnvReadiness(): SparkEnvReadiness {
  const managedGemini = resolveManagedEngineKey('gemini_veo').configured;
  const managedSeedance = resolveManagedEngineKey('seedance').configured;
  const stripeConfig = resolveStripeSparkConfig();
  const lemonCheckoutConfigured = Boolean(
    getSparkCheckoutUrlForPack('spark_starter_10') &&
      getSparkCheckoutUrlForPack('spark_director_25') &&
      getSparkCheckoutUrlForPack('spark_showrunner_50')
  );
  const lemonWebhookConfigured =
    (process.env.LEMON_SQUEEZY_WEBHOOK_SECRET?.trim().length ?? 0) >= 8;

  let paymentProvider: SparkPaymentProvider = 'none';
  if (stripeConfig.checkoutConfigured || stripeConfig.webhookConfigured) {
    paymentProvider = 'stripe';
  } else if (lemonCheckoutConfigured || lemonWebhookConfigured) {
    paymentProvider = 'lemonsqueezy';
  }

  return {
    managedGeminiAvailable: managedGemini,
    managedSeedanceAvailable: managedSeedance,
    checkoutConfigured: stripeConfig.checkoutConfigured || lemonCheckoutConfigured,
    webhookConfigured: stripeConfig.webhookConfigured || lemonWebhookConfigured,
    paymentProvider,
    stripeWebhookConfigured: stripeConfig.webhookConfigured,
    isSandboxMode: paymentProvider === 'stripe' ? stripeConfig.isSandboxMode : false,
    ffmpegWorkerAvailable: resolveFfmpegWorkerConfig().configured,
  };
}

export function hashClientIpSubnet(rawIp: string | null | undefined): string | null {
  if (!rawIp || typeof rawIp !== 'string') return null;
  const firstHop = rawIp.split(',')[0]?.trim() ?? '';
  if (!firstHop) return null;

  const ipv4Match = firstHop.match(/^(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/);
  let prefix = '';
  if (ipv4Match) {
    prefix = `${ipv4Match[1]}.0/24`;
  } else if (firstHop.includes(':')) {
    const groups = firstHop.toLowerCase().split(':').slice(0, 3);
    prefix = `${groups.join(':')}::/48`;
  } else {
    return null;
  }

  return createHash('sha256')
    .update(`ff-welcome-subnet-v1:${prefix}`, 'utf8')
    .digest('hex')
    .slice(0, 32);
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return typeof val === 'object' && val !== null && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function asInt(val: unknown, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function getClient(override?: SupabaseClient | null): SupabaseClient | null {
  return override ?? createAdminClient();
}

export type ReserveSparkResult =
  | {
      ok: true;
      holdId: string;
      alreadyExisted: boolean;
      availableCredits: number;
      heldCredits: number;
    }
  | {
      ok: false;
      schemaMissing?: boolean;
      errorCode: string;
      availableCredits: number;
      heldCredits: number;
    };

export async function reserveSparkCreditsRpc(
  params: {
    userId: string;
    seriesId: string | null;
    shotCardId: string | null;
    idempotencyKey: string;
    engineSlug: SparkHoldEngineSlug;
    modelVariant: string;
    resolution: string;
    durationSeconds: number;
    credits: number;
    wholesaleUsd: number;
    maxConcurrent: number;
    ttlMinutes?: number;
  },
  existingClient?: SupabaseClient | null
): Promise<ReserveSparkResult> {
  const admin = getClient(existingClient);
  if (!admin) {
    return {
      ok: false,
      errorCode: 'admin_client_unavailable',
      availableCredits: 0,
      heldCredits: 0,
    };
  }

  const { data, error } = await admin.rpc('reserve_spark_credits', {
    p_user_id: params.userId,
    p_series_id: params.seriesId,
    p_shot_card_id: params.shotCardId,
    p_idempotency_key: params.idempotencyKey,
    p_engine_slug: params.engineSlug,
    p_model_variant: params.modelVariant,
    p_resolution: params.resolution,
    p_duration_seconds: params.durationSeconds,
    p_credits: params.credits,
    p_wholesale_usd: params.wholesaleUsd,
    p_max_concurrent: params.maxConcurrent,
    p_ttl_minutes: params.ttlMinutes ?? 20,
  });

  if (error) {
    if (isMissingSchemaError(error)) {
      return {
        ok: false,
        schemaMissing: true,
        errorCode: 'spark_schema_pending',
        availableCredits: 0,
        heldCredits: 0,
      };
    }
    console.warn('[spark-credit-server] reserve_spark_credits error:', error.message);
    return {
      ok: false,
      errorCode: 'rpc_error',
      availableCredits: 0,
      heldCredits: 0,
    };
  }

  const rec = asRecord(data);
  if (!rec) {
    return {
      ok: false,
      errorCode: 'rpc_invalid_response',
      availableCredits: 0,
      heldCredits: 0,
    };
  }

  if (rec.ok === true && typeof rec.hold_id === 'string') {
    return {
      ok: true,
      holdId: rec.hold_id,
      alreadyExisted: Boolean(rec.already_existed),
      availableCredits: asInt(rec.available_credits, 0),
      heldCredits: asInt(rec.held_credits, 0),
    };
  }

  return {
    ok: false,
    errorCode: typeof rec.error_code === 'string' ? rec.error_code : 'reserve_rejected',
    availableCredits: asInt(rec.available_credits, 0),
    heldCredits: asInt(rec.held_credits, 0),
  };
}

export async function settleSparkHoldRpc(
  holdId: string,
  shotTakeId?: string | null,
  existingClient?: SupabaseClient | null
): Promise<{
  ok: boolean;
  schemaMissing?: boolean;
  alreadySettled?: boolean;
  availableCredits: number;
  heldCredits: number;
  creditsSettled: number;
  errorCode?: string;
}> {
  const admin = getClient(existingClient);
  if (!admin) {
    return {
      ok: false,
      availableCredits: 0,
      heldCredits: 0,
      creditsSettled: 0,
      errorCode: 'admin_client_unavailable',
    };
  }

  const { data, error } = await admin.rpc('settle_spark_hold', {
    p_hold_id: holdId,
    p_shot_take_id: shotTakeId ?? null,
  });

  if (error) {
    if (isMissingSchemaError(error)) {
      return {
        ok: false,
        schemaMissing: true,
        availableCredits: 0,
        heldCredits: 0,
        creditsSettled: 0,
        errorCode: 'spark_schema_pending',
      };
    }
    console.warn('[spark-credit-server] settle_spark_hold error:', error.message);
    return {
      ok: false,
      availableCredits: 0,
      heldCredits: 0,
      creditsSettled: 0,
      errorCode: 'rpc_error',
    };
  }

  const rec = asRecord(data);
  if (!rec) {
    return {
      ok: false,
      availableCredits: 0,
      heldCredits: 0,
      creditsSettled: 0,
      errorCode: 'rpc_invalid_response',
    };
  }

  return {
    ok: rec.ok === true,
    alreadySettled: Boolean(rec.already_settled),
    availableCredits: asInt(rec.available_credits, 0),
    heldCredits: asInt(rec.held_credits, 0),
    creditsSettled: asInt(rec.credits_settled, 0),
    errorCode: typeof rec.error_code === 'string' ? rec.error_code : undefined,
  };
}

export async function releaseSparkHoldRpc(
  holdId: string,
  reason = 'upstream_failed',
  existingClient?: SupabaseClient | null
): Promise<{
  ok: boolean;
  schemaMissing?: boolean;
  alreadyReleased?: boolean;
  alreadySettled?: boolean;
  availableCredits: number;
  heldCredits: number;
  creditsRefunded: number;
  errorCode?: string;
}> {
  const admin = getClient(existingClient);
  if (!admin) {
    return {
      ok: false,
      availableCredits: 0,
      heldCredits: 0,
      creditsRefunded: 0,
      errorCode: 'admin_client_unavailable',
    };
  }

  const { data, error } = await admin.rpc('release_spark_hold', {
    p_hold_id: holdId,
    p_reason: reason,
  });

  if (error) {
    if (isMissingSchemaError(error)) {
      return {
        ok: false,
        schemaMissing: true,
        availableCredits: 0,
        heldCredits: 0,
        creditsRefunded: 0,
        errorCode: 'spark_schema_pending',
      };
    }
    console.warn('[spark-credit-server] release_spark_hold error:', error.message);
    return {
      ok: false,
      availableCredits: 0,
      heldCredits: 0,
      creditsRefunded: 0,
      errorCode: 'rpc_error',
    };
  }

  const rec = asRecord(data);
  if (!rec) {
    return {
      ok: false,
      availableCredits: 0,
      heldCredits: 0,
      creditsRefunded: 0,
      errorCode: 'rpc_invalid_response',
    };
  }

  return {
    ok: rec.ok === true,
    alreadyReleased: Boolean(rec.already_released),
    alreadySettled: Boolean(rec.already_settled),
    availableCredits: asInt(rec.available_credits, 0),
    heldCredits: asInt(rec.held_credits, 0),
    creditsRefunded: asInt(rec.credits_refunded, 0),
    errorCode: typeof rec.error_code === 'string' ? rec.error_code : undefined,
  };
}

export async function grantSparkCreditsRpc(
  params: {
    userId: string;
    creditsDelta: number;
    entryType: Extract<
      SparkLedgerEntryType,
      'welcome_grant' | 'pack_purchase' | 'pack_refund' | 'curator_grant'
    >;
    referenceId?: string | null;
    note?: string | null;
    isPaidPurchase?: boolean;
    ipSubnet?: string | null;
    dailyFreeCap?: number;
    webhookEventId?: string | null;
    webhookEventName?: string | null;
    packSlug?: string | null;
    amountCents?: number;
    isTestMode?: boolean;
    payloadSha256?: string | null;
  },
  existingClient?: SupabaseClient | null
): Promise<{
  ok: boolean;
  schemaMissing?: boolean;
  alreadyProcessed?: boolean;
  availableCredits: number;
  heldCredits: number;
  creditsDelta: number;
  errorCode?: string;
}> {
  const admin = getClient(existingClient);
  if (!admin) {
    return {
      ok: false,
      availableCredits: 0,
      heldCredits: 0,
      creditsDelta: 0,
      errorCode: 'admin_client_unavailable',
    };
  }

  const { data, error } = await admin.rpc('grant_spark_credits', {
    p_user_id: params.userId,
    p_credits_delta: params.creditsDelta,
    p_entry_type: params.entryType,
    p_reference_id: params.referenceId ?? null,
    p_note: params.note ?? null,
    p_is_paid_purchase: Boolean(params.isPaidPurchase),
    p_ip_subnet: params.ipSubnet ?? null,
    p_daily_free_cap: params.dailyFreeCap ?? 2000,
    p_webhook_event_id: params.webhookEventId ?? null,
    p_webhook_event_name: params.webhookEventName ?? null,
    p_pack_slug: params.packSlug ?? null,
    p_amount_cents: params.amountCents ?? 0,
    p_is_test_mode: Boolean(params.isTestMode),
    p_payload_sha256: params.payloadSha256 ?? null,
  });

  if (error) {
    if (isMissingSchemaError(error)) {
      return {
        ok: false,
        schemaMissing: true,
        availableCredits: 0,
        heldCredits: 0,
        creditsDelta: 0,
        errorCode: 'spark_schema_pending',
      };
    }
    console.warn('[spark-credit-server] grant_spark_credits error:', error.message);
    return {
      ok: false,
      availableCredits: 0,
      heldCredits: 0,
      creditsDelta: 0,
      errorCode: 'rpc_error',
    };
  }

  const rec = asRecord(data);
  if (!rec) {
    return {
      ok: false,
      availableCredits: 0,
      heldCredits: 0,
      creditsDelta: 0,
      errorCode: 'rpc_invalid_response',
    };
  }

  return {
    ok: rec.ok === true,
    alreadyProcessed: Boolean(rec.already_processed),
    availableCredits: asInt(rec.available_credits, 0),
    heldCredits: asInt(rec.held_credits, 0),
    creditsDelta: asInt(rec.credits_delta, 0),
    errorCode: typeof rec.error_code === 'string' ? rec.error_code : undefined,
  };
}

export async function reapExpiredSparkHoldsRpc(
  userId?: string | null,
  limit = 25,
  existingClient?: SupabaseClient | null
): Promise<{ ok: boolean; schemaMissing?: boolean; reapedCount: number }> {
  const admin = getClient(existingClient);
  if (!admin) {
    return { ok: false, reapedCount: 0 };
  }

  const { data, error } = await admin.rpc('reap_expired_spark_holds', {
    p_user_id: userId ?? null,
    p_limit: limit,
  });

  if (error) {
    if (isMissingSchemaError(error)) {
      return { ok: false, schemaMissing: true, reapedCount: 0 };
    }
    console.warn('[spark-credit-server] reap_expired_spark_holds error:', error.message);
    return { ok: false, reapedCount: 0 };
  }

  return { ok: true, reapedCount: asInt(data, 0) };
}
