import { NextRequest, NextResponse } from 'next/server';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
  validateAllowedUpstreamUrl,
} from '@/lib/forge/byok-crypto';
import {
  buildGeminiOmniInteractionPayload,
  estimateGeminiOmniCostUsd,
  GEMINI_INTERACTIONS_ENDPOINT,
  GEMINI_OMNI_MODEL,
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  isValidPosterDataUrl,
  normalizeGeminiByokProviderAlias,
  normalizeGeminiResolution,
  type BuiltGeminiOmniRequest,
  type GeminiOmniInteractionPayload,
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
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ByokProviderSlug,
  ForgeShotTake,
  OdinPlatformSlug,
  OdinTakeStatus,
} from '@/lib/types/phase6-odin-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

type RenderByokProvider = 'gemini_veo' | 'fal_ai' | 'higgsfield' | 'runway';

const RENDER_BYOK_PROVIDERS = new Set<RenderByokProvider>([
  'gemini_veo',
  'fal_ai',
  'higgsfield',
  'runway',
]);

const APPRENTICE_BYOK_BLOCK_MESSAGE =
  'Direct BYOK cloud rendering unlocks at Maker Level 2 (Artisan). Tier 1 Copy & Launchpad works immediately.';
const MISSING_KEY_MESSAGE =
  'Connect your personal API key in BYOK Vault or use 1-Click Studio Launchpad.';

function isRenderByokProvider(val: unknown): val is RenderByokProvider {
  return typeof val === 'string' && RENDER_BYOK_PROVIDERS.has(val as RenderByokProvider);
}

function normalizeRenderByokProvider(raw: string): string {
  return normalizeGeminiByokProviderAlias(raw);
}

function isOdinPlatformSlug(val: unknown): val is OdinPlatformSlug {
  return (
    typeof val === 'string' &&
    Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, val)
  );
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

function sanitizeSafeToken(raw: string): string | null {
  const clean = raw.trim().replace(/^\/+/, '');
  if (
    !clean ||
    clean.length > 220 ||
    clean.includes('..') ||
    clean.includes('?') ||
    clean.includes('#') ||
    clean.includes('@') ||
    /\s/.test(clean)
  ) {
    return null;
  }
  return clean;
}

async function resolveRenderByokKey(params: {
  request: NextRequest;
  supabase: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['supabase'];
  userId: string;
  provider: RenderByokProvider;
}): Promise<string | null> {
  const headerKey = params.request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const rawHeaderProvider = params.request.headers.get('x-ff-byok-provider')?.trim() ?? '';
  const headerProvider = rawHeaderProvider
    ? normalizeRenderByokProvider(rawHeaderProvider)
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
        console.warn('[api/forge/render] cloud key lookup warning:', error.message);
      }
    } else if (isRecord(row) && typeof row.encrypted_key_ciphertext === 'string') {
      try {
        return decryptByokKey(row.encrypted_key_ciphertext);
      } catch (err) {
        console.warn(
          '[api/forge/render] unable to decrypt stored BYOK key:',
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

function extractUpstreamErrorMessage(rawText: string, apiKey: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return 'Upstream render provider returned an error.';
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (isRecord(parsed)) {
      const candidate =
        (isRecord(parsed.error) && typeof parsed.error.message === 'string'
          ? parsed.error.message
          : null) ??
        (typeof parsed.message === 'string' ? parsed.message : null) ??
        (typeof parsed.detail === 'string' ? parsed.detail : null) ??
        (typeof parsed.error === 'string' ? parsed.error : null);
      if (candidate) {
        return redactSecrets(candidate, [apiKey]).slice(0, 360);
      }
    }
  } catch (parseErr) {
    console.warn('[api/forge/render] non-JSON upstream error payload:', parseErr);
  }
  return redactSecrets(trimmed, [apiKey]).slice(0, 360);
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

  const spec = ODIN_PLATFORM_SPECS[platformSlug];
  const rawProvider = normalizeRenderByokProvider(
    trimText(body.byokProvider ?? body.byok_provider ?? spec.byokProviderSlug ?? '', 40)
  ) as ByokProviderSlug;

  if (!isRenderByokProvider(rawProvider)) {
    return NextResponse.json(
      {
        error:
          'Direct BYOK cloud rendering supports Google Veo (gemini_veo), Kling/Luma (fal_ai), Higgsfield (higgsfield), and Runway (runway). Use Copy & Launchpad for ComfyUI or ElevenLabs.',
      },
      { status: 400 }
    );
  }
  const byokProvider: RenderByokProvider = rawProvider;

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
  const rawResolution = trimText(body.resolution, 16).toLowerCase();
  const resolution = normalizeGeminiResolution(rawResolution);
  const dialectPayload = sanitizeDialectPayload(body.dialectPayload ?? body.dialect_payload);

  const shotCardIdRaw = trimText(body.shotCardId ?? body.shot_card_id, 64) || null;
  let episodePlanIdRaw = trimText(body.episodePlanId ?? body.episode_plan_id, 64) || null;

  // Verify BYOK API key exists before contacting any upstream provider
  const apiKey = await resolveRenderByokKey({
    request,
    supabase: auth.supabase,
    userId: auth.user.id,
    provider: byokProvider,
  });

  if (!apiKey) {
    return NextResponse.json({ error: MISSING_KEY_MESSAGE }, { status: 400 });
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

  // Build validated allowlisted upstream submission request
  let targetUrl: URL | null = null;
  const fetchHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  let upstreamPayload: Record<string, unknown> | GeminiOmniInteractionPayload = {};
  let builtGemini: BuiltGeminiOmniRequest | null = null;
  let falModelPath = 'fal-ai/kling-video/v2/master/text-to-video';

  if (byokProvider === 'gemini_veo') {
    targetUrl = validateAllowedUpstreamUrl(GEMINI_INTERACTIONS_ENDPOINT);
    fetchHeaders['x-goog-api-key'] = apiKey;
    builtGemini = buildGeminiOmniInteractionPayload({
      prompt: compiledPrompt,
      negativePrompt,
      resolution,
      aspectRatio,
      durationSeconds,
      firstFrameUrl,
      lastFrameUrl,
    });
    upstreamPayload = builtGemini.payload;
  } else if (byokProvider === 'fal_ai') {
    falModelPath =
      platformSlug === 'luma'
        ? 'fal-ai/luma-dream-machine/ray-2'
        : 'fal-ai/kling-video/v2/master/text-to-video';
    targetUrl = validateAllowedUpstreamUrl(`https://queue.fal.run/${falModelPath}`);
    fetchHeaders.Authorization = `Key ${apiKey}`;

    if (platformSlug === 'luma') {
      upstreamPayload = {
        prompt: compiledPrompt,
        aspect_ratio: aspectRatio === '2.35:1' ? '21:9' : aspectRatio,
        duration: durationSeconds >= 7 ? '9s' : '5s',
        ...(firstFrameUrl ? { image_url: firstFrameUrl } : {}),
        ...(lastFrameUrl ? { end_image_url: lastFrameUrl } : {}),
      };
    } else {
      upstreamPayload = {
        prompt: compiledPrompt,
        aspect_ratio: aspectRatio === '2.35:1' ? '16:9' : aspectRatio,
        duration: durationSeconds >= 8 ? '10' : '5',
        ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
        ...(firstFrameUrl ? { image_url: firstFrameUrl } : {}),
        ...(lastFrameUrl ? { tail_image_url: lastFrameUrl } : {}),
      };
    }
  } else if (byokProvider === 'higgsfield') {
    targetUrl = validateAllowedUpstreamUrl('https://platform.higgsfield.ai/v1/videos/generations');
    fetchHeaders.Authorization = `Bearer ${apiKey}`;
    upstreamPayload = {
      prompt: compiledPrompt,
      aspect_ratio: aspectRatio,
      duration: Math.min(10, Math.max(4, Math.round(durationSeconds))),
      ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
      ...(firstFrameUrl ? { image_url: firstFrameUrl } : {}),
    };
  } else {
    // runway
    const runwayRatioMap: Record<AspectRatio, string> = {
      '16:9': '1280:720',
      '9:16': '720:1280',
      '4:3': '1104:832',
      '1:1': '960:960',
      '2.35:1': '1584:672',
    };
    targetUrl = validateAllowedUpstreamUrl('https://api.dev.runwayml.com/v1/image_to_video');
    fetchHeaders.Authorization = `Bearer ${apiKey}`;
    fetchHeaders['X-Runway-Version'] = '2024-11-06';
    upstreamPayload = {
      model: 'gen4_turbo',
      promptText: compiledPrompt.slice(0, 1000),
      ratio: runwayRatioMap[aspectRatio] ?? '1280:720',
      duration: durationSeconds >= 8 ? 10 : 5,
      ...(firstFrameUrl ? { promptImage: firstFrameUrl } : {}),
    };
  }

  if (!targetUrl) {
    return NextResponse.json(
      { error: 'Upstream provider endpoint failed security allowlist check.' },
      { status: 400 }
    );
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(targetUrl.toString(), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: fetchHeaders,
      body: JSON.stringify(upstreamPayload),
    });
  } catch (err) {
    const safeMsg = redactSecrets(
      err instanceof Error ? err.message : 'Unable to reach render provider.',
      [apiKey]
    );
    return NextResponse.json(
      { error: `Render dispatch failed: ${safeMsg}` },
      { status: 502 }
    );
  }

  if (!upstreamResponse.ok) {
    const rawErr = await upstreamResponse.text();
    const safeErr = extractUpstreamErrorMessage(rawErr, apiKey);
    const responseStatus =
      upstreamResponse.status === 401 ||
      upstreamResponse.status === 402 ||
      upstreamResponse.status === 403 ||
      upstreamResponse.status === 429 ||
      upstreamResponse.status === 400
        ? upstreamResponse.status
        : 502;
    return NextResponse.json(
      { error: safeErr },
      { status: responseStatus }
    );
  }

  let upstreamJson: unknown;
  try {
    upstreamJson = (await upstreamResponse.json()) as unknown;
  } catch (err) {
    console.warn(
      '[api/forge/render] invalid JSON from provider:',
      redactSecrets(err instanceof Error ? err.message : 'invalid JSON', [apiKey])
    );
    return NextResponse.json(
      { error: 'Provider accepted request but returned an unreadable response.' },
      { status: 502 }
    );
  }

  if (!isRecord(upstreamJson)) {
    return NextResponse.json(
      { error: 'Unexpected response format from render provider.' },
      { status: 502 }
    );
  }

  let providerJobId: string | null = null;
  let providerStatusUrl: string | null = null;

  if (byokProvider === 'gemini_veo') {
    const rawId =
      typeof upstreamJson.id === 'string' && upstreamJson.id.trim()
        ? upstreamJson.id
        : typeof upstreamJson.name === 'string' && upstreamJson.name.trim()
          ? upstreamJson.name
          : '';
    const sanitizedToken = rawId ? sanitizeSafeToken(rawId) : null;
    const interactionId = sanitizedToken
      ? sanitizedToken.replace(/^interactions\//, '')
      : '';
    if (interactionId) {
      providerJobId = interactionId;
      providerStatusUrl =
        validateAllowedUpstreamUrl(
          `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(interactionId)}`
        )?.toString() ?? null;
    }
  } else if (byokProvider === 'fal_ai') {
    const reqId =
      typeof upstreamJson.request_id === 'string' ? upstreamJson.request_id.trim() : '';
    if (reqId) {
      providerJobId = reqId;
    }
    const rawStatusUrl =
      typeof upstreamJson.status_url === 'string' ? upstreamJson.status_url : '';
    const validatedStatus = validateAllowedUpstreamUrl(rawStatusUrl);
    if (validatedStatus && validatedStatus.hostname.toLowerCase() === 'queue.fal.run') {
      providerStatusUrl = validatedStatus.toString();
    } else if (reqId) {
      providerStatusUrl =
        validateAllowedUpstreamUrl(
          `https://queue.fal.run/${falModelPath}/requests/${encodeURIComponent(reqId)}/status`
        )?.toString() ?? null;
    }
  } else if (byokProvider === 'higgsfield') {
    const jobIdRaw =
      (typeof upstreamJson.id === 'string' ? upstreamJson.id : null) ??
      (typeof upstreamJson.request_id === 'string' ? upstreamJson.request_id : null) ??
      (typeof upstreamJson.job_id === 'string' ? upstreamJson.job_id : null);
    if (jobIdRaw && jobIdRaw.trim()) {
      providerJobId = jobIdRaw.trim();
      const candidateStatus =
        typeof upstreamJson.status_url === 'string'
          ? validateAllowedUpstreamUrl(upstreamJson.status_url)
          : null;
      providerStatusUrl =
        candidateStatus?.toString() ??
        validateAllowedUpstreamUrl(
          `https://platform.higgsfield.ai/v1/requests/${encodeURIComponent(providerJobId)}`
        )?.toString() ??
        null;
    }
  } else {
    // runway
    const taskId = typeof upstreamJson.id === 'string' ? upstreamJson.id.trim() : '';
    if (taskId) {
      providerJobId = taskId;
      providerStatusUrl =
        validateAllowedUpstreamUrl(
          `https://api.dev.runwayml.com/v1/tasks/${encodeURIComponent(taskId)}`
        )?.toString() ?? null;
    }
  }

  if (!providerJobId) {
    return NextResponse.json(
      { error: 'Provider did not return a trackable render job ID.' },
      { status: 502 }
    );
  }

  // Record best-effort verification timestamp when key came from encrypted cloud vault
  const now = new Date().toISOString();
  const { error: verifyErr } = await auth.supabase
    .from('maker_provider_connections')
    .update({ last_verified_at: now, updated_at: now })
    .eq('user_id', auth.user.id)
    .in('provider', [...getProviderLookupAliases(byokProvider)]);
  if (verifyErr && !isMissingSchemaError(verifyErr)) {
    console.warn('[api/forge/render] connection verify timestamp update warning:', verifyErr.message);
  }

  const effectiveDurationSeconds = builtGemini
    ? builtGemini.normalizedDurationSeconds
    : durationSeconds;
  const effectiveDialectPayload: Record<string, string> = builtGemini
    ? {
        ...dialectPayload,
        model: GEMINI_OMNI_MODEL,
        resolution: builtGemini.normalizedResolution,
        aspectRatio: builtGemini.normalizedAspectRatio,
        durationSeconds: String(builtGemini.normalizedDurationSeconds),
        requiresMediaProxy: 'true',
        byokProvider: 'gemini_veo',
      }
    : dialectPayload;
  const estimatedCostUsd = builtGemini
    ? estimateGeminiOmniCostUsd(
        builtGemini.normalizedResolution,
        builtGemini.normalizedDurationSeconds
      )
    : Number((spec.typicalUsdPerSecond * durationSeconds).toFixed(3));
  const buildSyntheticTake = (takeNumber: number): ForgeShotTake => ({
    id: `local-take-${crypto.randomUUID()}`,
    shot_card_id: shotCardIdRaw,
    series_id: seriesId,
    episode_plan_id: episodePlanIdRaw,
    take_number: takeNumber,
    platform_slug: platformSlug,
    execution_mode: 'byok_api',
    compiled_prompt: compiledPrompt,
    dialect_payload: effectiveDialectPayload,
    provider_job_id: providerJobId,
    provider_status_url: providerStatusUrl,
    status: 'queued',
    preview_video_url: null,
    preview_expires_at: null,
    embed_provider: null,
    embed_external_id: null,
    duration_seconds: effectiveDurationSeconds,
    estimated_cost_usd: estimatedCostUsd,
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
      dialect_payload: effectiveDialectPayload,
      provider_job_id: providerJobId,
      provider_status_url: providerStatusUrl,
      status: 'queued',
      duration_seconds: effectiveDurationSeconds,
      estimated_cost_usd: estimatedCostUsd,
      is_winning_take: false,
      selection_rationale: '',
      updated_at: now,
    })
    .select('*')
    .single();

  if (insertErr) {
    if (isMissingSchemaError(insertErr)) {
      const syntheticTake = buildSyntheticTake(nextTakeNumber);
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

  return NextResponse.json(
    {
      ok: true,
      persistedToServer: true,
      migration0006Required: false,
      take: normalizeTakeRow(insertedTake),
    },
    { status: 201 }
  );
}
