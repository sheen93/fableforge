import { NextRequest, NextResponse } from 'next/server';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
  validateAllowedUpstreamUrl,
} from '@/lib/forge/byok-crypto';
import {
  buildGeminiInteractionUri,
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  isValidPosterDataUrl,
  normalizeGeminiByokProviderAlias,
  parseGeminiOmniInteractionResponse,
  tryValidateGeminiInteractionUri,
  tryValidateGeminiMediaDownloadUri,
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
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import type {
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

const EXPECTED_PROVIDER_HOSTS: Record<RenderByokProvider, Set<string>> = {
  gemini_veo: new Set(['generativelanguage.googleapis.com']),
  fal_ai: new Set(['queue.fal.run', 'fal.run']),
  higgsfield: new Set(['platform.higgsfield.ai', 'api.higgsfield.ai']),
  runway: new Set(['api.dev.runwayml.com']),
};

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

function sanitizeSafeToken(raw: string): string | null {
  const clean = raw.trim().replace(/^\/+/, '');
  if (
    !clean ||
    clean.length > 240 ||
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

function validateProviderUpstreamUrl(
  rawUrl: string | null | undefined,
  provider: RenderByokProvider
): URL | null {
  if (!rawUrl) return null;
  const parsed = validateAllowedUpstreamUrl(rawUrl);
  if (!parsed) return null;
  if (!EXPECTED_PROVIDER_HOSTS[provider].has(parsed.hostname.toLowerCase())) {
    return null;
  }
  return parsed;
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

function extractUpstreamErrorMessage(rawText: string, apiKey: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return 'Upstream render status check returned an error.';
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
    console.warn('[api/forge/render/status] non-JSON upstream error payload:', parseErr);
  }
  return redactSecrets(trimmed, [apiKey]).slice(0, 360);
}

function extractFirstSafeUrl(candidates: Array<unknown>): string | null {
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const clean = candidate.trim();
      if (clean && isSafeExternalHttpUrl(clean)) {
        return clean.slice(0, 2000);
      }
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

  const rawPlatform = trimText(
    body.platformSlug ?? body.platform_slug ?? dbTake?.platform_slug ?? '',
    40
  ).toLowerCase();
  const platformSlug: OdinPlatformSlug = isOdinPlatformSlug(rawPlatform)
    ? rawPlatform
    : normalizeTargetModelToPlatformSlug(rawPlatform);

  const spec = ODIN_PLATFORM_SPECS[platformSlug];
  const rawProvider = normalizeRenderByokProvider(
    trimText(body.byokProvider ?? body.byok_provider ?? spec.byokProviderSlug ?? '', 40)
  );

  if (!isRenderByokProvider(rawProvider)) {
    return NextResponse.json(
      { error: 'Unsupported BYOK render provider.' },
      { status: 400 }
    );
  }
  const byokProvider: RenderByokProvider = rawProvider;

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

  const providerJobId =
    dbTake?.provider_job_id ??
    optionalText(
      body.providerJobId ?? body.provider_job_id ?? body.interactionId ?? body.interaction_id,
      240
    );
  const rawStatusUrl = dbTake?.provider_status_url ?? null;

  let pollUrl = validateProviderUpstreamUrl(rawStatusUrl, byokProvider);

  if (!pollUrl && providerJobId) {
    if (byokProvider === 'gemini_veo') {
      const safeToken = sanitizeSafeToken(providerJobId);
      const safeId = safeToken ? safeToken.replace(/^interactions\//, '') : '';
      if (safeId) {
        pollUrl = validateProviderUpstreamUrl(
          `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(safeId)}`,
          byokProvider
        );
      }
    } else if (byokProvider === 'fal_ai') {
      const falPath =
        platformSlug === 'luma'
          ? 'fal-ai/luma-dream-machine/ray-2'
          : 'fal-ai/kling-video/v2/master/text-to-video';
      pollUrl = validateProviderUpstreamUrl(
        `https://queue.fal.run/${falPath}/requests/${encodeURIComponent(providerJobId)}/status`,
        byokProvider
      );
    } else if (byokProvider === 'higgsfield') {
      pollUrl = validateProviderUpstreamUrl(
        `https://platform.higgsfield.ai/v1/requests/${encodeURIComponent(providerJobId)}`,
        byokProvider
      );
    } else {
      pollUrl = validateProviderUpstreamUrl(
        `https://api.dev.runwayml.com/v1/tasks/${encodeURIComponent(providerJobId)}`,
        byokProvider
      );
    }
  }

  if (!pollUrl) {
    return NextResponse.json(
      { error: 'Unable to resolve a valid allowlisted upstream status URL for this render job.' },
      { status: 400 }
    );
  }

  const pollHeaders: Record<string, string> = {};
  if (byokProvider === 'gemini_veo') {
    pollHeaders['x-goog-api-key'] = apiKey;
  } else if (byokProvider === 'fal_ai') {
    pollHeaders.Authorization = `Key ${apiKey}`;
  } else if (byokProvider === 'higgsfield') {
    pollHeaders.Authorization = `Bearer ${apiKey}`;
  } else {
    pollHeaders.Authorization = `Bearer ${apiKey}`;
    pollHeaders['X-Runway-Version'] = '2024-11-06';
  }

  let upstreamRes: Response;
  try {
    upstreamRes = await fetch(pollUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(byokProvider === 'gemini_veo' ? 30_000 : 12_000),
      headers: pollHeaders,
    });
  } catch (err) {
    const safeMsg = redactSecrets(
      err instanceof Error ? err.message : 'Unable to reach render provider status endpoint.',
      [apiKey]
    );
    return NextResponse.json({ error: `Status poll failed: ${safeMsg}` }, { status: 502 });
  }

  if (!upstreamRes.ok) {
    const errText = await upstreamRes.text();
    const safeErr = extractUpstreamErrorMessage(errText, apiKey);
    const statusCode =
      upstreamRes.status === 401 ||
      upstreamRes.status === 403 ||
      upstreamRes.status === 404 ||
      upstreamRes.status === 429 ||
      upstreamRes.status === 400
        ? upstreamRes.status
        : 502;
    return NextResponse.json({ error: safeErr }, { status: statusCode });
  }

  let statusJson: unknown;
  try {
    statusJson = (await upstreamRes.json()) as unknown;
  } catch (err) {
    console.warn(
      '[api/forge/render/status] invalid status JSON:',
      redactSecrets(err instanceof Error ? err.message : 'invalid JSON', [apiKey])
    );
    return NextResponse.json(
      { error: 'Render provider returned unreadable status JSON.' },
      { status: 502 }
    );
  }

  if (!isRecord(statusJson)) {
    return NextResponse.json(
      { error: 'Unexpected status payload from render provider.' },
      { status: 502 }
    );
  }

  let nextStatus: OdinTakeStatus = 'rendering';
  let previewVideoUrl: string | null = null;
  let previewExpiresAt: string | null = null;
  let errorMessage: string | null = null;
  let requiresMediaProxy = false;
  let inlineVideoBase64: string | null = null;
  let inlineVideoMimeType: string | null = null;

  const make48hExpiry = () => new Date(Date.now() + 48 * 3600 * 1000).toISOString();

  if (byokProvider === 'gemini_veo') {
    const parsed = parseGeminiOmniInteractionResponse(statusJson);
    if (parsed.status === 'running') {
      nextStatus = 'rendering';
    } else if (parsed.status === 'failed') {
      nextStatus = 'failed';
      errorMessage = redactSecrets(
        parsed.errorMessage ?? 'Gemini Omni render failed.',
        [apiKey]
      ).slice(0, 400);
    } else {
      let fileReady = true;
      if (parsed.fileResourceName) {
        const safeFileResource = sanitizeSafeToken(parsed.fileResourceName);
        if (safeFileResource && /^files\/[A-Za-z0-9._-]+$/.test(safeFileResource)) {
          const fileCheckUrl = validateProviderUpstreamUrl(
            `https://generativelanguage.googleapis.com/v1beta/${safeFileResource}`,
            'gemini_veo'
          );
          if (!fileCheckUrl) {
            nextStatus = 'failed';
            errorMessage = 'Gemini media file status URL failed security allowlist check.';
            fileReady = false;
          } else {
            try {
              const fileRes = await fetch(fileCheckUrl.toString(), {
                method: 'GET',
                redirect: 'error',
                signal: AbortSignal.timeout(10_000),
                headers: {
                  'x-goog-api-key': apiKey,
                },
              });
              if (fileRes.ok) {
                const fileJson = (await fileRes.json()) as unknown;
                if (isRecord(fileJson) && typeof fileJson.state === 'string') {
                  const fileState = fileJson.state.trim().toUpperCase();
                  if (fileState === 'FAILED') {
                    nextStatus = 'failed';
                    errorMessage = 'Gemini Omni generated file entered FAILED state.';
                    fileReady = false;
                  } else if (fileState && fileState !== 'ACTIVE') {
                    nextStatus = 'rendering';
                    fileReady = false;
                  }
                }
              } else if (
                fileRes.status === 401 ||
                fileRes.status === 403 ||
                fileRes.status === 404
              ) {
                const errText = await fileRes.text();
                nextStatus = 'failed';
                errorMessage = extractUpstreamErrorMessage(errText, apiKey);
                fileReady = false;
              } else {
                const errText = await fileRes.text();
                nextStatus = 'rendering';
                fileReady = false;
                console.warn(
                  '[api/forge/render/status] Gemini file state probe non-OK:',
                  fileRes.status,
                  redactSecrets(errText, [apiKey]).slice(0, 180)
                );
              }
            } catch (err) {
              nextStatus = 'rendering';
              fileReady = false;
              console.warn(
                '[api/forge/render/status] Gemini file state probe failed:',
                redactSecrets(err instanceof Error ? err.message : 'file probe error', [apiKey])
              );
            }
          }
        }
      }

      if (fileReady) {
        if (parsed.mediaUri) {
          const validatedUri = tryValidateGeminiMediaDownloadUri(parsed.mediaUri);
          if (validatedUri) {
            nextStatus = 'succeeded';
            previewVideoUrl = validatedUri;
            previewExpiresAt = make48hExpiry();
            requiresMediaProxy = true;
          } else {
            nextStatus = 'failed';
            errorMessage =
              'Gemini Omni completed, but the returned media URI failed allowlist verification.';
          }
        } else if (parsed.inlineVideoBase64) {
          const rawMime = (parsed.inlineVideoMimeType ?? '').split(';')[0].trim().toLowerCase();
          const canonicalInteractionUri =
            buildGeminiInteractionUri(parsed.interactionId ?? providerJobId) ??
            tryValidateGeminiInteractionUri(pollUrl.toString()) ??
            pollUrl.toString();
          nextStatus = 'succeeded';
          previewVideoUrl = canonicalInteractionUri;
          previewExpiresAt = make48hExpiry();
          requiresMediaProxy = true;
          inlineVideoBase64 = null;
          inlineVideoMimeType = /^video\/[a-z0-9.+-]+$/i.test(rawMime) ? rawMime : 'video/mp4';
        } else {
          nextStatus = 'failed';
          errorMessage =
            'Gemini Omni completed without returning a playable media URI or video output.';
        }
      }
    }
  } else if (byokProvider === 'fal_ai') {
    const rawFalStatus =
      typeof statusJson.status === 'string' ? statusJson.status.toUpperCase() : '';

    if (rawFalStatus === 'IN_QUEUE' || rawFalStatus === 'QUEUED') {
      nextStatus = 'queued';
    } else if (rawFalStatus === 'IN_PROGRESS' || rawFalStatus === 'PROCESSING') {
      nextStatus = 'rendering';
    } else if (rawFalStatus === 'FAILED' || rawFalStatus === 'ERROR') {
      nextStatus = 'failed';
      const errRaw =
        typeof statusJson.error === 'string'
          ? statusJson.error
          : typeof statusJson.detail === 'string'
            ? statusJson.detail
            : 'fal.ai render failed.';
      errorMessage = redactSecrets(errRaw, [apiKey]).slice(0, 400);
    } else if (rawFalStatus === 'COMPLETED') {
      const responseUrlCandidate =
        typeof statusJson.response_url === 'string'
          ? statusJson.response_url
          : pollUrl.toString().replace(/\/status\/?$/, '');
      const validatedResultUrl = validateProviderUpstreamUrl(responseUrlCandidate, 'fal_ai');

      if (!validatedResultUrl) {
        nextStatus = 'failed';
        errorMessage = 'fal.ai completed, but result URL failed allowlist verification.';
      } else {
        try {
          const resultRes = await fetch(validatedResultUrl.toString(), {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(12_000),
            headers: {
              Authorization: `Key ${apiKey}`,
            },
          });

          if (!resultRes.ok) {
            nextStatus = 'failed';
            errorMessage = extractUpstreamErrorMessage(await resultRes.text(), apiKey);
          } else {
            const resultPayload = (await resultRes.json()) as unknown;
            const rec = isRecord(resultPayload) ? resultPayload : null;
            const videoObj = rec && isRecord(rec.video) ? rec.video : null;
            const dataObj = rec && isRecord(rec.data) ? rec.data : null;
            const dataVideoObj =
              dataObj && isRecord(dataObj.video) ? dataObj.video : null;
            const outputObj = rec && isRecord(rec.output) ? rec.output : null;

            const foundUrl = extractFirstSafeUrl([
              videoObj?.url,
              dataVideoObj?.url,
              outputObj?.url,
              rec?.video_url,
            ]);

            if (foundUrl) {
              nextStatus = 'succeeded';
              previewVideoUrl = foundUrl;
              previewExpiresAt = make48hExpiry();
            } else {
              nextStatus = 'failed';
              errorMessage = 'fal.ai completed without returning a playable preview URL.';
            }
          }
        } catch (err) {
          nextStatus = 'failed';
          errorMessage = redactSecrets(
            err instanceof Error ? err.message : 'Unable to fetch completed fal.ai output.',
            [apiKey]
          ).slice(0, 400);
        }
      }
    } else {
      nextStatus = 'rendering';
    }
  } else if (byokProvider === 'higgsfield') {
    const rawHfStatus =
      typeof statusJson.status === 'string' ? statusJson.status.toLowerCase() : '';
    if (rawHfStatus === 'queued' || rawHfStatus === 'pending') {
      nextStatus = 'queued';
    } else if (
      rawHfStatus === 'failed' ||
      rawHfStatus === 'error' ||
      rawHfStatus === 'cancelled'
    ) {
      nextStatus = 'failed';
      const errRaw =
        typeof statusJson.error === 'string'
          ? statusJson.error
          : typeof statusJson.message === 'string'
            ? statusJson.message
            : 'Higgsfield render failed.';
      errorMessage = redactSecrets(errRaw, [apiKey]).slice(0, 400);
    } else if (
      rawHfStatus === 'completed' ||
      rawHfStatus === 'succeeded' ||
      rawHfStatus === 'done'
    ) {
      const videoObj = isRecord(statusJson.video) ? statusJson.video : null;
      const outputObj = isRecord(statusJson.output) ? statusJson.output : null;
      const resultObj = isRecord(statusJson.result) ? statusJson.result : null;
      const firstResult =
        Array.isArray(statusJson.results) && isRecord(statusJson.results[0])
          ? statusJson.results[0]
          : null;

      const foundUrl = extractFirstSafeUrl([
        videoObj?.url,
        outputObj?.video_url,
        outputObj?.url,
        resultObj?.url,
        firstResult?.url,
        statusJson.url,
      ]);
      if (foundUrl) {
        nextStatus = 'succeeded';
        previewVideoUrl = foundUrl;
        previewExpiresAt = make48hExpiry();
      } else {
        nextStatus = 'failed';
        errorMessage = 'Higgsfield completed without returning a playable preview URL.';
      }
    } else {
      nextStatus = 'rendering';
    }
  } else {
    // runway
    const rawRunwayStatus =
      typeof statusJson.status === 'string' ? statusJson.status.toUpperCase() : '';
    if (rawRunwayStatus === 'PENDING' || rawRunwayStatus === 'THROTTLED') {
      nextStatus = 'queued';
    } else if (rawRunwayStatus === 'FAILED' || rawRunwayStatus === 'CANCELLED') {
      nextStatus = 'failed';
      const errRaw =
        typeof statusJson.failure === 'string'
          ? statusJson.failure
          : typeof statusJson.failureCode === 'string'
            ? statusJson.failureCode
            : 'Runway render task failed.';
      errorMessage = redactSecrets(errRaw, [apiKey]).slice(0, 400);
    } else if (rawRunwayStatus === 'SUCCEEDED') {
      const outputArr = Array.isArray(statusJson.output) ? statusJson.output : [];
      const foundUrl = extractFirstSafeUrl([
        outputArr[0],
        statusJson.output_url,
      ]);
      if (foundUrl) {
        nextStatus = 'succeeded';
        previewVideoUrl = foundUrl;
        previewExpiresAt = make48hExpiry();
      } else {
        nextStatus = 'failed';
        errorMessage = 'Runway completed without returning a playable preview URL.';
      }
    } else {
      nextStatus = 'rendering';
    }
  }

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
    requiresMediaProxy,
    inlineVideoBase64,
    inlineVideoMimeType,
    interactionId: providerJobId,
    take: normalizedUpdatedTake,
  });
}
