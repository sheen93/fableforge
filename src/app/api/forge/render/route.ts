import { createHash } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  isValidByokProviderSlug,
  isValidSeedanceEndpointId,
  resolvePreferredByokProviderForPlatform,
  sanitizeByokProviderConfig,
} from '@/lib/forge/bifrost-engines';
import {
  dispatchBifrostRender,
  isRenderCapableByokProvider,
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
  normalizeGeminiResolution,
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
  resolveAspectRatio,
  sanitizeHttpUrl,
  trimText,
  UUID_RE,
  verifyEpisodePlanBelongsToSeries,
} from '@/lib/forge/ownership';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ByokProviderConfig,
  ByokProviderSlug,
  ForgeShotTake,
  OdinPlatformSlug,
  OdinTakeStatus,
  SeedanceRegion,
  SeedanceRenderOptions,
  SeedanceResolution,
  SeedanceVariant,
} from '@/lib/types/phase6-odin-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const APPRENTICE_BYOK_BLOCK_MESSAGE =
  'Direct BYOK cloud rendering unlocks at Maker Level 2 (Artisan). Tier 1 Copy & Launchpad works immediately.';
const MISSING_KEY_MESSAGE =
  'Connect your personal API key in Bifrost / BYOK Vault or use 1-Click Studio Launchpad.';
const UNSUPPORTED_PLATFORM_MESSAGE =
  'Direct BYOK cloud rendering supports Seedance, Gemini Omni / Veo, Kling, Luma, Hailuo, Higgsfield, and Runway. Use Copy & Launchpad or Local ComfyUI Bridge for ComfyUI and ElevenLabs.';

const IDEMPOTENCY_WINDOW_MS = 15_000;
const IDEMPOTENCY_PRUNE_THRESHOLD = 500;

interface RecentDispatchEntry {
  createdAt: number;
  persistedToServer: boolean;
  take: ForgeShotTake;
}

const recentDispatches = new Map<string, RecentDispatchEntry>();

function pruneRecentDispatches(now: number): void {
  if (recentDispatches.size <= IDEMPOTENCY_PRUNE_THRESHOLD) return;
  for (const [key, entry] of recentDispatches.entries()) {
    if (now - entry.createdAt >= IDEMPOTENCY_WINDOW_MS) {
      recentDispatches.delete(key);
    }
  }
}

function buildDispatchIdempotencyKey(params: {
  userId: string;
  seriesId: string;
  shotCardIdRaw: string | null;
  platformSlug: OdinPlatformSlug;
  compiledPrompt: string;
}): string {
  const promptFingerprint = createHash('sha256')
    .update(params.compiledPrompt)
    .digest('hex')
    .slice(0, 16);
  return `${params.userId}:${params.seriesId}:${params.shotCardIdRaw ?? 'none'}:${params.platformSlug}:${promptFingerprint}`;
}

function isOdinPlatformSlug(val: unknown): val is OdinPlatformSlug {
  return (
    typeof val === 'string' &&
    Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, val)
  );
}

function hasInvalidEndpointId(rawConfig: unknown): boolean {
  if (!isRecord(rawConfig)) return false;
  if (typeof rawConfig.endpointId !== 'string') return false;
  const trimmed = rawConfig.endpointId.trim();
  return trimmed.length > 0 && !isValidSeedanceEndpointId(trimmed);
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

function parseSeedanceOptions(
  raw: unknown,
  topLevelResolution: string
): { options: Partial<SeedanceRenderOptions>; invalidEndpoint: boolean } {
  const options: Partial<SeedanceRenderOptions> = {};
  if (
    topLevelResolution === '480p' ||
    topLevelResolution === '720p' ||
    topLevelResolution === '1080p'
  ) {
    options.resolution = topLevelResolution;
  }

  if (!isRecord(raw)) {
    return { options, invalidEndpoint: false };
  }

  if (raw.variant === 'seedance_pro' || raw.variant === 'seedance_lite') {
    options.variant = raw.variant as SeedanceVariant;
  }

  if (
    raw.resolution === '480p' ||
    raw.resolution === '720p' ||
    raw.resolution === '1080p'
  ) {
    options.resolution = raw.resolution as SeedanceResolution;
  }

  if (raw.durationSeconds === 5 || raw.durationSeconds === 10) {
    options.durationSeconds = raw.durationSeconds;
  } else if (raw.duration_seconds === 5 || raw.duration_seconds === 10) {
    options.durationSeconds = raw.duration_seconds;
  }

  if (typeof raw.cameraFixed === 'boolean') {
    options.cameraFixed = raw.cameraFixed;
  } else if (typeof raw.camera_fixed === 'boolean') {
    options.cameraFixed = raw.camera_fixed;
  }

  if (raw.region === 'ap-southeast' || raw.region === 'cn-beijing') {
    options.region = raw.region as SeedanceRegion;
  }

  if (typeof raw.endpointId === 'string' && raw.endpointId.trim().length > 0) {
    const trimmed = raw.endpointId.trim();
    if (!isValidSeedanceEndpointId(trimmed)) {
      return { options, invalidEndpoint: true };
    }
    options.endpointId = trimmed;
  }

  return { options, invalidEndpoint: false };
}

interface ResolvedRenderCredentials {
  byokProvider: RenderCapableByokProvider | null;
  apiKey: string | null;
  storedProviderConfig: ByokProviderConfig;
}

async function resolveRenderCredentials(params: {
  request: NextRequest;
  supabase: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['supabase'];
  userId: string;
  platformSlug: OdinPlatformSlug;
  explicitProviderRaw: string;
}): Promise<ResolvedRenderCredentials> {
  const activeProviders = new Set<ByokProviderSlug>();
  const keyByProvider = new Map<ByokProviderSlug, string>();
  const configByProvider = new Map<ByokProviderSlug, ByokProviderConfig>();

  const headerKey = params.request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const rawHeaderProvider = params.request.headers.get('x-ff-byok-provider')?.trim() ?? '';
  const normalizedHeaderProvider = rawHeaderProvider
    ? normalizeGeminiByokProviderAlias(rawHeaderProvider)
    : '';
  const normalizedExplicit = params.explicitProviderRaw
    ? normalizeGeminiByokProviderAlias(params.explicitProviderRaw)
    : '';

  if (isCloudEncryptionConfigured()) {
    let rows: ReadonlyArray<unknown> = [];
    const { data, error } = await params.supabase
      .from('maker_provider_connections')
      .select('provider, encrypted_key_ciphertext, provider_config, storage_mode, is_active, updated_at')
      .eq('user_id', params.userId)
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .order('updated_at', { ascending: false });

    if (error) {
      if (isMissingColumnError(error)) {
        const { data: fallbackData, error: fallbackError } = await params.supabase
          .from('maker_provider_connections')
          .select('provider, encrypted_key_ciphertext, storage_mode, is_active, updated_at')
          .eq('user_id', params.userId)
          .eq('storage_mode', 'encrypted_cloud')
          .eq('is_active', true)
          .order('updated_at', { ascending: false });

        if (!fallbackError && Array.isArray(fallbackData)) {
          rows = fallbackData;
        } else if (fallbackError && !isMissingSchemaError(fallbackError)) {
          console.warn(
            '[api/forge/render] fallback cloud key lookup warning:',
            fallbackError.message
          );
        }
      } else if (!isMissingSchemaError(error)) {
        console.warn('[api/forge/render] cloud key lookup warning:', error.message);
      }
    } else if (Array.isArray(data)) {
      rows = data;
    }

    for (const row of rows) {
      if (!isRecord(row)) continue;
      const slug = normalizeGeminiByokProviderAlias(trimText(row.provider, 40));
      if (!isValidByokProviderSlug(slug) || !isRenderCapableByokProvider(slug)) continue;
      if (keyByProvider.has(slug)) continue;
      if (typeof row.encrypted_key_ciphertext !== 'string') continue;

      try {
        const decrypted = decryptByokKey(row.encrypted_key_ciphertext);
        keyByProvider.set(slug, decrypted);
        activeProviders.add(slug);
        configByProvider.set(slug, sanitizeByokProviderConfig(row.provider_config));
      } catch (err) {
        console.warn(
          '[api/forge/render] unable to decrypt stored BYOK key:',
          redactSecrets(err instanceof Error ? err.message : 'decrypt error')
        );
      }
    }
  }

  // Header key overrides stored cloud key for its matching provider
  if (headerKey.length >= 6) {
    if (
      normalizedHeaderProvider &&
      isValidByokProviderSlug(normalizedHeaderProvider) &&
      isRenderCapableByokProvider(normalizedHeaderProvider)
    ) {
      keyByProvider.set(normalizedHeaderProvider, headerKey);
      activeProviders.add(normalizedHeaderProvider);
    } else if (!normalizedHeaderProvider) {
      const targetForUnlabeled =
        (isRenderCapableByokProvider(normalizedExplicit) ? normalizedExplicit : null) ??
        resolvePreferredByokProviderForPlatform(params.platformSlug, activeProviders);
      if (targetForUnlabeled && isRenderCapableByokProvider(targetForUnlabeled)) {
        keyByProvider.set(targetForUnlabeled, headerKey);
        activeProviders.add(targetForUnlabeled);
      }
    }
  }

  // Preserve server GEMINI_API_KEY fallback for Gemini Omni / Veo
  if (!keyByProvider.has('gemini_veo')) {
    const envGeminiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
    if (envGeminiKey && isValidGeminiApiKeyFormat(envGeminiKey)) {
      keyByProvider.set('gemini_veo', envGeminiKey);
      activeProviders.add('gemini_veo');
    }
  }

  let selectedProvider: RenderCapableByokProvider | null = null;
  if (
    normalizedExplicit &&
    isRenderCapableByokProvider(normalizedExplicit) &&
    keyByProvider.has(normalizedExplicit)
  ) {
    selectedProvider = normalizedExplicit;
  } else {
    const preferred = resolvePreferredByokProviderForPlatform(
      params.platformSlug,
      activeProviders
    );
    if (preferred && isRenderCapableByokProvider(preferred)) {
      selectedProvider = preferred;
    }
  }

  if (!selectedProvider) {
    return { byokProvider: null, apiKey: null, storedProviderConfig: {} };
  }

  return {
    byokProvider: selectedProvider,
    apiKey: keyByProvider.get(selectedProvider) ?? null,
    storedProviderConfig: configByProvider.get(selectedProvider) ?? {},
  };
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

  if (!auth.capabilities.canUseAdvancedForge) {
    return NextResponse.json({ error: APPRENTICE_BYOK_BLOCK_MESSAGE }, { status: 403 });
  }

  const rawPlatform = trimText(body.platformSlug ?? body.platform_slug, 40).toLowerCase();
  const platformSlug: OdinPlatformSlug = isOdinPlatformSlug(rawPlatform)
    ? rawPlatform
    : normalizeTargetModelToPlatformSlug(trimText(body.targetModel, 60));

  if (platformSlug === 'comfyui' || platformSlug === 'elevenlabs') {
    return NextResponse.json({ error: UNSUPPORTED_PLATFORM_MESSAGE }, { status: 400 });
  }

  const explicitProviderRaw = trimText(body.byokProvider ?? body.byok_provider ?? '', 40);
  if (explicitProviderRaw) {
    const normalizedExplicit = normalizeGeminiByokProviderAlias(explicitProviderRaw);
    if (!isRenderCapableByokProvider(normalizedExplicit)) {
      return NextResponse.json({ error: UNSUPPORTED_PLATFORM_MESSAGE }, { status: 400 });
    }
  }

  const rawConfig = body.providerConfig ?? body.provider_config;
  if (hasInvalidEndpointId(rawConfig)) {
    return NextResponse.json(
      {
        error:
          'Invalid endpointId format. Use 3–96 alphanumeric, dot, underscore, or hyphen characters without slashes.',
      },
      { status: 400 }
    );
  }
  const requestProviderConfig = sanitizeByokProviderConfig(rawConfig);

  const rawResolution = trimText(body.resolution, 16).toLowerCase();
  const parsedSeedance = parseSeedanceOptions(
    body.seedanceOptions ?? body.seedance_options,
    rawResolution
  );
  if (parsedSeedance.invalidEndpoint) {
    return NextResponse.json(
      {
        error:
          'Invalid Seedance endpointId format. Use 3–96 alphanumeric, dot, underscore, or hyphen characters without slashes.',
      },
      { status: 400 }
    );
  }

  const compiledPrompt = trimText(body.compiledPrompt ?? body.compiled_prompt, 4000);
  if (!compiledPrompt) {
    return NextResponse.json(
      { error: 'compiledPrompt is required to dispatch a cloud render.' },
      { status: 400 }
    );
  }

  const negativePrompt = trimText(body.negativePrompt ?? body.negative_prompt, 1500);
  const aspectRatio: AspectRatio = resolveAspectRatio(
    body.aspectRatio ?? body.aspect_ratio,
    auth.series.primary_aspect_ratio
  );
  const durationSeconds = clampNumber(
    body.durationSeconds ?? body.duration_seconds,
    2,
    15,
    5,
    1
  );
  const firstFrameUrl = sanitizeHttpUrl(body.firstFrameUrl ?? body.first_frame_url);
  const lastFrameUrl = sanitizeHttpUrl(body.lastFrameUrl ?? body.last_frame_url);
  const geminiResolution = normalizeGeminiResolution(rawResolution);
  const dialectPayload = sanitizeDialectPayload(body.dialectPayload ?? body.dialect_payload);

  const shotCardIdRaw = trimText(body.shotCardId ?? body.shot_card_id, 64) || null;
  let episodePlanIdRaw = trimText(body.episodePlanId ?? body.episode_plan_id, 64) || null;

  // Auto-resolve BYOK provider & credentials (direct vendor key first, fal.ai Hub fallback)
  const credentials = await resolveRenderCredentials({
    request,
    supabase: auth.supabase,
    userId: auth.user.id,
    platformSlug,
    explicitProviderRaw,
  });

  if (!credentials.byokProvider || !credentials.apiKey) {
    return NextResponse.json({ error: MISSING_KEY_MESSAGE }, { status: 400 });
  }
  const byokProvider: RenderCapableByokProvider = credentials.byokProvider;
  const apiKey = credentials.apiKey;

  if (byokProvider === 'gemini_veo' && !isValidGeminiApiKeyFormat(apiKey)) {
    return NextResponse.json(
      {
        error:
          'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza".',
      },
      { status: 400 }
    );
  }

  const effectiveProviderConfig: ByokProviderConfig = {
    ...credentials.storedProviderConfig,
    ...requestProviderConfig,
  };

  // Verify optional episodePlanId and shotCardId ownership
  let dbEpisodePlanId: string | null = null;
  if (episodePlanIdRaw && UUID_RE.test(episodePlanIdRaw)) {
    const belongs = await verifyEpisodePlanBelongsToSeries(
      auth.db,
      episodePlanIdRaw,
      seriesId
    );
    if (!belongs) {
      return NextResponse.json(
        { error: 'Episode plan does not belong to this series.' },
        { status: 403 }
      );
    }
    const { data: planProbe, error: planErr } = await auth.db
      .from('forge_episode_plans')
      .select('id')
      .eq('id', episodePlanIdRaw)
      .maybeSingle();
    if (!planErr && planProbe) {
      dbEpisodePlanId = episodePlanIdRaw;
    }
  }

  let dbShotCardId: string | null = null;
  if (shotCardIdRaw && UUID_RE.test(shotCardIdRaw)) {
    const { data: shotRow, error: shotErr } = await auth.db
      .from('forge_shot_cards')
      .select('id, series_id, episode_plan_id')
      .eq('id', shotCardIdRaw)
      .maybeSingle();

    if (shotErr && !isMissingSchemaError(shotErr)) {
      return NextResponse.json(
        { error: getReadableSupabaseError(shotErr, 'Unable to verify shot card.') },
        { status: 400 }
      );
    }

    if (shotRow) {
      const typedShot = shotRow as {
        id: string;
        series_id: string;
        episode_plan_id: string | null;
      };
      if (typedShot.series_id !== seriesId) {
        return NextResponse.json(
          { error: 'Shot card belongs to a different series.' },
          { status: 403 }
        );
      }
      dbShotCardId = typedShot.id;
      if (!dbEpisodePlanId && typedShot.episode_plan_id) {
        dbEpisodePlanId = typedShot.episode_plan_id;
        episodePlanIdRaw = typedShot.episode_plan_id;
      }
    }
  }

  // 15-second idempotent duplicate dispatch guard (in-memory + DB)
  const nowMs = Date.now();
  pruneRecentDispatches(nowMs);
  const idempotencyKey = buildDispatchIdempotencyKey({
    userId: auth.user.id,
    seriesId,
    shotCardIdRaw,
    platformSlug,
    compiledPrompt,
  });

  const cachedDispatch = recentDispatches.get(idempotencyKey);
  if (cachedDispatch && nowMs - cachedDispatch.createdAt < IDEMPOTENCY_WINDOW_MS) {
    return NextResponse.json({
      ok: true,
      idempotentReplay: true,
      persistedToServer: cachedDispatch.persistedToServer,
      take: cachedDispatch.take,
    });
  }

  const dupWindowIso = new Date(nowMs - IDEMPOTENCY_WINDOW_MS).toISOString();
  let dupQuery = auth.db
    .from('forge_shot_takes')
    .select('*')
    .eq('series_id', seriesId)
    .eq('platform_slug', platformSlug)
    .eq('compiled_prompt', compiledPrompt)
    .in('status', ['queued', 'rendering'])
    .gte('created_at', dupWindowIso);
  dupQuery = dbShotCardId
    ? dupQuery.eq('shot_card_id', dbShotCardId)
    : dupQuery.is('shot_card_id', null);

  const { data: existingDupRows, error: dupErr } = await dupQuery
    .order('created_at', { ascending: false })
    .limit(1);

  if (!dupErr && Array.isArray(existingDupRows) && existingDupRows.length > 0) {
    const existingTake = normalizeTakeRow(existingDupRows[0]);
    if (existingTake) {
      recentDispatches.set(idempotencyKey, {
        createdAt: nowMs,
        persistedToServer: true,
        take: existingTake,
      });
      return NextResponse.json({
        ok: true,
        idempotentReplay: true,
        persistedToServer: true,
        take: existingTake,
      });
    }
  } else if (dupErr && !isMissingSchemaError(dupErr)) {
    console.warn('[api/forge/render] idempotency lookup warning:', dupErr.message);
  }

  const dispatchResult = await dispatchBifrostRender({
    byokProvider,
    platformSlug,
    apiKey,
    compiledPrompt,
    negativePrompt,
    aspectRatio,
    durationSeconds,
    geminiResolution,
    seedanceOptions: parsedSeedance.options,
    providerConfig: effectiveProviderConfig,
    firstFrameUrl,
    lastFrameUrl,
    dialectPayload,
  });

  if (!dispatchResult.ok) {
    return NextResponse.json(
      {
        error: dispatchResult.error,
        normalizedError: dispatchResult.normalizedError,
      },
      { status: dispatchResult.httpStatus }
    );
  }

  const now = new Date().toISOString();
  const { error: verifyErr } = await auth.supabase
    .from('maker_provider_connections')
    .update({ last_verified_at: now, updated_at: now })
    .eq('user_id', auth.user.id)
    .in('provider', [...getProviderLookupAliases(byokProvider)]);
  if (verifyErr && !isMissingSchemaError(verifyErr)) {
    console.warn('[api/forge/render] connection verify timestamp update warning:', verifyErr.message);
  }

  const buildSyntheticTake = (takeNumber: number): ForgeShotTake => ({
    id: `local-take-${crypto.randomUUID()}`,
    shot_card_id: shotCardIdRaw,
    series_id: seriesId,
    episode_plan_id: episodePlanIdRaw,
    take_number: takeNumber,
    platform_slug: platformSlug,
    execution_mode: 'byok_api',
    compiled_prompt: compiledPrompt,
    dialect_payload: dispatchResult.effectiveDialectPayload,
    provider_job_id: dispatchResult.providerJobId,
    provider_status_url: dispatchResult.providerStatusUrl,
    status: 'queued',
    preview_video_url: null,
    preview_expires_at: null,
    embed_provider: null,
    embed_external_id: null,
    duration_seconds: dispatchResult.effectiveDurationSeconds,
    estimated_cost_usd: dispatchResult.estimatedCostUsd,
    is_winning_take: false,
    selection_rationale: '',
    error_message: null,
    created_at: now,
    updated_at: now,
  });

  // Determine next take_number and insert queued take row
  let maxQuery = auth.db
    .from('forge_shot_takes')
    .select('take_number')
    .eq('series_id', seriesId);
  maxQuery = dbShotCardId
    ? maxQuery.eq('shot_card_id', dbShotCardId)
    : maxQuery.is('shot_card_id', null);

  const { data: latestTakes, error: latestErr } = await maxQuery
    .order('take_number', { ascending: false })
    .limit(1);

  if (latestErr) {
    if (isMissingSchemaError(latestErr)) {
      const syntheticTake = buildSyntheticTake(1);
      recentDispatches.set(idempotencyKey, {
        createdAt: Date.now(),
        persistedToServer: false,
        take: syntheticTake,
      });
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        take: syntheticTake,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(latestErr, 'Unable to compute take number.') },
      { status: 400 }
    );
  }

  const currentMax =
    Array.isArray(latestTakes) && latestTakes.length > 0
      ? Number((latestTakes[0] as { take_number: number }).take_number) || 0
      : 0;
  const nextTakeNumber = Math.min(50, Math.max(1, currentMax + 1));

  const { data: insertedTake, error: insertErr } = await auth.db
    .from('forge_shot_takes')
    .insert({
      shot_card_id: dbShotCardId,
      series_id: seriesId,
      episode_plan_id: dbEpisodePlanId,
      take_number: nextTakeNumber,
      platform_slug: platformSlug,
      execution_mode: 'byok_api',
      compiled_prompt: compiledPrompt,
      dialect_payload: dispatchResult.effectiveDialectPayload,
      provider_job_id: dispatchResult.providerJobId,
      provider_status_url: dispatchResult.providerStatusUrl,
      status: 'queued',
      duration_seconds: dispatchResult.effectiveDurationSeconds,
      estimated_cost_usd: dispatchResult.estimatedCostUsd,
      is_winning_take: false,
      selection_rationale: '',
      updated_at: now,
    })
    .select('*')
    .single();

  if (insertErr) {
    if (isMissingSchemaError(insertErr)) {
      const syntheticTake = buildSyntheticTake(nextTakeNumber);
      recentDispatches.set(idempotencyKey, {
        createdAt: Date.now(),
        persistedToServer: false,
        take: syntheticTake,
      });
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        take: syntheticTake,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(insertErr, 'Render started, but take logging failed.') },
      { status: 400 }
    );
  }

  const normalizedTake = normalizeTakeRow(insertedTake) ?? buildSyntheticTake(nextTakeNumber);
  recentDispatches.set(idempotencyKey, {
    createdAt: Date.now(),
    persistedToServer: true,
    take: normalizedTake,
  });

  return NextResponse.json(
    {
      ok: true,
      persistedToServer: true,
      migration0006Required: false,
      take: normalizedTake,
    },
    { status: 201 }
  );
}
