/**
 * Server-only Bifrost 2.0 multi-engine render, status-poll, and key-verification adapters.
 * Enforces strict anti-SSRF host allowlisting, header-only auth, redirect: 'error', and secret redaction.
 */
import { redactSecrets, validateAllowedUpstreamUrl } from '@/lib/forge/byok-crypto';
import {
  getUnlockedEnginesForProvider,
  isValidSeedanceEndpointId,
  normalizeBifrostUpstreamError,
} from '@/lib/forge/bifrost-engines';
import {
  buildGeminiInteractionUri,
  buildGeminiOmniInteractionPayload,
  estimateGeminiOmniCostUsd,
  GEMINI_INTERACTIONS_ENDPOINT,
  GEMINI_OMNI_MODEL,
  isValidGeminiApiKeyFormat,
  parseGeminiOmniInteractionResponse,
  tryValidateGeminiInteractionUri,
  tryValidateGeminiMediaDownloadUri,
} from '@/lib/forge/gemini-omni-protocol';
import { isBlockedHostnameOrIp } from '@/lib/forge/ffmpeg-worker-protocol';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  BifrostHealthStatus,
  BifrostKeyVerifyResult,
  BifrostNormalizedError,
  ByokProviderConfig,
  ByokProviderSlug,
  GeminiVideoResolution,
  OdinPlatformSlug,
  OdinTakeEditMode,
  OdinTakeStatus,
  SeedanceRegion,
  SeedanceRenderOptions,
} from '@/lib/types/phase6-odin-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/forge/bifrost-server-adapters.ts is server-only and must never be imported into client components.'
  );
}

export type RenderCapableByokProvider =
  | 'gemini_veo'
  | 'fal_ai'
  | 'seedance'
  | 'kling'
  | 'luma'
  | 'higgsfield'
  | 'runway'
  | 'hailuo';

const RENDER_PROVIDER_SET = new Set<RenderCapableByokProvider>([
  'gemini_veo',
  'fal_ai',
  'seedance',
  'kling',
  'luma',
  'higgsfield',
  'runway',
  'hailuo',
]);

export function isRenderCapableByokProvider(
  raw: string | null | undefined
): raw is RenderCapableByokProvider {
  return typeof raw === 'string' && RENDER_PROVIDER_SET.has(raw as RenderCapableByokProvider);
}

const EXPECTED_PROVIDER_HOSTS: Record<RenderCapableByokProvider, ReadonlySet<string>> = {
  gemini_veo: new Set(['generativelanguage.googleapis.com']),
  fal_ai: new Set(['queue.fal.run', 'fal.run']),
  seedance: new Set(['ark.ap-southeast.bytepluses.com', 'ark.cn-beijing.volces.com']),
  kling: new Set(['api.klingai.com']),
  luma: new Set(['api.lumalabs.ai']),
  higgsfield: new Set(['platform.higgsfield.ai', 'api.higgsfield.ai']),
  runway: new Set(['api.dev.runwayml.com']),
  hailuo: new Set(['queue.fal.run', 'fal.run']),
};

const PROVIDER_DISPLAY_LABEL: Record<ByokProviderSlug, string> = {
  gemini_veo: 'Gemini Omni',
  fal_ai: 'fal.ai Hub',
  seedance: 'Seedance Direct',
  kling: 'Kling Direct',
  luma: 'Luma Direct',
  higgsfield: 'Higgsfield',
  runway: 'Runway',
  hailuo: 'Hailuo',
  replicate: 'Replicate',
  openrouter: 'OpenRouter',
  openai: 'OpenAI',
};

const TRANSIENT_HTTP_STATUSES = new Set<number>([429, 502, 503, 504]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
    clean.includes('\\') ||
    /\s/.test(clean)
  ) {
    return null;
  }
  return clean;
}

export function validateSeedanceEndpointOrThrow(endpointId: string): string {
  const clean = endpointId.trim();
  if (!isValidSeedanceEndpointId(clean)) {
    throw new Error(
      'Invalid Seedance Endpoint ID. Use 3–96 alphanumeric, dot, underscore, or hyphen characters.'
    );
  }
  return clean;
}

export function resolveSeedanceArkBaseUrl(region?: SeedanceRegion | null): URL {
  const raw =
    region === 'cn-beijing'
      ? 'https://ark.cn-beijing.volces.com'
      : 'https://ark.ap-southeast.bytepluses.com';
  const parsed = validateAllowedUpstreamUrl(raw);
  if (!parsed) {
    throw new Error('Seedance BytePlus ModelArk endpoint failed allowlist verification.');
  }
  return parsed;
}

export function resolveFalModelPath(params: {
  platformSlug: OdinPlatformSlug;
  seedanceVariant?: SeedanceRenderOptions['variant'];
  hasFirstFrame: boolean;
}): string {
  const { platformSlug, seedanceVariant, hasFirstFrame } = params;
  if (platformSlug === 'seedance') {
    const tier = seedanceVariant === 'seedance_lite' ? 'lite' : 'pro';
    const mode = hasFirstFrame ? 'image-to-video' : 'text-to-video';
    return `fal-ai/bytedance/seedance/v1/${tier}/${mode}`;
  }
  if (platformSlug === 'luma') {
    return hasFirstFrame
      ? 'fal-ai/luma-dream-machine/ray-2/image-to-video'
      : 'fal-ai/luma-dream-machine/ray-2';
  }
  if (platformSlug === 'hailuo') {
    return hasFirstFrame
      ? 'fal-ai/minimax/video-01/image-to-video'
      : 'fal-ai/minimax/video-01';
  }
  return hasFirstFrame
    ? 'fal-ai/kling-video/v2/master/image-to-video'
    : 'fal-ai/kling-video/v2/master/text-to-video';
}

function validateProviderHostUrl(
  rawUrl: string | null | undefined,
  provider: RenderCapableByokProvider
): URL | null {
  if (!rawUrl) return null;
  const parsed = validateAllowedUpstreamUrl(rawUrl);
  if (!parsed) return null;
  if (!EXPECTED_PROVIDER_HOSTS[provider].has(parsed.hostname.toLowerCase())) {
    return null;
  }
  return parsed;
}

function extractUpstreamErrorMessage(rawText: string, apiKey: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return 'Upstream render provider returned an error.';
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (isPlainRecord(parsed)) {
      const candidate =
        (isPlainRecord(parsed.error) && typeof parsed.error.message === 'string'
          ? parsed.error.message
          : null) ??
        (typeof parsed.message === 'string' ? parsed.message : null) ??
        (typeof parsed.detail === 'string' ? parsed.detail : null) ??
        (typeof parsed.error === 'string' ? parsed.error : null);
      if (candidate) {
        return redactSecrets(candidate, [apiKey]).slice(0, 360);
      }
    }
  } catch (err) {
    console.warn('[bifrost-server-adapters] Non-JSON upstream error payload:', err);
  }
  return redactSecrets(trimmed, [apiKey]).slice(0, 360);
}

function extractFirstSafeUrl(candidates: ReadonlyArray<unknown>): string | null {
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

function buildAuthHeadersForProvider(
  provider: RenderCapableByokProvider,
  apiKey: string
): Record<string, string> {
  if (provider === 'gemini_veo') {
    return { 'x-goog-api-key': apiKey };
  }
  if (provider === 'fal_ai' || provider === 'hailuo') {
    return { Authorization: `Key ${apiKey}` };
  }
  if (provider === 'runway') {
    return {
      Authorization: `Bearer ${apiKey}`,
      'X-Runway-Version': '2024-11-06',
    };
  }
  return { Authorization: `Bearer ${apiKey}` };
}

export interface CortexNativeExtras {
  elements?: Array<{
    tag: string;
    name: string;
    frontal_image_url: string | null;
    reference_image_urls: string[];
    voice_id: string | null;
  }>;
  motionReferenceVideoUrl?: string | null;
  multiPrompt?: Array<{
    index: number;
    durationSeconds: number;
    prompt: string;
  }>;
  indexedReferences?: Array<{
    tag: string;
    type: 'image' | 'video' | 'audio';
    url: string;
    role: string;
  }>;
  draftId?: string | null;
}

export interface DispatchBifrostRenderParams {
  byokProvider: RenderCapableByokProvider;
  platformSlug: OdinPlatformSlug;
  apiKey: string;
  compiledPrompt: string;
  negativePrompt: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  geminiResolution: GeminiVideoResolution;
  seedanceOptions?: Partial<SeedanceRenderOptions>;
  providerConfig?: ByokProviderConfig;
  firstFrameUrl: string | null;
  lastFrameUrl: string | null;
  dialectPayload: Record<string, string>;
  cortexNativeExtras?: CortexNativeExtras;
  previousInteractionId?: string | null;
  editMode?: OdinTakeEditMode | null;
  editInstruction?: string | null;
  parentPreviewVideoUrl?: string | null;
  referenceImageUrls?: string[];
  thinkingLevel?: 'low' | 'high' | null;
}

export type DispatchBifrostRenderResult =
  | {
      ok: true;
      providerJobId: string;
      providerStatusUrl: string | null;
      effectiveDurationSeconds: number;
      effectiveDialectPayload: Record<string, string>;
      estimatedCostUsd: number;
    }
  | {
      ok: false;
      httpStatus: number;
      error: string;
      normalizedError: BifrostNormalizedError;
    };

export async function dispatchBifrostRender(
  params: DispatchBifrostRenderParams
): Promise<DispatchBifrostRenderResult> {
  const {
    byokProvider,
    platformSlug,
    apiKey,
    compiledPrompt,
    negativePrompt,
    aspectRatio,
    durationSeconds,
    geminiResolution,
    seedanceOptions,
    providerConfig,
    firstFrameUrl,
    lastFrameUrl,
    dialectPayload,
    cortexNativeExtras,
    previousInteractionId,
    editMode,
    editInstruction,
    parentPreviewVideoUrl,
    referenceImageUrls,
    thinkingLevel,
  } = params;

  const providerLabel = PROVIDER_DISPLAY_LABEL[byokProvider] ?? byokProvider;
  const fetchHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    ...buildAuthHeadersForProvider(byokProvider, apiKey),
  };

  let targetUrl: URL | null = null;
  let upstreamPayload: Record<string, unknown> = {};
  let effectiveDurationSeconds = durationSeconds;
  let falModelPath: string | null = null;
  const seedanceVariant: SeedanceRenderOptions['variant'] =
    seedanceOptions?.variant === 'seedance_lite' ||
    providerConfig?.variant === 'seedance_lite'
      ? 'seedance_lite'
      : 'seedance_pro';
  const seedanceResolution =
    seedanceOptions?.resolution ??
    (providerConfig?.defaultResolution === '480p' ||
    providerConfig?.defaultResolution === '720p' ||
    providerConfig?.defaultResolution === '1080p'
      ? providerConfig.defaultResolution
      : '720p');
  const seedanceRegion: SeedanceRegion =
    seedanceOptions?.region === 'cn-beijing' || providerConfig?.region === 'cn-beijing'
      ? 'cn-beijing'
      : 'ap-southeast';
  let builtGeminiCost: number | null = null;
  let geminiMeta: Record<string, string> | null = null;

  if (byokProvider === 'gemini_veo') {
    targetUrl = validateAllowedUpstreamUrl(GEMINI_INTERACTIONS_ENDPOINT);
    const builtGemini = buildGeminiOmniInteractionPayload({
      prompt: compiledPrompt,
      negativePrompt,
      resolution: geminiResolution,
      aspectRatio,
      durationSeconds,
      firstFrameUrl,
      lastFrameUrl,
      previousInteractionId,
      editMode,
      editInstruction,
      referenceImageUrls,
      thinkingLevel,
    });
    upstreamPayload = builtGemini.payload as unknown as Record<string, unknown>;
    effectiveDurationSeconds = builtGemini.normalizedDurationSeconds;
    builtGeminiCost = estimateGeminiOmniCostUsd(
      builtGemini.normalizedResolution,
      builtGemini.normalizedDurationSeconds
    );
    geminiMeta = {
      model: GEMINI_OMNI_MODEL,
      resolution: builtGemini.normalizedResolution,
      aspectRatio: builtGemini.normalizedAspectRatio,
      durationSeconds: String(builtGemini.normalizedDurationSeconds),
      requiresMediaProxy: 'true',
      byokProvider: 'gemini_veo',
    };
  } else if (byokProvider === 'fal_ai' || byokProvider === 'hailuo') {
    const isKlingStatefulEdit =
      platformSlug === 'kling' &&
      (editMode === 'surgical_edit' || editMode === 'extend') &&
      Boolean(parentPreviewVideoUrl && isSafeExternalHttpUrl(parentPreviewVideoUrl));
    falModelPath = isKlingStatefulEdit
      ? 'fal-ai/kling/v4/video-to-video/edit'
      : resolveFalModelPath({
          platformSlug,
          seedanceVariant,
          hasFirstFrame: Boolean(firstFrameUrl),
        });
    targetUrl = validateAllowedUpstreamUrl(`https://queue.fal.run/${falModelPath}`);

    if (platformSlug === 'seedance') {
      const dur: 5 | 10 =
        seedanceOptions?.durationSeconds === 10 || durationSeconds >= 8 ? 10 : 5;
      effectiveDurationSeconds = dur;
      const ratioForSeedance =
        aspectRatio === '2.35:1' ? '21:9' : aspectRatio;
      upstreamPayload = {
        prompt: compiledPrompt,
        aspect_ratio: ratioForSeedance,
        resolution: seedanceResolution,
        duration: String(dur),
        camera_fixed: Boolean(seedanceOptions?.cameraFixed),
        ...(firstFrameUrl ? { image_url: firstFrameUrl } : {}),
        ...(cortexNativeExtras?.indexedReferences &&
        cortexNativeExtras.indexedReferences.length > 0
          ? { indexed_references: cortexNativeExtras.indexedReferences }
          : {}),
        ...(cortexNativeExtras?.draftId ? { draft_id: cortexNativeExtras.draftId } : {}),
      };
    } else if (platformSlug === 'luma') {
      effectiveDurationSeconds = durationSeconds >= 7 ? 9 : 5;
      upstreamPayload = {
        prompt: compiledPrompt,
        aspect_ratio: aspectRatio === '2.35:1' ? '21:9' : aspectRatio,
        duration: effectiveDurationSeconds === 9 ? '9s' : '5s',
        ...(firstFrameUrl ? { image_url: firstFrameUrl } : {}),
        ...(lastFrameUrl ? { end_image_url: lastFrameUrl } : {}),
      };
    } else if (platformSlug === 'hailuo') {
      effectiveDurationSeconds = 6;
      upstreamPayload = {
        prompt: compiledPrompt,
        ...(firstFrameUrl ? { image_url: firstFrameUrl } : {}),
      };
    } else {
      effectiveDurationSeconds = durationSeconds >= 8 ? 10 : 5;
      upstreamPayload = isKlingStatefulEdit
        ? {
            prompt: editInstruction?.trim() || compiledPrompt,
            video_url: parentPreviewVideoUrl!.trim(),
            aspect_ratio: aspectRatio === '2.35:1' ? '16:9' : aspectRatio,
            duration: String(effectiveDurationSeconds),
            ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
            ...(cortexNativeExtras?.elements && cortexNativeExtras.elements.length > 0
              ? { elements: cortexNativeExtras.elements }
              : {}),
          }
        : {
            prompt: compiledPrompt,
            aspect_ratio: aspectRatio === '2.35:1' ? '16:9' : aspectRatio,
            duration: String(effectiveDurationSeconds),
            ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
            ...(firstFrameUrl ? { image_url: firstFrameUrl } : {}),
            ...(lastFrameUrl ? { tail_image_url: lastFrameUrl } : {}),
            ...(cortexNativeExtras?.elements && cortexNativeExtras.elements.length > 0
              ? { elements: cortexNativeExtras.elements }
              : {}),
            ...(cortexNativeExtras?.motionReferenceVideoUrl
              ? { motion_reference_video_url: cortexNativeExtras.motionReferenceVideoUrl }
              : {}),
            ...(cortexNativeExtras?.multiPrompt && cortexNativeExtras.multiPrompt.length > 0
              ? { multi_prompt: cortexNativeExtras.multiPrompt }
              : {}),
          };
    }
  } else if (byokProvider === 'seedance') {
    const baseArk = resolveSeedanceArkBaseUrl(seedanceRegion);
    targetUrl = validateAllowedUpstreamUrl(
      `${baseArk.origin}/api/v3/contents/generations/tasks`
    );
    const dur: 5 | 10 =
      seedanceOptions?.durationSeconds === 10 || durationSeconds >= 8 ? 10 : 5;
    effectiveDurationSeconds = dur;

    const rawEndpoint =
      seedanceOptions?.endpointId?.trim() || providerConfig?.endpointId?.trim() || '';
    let modelId =
      seedanceVariant === 'seedance_lite'
        ? 'seedance-1-0-lite-t2v-250428'
        : 'seedance-1-0-pro-250528';
    if (rawEndpoint) {
      try {
        modelId = validateSeedanceEndpointOrThrow(rawEndpoint);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid Seedance Endpoint ID.';
        return {
          ok: false,
          httpStatus: 400,
          error: msg,
          normalizedError: normalizeBifrostUpstreamError({
            status: 400,
            rawMessage: msg,
            providerLabel,
            extraSecrets: [apiKey],
          }),
        };
      }
    }

    const flags = [
      `--rs ${seedanceResolution}`,
      `--rt ${aspectRatio === '2.35:1' ? '21:9' : aspectRatio}`,
      `--dur ${dur}`,
      `--cf ${seedanceOptions?.cameraFixed ? 'true' : 'false'}`,
    ].join(' ');
    const contentItems: Array<Record<string, unknown>> = [
      { type: 'text', text: `${compiledPrompt} ${flags}`.trim() },
    ];
    if (firstFrameUrl) {
      contentItems.push({
        type: 'image_url',
        image_url: { url: firstFrameUrl },
      });
    }
    upstreamPayload = {
      model: modelId,
      content: contentItems,
    };
  } else if (byokProvider === 'kling') {
    targetUrl = validateAllowedUpstreamUrl('https://api.klingai.com/v1/videos/text2video');
    effectiveDurationSeconds = durationSeconds >= 8 ? 10 : 5;
    upstreamPayload = {
      model_name: 'kling-v2-master',
      prompt: compiledPrompt,
      negative_prompt: negativePrompt || undefined,
      aspect_ratio: aspectRatio === '2.35:1' ? '16:9' : aspectRatio,
      duration: String(effectiveDurationSeconds),
      ...(firstFrameUrl ? { image: firstFrameUrl } : {}),
    };
  } else if (byokProvider === 'luma') {
    targetUrl = validateAllowedUpstreamUrl('https://api.lumalabs.ai/dream-machine/v1/generations');
    effectiveDurationSeconds = durationSeconds >= 7 ? 9 : 5;
    const keyframes: Record<string, unknown> = {};
    if (firstFrameUrl) {
      keyframes.frame0 = { type: 'image', url: firstFrameUrl };
    }
    if (lastFrameUrl) {
      keyframes.frame1 = { type: 'image', url: lastFrameUrl };
    }
    upstreamPayload = {
      prompt: compiledPrompt,
      model: 'ray-2',
      aspect_ratio: aspectRatio === '2.35:1' ? '21:9' : aspectRatio,
      duration: `${effectiveDurationSeconds}s`,
      ...(Object.keys(keyframes).length > 0 ? { keyframes } : {}),
    };
  } else if (byokProvider === 'higgsfield') {
    targetUrl = validateAllowedUpstreamUrl('https://platform.higgsfield.ai/v1/videos/generations');
    effectiveDurationSeconds = Math.min(10, Math.max(4, Math.round(durationSeconds)));
    upstreamPayload = {
      prompt: compiledPrompt,
      aspect_ratio: aspectRatio,
      duration: effectiveDurationSeconds,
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
    effectiveDurationSeconds = durationSeconds >= 8 ? 10 : 5;
    upstreamPayload = {
      model: 'gen4_turbo',
      promptText: compiledPrompt.slice(0, 1000),
      ratio: runwayRatioMap[aspectRatio] ?? '1280:720',
      duration: effectiveDurationSeconds,
      ...(firstFrameUrl ? { promptImage: firstFrameUrl } : {}),
    };
  }

  if (!targetUrl) {
    const msg = 'Upstream provider endpoint failed security allowlist check.';
    return {
      ok: false,
      httpStatus: 400,
      error: msg,
      normalizedError: normalizeBifrostUpstreamError({
        status: 400,
        rawMessage: msg,
        providerLabel,
      }),
    };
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
    return {
      ok: false,
      httpStatus: 502,
      error: `Render dispatch failed: ${safeMsg}`,
      normalizedError: normalizeBifrostUpstreamError({
        status: 504,
        rawMessage: safeMsg,
        providerLabel,
        extraSecrets: [apiKey],
      }),
    };
  }

  if (!upstreamResponse.ok) {
    const rawErr = await upstreamResponse.text();
    const safeErr = extractUpstreamErrorMessage(rawErr, apiKey);
    const responseStatus =
      upstreamResponse.status === 401 ||
      upstreamResponse.status === 402 ||
      upstreamResponse.status === 403 ||
      upstreamResponse.status === 429 ||
      upstreamResponse.status === 400 ||
      upstreamResponse.status === 404
        ? upstreamResponse.status
        : 502;
    return {
      ok: false,
      httpStatus: responseStatus,
      error: safeErr,
      normalizedError: normalizeBifrostUpstreamError({
        status: upstreamResponse.status,
        rawMessage: safeErr,
        providerLabel,
        extraSecrets: [apiKey],
      }),
    };
  }

  let upstreamJson: unknown;
  try {
    upstreamJson = (await upstreamResponse.json()) as unknown;
  } catch (err) {
    console.warn(
      '[bifrost-server-adapters] invalid JSON from provider:',
      redactSecrets(err instanceof Error ? err.message : 'invalid JSON', [apiKey])
    );
    return {
      ok: false,
      httpStatus: 502,
      error: 'Provider accepted request but returned an unreadable response.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Unreadable JSON response',
        providerLabel,
      }),
    };
  }

  if (!isPlainRecord(upstreamJson)) {
    return {
      ok: false,
      httpStatus: 502,
      error: 'Unexpected response format from render provider.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Unexpected response format',
        providerLabel,
      }),
    };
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
  } else if (byokProvider === 'fal_ai' || byokProvider === 'hailuo') {
    const reqId =
      typeof upstreamJson.request_id === 'string' ? upstreamJson.request_id.trim() : '';
    if (reqId) providerJobId = reqId;
    const rawStatusUrl =
      typeof upstreamJson.status_url === 'string' ? upstreamJson.status_url : '';
    const validatedStatus = validateProviderHostUrl(rawStatusUrl, 'fal_ai');
    if (validatedStatus) {
      providerStatusUrl = validatedStatus.toString();
    } else if (reqId && falModelPath) {
      providerStatusUrl =
        validateProviderHostUrl(
          `https://queue.fal.run/${falModelPath}/requests/${encodeURIComponent(reqId)}/status`,
          'fal_ai'
        )?.toString() ?? null;
    }
  } else if (byokProvider === 'seedance') {
    const taskId = typeof upstreamJson.id === 'string' ? upstreamJson.id.trim() : '';
    if (taskId) {
      providerJobId = taskId;
      const baseArk = resolveSeedanceArkBaseUrl(seedanceRegion);
      providerStatusUrl =
        validateProviderHostUrl(
          `${baseArk.origin}/api/v3/contents/generations/tasks/${encodeURIComponent(taskId)}`,
          'seedance'
        )?.toString() ?? null;
    }
  } else if (byokProvider === 'kling') {
    const dataObj = isPlainRecord(upstreamJson.data) ? upstreamJson.data : null;
    const taskId =
      (dataObj && typeof dataObj.task_id === 'string' ? dataObj.task_id.trim() : null) ??
      (typeof upstreamJson.task_id === 'string' ? upstreamJson.task_id.trim() : null) ??
      (typeof upstreamJson.id === 'string' ? upstreamJson.id.trim() : null);
    if (taskId) {
      providerJobId = taskId;
      providerStatusUrl =
        validateProviderHostUrl(
          `https://api.klingai.com/v1/videos/text2video/${encodeURIComponent(taskId)}`,
          'kling'
        )?.toString() ?? null;
    }
  } else if (byokProvider === 'luma') {
    const genId = typeof upstreamJson.id === 'string' ? upstreamJson.id.trim() : '';
    if (genId) {
      providerJobId = genId;
      providerStatusUrl =
        validateProviderHostUrl(
          `https://api.lumalabs.ai/dream-machine/v1/generations/${encodeURIComponent(genId)}`,
          'luma'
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
          ? validateProviderHostUrl(upstreamJson.status_url, 'higgsfield')
          : null;
      providerStatusUrl =
        candidateStatus?.toString() ??
        validateProviderHostUrl(
          `https://platform.higgsfield.ai/v1/requests/${encodeURIComponent(providerJobId)}`,
          'higgsfield'
        )?.toString() ??
        null;
    }
  } else {
    const taskId = typeof upstreamJson.id === 'string' ? upstreamJson.id.trim() : '';
    if (taskId) {
      providerJobId = taskId;
      providerStatusUrl =
        validateProviderHostUrl(
          `https://api.dev.runwayml.com/v1/tasks/${encodeURIComponent(taskId)}`,
          'runway'
        )?.toString() ?? null;
    }
  }

  if (!providerJobId) {
    return {
      ok: false,
      httpStatus: 502,
      error: 'Provider did not return a trackable render job ID.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Missing render job ID',
        providerLabel,
      }),
    };
  }

  const effectiveDialectPayload: Record<string, string> = geminiMeta
    ? { ...dialectPayload, ...geminiMeta }
    : {
        ...dialectPayload,
        byokProvider,
        ...(falModelPath ? { falModelPath } : {}),
        ...(platformSlug === 'seedance'
          ? {
              seedanceVariant,
              seedanceResolution,
              seedanceRegion,
            }
          : {}),
      };

  const rateByProvider: Record<RenderCapableByokProvider, number> = {
    gemini_veo: 0.07,
    fal_ai: platformSlug === 'seedance' ? (seedanceVariant === 'seedance_lite' ? 0.036 : 0.09) : platformSlug === 'luma' ? 0.06 : platformSlug === 'hailuo' ? 0.045 : 0.07,
    seedance: seedanceVariant === 'seedance_lite' ? 0.036 : 0.09,
    kling: 0.07,
    luma: 0.06,
    higgsfield: 0.09,
    runway: 0.08,
    hailuo: 0.045,
  };
  const estimatedCostUsd =
    builtGeminiCost ??
    Number((rateByProvider[byokProvider] * effectiveDurationSeconds).toFixed(3));

  return {
    ok: true,
    providerJobId,
    providerStatusUrl,
    effectiveDurationSeconds,
    effectiveDialectPayload,
    estimatedCostUsd,
  };
}

export interface PollBifrostRenderParams {
  byokProvider: RenderCapableByokProvider;
  platformSlug: OdinPlatformSlug;
  apiKey: string;
  providerJobId: string | null;
  dbStatusUrl: string | null;
  dialectPayload?: Record<string, string>;
}

export type PollBifrostRenderResult =
  | {
      kind: 'ok';
      nextStatus: OdinTakeStatus;
      previewVideoUrl: string | null;
      previewExpiresAt: string | null;
      errorMessage: string | null;
      normalizedError?: BifrostNormalizedError;
      requiresMediaProxy: boolean;
      inlineVideoBase64: string | null;
      inlineVideoMimeType: string | null;
    }
  | {
      kind: 'transient';
      status: 'rendering';
      transientRetryAfterMs: number;
      warning: string;
      normalizedError: BifrostNormalizedError;
    }
  | {
      kind: 'error';
      httpStatus: number;
      error: string;
      normalizedError: BifrostNormalizedError;
    };

export async function pollBifrostRenderStatus(
  params: PollBifrostRenderParams
): Promise<PollBifrostRenderResult> {
  const { byokProvider, platformSlug, apiKey, providerJobId, dbStatusUrl, dialectPayload } = params;
  const providerLabel = PROVIDER_DISPLAY_LABEL[byokProvider] ?? byokProvider;

  let pollUrl = validateProviderHostUrl(dbStatusUrl, byokProvider);

  if (!pollUrl && providerJobId) {
    if (byokProvider === 'gemini_veo') {
      const safeToken = sanitizeSafeToken(providerJobId);
      const safeId = safeToken ? safeToken.replace(/^interactions\//, '') : '';
      if (safeId) {
        pollUrl = validateProviderHostUrl(
          `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(safeId)}`,
          byokProvider
        );
      }
    } else if (byokProvider === 'fal_ai' || byokProvider === 'hailuo') {
      const savedPath = dialectPayload?.falModelPath?.trim();
      const falPath =
        savedPath && /^[a-z0-9._/-]{3,120}$/i.test(savedPath) && !savedPath.includes('..')
          ? savedPath
          : resolveFalModelPath({
              platformSlug,
              seedanceVariant:
                dialectPayload?.seedanceVariant === 'seedance_lite'
                  ? 'seedance_lite'
                  : 'seedance_pro',
              hasFirstFrame: false,
            });
      pollUrl = validateProviderHostUrl(
        `https://queue.fal.run/${falPath}/requests/${encodeURIComponent(providerJobId)}/status`,
        'fal_ai'
      );
    } else if (byokProvider === 'seedance') {
      const region: SeedanceRegion =
        dialectPayload?.seedanceRegion === 'cn-beijing' ? 'cn-beijing' : 'ap-southeast';
      const baseArk = resolveSeedanceArkBaseUrl(region);
      pollUrl = validateProviderHostUrl(
        `${baseArk.origin}/api/v3/contents/generations/tasks/${encodeURIComponent(providerJobId)}`,
        byokProvider
      );
    } else if (byokProvider === 'kling') {
      pollUrl = validateProviderHostUrl(
        `https://api.klingai.com/v1/videos/text2video/${encodeURIComponent(providerJobId)}`,
        byokProvider
      );
    } else if (byokProvider === 'luma') {
      pollUrl = validateProviderHostUrl(
        `https://api.lumalabs.ai/dream-machine/v1/generations/${encodeURIComponent(providerJobId)}`,
        byokProvider
      );
    } else if (byokProvider === 'higgsfield') {
      pollUrl = validateProviderHostUrl(
        `https://platform.higgsfield.ai/v1/requests/${encodeURIComponent(providerJobId)}`,
        byokProvider
      );
    } else {
      pollUrl = validateProviderHostUrl(
        `https://api.dev.runwayml.com/v1/tasks/${encodeURIComponent(providerJobId)}`,
        byokProvider
      );
    }
  }

  if (!pollUrl) {
    const msg = 'Unable to resolve a valid allowlisted upstream status URL for this render job.';
    return {
      kind: 'error',
      httpStatus: 400,
      error: msg,
      normalizedError: normalizeBifrostUpstreamError({
        status: 400,
        rawMessage: msg,
        providerLabel,
      }),
    };
  }

  const pollHeaders = buildAuthHeadersForProvider(byokProvider, apiKey);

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
      err instanceof Error ? err.message : 'Network timeout polling upstream provider.',
      [apiKey]
    );
    const normalizedError = normalizeBifrostUpstreamError({
      status: 504,
      rawMessage: safeMsg,
      providerLabel,
      extraSecrets: [apiKey],
    });
    return {
      kind: 'transient',
      status: 'rendering',
      transientRetryAfterMs: 4500,
      warning: `${providerLabel} check timed out — retrying shortly.`,
      normalizedError,
    };
  }

  if (!upstreamRes.ok) {
    const errText = await upstreamRes.text();
    const safeErr = extractUpstreamErrorMessage(errText, apiKey);
    const normalizedError = normalizeBifrostUpstreamError({
      status: upstreamRes.status,
      rawMessage: safeErr,
      providerLabel,
      extraSecrets: [apiKey],
    });
    if (TRANSIENT_HTTP_STATUSES.has(upstreamRes.status)) {
      return {
        kind: 'transient',
        status: 'rendering',
        transientRetryAfterMs: upstreamRes.status === 429 ? 6000 : 4500,
        warning: `${providerLabel} returned HTTP ${upstreamRes.status} — keeping take alive and retrying.`,
        normalizedError,
      };
    }
    const statusCode =
      upstreamRes.status === 401 ||
      upstreamRes.status === 403 ||
      upstreamRes.status === 404 ||
      upstreamRes.status === 400
        ? upstreamRes.status
        : 502;
    return {
      kind: 'error',
      httpStatus: statusCode,
      error: safeErr,
      normalizedError,
    };
  }

  let statusJson: unknown;
  try {
    statusJson = (await upstreamRes.json()) as unknown;
  } catch (err) {
    console.warn(
      '[bifrost-server-adapters] invalid status JSON:',
      redactSecrets(err instanceof Error ? err.message : 'invalid JSON', [apiKey])
    );
    return {
      kind: 'transient',
      status: 'rendering',
      transientRetryAfterMs: 4500,
      warning: `${providerLabel} returned unreadable status JSON — retrying.`,
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Unreadable status JSON',
        providerLabel,
      }),
    };
  }

  if (!isPlainRecord(statusJson)) {
    return {
      kind: 'transient',
      status: 'rendering',
      transientRetryAfterMs: 4500,
      warning: `${providerLabel} returned unexpected payload shape — retrying.`,
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Unexpected status payload',
        providerLabel,
      }),
    };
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
          const fileCheckUrl = validateProviderHostUrl(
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
                headers: { 'x-goog-api-key': apiKey },
              });
              if (fileRes.ok) {
                const fileJson = (await fileRes.json()) as unknown;
                if (isPlainRecord(fileJson) && typeof fileJson.state === 'string') {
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
                nextStatus = 'failed';
                errorMessage = extractUpstreamErrorMessage(await fileRes.text(), apiKey);
                fileReady = false;
              } else {
                nextStatus = 'rendering';
                fileReady = false;
              }
            } catch (err) {
              console.warn(
                '[bifrost-server-adapters] Gemini file probe transient error:',
                redactSecrets(err instanceof Error ? err.message : 'file probe error', [apiKey])
              );
              nextStatus = 'rendering';
              fileReady = false;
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
  } else if (byokProvider === 'fal_ai' || byokProvider === 'hailuo') {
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
      const validatedResultUrl = validateProviderHostUrl(responseUrlCandidate, 'fal_ai');
      if (!validatedResultUrl) {
        nextStatus = 'failed';
        errorMessage = 'fal.ai completed, but result URL failed allowlist verification.';
      } else {
        try {
          const resultRes = await fetch(validatedResultUrl.toString(), {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(12_000),
            headers: { Authorization: `Key ${apiKey}` },
          });
          if (!resultRes.ok) {
            if (TRANSIENT_HTTP_STATUSES.has(resultRes.status)) {
              const safeErr = extractUpstreamErrorMessage(await resultRes.text(), apiKey);
              return {
                kind: 'transient',
                status: 'rendering',
                transientRetryAfterMs: 4500,
                warning: `fal.ai output fetch temporarily busy (HTTP ${resultRes.status}) — retrying.`,
                normalizedError: normalizeBifrostUpstreamError({
                  status: resultRes.status,
                  rawMessage: safeErr,
                  providerLabel,
                  extraSecrets: [apiKey],
                }),
              };
            }
            nextStatus = 'failed';
            errorMessage = extractUpstreamErrorMessage(await resultRes.text(), apiKey);
          } else {
            const resultPayload = (await resultRes.json()) as unknown;
            const rec = isPlainRecord(resultPayload) ? resultPayload : null;
            const videoObj = rec && isPlainRecord(rec.video) ? rec.video : null;
            const dataObj = rec && isPlainRecord(rec.data) ? rec.data : null;
            const dataVideoObj =
              dataObj && isPlainRecord(dataObj.video) ? dataObj.video : null;
            const outputObj = rec && isPlainRecord(rec.output) ? rec.output : null;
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
          return {
            kind: 'transient',
            status: 'rendering',
            transientRetryAfterMs: 4500,
            warning: 'fal.ai output fetch timed out — retrying shortly.',
            normalizedError: normalizeBifrostUpstreamError({
              status: 504,
              rawMessage: redactSecrets(
                err instanceof Error ? err.message : 'output fetch error',
                [apiKey]
              ),
              providerLabel,
            }),
          };
        }
      }
    }
  } else if (byokProvider === 'seedance') {
    const rawStatus =
      typeof statusJson.status === 'string' ? statusJson.status.toLowerCase() : '';
    if (rawStatus === 'queued' || rawStatus === 'pending') {
      nextStatus = 'queued';
    } else if (rawStatus === 'running' || rawStatus === 'processing') {
      nextStatus = 'rendering';
    } else if (rawStatus === 'failed' || rawStatus === 'cancelled' || rawStatus === 'expired') {
      nextStatus = 'failed';
      const errObj = isPlainRecord(statusJson.error) ? statusJson.error : null;
      const errRaw =
        (errObj && typeof errObj.message === 'string' ? errObj.message : null) ??
        (typeof statusJson.message === 'string' ? statusJson.message : null) ??
        `Seedance task ${rawStatus}.`;
      errorMessage = redactSecrets(errRaw, [apiKey]).slice(0, 400);
    } else if (rawStatus === 'succeeded' || rawStatus === 'completed') {
      const contentObj = isPlainRecord(statusJson.content) ? statusJson.content : null;
      const foundUrl = extractFirstSafeUrl([
        contentObj?.video_url,
        statusJson.video_url,
        statusJson.url,
      ]);
      if (foundUrl) {
        nextStatus = 'succeeded';
        previewVideoUrl = foundUrl;
        previewExpiresAt = make48hExpiry();
      } else {
        nextStatus = 'failed';
        errorMessage = 'Seedance completed without returning a playable video URL.';
      }
    }
  } else if (byokProvider === 'kling') {
    const dataObj = isPlainRecord(statusJson.data) ? statusJson.data : null;
    const rawStatus = (
      (dataObj && typeof dataObj.task_status === 'string' ? dataObj.task_status : null) ??
      (typeof statusJson.status === 'string' ? statusJson.status : '')
    ).toLowerCase();
    if (rawStatus === 'submitted' || rawStatus === 'queued') {
      nextStatus = 'queued';
    } else if (rawStatus === 'processing') {
      nextStatus = 'rendering';
    } else if (rawStatus === 'failed') {
      nextStatus = 'failed';
      const errMsg =
        (dataObj && typeof dataObj.task_status_msg === 'string'
          ? dataObj.task_status_msg
          : null) ?? 'Kling render failed.';
      errorMessage = redactSecrets(errMsg, [apiKey]).slice(0, 400);
    } else if (rawStatus === 'succeed' || rawStatus === 'succeeded' || rawStatus === 'completed') {
      const taskResult = dataObj && isPlainRecord(dataObj.task_result) ? dataObj.task_result : null;
      const videos = taskResult && Array.isArray(taskResult.videos) ? taskResult.videos : [];
      const firstVideo = isPlainRecord(videos[0]) ? videos[0] : null;
      const foundUrl = extractFirstSafeUrl([firstVideo?.url, statusJson.video_url]);
      if (foundUrl) {
        nextStatus = 'succeeded';
        previewVideoUrl = foundUrl;
        previewExpiresAt = make48hExpiry();
      } else {
        nextStatus = 'failed';
        errorMessage = 'Kling completed without returning a playable video URL.';
      }
    }
  } else if (byokProvider === 'luma') {
    const rawState =
      typeof statusJson.state === 'string' ? statusJson.state.toLowerCase() : '';
    if (rawState === 'queued') {
      nextStatus = 'queued';
    } else if (rawState === 'dreaming' || rawState === 'processing') {
      nextStatus = 'rendering';
    } else if (rawState === 'failed') {
      nextStatus = 'failed';
      const errRaw =
        typeof statusJson.failure_reason === 'string'
          ? statusJson.failure_reason
          : 'Luma render failed.';
      errorMessage = redactSecrets(errRaw, [apiKey]).slice(0, 400);
    } else if (rawState === 'completed') {
      const assetsObj = isPlainRecord(statusJson.assets) ? statusJson.assets : null;
      const foundUrl = extractFirstSafeUrl([assetsObj?.video, statusJson.video_url]);
      if (foundUrl) {
        nextStatus = 'succeeded';
        previewVideoUrl = foundUrl;
        previewExpiresAt = make48hExpiry();
      } else {
        nextStatus = 'failed';
        errorMessage = 'Luma completed without returning a playable video URL.';
      }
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
      const videoObj = isPlainRecord(statusJson.video) ? statusJson.video : null;
      const outputObj = isPlainRecord(statusJson.output) ? statusJson.output : null;
      const resultObj = isPlainRecord(statusJson.result) ? statusJson.result : null;
      const firstResult =
        Array.isArray(statusJson.results) && isPlainRecord(statusJson.results[0])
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
    }
  } else {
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
      const foundUrl = extractFirstSafeUrl([outputArr[0], statusJson.output_url]);
      if (foundUrl) {
        nextStatus = 'succeeded';
        previewVideoUrl = foundUrl;
        previewExpiresAt = make48hExpiry();
      } else {
        nextStatus = 'failed';
        errorMessage = 'Runway completed without returning a playable preview URL.';
      }
    }
  }

  return {
    kind: 'ok',
    nextStatus,
    previewVideoUrl,
    previewExpiresAt,
    errorMessage,
    ...(nextStatus === 'failed'
      ? {
          normalizedError: normalizeBifrostUpstreamError({
            rawMessage: errorMessage,
            providerLabel,
            extraSecrets: [apiKey],
          }),
        }
      : {}),
    requiresMediaProxy,
    inlineVideoBase64,
    inlineVideoMimeType,
  };
}

export async function verifyBifrostProviderKey(params: {
  provider: ByokProviderSlug;
  apiKey: string;
  providerConfig?: ByokProviderConfig;
}): Promise<BifrostKeyVerifyResult> {
  const { provider, apiKey, providerConfig } = params;
  const startedAt = Date.now();
  const providerLabel = PROVIDER_DISPLAY_LABEL[provider] ?? provider;
  const unlockedEngines = getUnlockedEnginesForProvider(provider);

  const makeResult = (
    status: BifrostHealthStatus,
    message: string
  ): BifrostKeyVerifyResult => ({
    ok: status === 'verified',
    provider,
    status,
    latencyMs: Math.max(1, Date.now() - startedAt),
    unlockedEngines: status === 'verified' ? unlockedEngines : [],
    message: redactSecrets(message, [apiKey]).slice(0, 260),
    verifiedAt: new Date().toISOString(),
  });

  if (provider === 'gemini_veo' && !isValidGeminiApiKeyFormat(apiKey)) {
    return makeResult(
      'invalid_key',
      'Expected a Google AI Studio key starting with AQ. or AIza (no spaces).'
    );
  }

  if (provider === 'seedance' && providerConfig?.endpointId) {
    if (!isValidSeedanceEndpointId(providerConfig.endpointId)) {
      return makeResult(
        'invalid_key',
        'Endpoint ID contains disallowed characters. Use 3–96 letters, numbers, dot, underscore, or hyphen.'
      );
    }
  }

  let verifyUrl: URL | null = null;
  let headers: Record<string, string> = {};

  if (provider === 'gemini_veo') {
    verifyUrl = validateAllowedUpstreamUrl(
      'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1'
    );
    headers = { 'x-goog-api-key': apiKey };
  } else if (provider === 'fal_ai' || provider === 'hailuo') {
    // Non-billing GET against a non-existent request ID returns 404/400 on valid auth and 401/403 on bad keys.
    verifyUrl = validateAllowedUpstreamUrl(
      'https://queue.fal.run/fal-ai/bytedance/seedance/v1/lite/text-to-video/requests/00000000-0000-0000-0000-000000000000/status'
    );
    headers = { Authorization: `Key ${apiKey}` };
  } else if (provider === 'seedance') {
    const baseArk = resolveSeedanceArkBaseUrl(providerConfig?.region);
    verifyUrl = validateAllowedUpstreamUrl(
      `${baseArk.origin}/api/v3/contents/generations/tasks/probe-nonexistent`
    );
    headers = { Authorization: `Bearer ${apiKey}` };
  } else if (provider === 'runway') {
    verifyUrl = validateAllowedUpstreamUrl('https://api.dev.runwayml.com/v1/organization');
    headers = {
      Authorization: `Bearer ${apiKey}`,
      'X-Runway-Version': '2024-11-06',
    };
  } else if (provider === 'luma') {
    verifyUrl = validateAllowedUpstreamUrl(
      'https://api.lumalabs.ai/dream-machine/v1/generations?limit=1'
    );
    headers = { Authorization: `Bearer ${apiKey}` };
  } else if (provider === 'kling') {
    verifyUrl = validateAllowedUpstreamUrl(
      'https://api.klingai.com/v1/videos/text2video?pageNum=1&pageSize=1'
    );
    headers = { Authorization: `Bearer ${apiKey}` };
  } else if (provider === 'higgsfield') {
    verifyUrl = validateAllowedUpstreamUrl('https://platform.higgsfield.ai/v1/requests/probe-nonexistent');
    headers = { Authorization: `Bearer ${apiKey}` };
  } else if (provider === 'openrouter') {
    verifyUrl = validateAllowedUpstreamUrl('https://openrouter.ai/api/v1/auth/key');
    headers = { Authorization: `Bearer ${apiKey}` };
  } else if (provider === 'openai') {
    verifyUrl = validateAllowedUpstreamUrl('https://api.openai.com/v1/models');
    headers = { Authorization: `Bearer ${apiKey}` };
  } else {
    return makeResult(
      'unreachable',
      `${providerLabel} does not support live remote verification yet.`
    );
  }

  if (!verifyUrl) {
    return makeResult('unreachable', 'Verification endpoint failed security allowlist check.');
  }

  let response: Response;
  try {
    response = await fetch(verifyUrl.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(4500),
      headers,
    });
  } catch (err) {
    const detail = redactSecrets(
      err instanceof Error ? err.message : 'Network error',
      [apiKey]
    );
    return makeResult(
      'unreachable',
      `Could not reach ${providerLabel} within 4.5s (${detail}).`
    );
  }

  // Note: for non-billing status probe endpoints, 404/400 means upstream accepted auth headers.
  const acceptsAuthOnNotFound =
    provider === 'fal_ai' ||
    provider === 'hailuo' ||
    provider === 'seedance' ||
    provider === 'higgsfield';

  if (response.ok || (acceptsAuthOnNotFound && (response.status === 404 || response.status === 400))) {
    return makeResult(
      'verified',
      unlockedEngines.length > 1
        ? `${providerLabel} verified · Unlocks ${unlockedEngines.join(', ')}`
        : `${providerLabel} connection verified.`
    );
  }

  if (response.status === 401 || response.status === 403) {
    return makeResult(
      'invalid_key',
      `${providerLabel} rejected this API key (HTTP ${response.status}).`
    );
  }

  if (response.status === 402 || response.status === 429) {
    return makeResult(
      'quota_exceeded',
      `${providerLabel} key authenticated, but account quota or rate limit was hit (HTTP ${response.status}).`
    );
  }

  return makeResult(
    'unreachable',
    `${providerLabel} verification returned HTTP ${response.status}. Retry shortly.`
  );
}

function sanitizeSequencePublicHttpsUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  if (!isSafeExternalHttpUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      isBlockedHostnameOrIp(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab][0-9a-f]?:/i.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch (err) {
    console.warn('[bifrost-server-adapters] rejected unsafe sequence ref URL:', err);
    return null;
  }
}

export interface DispatchSeedanceSequenceParams {
  byokProvider: 'seedance' | 'fal_ai';
  apiKey: string;
  compiledPrompt: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  seedanceOptions?: Partial<SeedanceRenderOptions>;
  providerConfig?: ByokProviderConfig;
  firstFrameUrl?: string | null;
  stylizedSheetUrls?: ReadonlyArray<string>;
  dialectPayload?: Record<string, string>;
}

/**
 * Dispatches an async Seedance `single_pass_edl` sequence render (15s–30s)
 * mapping `'2.35:1'` -> `'21:9'` wire ratio and attaching `@Image1..N` stylized sheet refs.
 * Never blocks on polling — returns immediately with `providerJobId` & `providerStatusUrl`.
 */
export async function dispatchSeedanceSequenceRender(
  params: DispatchSeedanceSequenceParams
): Promise<DispatchBifrostRenderResult> {
  const {
    byokProvider,
    apiKey,
    compiledPrompt,
    aspectRatio,
    durationSeconds,
    seedanceOptions,
    providerConfig,
    firstFrameUrl,
    stylizedSheetUrls,
    dialectPayload,
  } = params;

  const providerLabel = PROVIDER_DISPLAY_LABEL[byokProvider] ?? byokProvider;
  const clampedDuration = Math.min(
    30,
    Math.max(15, Math.round(Number.isFinite(durationSeconds) ? durationSeconds : 15))
  );
  const wireAspectRatio = aspectRatio === '2.35:1' ? '21:9' : aspectRatio;
  const seedanceVariant: SeedanceRenderOptions['variant'] =
    seedanceOptions?.variant === 'seedance_lite' ||
    providerConfig?.variant === 'seedance_lite'
      ? 'seedance_lite'
      : 'seedance_pro';
  const seedanceResolution =
    seedanceOptions?.resolution ??
    (providerConfig?.defaultResolution === '480p' ||
    providerConfig?.defaultResolution === '720p' ||
    providerConfig?.defaultResolution === '1080p'
      ? providerConfig.defaultResolution
      : '720p');
  const seedanceRegion: SeedanceRegion =
    seedanceOptions?.region === 'cn-beijing' || providerConfig?.region === 'cn-beijing'
      ? 'cn-beijing'
      : 'ap-southeast';

  const safeSheetUrls: string[] = [];
  for (const raw of stylizedSheetUrls ?? []) {
    const safe = sanitizeSequencePublicHttpsUrl(raw);
    if (safe && !safeSheetUrls.includes(safe) && safeSheetUrls.length < 6) {
      safeSheetUrls.push(safe);
    }
  }
  const safeFirstFrame = sanitizeSequencePublicHttpsUrl(firstFrameUrl);
  const indexedReferences = safeSheetUrls.map((url, idx) => ({
    tag: `@Image${idx + 1}`,
    type: 'image' as const,
    url,
    role: 'stylized_character_sheet',
  }));

  let targetUrl: URL | null = null;
  let falModelPath: string | null = null;
  let upstreamPayload: Record<string, unknown> = {};

  if (byokProvider === 'fal_ai') {
    falModelPath = resolveFalModelPath({
      platformSlug: 'seedance',
      seedanceVariant,
      hasFirstFrame: Boolean(safeFirstFrame),
    });
    targetUrl = validateAllowedUpstreamUrl(`https://queue.fal.run/${falModelPath}`);
    upstreamPayload = {
      prompt: compiledPrompt,
      aspect_ratio: wireAspectRatio,
      resolution: seedanceResolution,
      duration: String(clampedDuration),
      camera_fixed: Boolean(seedanceOptions?.cameraFixed),
      ...(safeFirstFrame ? { image_url: safeFirstFrame } : {}),
      ...(indexedReferences.length > 0 ? { indexed_references: indexedReferences } : {}),
    };
  } else {
    const baseArk = resolveSeedanceArkBaseUrl(seedanceRegion);
    targetUrl = validateAllowedUpstreamUrl(
      `${baseArk.origin}/api/v3/contents/generations/tasks`
    );
    const rawEndpoint =
      seedanceOptions?.endpointId?.trim() || providerConfig?.endpointId?.trim() || '';
    let modelId =
      seedanceVariant === 'seedance_lite'
        ? 'seedance-1-0-lite-t2v-250428'
        : 'seedance-1-0-pro-250528';
    if (rawEndpoint) {
      try {
        modelId = validateSeedanceEndpointOrThrow(rawEndpoint);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Invalid Seedance Endpoint ID.';
        return {
          ok: false,
          httpStatus: 400,
          error: msg,
          normalizedError: normalizeBifrostUpstreamError({
            status: 400,
            rawMessage: msg,
            providerLabel,
            extraSecrets: [apiKey],
          }),
        };
      }
    }
    const flags = [
      `--rs ${seedanceResolution}`,
      `--rt ${wireAspectRatio}`,
      `--dur ${clampedDuration}`,
      `--cf ${seedanceOptions?.cameraFixed ? 'true' : 'false'}`,
    ].join(' ');
    const contentItems: Array<Record<string, unknown>> = [
      { type: 'text', text: `${compiledPrompt} ${flags}`.trim() },
    ];
    if (safeFirstFrame) {
      contentItems.push({ type: 'image_url', image_url: { url: safeFirstFrame } });
    }
    for (const ref of indexedReferences) {
      contentItems.push({
        type: 'image_url',
        image_url: { url: ref.url },
        role: ref.tag,
      });
    }
    upstreamPayload = { model: modelId, content: contentItems };
  }

  if (!targetUrl) {
    const msg = 'Seedance sequence endpoint failed security allowlist check.';
    return {
      ok: false,
      httpStatus: 400,
      error: msg,
      normalizedError: normalizeBifrostUpstreamError({
        status: 400,
        rawMessage: msg,
        providerLabel,
      }),
    };
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(targetUrl.toString(), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeadersForProvider(byokProvider, apiKey),
      },
      body: JSON.stringify(upstreamPayload),
    });
  } catch (err) {
    const safeMsg = redactSecrets(
      err instanceof Error ? err.message : 'Unable to reach Seedance.',
      [apiKey]
    );
    return {
      ok: false,
      httpStatus: 502,
      error: `Sequence render dispatch failed: ${safeMsg}`,
      normalizedError: normalizeBifrostUpstreamError({
        status: 504,
        rawMessage: safeMsg,
        providerLabel,
        extraSecrets: [apiKey],
      }),
    };
  }

  if (!upstreamResponse.ok) {
    const safeErr = extractUpstreamErrorMessage(await upstreamResponse.text(), apiKey);
    const httpStatus =
      upstreamResponse.status === 401 ||
      upstreamResponse.status === 402 ||
      upstreamResponse.status === 403 ||
      upstreamResponse.status === 429 ||
      upstreamResponse.status === 400 ||
      upstreamResponse.status === 404
        ? upstreamResponse.status
        : 502;
    return {
      ok: false,
      httpStatus,
      error: safeErr,
      normalizedError: normalizeBifrostUpstreamError({
        status: upstreamResponse.status,
        rawMessage: safeErr,
        providerLabel,
        extraSecrets: [apiKey],
      }),
    };
  }

  let upstreamJson: unknown;
  try {
    upstreamJson = (await upstreamResponse.json()) as unknown;
  } catch (err) {
    console.warn(
      '[bifrost-server-adapters] invalid JSON from Seedance sequence:',
      redactSecrets(err instanceof Error ? err.message : 'invalid JSON', [apiKey])
    );
    return {
      ok: false,
      httpStatus: 502,
      error: 'Seedance accepted sequence request but returned unreadable JSON.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Unreadable JSON response',
        providerLabel,
      }),
    };
  }

  if (!isPlainRecord(upstreamJson)) {
    return {
      ok: false,
      httpStatus: 502,
      error: 'Unexpected response format from Seedance sequence API.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Unexpected response format',
        providerLabel,
      }),
    };
  }

  let providerJobId: string | null = null;
  let providerStatusUrl: string | null = null;
  if (byokProvider === 'fal_ai') {
    const reqId = typeof upstreamJson.request_id === 'string' ? upstreamJson.request_id.trim() : '';
    if (reqId) providerJobId = reqId;
    const validatedStatus =
      typeof upstreamJson.status_url === 'string'
        ? validateProviderHostUrl(upstreamJson.status_url, 'fal_ai')
        : null;
    providerStatusUrl =
      validatedStatus?.toString() ??
      (reqId && falModelPath
        ? (validateProviderHostUrl(
            `https://queue.fal.run/${falModelPath}/requests/${encodeURIComponent(reqId)}/status`,
            'fal_ai'
          )?.toString() ?? null)
        : null);
  } else {
    const taskId = typeof upstreamJson.id === 'string' ? upstreamJson.id.trim() : '';
    if (taskId) {
      providerJobId = taskId;
      const baseArk = resolveSeedanceArkBaseUrl(seedanceRegion);
      providerStatusUrl =
        validateProviderHostUrl(
          `${baseArk.origin}/api/v3/contents/generations/tasks/${encodeURIComponent(taskId)}`,
          'seedance'
        )?.toString() ?? null;
    }
  }

  if (!providerJobId) {
    return {
      ok: false,
      httpStatus: 502,
      error: 'Seedance did not return a trackable sequence job ID.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Missing sequence job ID',
        providerLabel,
      }),
    };
  }

  const ratePerSec = seedanceVariant === 'seedance_lite' ? 0.036 : 0.09;
  return {
    ok: true,
    providerJobId,
    providerStatusUrl,
    effectiveDurationSeconds: clampedDuration,
    effectiveDialectPayload: {
      ...(dialectPayload ?? {}),
      byokProvider,
      sequenceTopologyMode: 'single_pass_edl',
      wireAspectRatio,
      seedanceVariant,
      seedanceResolution,
      seedanceRegion,
      ...(falModelPath ? { falModelPath } : {}),
    },
    estimatedCostUsd: Number((ratePerSec * clampedDuration).toFixed(3)),
  };
}

export interface KlingElementRefInput {
  tag: string;
  name: string;
  frontalImageUrl: string | null;
  referenceImageUrls?: string[];
  voiceId?: string | null;
}

export interface DispatchKlingMultiPromptParams {
  byokProvider: 'kling' | 'fal_ai';
  apiKey: string;
  compiledPrompt: string;
  negativePrompt?: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  multiPrompt: ReadonlyArray<{
    index: number;
    durationSeconds: number;
    prompt: string;
  }>;
  elements?: ReadonlyArray<KlingElementRefInput>;
  firstFrameUrl?: string | null;
  lastFrameUrl?: string | null;
  dialectPayload?: Record<string, string>;
}

/**
 * Dispatches an async Kling `kling_multi_prompt` sequence render (15s–45s)
 * with up to 6 `multi_prompt[]` sub-prompts and up to 4 `@Element1..4` refs.
 * Never blocks on polling — returns immediately for `/api/forge/render/status`.
 */
export async function dispatchKlingMultiPromptRender(
  params: DispatchKlingMultiPromptParams
): Promise<DispatchBifrostRenderResult> {
  const {
    byokProvider,
    apiKey,
    compiledPrompt,
    negativePrompt,
    aspectRatio,
    durationSeconds,
    multiPrompt,
    elements,
    firstFrameUrl,
    lastFrameUrl,
    dialectPayload,
  } = params;

  const providerLabel = PROVIDER_DISPLAY_LABEL[byokProvider] ?? byokProvider;
  const clampedDuration = Math.min(
    45,
    Math.max(15, Math.round(Number.isFinite(durationSeconds) ? durationSeconds : 15))
  );
  const wireAspectRatio = aspectRatio === '2.35:1' ? '16:9' : aspectRatio;
  const safeFirstFrame = sanitizeSequencePublicHttpsUrl(firstFrameUrl);
  const safeLastFrame = sanitizeSequencePublicHttpsUrl(lastFrameUrl);

  const sanitizedMultiPrompt = multiPrompt.slice(0, 6).map((seg, i) => ({
    index: Number.isInteger(seg.index) && seg.index > 0 ? seg.index : i + 1,
    durationSeconds: Math.min(15, Math.max(3, Math.round(seg.durationSeconds || 4))),
    prompt: seg.prompt.trim().slice(0, 480),
  }));

  const sanitizedElements = (elements ?? []).slice(0, 4).map((el, i) => {
    const safeFrontal = sanitizeSequencePublicHttpsUrl(el.frontalImageUrl);
    const safeRefs = (el.referenceImageUrls ?? [])
      .map((u) => sanitizeSequencePublicHttpsUrl(u))
      .filter((u): u is string => u !== null)
      .slice(0, 3);
    return {
      tag: el.tag.trim() || `@Element${i + 1}`,
      name: el.name.trim().slice(0, 80),
      frontal_image_url: safeFrontal,
      reference_image_urls: safeRefs,
      voice_id: el.voiceId?.trim().slice(0, 120) || null,
    };
  });

  let targetUrl: URL | null = null;
  let falModelPath: string | null = null;
  let upstreamPayload: Record<string, unknown> = {};

  if (byokProvider === 'fal_ai') {
    falModelPath = resolveFalModelPath({
      platformSlug: 'kling',
      hasFirstFrame: Boolean(safeFirstFrame),
    });
    targetUrl = validateAllowedUpstreamUrl(`https://queue.fal.run/${falModelPath}`);
    upstreamPayload = {
      prompt: compiledPrompt,
      aspect_ratio: wireAspectRatio,
      duration: String(clampedDuration),
      ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
      ...(safeFirstFrame ? { image_url: safeFirstFrame } : {}),
      ...(safeLastFrame ? { tail_image_url: safeLastFrame } : {}),
      ...(sanitizedElements.length > 0 ? { elements: sanitizedElements } : {}),
      ...(sanitizedMultiPrompt.length > 0 ? { multi_prompt: sanitizedMultiPrompt } : {}),
    };
  } else {
    targetUrl = validateAllowedUpstreamUrl('https://api.klingai.com/v1/videos/text2video');
    upstreamPayload = {
      model_name: 'kling-v2-master',
      prompt: compiledPrompt,
      ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
      aspect_ratio: wireAspectRatio,
      duration: String(clampedDuration),
      ...(safeFirstFrame ? { image: safeFirstFrame } : {}),
      ...(safeLastFrame ? { image_tail: safeLastFrame } : {}),
      ...(sanitizedElements.length > 0 ? { elements: sanitizedElements } : {}),
      ...(sanitizedMultiPrompt.length > 0
        ? {
            multi_prompt: sanitizedMultiPrompt.map((seg) => ({
              index: seg.index,
              prompt: seg.prompt,
              duration: String(seg.durationSeconds),
            })),
          }
        : {}),
    };
  }

  if (!targetUrl) {
    const msg = 'Kling multi-prompt endpoint failed security allowlist check.';
    return {
      ok: false,
      httpStatus: 400,
      error: msg,
      normalizedError: normalizeBifrostUpstreamError({
        status: 400,
        rawMessage: msg,
        providerLabel,
      }),
    };
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(targetUrl.toString(), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        'Content-Type': 'application/json',
        ...buildAuthHeadersForProvider(byokProvider, apiKey),
      },
      body: JSON.stringify(upstreamPayload),
    });
  } catch (err) {
    const safeMsg = redactSecrets(
      err instanceof Error ? err.message : 'Unable to reach Kling.',
      [apiKey]
    );
    return {
      ok: false,
      httpStatus: 502,
      error: `Kling multi-prompt dispatch failed: ${safeMsg}`,
      normalizedError: normalizeBifrostUpstreamError({
        status: 504,
        rawMessage: safeMsg,
        providerLabel,
        extraSecrets: [apiKey],
      }),
    };
  }

  if (!upstreamResponse.ok) {
    const safeErr = extractUpstreamErrorMessage(await upstreamResponse.text(), apiKey);
    const httpStatus =
      upstreamResponse.status === 401 ||
      upstreamResponse.status === 402 ||
      upstreamResponse.status === 403 ||
      upstreamResponse.status === 429 ||
      upstreamResponse.status === 400 ||
      upstreamResponse.status === 404
        ? upstreamResponse.status
        : 502;
    return {
      ok: false,
      httpStatus,
      error: safeErr,
      normalizedError: normalizeBifrostUpstreamError({
        status: upstreamResponse.status,
        rawMessage: safeErr,
        providerLabel,
        extraSecrets: [apiKey],
      }),
    };
  }

  let upstreamJson: unknown;
  try {
    upstreamJson = (await upstreamResponse.json()) as unknown;
  } catch (err) {
    console.warn(
      '[bifrost-server-adapters] invalid JSON from Kling multi-prompt:',
      redactSecrets(err instanceof Error ? err.message : 'invalid JSON', [apiKey])
    );
    return {
      ok: false,
      httpStatus: 502,
      error: 'Kling accepted multi-prompt request but returned unreadable JSON.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Unreadable JSON response',
        providerLabel,
      }),
    };
  }

  if (!isPlainRecord(upstreamJson)) {
    return {
      ok: false,
      httpStatus: 502,
      error: 'Unexpected response format from Kling multi-prompt API.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Unexpected response format',
        providerLabel,
      }),
    };
  }

  let providerJobId: string | null = null;
  let providerStatusUrl: string | null = null;
  if (byokProvider === 'fal_ai') {
    const reqId = typeof upstreamJson.request_id === 'string' ? upstreamJson.request_id.trim() : '';
    if (reqId) providerJobId = reqId;
    const validatedStatus =
      typeof upstreamJson.status_url === 'string'
        ? validateProviderHostUrl(upstreamJson.status_url, 'fal_ai')
        : null;
    providerStatusUrl =
      validatedStatus?.toString() ??
      (reqId && falModelPath
        ? (validateProviderHostUrl(
            `https://queue.fal.run/${falModelPath}/requests/${encodeURIComponent(reqId)}/status`,
            'fal_ai'
          )?.toString() ?? null)
        : null);
  } else {
    const dataObj = isPlainRecord(upstreamJson.data) ? upstreamJson.data : null;
    const taskId =
      (dataObj && typeof dataObj.task_id === 'string' ? dataObj.task_id.trim() : null) ??
      (typeof upstreamJson.task_id === 'string' ? upstreamJson.task_id.trim() : null) ??
      (typeof upstreamJson.id === 'string' ? upstreamJson.id.trim() : null);
    if (taskId) {
      providerJobId = taskId;
      providerStatusUrl =
        validateProviderHostUrl(
          `https://api.klingai.com/v1/videos/text2video/${encodeURIComponent(taskId)}`,
          'kling'
        )?.toString() ?? null;
    }
  }

  if (!providerJobId) {
    return {
      ok: false,
      httpStatus: 502,
      error: 'Kling did not return a trackable multi-prompt job ID.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Missing multi-prompt job ID',
        providerLabel,
      }),
    };
  }

  return {
    ok: true,
    providerJobId,
    providerStatusUrl,
    effectiveDurationSeconds: clampedDuration,
    effectiveDialectPayload: {
      ...(dialectPayload ?? {}),
      byokProvider,
      sequenceTopologyMode: 'kling_multi_prompt',
      wireAspectRatio,
      ...(falModelPath ? { falModelPath } : {}),
    },
    estimatedCostUsd: Number((0.07 * clampedDuration).toFixed(3)),
  };
}
