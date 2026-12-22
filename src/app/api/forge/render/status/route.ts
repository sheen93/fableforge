import { NextRequest, NextResponse } from 'next/server';
import {
  isRenderCapableByokProvider,
  pollBifrostRenderStatus,
  type RenderCapableByokProvider,
} from '@/lib/forge/bifrost-server-adapters';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  isValidPosterDataUrl,
  normalizeGeminiByokProviderAlias,
} from '@/lib/forge/gemini-omni-protocol';
import {
  normalizeTargetModelToPlatformSlug,
  ODIN_PLATFORM_SPECS,
} from '@/lib/forge/odin-platform-registry';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  isRecord,
  optionalText,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import {
  releaseSparkHoldRpc,
  resolveManagedEngineKey,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  ForgeShotTake,
  OdinPlatformSlug,
  OdinTakeStatus,
} from '@/lib/types/phase6-odin-bridge.types';
import type { ShotTakeBillingMode } from '@/lib/types/spark-credits.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const APPRENTICE_BYOK_BLOCK_MESSAGE =
  'Direct BYOK cloud rendering unlocks at Maker Level 2 (Artisan). Tier 1 Copy & Launchpad works immediately.';
const MISSING_KEY_MESSAGE =
  'Connect your personal API key in Bifrost / BYOK Vault or use 1-Click Studio Launchpad.';

function isOdinPlatformSlug(val: unknown): val is OdinPlatformSlug {
  return (
    typeof val === 'string' &&
    Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, val)
  );
}

async function resolveRenderByokKey(params: {
  request: NextRequest;
  supabase: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['supabase'];
  userId: string;
  provider: RenderCapableByokProvider;
}): Promise<string | null> {
  const headerKey = params.request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const rawHeaderProvider = params.request.headers.get('x-ff-byok-provider')?.trim() ?? '';
  const headerProvider = rawHeaderProvider
    ? normalizeGeminiByokProviderAlias(rawHeaderProvider)
    : '';
  if (headerKey.length >= 6 && (!headerProvider || headerProvider === params.provider)) {
    return headerKey;
  }

  if (isCloudEncryptionConfigured()) {
    const { data, error } = await params.supabase
      .from('maker_provider_connections')
      .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
      .eq('user_id', params.userId)
      .in('provider', [...getProviderLookupAliases(params.provider)])
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(1);

    const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
    if (error) {
      if (!isMissingSchemaError(error)) {
        console.warn('[api/forge/render/status] cloud key lookup warning:', error.message);
      }
    } else if (isRecord(row) && typeof row.encrypted_key_ciphertext === 'string') {
      try {
        return decryptByokKey(row.encrypted_key_ciphertext);
      } catch (err) {
        console.warn(
          '[api/forge/render/status] unable to decrypt stored BYOK key:',
          redactSecrets(err instanceof Error ? err.message : 'decrypt error')
        );
      }
    }
  }

  if (params.provider === 'gemini_veo') {
    const envGeminiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
    if (envGeminiKey && isValidGeminiApiKeyFormat(envGeminiKey)) {
      return envGeminiKey;
    }
  }

  return null;
}

function sanitizeDialectPayload(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (Object.keys(result).length >= 32) break;
    const key = k.trim().slice(0, 80);
    if (!key) continue;
    if (key === 'posterDataUrl') {
      if (isValidPosterDataUrl(v)) {
        result[key] = v;
      }
      continue;
    }
    if (typeof v === 'string') {
      result[key] = v.trim().slice(0, 1000);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      result[key] = String(v);
    }
  }
  return result;
}

function normalizeTakeRow(raw: unknown): ForgeShotTake | null {
  if (!isRecord(raw)) return null;
  const id = trimText(raw.id, 64);
  const seriesId = trimText(raw.series_id, 64);
  if (!id || !seriesId) return null;

  const platformRaw = trimText(raw.platform_slug, 40).toLowerCase();
  const platformSlug: OdinPlatformSlug = isOdinPlatformSlug(platformRaw)
    ? platformRaw
    : normalizeTargetModelToPlatformSlug(platformRaw);

  const statusRaw = trimText(raw.status, 32) as OdinTakeStatus;
  const status: OdinTakeStatus =
    statusRaw === 'awaiting_external' ||
    statusRaw === 'queued' ||
    statusRaw === 'rendering' ||
    statusRaw === 'succeeded' ||
    statusRaw === 'failed'
      ? statusRaw
      : 'queued';

  const billingModeRaw = trimText(raw.billing_mode, 32);
  const billingMode: ShotTakeBillingMode =
    billingModeRaw === 'spark_credits' ||
    billingModeRaw === 'launchpad' ||
    billingModeRaw === 'local_gpu'
      ? billingModeRaw
      : 'byok';
  const sparkCreditsCharged =
    raw.spark_credits_charged !== null && raw.spark_credits_charged !== undefined
      ? clampNumber(raw.spark_credits_charged, 0, 1_000_000, 0)
      : 0;
  const sparkHoldId = optionalText(raw.spark_hold_id, 64);

  const now = new Date().toISOString();
  return {
    id,
    shot_card_id: optionalText(raw.shot_card_id, 64),
    series_id: seriesId,
    episode_plan_id: optionalText(raw.episode_plan_id, 64),
    take_number: clampNumber(raw.take_number, 1, 50, 1),
    platform_slug: platformSlug,
    execution_mode: 'byok_api',
    compiled_prompt: trimText(raw.compiled_prompt, 8000),
    dialect_payload: sanitizeDialectPayload(raw.dialect_payload),
    provider_job_id: optionalText(raw.provider_job_id, 240),
    provider_status_url:
      typeof raw.provider_status_url === 'string' && isSafeExternalHttpUrl(raw.provider_status_url)
        ? raw.provider_status_url.trim().slice(0, 2000)
        : null,
    status,
    preview_video_url:
      typeof raw.preview_video_url === 'string' && isSafeExternalHttpUrl(raw.preview_video_url)
        ? raw.preview_video_url.trim().slice(0, 2000)
        : null,
    preview_expires_at: optionalText(raw.preview_expires_at, 64),
    embed_provider: null,
    embed_external_id: null,
    duration_seconds:
      raw.duration_seconds !== null && raw.duration_seconds !== undefined
        ? clampNumber(raw.duration_seconds, 0.5, 120, 5, 1)
        : null,
    estimated_cost_usd:
      raw.estimated_cost_usd !== null && raw.estimated_cost_usd !== undefined
        ? clampNumber(raw.estimated_cost_usd, 0, 999, 0, 3)
        : null,
    is_winning_take: Boolean(raw.is_winning_take),
    selection_rationale: trimText(raw.selection_rationale, 1000),
    error_message: raw.error_message ? redactSecrets(trimText(raw.error_message, 500)) : null,
    billing_mode: billingMode,
    spark_credits_charged: sparkCreditsCharged,
    spark_hold_id: sparkHoldId,
    created_at: trimText(raw.created_at, 64) || now,
    updated_at: trimText(raw.updated_at, 64) || now,
  };
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const takeId = trimText(body.takeId ?? body.take_id, 64);
  if (!takeId) {
    return NextResponse.json({ error: 'takeId is required.' }, { status: 400 });
  }

  let dbTake: ForgeShotTake | null = null;
  let schema0006Missing = false;
  const requestedProviderJobId = optionalText(
    body.providerJobId ?? body.provider_job_id ?? body.interactionId ?? body.interaction_id,
    240
  );

  if (UUID_RE.test(takeId)) {
    const { data: takeRow, error: takeErr } = await auth.db
      .from('forge_shot_takes')
      .select('*')
      .eq('id', takeId)
      .eq('series_id', seriesId)
      .maybeSingle();

    if (takeErr) {
      if (isMissingSchemaError(takeErr)) {
        schema0006Missing = true;
      } else {
        return NextResponse.json(
          { error: getReadableSupabaseError(takeErr, 'Unable to load take record.') },
          { status: 400 }
        );
      }
    } else if (takeRow) {
      dbTake = normalizeTakeRow(takeRow);
    }
  }

  // Fallback lookup by (series_id, provider_job_id) when local/stale ID doesn't match DB row
  if (!dbTake && !schema0006Missing && requestedProviderJobId) {
    const { data: fallbackRows, error: fallbackErr } = await auth.db
      .from('forge_shot_takes')
      .select('*')
      .eq('series_id', seriesId)
      .eq('provider_job_id', requestedProviderJobId)
      .order('updated_at', { ascending: false })
      .limit(1);

    if (fallbackErr) {
      if (isMissingSchemaError(fallbackErr)) {
        schema0006Missing = true;
      } else {
        console.warn(
          '[api/forge/render/status] fallback provider_job_id lookup warning:',
          fallbackErr.message
        );
      }
    } else if (Array.isArray(fallbackRows) && fallbackRows.length > 0) {
      dbTake = normalizeTakeRow(fallbackRows[0]);
    }
  }

  if (!dbTake && !schema0006Missing && UUID_RE.test(takeId)) {
    return NextResponse.json(
      { error: 'Take record not found in this series.' },
      { status: 404 }
    );
  }

  const isSparkTake =
    dbTake?.billing_mode === 'spark_credits' ||
    dbTake?.dialect_payload?.billingMode === 'spark_credits';

  if (
    !auth.capabilities.canUseAdvancedForge &&
    !isSparkTake &&
    body.billingMode !== 'spark_credits' &&
    body.billing_mode !== 'spark_credits'
  ) {
    return NextResponse.json({ error: APPRENTICE_BYOK_BLOCK_MESSAGE }, { status: 403 });
  }

  const rawPlatform = trimText(
    dbTake?.platform_slug ?? body.platformSlug ?? body.platform_slug ?? '',
    40
  ).toLowerCase();
  const platformSlug: OdinPlatformSlug = isOdinPlatformSlug(rawPlatform)
    ? rawPlatform
    : normalizeTargetModelToPlatformSlug(rawPlatform);

  let byokProvider: RenderCapableByokProvider;
  let apiKey: string;

  if (isSparkTake) {
    const managed = resolveManagedEngineKey(
      platformSlug === 'seedance' ? 'seedance' : 'gemini_veo'
    );
    if (!managed.configured || !managed.byokProvider || !managed.apiKey) {
      return NextResponse.json(
        {
          ok: false,
          code: 'managed_engine_unavailable',
          error:
            'Managed Spark Credits status polling is temporarily unavailable for this engine.',
        },
        { status: 503 }
      );
    }
    byokProvider = managed.byokProvider;
    apiKey = managed.apiKey;
  } else {
    const spec = ODIN_PLATFORM_SPECS[platformSlug];
    const dialectProvider = normalizeGeminiByokProviderAlias(
      dbTake?.dialect_payload?.byokProvider ?? ''
    );
    const bodyProvider = normalizeGeminiByokProviderAlias(
      trimText(body.byokProvider ?? body.byok_provider ?? '', 40)
    );
    const rawProvider =
      (isRenderCapableByokProvider(dialectProvider) ? dialectProvider : '') ||
      (isRenderCapableByokProvider(bodyProvider) ? bodyProvider : '') ||
      (spec.byokProviderSlug ?? '');

    if (!isRenderCapableByokProvider(rawProvider)) {
      return NextResponse.json(
        { error: 'Unsupported BYOK render provider.' },
        { status: 400 }
      );
    }
    byokProvider = rawProvider;

    const resolvedKey = await resolveRenderByokKey({
      request,
      supabase: auth.supabase,
      userId: auth.user.id,
      provider: byokProvider,
    });

    if (!resolvedKey) {
      return NextResponse.json({ error: MISSING_KEY_MESSAGE }, { status: 400 });
    }
    apiKey = resolvedKey;
  }

  if (byokProvider === 'gemini_veo' && !isValidGeminiApiKeyFormat(apiKey)) {
    return NextResponse.json(
      {
        error:
          'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza".',
      },
      { status: 400 }
    );
  }

  // Only trust the server-persisted status URL from the DB row or adapter-derived canonical endpoint.
  const providerJobId = dbTake?.provider_job_id ?? requestedProviderJobId;
  const pollResult = await pollBifrostRenderStatus({
    byokProvider,
    platformSlug,
    apiKey,
    providerJobId,
    dbStatusUrl: dbTake?.provider_status_url ?? null,
    dialectPayload: dbTake?.dialect_payload,
  });

  if (pollResult.kind === 'transient') {
    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      status: 'rendering',
      transientRetryAfterMs: pollResult.transientRetryAfterMs,
      warning: isSparkTake
        ? redactSecrets(pollResult.warning, [apiKey])
        : pollResult.warning,
      normalizedError: pollResult.normalizedError,
      take: dbTake,
    });
  }

  if (pollResult.kind === 'error') {
    let sparkRefundFields: Record<string, unknown> = {};
    if (isSparkTake && dbTake?.spark_hold_id && !pollResult.normalizedError.retryable) {
      const releaseRes = await releaseSparkHoldRpc(
        dbTake.spark_hold_id,
        'upstream_poll_failed'
      );
      if (releaseRes.ok && !releaseRes.alreadySettled) {
        sparkRefundFields = {
          sparkOutcome: 'refunded',
          sparkCreditsRefunded:
            releaseRes.creditsRefunded || dbTake.spark_credits_charged || 0,
          availableCredits: releaseRes.availableCredits,
          heldCredits: releaseRes.heldCredits,
        };
      }
    }
    return NextResponse.json(
      {
        error: isSparkTake
          ? redactSecrets(pollResult.error, [apiKey])
          : pollResult.error,
        normalizedError: pollResult.normalizedError,
        ...sparkRefundFields,
      },
      { status: pollResult.httpStatus }
    );
  }

  const {
    nextStatus,
    previewVideoUrl,
    previewExpiresAt,
    errorMessage,
    normalizedError,
    requiresMediaProxy,
    inlineVideoBase64,
    inlineVideoMimeType,
  } = pollResult;
  const now = new Date().toISOString();
  const resolvedTakeId = dbTake?.id ?? (UUID_RE.test(takeId) ? takeId : null);

  if (schema0006Missing || !resolvedTakeId) {
    return NextResponse.json({
      ok: true,
      persistedToServer: false,
      migration0006Required: schema0006Missing,
      status: nextStatus,
      preview_video_url: previewVideoUrl,
      preview_expires_at: previewExpiresAt,
      error_message: errorMessage,
      ...(nextStatus === 'failed' && normalizedError ? { normalizedError } : {}),
      requiresMediaProxy,
      inlineVideoBase64,
      inlineVideoMimeType,
      interactionId: providerJobId,
      updated_at: now,
    });
  }

  const { data: updatedTakeRow, error: updateErr } = await auth.db
    .from('forge_shot_takes')
    .update({
      status: nextStatus,
      preview_video_url: previewVideoUrl,
      preview_expires_at: previewExpiresAt,
      error_message: errorMessage,
      updated_at: now,
    })
    .eq('id', resolvedTakeId)
    .eq('series_id', seriesId)
    .select('*')
    .single();

  if (updateErr) {
    if (isMissingSchemaError(updateErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        status: nextStatus,
        preview_video_url: previewVideoUrl,
        preview_expires_at: previewExpiresAt,
        error_message: errorMessage,
        ...(nextStatus === 'failed' && normalizedError ? { normalizedError } : {}),
        requiresMediaProxy,
        inlineVideoBase64,
        inlineVideoMimeType,
        interactionId: providerJobId,
        updated_at: now,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(updateErr, 'Unable to update render take status.') },
      { status: 400 }
    );
  }

  let sparkSettlementFields: Record<string, unknown> = {};
  if (nextStatus === 'succeeded' && isSparkTake && dbTake?.spark_hold_id) {
    const settleRes = await settleSparkHoldRpc(dbTake.spark_hold_id, resolvedTakeId);
    if (settleRes.ok) {
      sparkSettlementFields = {
        sparkOutcome: 'settled',
        sparkCreditsCharged: dbTake.spark_credits_charged ?? 0,
        availableCredits: settleRes.availableCredits,
        heldCredits: settleRes.heldCredits,
      };
    }
  } else if (nextStatus === 'failed' && isSparkTake && dbTake?.spark_hold_id) {
    const releaseRes = await releaseSparkHoldRpc(
      dbTake.spark_hold_id,
      'upstream_render_failed'
    );
    if (releaseRes.ok && !releaseRes.alreadySettled) {
      sparkSettlementFields = {
        sparkOutcome: 'refunded',
        sparkCreditsRefunded:
          releaseRes.creditsRefunded || dbTake.spark_credits_charged || 0,
        availableCredits: releaseRes.availableCredits,
        heldCredits: releaseRes.heldCredits,
      };
    }
  }

  const normalizedUpdatedTake = normalizeTakeRow(updatedTakeRow);
  const parentShotCardId = normalizedUpdatedTake?.shot_card_id ?? dbTake?.shot_card_id ?? null;

  if (nextStatus === 'succeeded' && parentShotCardId && UUID_RE.test(parentShotCardId)) {
    const { error: shotStatusErr } = await auth.db
      .from('forge_shot_cards')
      .update({
        render_status: 'rendered',
        updated_at: now,
      })
      .eq('id', parentShotCardId)
      .eq('series_id', seriesId)
      .in('render_status', ['planned', 'keyframed']);

    if (shotStatusErr && !isMissingSchemaError(shotStatusErr)) {
      console.warn(
        '[api/forge/render/status] unable to advance parent shot render_status:',
        shotStatusErr.message
      );
    }
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0006Required: false,
    status: nextStatus,
    preview_video_url: previewVideoUrl,
    preview_expires_at: previewExpiresAt,
    error_message: errorMessage,
    ...(nextStatus === 'failed' && normalizedError ? { normalizedError } : {}),
    ...sparkSettlementFields,
    requiresMediaProxy,
    inlineVideoBase64,
    inlineVideoMimeType,
    interactionId: providerJobId,
    take: normalizedUpdatedTake,
  });
}
