/**
 * Server-only Bifrost 2.0 multi-engine render, status-poll, and key-verification adapters.
 * Enforces strict anti-SSRF host allowlisting, header-only auth, redirect: 'error', and secret redaction.
 */
import { randomUUID } from 'node:crypto';
import { redactSecrets, validateAllowedMediaDownloadUrl, validateAllowedUpstreamUrl } from '@/lib/forge/byok-crypto';
import { validateComfyEndpointUrl } from '@/lib/forge/comfy-bridge-protocol';
import {
  getUnlockedEnginesForProvider,
  isValidSeedanceEndpointId,
  normalizeBifrostUpstreamError,
} from '@/lib/forge/bifrost-engines';
import {
  parseGcpServiceAccountJson,
  exchangeVertexAccessToken,
  submitVertexVeoLitePrediction,
  pollVertexVeoLiteOperation,
} from '@/lib/forge/vertex-veo-jwt';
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
  | 'runware'
  | 'vertex_veo'
  | 'gemini_veo'
  | 'fal_ai'
  | 'seedance'
  | 'kling'
  | 'luma'
  | 'higgsfield'
  | 'runway'
  | 'hailuo';

const RENDER_PROVIDER_SET = new Set<RenderCapableByokProvider>([
  'runware',
  'vertex_veo',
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
  runware: new Set(['api.runware.ai']),
  vertex_veo: new Set(['us-central1-aiplatform.googleapis.com', 'oauth2.googleapis.com']),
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
  runware: 'Runware Wholesale Hub',
  vertex_veo: 'Vertex Veo 3.1 Lite',
  groq: 'Groq Free Brain',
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
  comfyui: 'ComfyUI / Modal',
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

export function cleanFalApiKey(rawKey: string): string {
  return rawKey.trim().replace(/^(?:Key|Bearer)\s+/i, '').trim();
}

export function cleanBearerApiKey(rawKey: string): string {
  return rawKey.trim().replace(/^Bearer\s+/i, '').trim();
}

export function shouldMuteNativeVideoAudio(params: {
  hasLockedA1Voice?: boolean;
  dialogueDeliveryMode?: string | null;
  explicitAudio?: boolean;
}): boolean {
  if (params.hasLockedA1Voice === true) return true;
  if (params.explicitAudio === false) return true;
  const mode = (params.dialogueDeliveryMode ?? '').trim().toLowerCase();
  return (
    mode === 'telepathy_closed_mouth' ||
    mode === 'offscreen_vo' ||
    mode === 'silent_visual'
  );
}

/**
 * Strictly validates a fal.ai queue control URL (`status_url`, `response_url`, `cancel_url`).
 * Allows ONLY `https://queue.fal.run` origin with zero credentials, custom ports, or SSRF hosts.
 */
export function validateFalQueueControlUrl(rawUrl: string): URL | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed) || trimmed.includes('\\')) {
    return null;
  }
  const parsed = validateAllowedUpstreamUrl(trimmed);
  if (!parsed) return null;
  if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'queue.fal.run') {
    return null;
  }
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== '443') return null;
  return parsed;
}

function isSafePublicWebhookUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1024 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      isBlockedHostnameOrIp(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch (err) {
    void err;
    return null;
  }
}

function resolveRunwareDimensions(
  aspectRatio: AspectRatio,
  resolution?: string
): { width: number; height: number } {
  const isHd = resolution === '1080p';
  const isDraft = resolution === '480p' || resolution === '360p';
  if (aspectRatio === '9:16') {
    return isHd ? { width: 1080, height: 1920 } : isDraft ? { width: 480, height: 854 } : { width: 720, height: 1280 };
  }
  if (aspectRatio === '1:1') {
    return isHd ? { width: 1080, height: 1080 } : isDraft ? { width: 512, height: 512 } : { width: 768, height: 768 };
  }
  if (aspectRatio === '4:3') {
    return isHd ? { width: 1440, height: 1080 } : isDraft ? { width: 640, height: 480 } : { width: 960, height: 720 };
  }
  if (aspectRatio === '2.35:1') {
    return isHd ? { width: 1920, height: 816 } : isDraft ? { width: 848, height: 360 } : { width: 1280, height: 544 };
  }
  return isHd ? { width: 1920, height: 1080 } : isDraft ? { width: 854, height: 480 } : { width: 1280, height: 720 };
}

export interface BuildRunwareVideoPayloadParams {
  taskUUID?: string;
  model?: string;
  platformSlug?: OdinPlatformSlug;
  compiledPrompt: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  resolution?: string;
  firstFrameUrl?: string | null;
  lastFrameUrl?: string | null;
  referenceImageUrls?: ReadonlyArray<string>;
  draftId?: string | null;
  promoteFromDraft?: boolean;
  shouldGenerateAudio?: boolean;
  hasLockedA1Voice?: boolean;
  dialogueDeliveryMode?: string | null;
  webhookURL?: string | null;
}

export interface RunwareVideoInferenceTask {
  taskType: 'videoInference';
  taskUUID: string;
  model: string;
  positivePrompt: string;
  duration: number;
  width: number;
  height: number;
  deliveryMethod: 'async';
  includeCost: true;
  settings: {
    audio: boolean;
  };
  webhookURL?: string;
  frameImages?: Array<{ inputImage: string; frame: 'first' | 'last' }>;
  referenceImages?: string[];
  inputs?: { draftId: string };
}

export function buildRunwareVideoInferencePayload(
  params: BuildRunwareVideoPayloadParams
): RunwareVideoInferenceTask[] {
  const taskUUID =
    typeof params.taskUUID === 'string' && params.taskUUID.trim()
      ? params.taskUUID.trim()
      : randomUUID();
  const explicitModel =
    typeof params.model === 'string' && /^[a-z0-9._:@/-]{3,96}$/i.test(params.model.trim())
      ? params.model.trim()
      : '';
  const draftId =
    typeof params.draftId === 'string' && params.draftId.trim()
      ? params.draftId.trim().slice(0, 120)
      : '';

  const model =
    params.promoteFromDraft || Boolean(draftId)
      ? 'bytedance:seedance@2.5'
      : explicitModel ||
        (params.platformSlug === 'kling'
          ? 'klingai:kling@3.0-pro'
          : params.platformSlug === 'hailuo'
            ? 'pixverse:pixverse@7'
            : 'bytedance:seedance@2.6-flash');

  const duration = Math.min(15, Math.max(4, Math.round(Number.isFinite(params.durationSeconds) ? params.durationSeconds : 5)));
  const { width, height } = resolveRunwareDimensions(params.aspectRatio, params.resolution);
  const muted = shouldMuteNativeVideoAudio({
    hasLockedA1Voice: params.hasLockedA1Voice,
    dialogueDeliveryMode: params.dialogueDeliveryMode,
    explicitAudio: params.shouldGenerateAudio,
  });
  const safeWebhook = isSafePublicWebhookUrl(params.webhookURL);

  const frameImages: Array<{ inputImage: string; frame: 'first' | 'last' }> = [];
  if (params.firstFrameUrl && isSafeExternalHttpUrl(params.firstFrameUrl)) {
    frameImages.push({ inputImage: params.firstFrameUrl.trim(), frame: 'first' });
  }
  if (params.lastFrameUrl && isSafeExternalHttpUrl(params.lastFrameUrl)) {
    frameImages.push({ inputImage: params.lastFrameUrl.trim(), frame: 'last' });
  }

  const referenceImages = (params.referenceImageUrls ?? [])
    .filter((u): u is string => typeof u === 'string' && isSafeExternalHttpUrl(u))
    .map((u) => u.trim())
    .slice(0, 6);

  const task: RunwareVideoInferenceTask = {
    taskType: 'videoInference',
    taskUUID,
    model,
    positivePrompt: params.compiledPrompt.trim().slice(0, 4000),
    duration,
    width,
    height,
    deliveryMethod: 'async',
    includeCost: true,
    settings: {
      audio: !muted,
    },
    ...(safeWebhook ? { webhookURL: safeWebhook } : {}),
    ...(frameImages.length > 0 ? { frameImages } : {}),
    ...(referenceImages.length > 0 ? { referenceImages } : {}),
    ...(draftId ? { inputs: { draftId } } : {}),
  };

  return [task];
}

export async function submitRunwareVideoTask(params: {
  apiKey: string;
  tasks: RunwareVideoInferenceTask[];
}): Promise<
  | { ok: true; taskUUID: string; model: string; estimatedCostUsd: number }
  | { ok: false; status: number; error: string }
> {
  const cleanKey = cleanBearerApiKey(params.apiKey);
  const endpoint = validateAllowedUpstreamUrl('https://api.runware.ai/v1');
  if (!endpoint) {
    return { ok: false, status: 400, error: 'Runware endpoint failed allowlist check.' };
  }
  const firstTask = params.tasks[0];
  if (!firstTask) {
    return { ok: false, status: 400, error: 'Runware payload requires at least one task.' };
  }

  let response: Response;
  try {
    response = await fetch(endpoint.toString(), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cleanKey}`,
      },
      body: JSON.stringify(params.tasks),
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: redactSecrets(
        err instanceof Error ? err.message : 'Unable to reach Runware API.',
        [cleanKey]
      ),
    };
  }

  if (!response.ok) {
    const rawErr = await response.text().catch(() => '');
    const status =
      response.status === 400 ||
      response.status === 401 ||
      response.status === 402 ||
      response.status === 403 ||
      response.status === 429
        ? response.status
        : 502;
    return {
      ok: false,
      status,
      error: extractUpstreamErrorMessage(rawErr, cleanKey),
    };
  }

  const json = (await response.json().catch(() => null)) as unknown;
  if (isPlainRecord(json) && Array.isArray(json.errors) && json.errors.length > 0) {
    const firstErr = isPlainRecord(json.errors[0]) ? json.errors[0] : null;
    const msg =
      (firstErr && typeof firstErr.message === 'string' ? firstErr.message : null) ??
      'Runware rejected the video inference task.';
    return { ok: false, status: 400, error: redactSecrets(msg, [cleanKey]).slice(0, 320) };
  }

  const modelRate = firstTask.model.includes('kling')
    ? 0.07
    : firstTask.model.includes('pixverse')
      ? 0.045
      : 0.035;
  return {
    ok: true,
    taskUUID: firstTask.taskUUID,
    model: firstTask.model,
    estimatedCostUsd: Number((modelRate * firstTask.duration).toFixed(3)),
  };
}

export async function pollRunwareVideoTask(params: {
  apiKey: string;
  taskUUID: string;
}): Promise<
  | { kind: 'running' }
  | { kind: 'succeeded'; videoUrl: string; costUsd: number | null }
  | { kind: 'failed'; error: string }
> {
  const cleanKey = cleanBearerApiKey(params.apiKey);
  const endpoint = validateAllowedUpstreamUrl('https://api.runware.ai/v1');
  if (!endpoint) {
    return { kind: 'failed', error: 'Runware poll endpoint failed allowlist check.' };
  }

  let response: Response;
  try {
    response = await fetch(endpoint.toString(), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12_000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cleanKey}`,
      },
      body: JSON.stringify([{ taskType: 'getResponse', taskUUID: params.taskUUID.trim() }]),
    });
  } catch (err) {
    console.warn(
      '[bifrost-server-adapters] Runware poll timeout:',
      redactSecrets(err instanceof Error ? err.message : 'timeout', [cleanKey])
    );
    return { kind: 'running' };
  }

  if (!response.ok) {
    if (TRANSIENT_HTTP_STATUSES.has(response.status)) {
      return { kind: 'running' };
    }
    const rawErr = await response.text().catch(() => '');
    return { kind: 'failed', error: extractUpstreamErrorMessage(rawErr, cleanKey) };
  }

  const json = (await response.json().catch(() => null)) as unknown;
  if (!isPlainRecord(json)) return { kind: 'running' };

  if (Array.isArray(json.errors) && json.errors.length > 0) {
    const firstErr = isPlainRecord(json.errors[0]) ? json.errors[0] : null;
    const msg =
      (firstErr && typeof firstErr.message === 'string' ? firstErr.message : null) ??
      'Runware render failed.';
    return { kind: 'failed', error: redactSecrets(msg, [cleanKey]).slice(0, 320) };
  }

  const dataArr = Array.isArray(json.data) ? json.data : [];
  const item = dataArr.find((entry) => isPlainRecord(entry)) as Record<string, unknown> | undefined;
  if (!item) return { kind: 'running' };

  const statusRaw = typeof item.status === 'string' ? item.status.toLowerCase() : '';
  if (statusRaw === 'failed' || statusRaw === 'error') {
    const errMsg = typeof item.error === 'string' ? item.error : 'Runware render failed.';
    return { kind: 'failed', error: redactSecrets(errMsg, [cleanKey]).slice(0, 320) };
  }

  const rawVideoUrl =
    typeof item.videoURL === 'string'
      ? item.videoURL.trim()
      : typeof item.videoUrl === 'string'
        ? item.videoUrl.trim()
        : '';
  if (!rawVideoUrl) return { kind: 'running' };

  const validated = validateAllowedMediaDownloadUrl(rawVideoUrl);
  if (!validated) {
    return {
      kind: 'failed',
      error: 'Runware completed with a video URL outside the allowed media hosts.',
    };
  }

  const costUsd =
    typeof item.cost === 'number' && Number.isFinite(item.cost) && item.cost >= 0
      ? Number(item.cost.toFixed(5))
      : null;

  return { kind: 'succeeded', videoUrl: validated.toString(), costUsd };
}

export async function submitRunwareLipsyncTask(params: {
  apiKey: string;
  taskUUID?: string;
  sourceVideoUrl: string;
  audioStemUrl: string;
  prompt?: string;
  webhookURL?: string | null;
}): Promise<
  | { ok: true; taskUUID: string; model: string }
  | { ok: false; status: number; error: string }
> {
  const cleanKey = cleanBearerApiKey(params.apiKey);
  const endpoint = validateAllowedUpstreamUrl('https://api.runware.ai/v1');
  if (!endpoint) {
    return { ok: false, status: 400, error: 'Runware endpoint failed allowlist check.' };
  }
  const safeVideo = validateAllowedMediaDownloadUrl(params.sourceVideoUrl);
  const safeAudio = validateAllowedMediaDownloadUrl(params.audioStemUrl);
  if (!safeVideo || !safeAudio) {
    return {
      ok: false,
      status: 400,
      error: 'Lipsync source video and audio stem must be valid allowed HTTPS/R2 URLs.',
    };
  }
  const taskUUID =
    typeof params.taskUUID === 'string' && params.taskUUID.trim()
      ? params.taskUUID.trim()
      : randomUUID();
  const safeWebhook = isSafePublicWebhookUrl(params.webhookURL);
  const model = 'prunaai:p-video@2-pro-lipsync';
  const bodyPayload = [
    {
      taskType: 'videoInference',
      taskUUID,
      model,
      positivePrompt: (params.prompt ?? 'Natural studio lipsync aligned to locked voice stem').slice(0, 1000),
      deliveryMethod: 'async',
      includeCost: true,
      inputs: {
        video: safeVideo.toString(),
        audio: safeAudio.toString(),
      },
      ...(safeWebhook ? { webhookURL: safeWebhook } : {}),
    },
  ];

  let response: Response;
  try {
    response = await fetch(endpoint.toString(), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cleanKey}`,
      },
      body: JSON.stringify(bodyPayload),
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: redactSecrets(
        err instanceof Error ? err.message : 'Unable to reach Runware lipsync API.',
        [cleanKey]
      ),
    };
  }

  if (!response.ok) {
    const rawErr = await response.text().catch(() => '');
    return {
      ok: false,
      status: response.status >= 400 && response.status < 500 ? response.status : 502,
      error: extractUpstreamErrorMessage(rawErr, cleanKey),
    };
  }

  return { ok: true, taskUUID, model };
}

export interface BuildFalQueueSubmitParams {
  platformSlug: OdinPlatformSlug;
  compiledPrompt: string;
  negativePrompt?: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  resolution?: string;
  seedanceVariant?: SeedanceRenderOptions['variant'];
  cameraFixed?: boolean;
  providerConfig?: ByokProviderConfig;
  firstFrameUrl?: string | null;
  lastFrameUrl?: string | null;
  referenceImageUrls?: ReadonlyArray<string>;
  motionReferenceVideoUrl?: string | null;
  isMotionControl?: boolean;
  multiPrompt?: ReadonlyArray<{ index?: number; durationSeconds: number; prompt: string }>;
  elements?: ReadonlyArray<KlingElementRefInput>;
  indexedReferences?: ReadonlyArray<{
    tag: string;
    type: 'image' | 'video' | 'audio';
    url: string;
    role: string;
  }>;
  draftId?: string | null;
  editMode?: OdinTakeEditMode | null;
  editInstruction?: string | null;
  parentPreviewVideoUrl?: string | null;
  hasLockedA1Voice?: boolean;
  dialogueDeliveryMode?: string | null;
  generateAudio?: boolean;
}

export interface FalQueueSubmitSpec {
  modelPath: string;
  submitUrl: string;
  payload: Record<string, unknown>;
  effectiveDurationSeconds: number;
  estimatedRateUsdPerSec: number;
}

export function buildFalQueueSubmitSpec(
  params: BuildFalQueueSubmitParams
): FalQueueSubmitSpec {
  const {
    platformSlug,
    compiledPrompt,
    negativePrompt,
    aspectRatio,
    durationSeconds,
    resolution,
    cameraFixed,
    providerConfig,
    firstFrameUrl,
    lastFrameUrl,
    referenceImageUrls,
    motionReferenceVideoUrl,
    isMotionControl,
    multiPrompt,
    elements,
    indexedReferences,
    draftId,
    editMode,
    editInstruction,
    parentPreviewVideoUrl,
    hasLockedA1Voice,
    dialogueDeliveryMode,
    generateAudio,
  } = params;

  const isStandard50Ref =
    providerConfig?.falTier === 'standard_50ref' ||
    providerConfig?.tier === 'standard_50ref';
  const safeRefImgs = (referenceImageUrls ?? [])
    .filter((u): u is string => typeof u === 'string' && isSafeExternalHttpUrl(u))
    .map((u) => u.trim())
    .slice(0, isStandard50Ref ? 16 : 6);
  const safeFirstFrame =
    firstFrameUrl && isSafeExternalHttpUrl(firstFrameUrl) ? firstFrameUrl.trim() : null;
  const safeLastFrame =
    lastFrameUrl && isSafeExternalHttpUrl(lastFrameUrl) ? lastFrameUrl.trim() : null;
  const safeMotionVideo =
    motionReferenceVideoUrl && isSafeExternalHttpUrl(motionReferenceVideoUrl)
      ? motionReferenceVideoUrl.trim()
      : null;
  const muted = shouldMuteNativeVideoAudio({
    hasLockedA1Voice,
    dialogueDeliveryMode,
    explicitAudio: generateAudio,
  });

  if (platformSlug === 'seedance') {
    const dur: 5 | 10 = durationSeconds >= 8 ? 10 : 5;
    const basePrefix = isStandard50Ref
      ? 'bytedance/seedance-2.5'
      : 'bytedance/seedance-2.5-flash';
    const mode =
      safeRefImgs.length > 0 && !safeFirstFrame
        ? 'reference-to-video'
        : safeFirstFrame
          ? 'image-to-video'
          : 'text-to-video';
    const modelPath = `${basePrefix}/${mode}`;
    const ratioForSeedance = aspectRatio === '2.35:1' ? '21:9' : aspectRatio;
    const resolvedRes = isStandard50Ref ? '1080p' : resolution === '480p' ? '480p' : '720p';
    return {
      modelPath,
      submitUrl: `https://queue.fal.run/${modelPath}`,
      effectiveDurationSeconds: dur,
      estimatedRateUsdPerSec: isStandard50Ref ? 0.12 : 0.055,
      payload: {
        prompt: compiledPrompt,
        aspect_ratio: ratioForSeedance,
        resolution: resolvedRes,
        duration: String(dur),
        camera_fixed: Boolean(cameraFixed),
        ...(safeFirstFrame ? { image_url: safeFirstFrame } : {}),
        ...(safeRefImgs.length > 0 && mode === 'reference-to-video'
          ? { reference_image_urls: safeRefImgs }
          : {}),
        ...(indexedReferences && indexedReferences.length > 0
          ? { indexed_references: indexedReferences }
          : {}),
        ...(draftId ? { draft_id: draftId } : {}),
      },
    };
  }

  if (platformSlug === 'luma') {
    const effDur = durationSeconds >= 7 ? 9 : 5;
    const modelPath = safeFirstFrame
      ? 'fal-ai/luma-dream-machine/ray-2/image-to-video'
      : 'fal-ai/luma-dream-machine/ray-2';
    return {
      modelPath,
      submitUrl: `https://queue.fal.run/${modelPath}`,
      effectiveDurationSeconds: effDur,
      estimatedRateUsdPerSec: 0.06,
      payload: {
        prompt: compiledPrompt,
        aspect_ratio: aspectRatio === '2.35:1' ? '21:9' : aspectRatio,
        duration: effDur === 9 ? '9s' : '5s',
        ...(safeFirstFrame ? { image_url: safeFirstFrame } : {}),
        ...(safeLastFrame ? { end_image_url: safeLastFrame } : {}),
      },
    };
  }

  if (platformSlug === 'hailuo') {
    const modelPath = safeFirstFrame
      ? 'fal-ai/minimax/video-01/image-to-video'
      : 'fal-ai/minimax/video-01';
    return {
      modelPath,
      submitUrl: `https://queue.fal.run/${modelPath}`,
      effectiveDurationSeconds: 6,
      estimatedRateUsdPerSec: 0.045,
      payload: {
        prompt: compiledPrompt,
        ...(safeFirstFrame ? { image_url: safeFirstFrame } : {}),
      },
    };
  }

  // Kling (including Motion Control, Stateful Edit, and multi_prompt shot_type: 'customize')
  const isKlingStatefulEdit =
    (editMode === 'surgical_edit' || editMode === 'extend') &&
    Boolean(parentPreviewVideoUrl && isSafeExternalHttpUrl(parentPreviewVideoUrl));
  if (isKlingStatefulEdit) {
    const effDur = durationSeconds >= 8 ? 10 : 5;
    const modelPath = 'fal-ai/kling/v4/video-to-video/edit';
    return {
      modelPath,
      submitUrl: `https://queue.fal.run/${modelPath}`,
      effectiveDurationSeconds: effDur,
      estimatedRateUsdPerSec: muted ? 0.07 : 0.11,
      payload: {
        prompt: editInstruction?.trim() || compiledPrompt,
        video_url: parentPreviewVideoUrl!.trim(),
        aspect_ratio: aspectRatio === '2.35:1' ? '16:9' : aspectRatio,
        duration: String(effDur),
        generate_audio: !muted,
        ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
        ...(elements && elements.length > 0 ? { elements } : {}),
      },
    };
  }

  if (isMotionControl || (safeMotionVideo && safeFirstFrame)) {
    const effDur = Math.min(15, Math.max(5, Math.round(durationSeconds || 5)));
    const modelPath = 'fal-ai/kling-video/v3/pro/motion-control';
    return {
      modelPath,
      submitUrl: `https://queue.fal.run/${modelPath}`,
      effectiveDurationSeconds: effDur,
      estimatedRateUsdPerSec: 0.09,
      payload: {
        prompt: compiledPrompt,
        ...(safeFirstFrame ? { image_url: safeFirstFrame } : {}),
        ...(safeMotionVideo ? { video_url: safeMotionVideo } : {}),
        character_orientation: 'video',
        generate_audio: !muted,
        ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
      },
    };
  }

  const sanitizedMultiPrompt = (multiPrompt ?? []).slice(0, 6).map((seg, idx) => ({
    index: typeof seg.index === 'number' && seg.index > 0 ? seg.index : idx + 1,
    duration: String(Math.min(15, Math.max(3, Math.round(seg.durationSeconds || 4)))),
    prompt: seg.prompt.trim().slice(0, 480),
  }));
  const isMultiPrompt = sanitizedMultiPrompt.length > 0;
  const effDur = isMultiPrompt
    ? Math.min(
        45,
        Math.max(
          5,
          sanitizedMultiPrompt.reduce((sum, s) => sum + Number(s.duration), 0)
        )
      )
    : durationSeconds >= 8
      ? 10
      : 5;
  const modelPath = safeFirstFrame
    ? 'fal-ai/kling-video/v3/pro/image-to-video'
    : 'fal-ai/kling-video/v3/pro/text-to-video';

  // On Kling multi_prompt (shot_type: 'customize'), strictly OMIT root `prompt` and `end_image_url` / `tail_image_url`!
  const payload: Record<string, unknown> = isMultiPrompt
    ? {
        shot_type: 'customize',
        multi_prompt: sanitizedMultiPrompt,
        aspect_ratio: aspectRatio === '2.35:1' ? '16:9' : aspectRatio,
        duration: String(effDur),
        generate_audio: !muted,
        ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
        ...(safeFirstFrame ? { image_url: safeFirstFrame } : {}),
        ...(elements && elements.length > 0 ? { elements } : {}),
      }
    : {
        prompt: compiledPrompt,
        aspect_ratio: aspectRatio === '2.35:1' ? '16:9' : aspectRatio,
        duration: String(effDur),
        generate_audio: !muted,
        ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
        ...(safeFirstFrame ? { image_url: safeFirstFrame } : {}),
        ...(safeLastFrame ? { tail_image_url: safeLastFrame } : {}),
        ...(elements && elements.length > 0 ? { elements } : {}),
        ...(safeMotionVideo ? { motion_reference_video_url: safeMotionVideo } : {}),
      };

  return {
    modelPath,
    submitUrl: `https://queue.fal.run/${modelPath}`,
    effectiveDurationSeconds: effDur,
    estimatedRateUsdPerSec: muted ? 0.07 : 0.11,
    payload,
  };
}

export function resolveFalModelPath(params: {
  platformSlug: OdinPlatformSlug;
  seedanceVariant?: SeedanceRenderOptions['variant'];
  hasFirstFrame: boolean;
  providerConfig?: ByokProviderConfig;
  hasReferenceImages?: boolean;
}): string {
  const { platformSlug, hasFirstFrame, providerConfig, hasReferenceImages } = params;
  if (platformSlug === 'seedance') {
    const isStandard50Ref =
      providerConfig?.falTier === 'standard_50ref' ||
      providerConfig?.tier === 'standard_50ref';
    const prefix = isStandard50Ref
      ? 'bytedance/seedance-2.5'
      : 'bytedance/seedance-2.5-flash';
    const mode =
      hasReferenceImages && !hasFirstFrame
        ? 'reference-to-video'
        : hasFirstFrame
          ? 'image-to-video'
          : 'text-to-video';
    return `${prefix}/${mode}`;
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
    ? 'fal-ai/kling-video/v3/pro/image-to-video'
    : 'fal-ai/kling-video/v3/pro/text-to-video';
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
    return { 'x-goog-api-key': apiKey.trim() };
  }
  if (provider === 'fal_ai' || provider === 'hailuo' || provider === 'higgsfield') {
    return { Authorization: `Key ${cleanFalApiKey(apiKey)}` };
  }
  if (provider === 'runway') {
    return {
      Authorization: `Bearer ${cleanBearerApiKey(apiKey)}`,
      'X-Runway-Version': '2024-11-06',
    };
  }
  return { Authorization: `Bearer ${cleanBearerApiKey(apiKey)}` };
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
  hasLockedA1Voice?: boolean;
  dialogueDeliveryMode?: string | null;
  isMotionControl?: boolean;
  generateAudio?: boolean;
  webhookURL?: string | null;
}

export type DispatchBifrostRenderResult =
  | {
      ok: true;
      providerJobId: string;
      providerStatusUrl: string | null;
      effectiveDurationSeconds: number;
      effectiveDialectPayload: Record<string, string>;
      estimatedCostUsd: number;
      providerMeta?: Record<string, unknown>;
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
  let falRateUsdPerSec: number | null = null;

  if (byokProvider === 'runware') {
    const rwTasks = buildRunwareVideoInferencePayload({
      model: providerConfig?.runwareDefaultModel,
      platformSlug,
      compiledPrompt,
      aspectRatio,
      durationSeconds,
      resolution: platformSlug === 'seedance' ? seedanceResolution : geminiResolution,
      firstFrameUrl,
      lastFrameUrl,
      referenceImageUrls,
      draftId: cortexNativeExtras?.draftId ?? null,
      promoteFromDraft: Boolean(cortexNativeExtras?.draftId),
      shouldGenerateAudio: params.generateAudio,
      hasLockedA1Voice: params.hasLockedA1Voice,
      dialogueDeliveryMode: params.dialogueDeliveryMode,
      webhookURL: params.webhookURL ?? null,
    });
    const rwRes = await submitRunwareVideoTask({ apiKey, tasks: rwTasks });
    if (!rwRes.ok) {
      return {
        ok: false,
        httpStatus: rwRes.status,
        error: rwRes.error,
        normalizedError: normalizeBifrostUpstreamError({
          status: rwRes.status,
          rawMessage: rwRes.error,
          providerLabel,
          extraSecrets: [apiKey],
        }),
      };
    }
    return {
      ok: true,
      providerJobId: rwRes.taskUUID,
      providerStatusUrl: null,
      effectiveDurationSeconds: rwTasks[0]?.duration ?? durationSeconds,
      effectiveDialectPayload: {
        ...dialectPayload,
        byokProvider: 'runware',
        runwareModel: rwRes.model,
        runwareTaskUUID: rwRes.taskUUID,
      },
      estimatedCostUsd: rwRes.estimatedCostUsd,
      providerMeta: {
        provider: 'runware',
        taskUUID: rwRes.taskUUID,
        model: rwRes.model,
        audioEnabled: rwTasks[0]?.settings.audio ?? false,
      },
    };
  }

  if (byokProvider === 'vertex_veo') {
    let sa;
    try {
      sa = parseGcpServiceAccountJson(apiKey, providerConfig?.gcpLocation);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid GCP Service Account JSON.';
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
    const muted = shouldMuteNativeVideoAudio({
      hasLockedA1Voice: params.hasLockedA1Voice,
      dialogueDeliveryMode: params.dialogueDeliveryMode,
      explicitAudio: params.generateAudio,
    });
    const vertexRes = await submitVertexVeoLitePrediction({
      sa,
      prompt: compiledPrompt,
      aspectRatio,
      resolution: geminiResolution === '1080p' ? '1080p' : '720p',
      durationSeconds,
      generateAudio: !muted,
      firstFrameUrl,
      lastFrameUrl,
    });
    if (!vertexRes.ok) {
      return {
        ok: false,
        httpStatus: vertexRes.status,
        error: vertexRes.error,
        normalizedError: normalizeBifrostUpstreamError({
          status: vertexRes.status,
          rawMessage: vertexRes.error,
          providerLabel,
          extraSecrets: [apiKey],
        }),
      };
    }
    return {
      ok: true,
      providerJobId: vertexRes.operationName,
      providerStatusUrl: null,
      effectiveDurationSeconds: vertexRes.normalizedDurationSeconds,
      effectiveDialectPayload: {
        ...dialectPayload,
        byokProvider: 'vertex_veo',
        gcpProjectId: sa.projectId,
        gcpLocation: sa.location,
        resolution: vertexRes.normalizedResolution,
        aspectRatio: vertexRes.normalizedAspectRatio,
      },
      estimatedCostUsd: vertexRes.estimatedCostUsd,
      providerMeta: {
        provider: 'vertex_veo',
        operationName: vertexRes.operationName,
        gcpProjectId: sa.projectId,
        gcpLocation: sa.location,
        model: 'veo-3.1-lite-generate-001',
        generateAudio: !muted,
      },
    };
  }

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
    const falSpec = buildFalQueueSubmitSpec({
      platformSlug,
      compiledPrompt,
      negativePrompt,
      aspectRatio,
      durationSeconds:
        platformSlug === 'seedance' && seedanceOptions?.durationSeconds
          ? seedanceOptions.durationSeconds
          : durationSeconds,
      resolution: platformSlug === 'seedance' ? seedanceResolution : geminiResolution,
      seedanceVariant,
      cameraFixed: seedanceOptions?.cameraFixed,
      providerConfig,
      firstFrameUrl,
      lastFrameUrl,
      referenceImageUrls,
      motionReferenceVideoUrl: cortexNativeExtras?.motionReferenceVideoUrl ?? null,
      isMotionControl: params.isMotionControl,
      multiPrompt: cortexNativeExtras?.multiPrompt,
      elements: cortexNativeExtras?.elements?.map((el) => ({
        tag: el.tag,
        name: el.name,
        frontalImageUrl: el.frontal_image_url,
        referenceImageUrls: el.reference_image_urls,
        voiceId: el.voice_id,
      })),
      indexedReferences: cortexNativeExtras?.indexedReferences,
      draftId: cortexNativeExtras?.draftId ?? null,
      editMode,
      editInstruction,
      parentPreviewVideoUrl,
      hasLockedA1Voice: params.hasLockedA1Voice,
      dialogueDeliveryMode: params.dialogueDeliveryMode,
      generateAudio: params.generateAudio,
    });
    falModelPath = falSpec.modelPath;
    targetUrl = validateFalQueueControlUrl(falSpec.submitUrl);
    effectiveDurationSeconds = falSpec.effectiveDurationSeconds;
    upstreamPayload = falSpec.payload;
    falRateUsdPerSec = falSpec.estimatedRateUsdPerSec;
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
  let falResponseUrl: string | null = null;
  let falCancelUrl: string | null = null;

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
    const validatedStatus = validateFalQueueControlUrl(rawStatusUrl);
    if (validatedStatus) {
      providerStatusUrl = validatedStatus.toString();
    } else if (reqId && falModelPath) {
      providerStatusUrl =
        validateFalQueueControlUrl(
          `https://queue.fal.run/${falModelPath}/requests/${encodeURIComponent(reqId)}/status`
        )?.toString() ?? null;
    }
    const rawResponseUrl =
      typeof upstreamJson.response_url === 'string' ? upstreamJson.response_url : '';
    const validatedResp = validateFalQueueControlUrl(rawResponseUrl);
    if (validatedResp) {
      falResponseUrl = validatedResp.toString();
    }
    const rawCancelUrl =
      typeof upstreamJson.cancel_url === 'string' ? upstreamJson.cancel_url : '';
    const validatedCancel = validateFalQueueControlUrl(rawCancelUrl);
    if (validatedCancel) {
      falCancelUrl = validatedCancel.toString();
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
        ...(providerStatusUrl && (byokProvider === 'fal_ai' || byokProvider === 'hailuo')
          ? { falStatusUrl: providerStatusUrl }
          : {}),
        ...(falResponseUrl ? { falResponseUrl } : {}),
        ...(falCancelUrl ? { falCancelUrl } : {}),
        ...(platformSlug === 'seedance'
          ? {
              seedanceVariant,
              seedanceResolution,
              seedanceRegion,
            }
          : {}),
      };

  const providerMeta: Record<string, unknown> =
    byokProvider === 'fal_ai' || byokProvider === 'hailuo'
      ? {
          provider: byokProvider,
          ...(falModelPath ? { falModelPath } : {}),
          ...(providerStatusUrl ? { status_url: providerStatusUrl } : {}),
          ...(falResponseUrl ? { response_url: falResponseUrl } : {}),
          ...(falCancelUrl ? { cancel_url: falCancelUrl } : {}),
        }
      : { provider: byokProvider };

  const rateByProvider: Record<RenderCapableByokProvider, number> = {
    runware: platformSlug === 'seedance' ? 0.035 : 0.07,
    vertex_veo: 0.03,
    gemini_veo: 0.07,
    fal_ai: falRateUsdPerSec ?? (platformSlug === 'seedance' ? 0.055 : platformSlug === 'luma' ? 0.06 : platformSlug === 'hailuo' ? 0.045 : 0.07),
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
    providerMeta,
  };
}

export interface PollBifrostRenderParams {
  byokProvider: RenderCapableByokProvider;
  platformSlug: OdinPlatformSlug;
  apiKey: string;
  providerJobId: string | null;
  dbStatusUrl: string | null;
  dialectPayload?: Record<string, string>;
  providerConfig?: ByokProviderConfig;
  providerMeta?: Record<string, unknown>;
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
  const {
    byokProvider,
    platformSlug,
    apiKey,
    providerJobId,
    dbStatusUrl,
    dialectPayload,
    providerConfig,
    providerMeta,
  } = params;
  const providerLabel = PROVIDER_DISPLAY_LABEL[byokProvider] ?? byokProvider;

  if (byokProvider === 'runware') {
    if (!providerJobId) {
      return {
        kind: 'error',
        httpStatus: 400,
        error: 'Missing Runware taskUUID.',
        normalizedError: normalizeBifrostUpstreamError({
          status: 400,
          rawMessage: 'Missing Runware taskUUID',
          providerLabel,
        }),
      };
    }
    const rwPoll = await pollRunwareVideoTask({ apiKey, taskUUID: providerJobId });
    if (rwPoll.kind === 'running') {
      return {
        kind: 'ok',
        nextStatus: 'rendering',
        previewVideoUrl: null,
        previewExpiresAt: null,
        errorMessage: null,
        requiresMediaProxy: false,
        inlineVideoBase64: null,
        inlineVideoMimeType: null,
      };
    }
    if (rwPoll.kind === 'failed') {
      return {
        kind: 'ok',
        nextStatus: 'failed',
        previewVideoUrl: null,
        previewExpiresAt: null,
        errorMessage: rwPoll.error,
        normalizedError: normalizeBifrostUpstreamError({
          rawMessage: rwPoll.error,
          providerLabel,
          extraSecrets: [apiKey],
        }),
        requiresMediaProxy: false,
        inlineVideoBase64: null,
        inlineVideoMimeType: null,
      };
    }
    return {
      kind: 'ok',
      nextStatus: 'succeeded',
      previewVideoUrl: rwPoll.videoUrl,
      previewExpiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      errorMessage: null,
      requiresMediaProxy: false,
      inlineVideoBase64: null,
      inlineVideoMimeType: null,
    };
  }

  if (byokProvider === 'vertex_veo') {
    if (!providerJobId) {
      return {
        kind: 'error',
        httpStatus: 400,
        error: 'Missing Vertex AI operation name.',
        normalizedError: normalizeBifrostUpstreamError({
          status: 400,
          rawMessage: 'Missing Vertex AI operation name',
          providerLabel,
        }),
      };
    }
    let sa;
    try {
      const locationHint =
        providerConfig?.gcpLocation ??
        (typeof providerMeta?.gcpLocation === 'string' ? providerMeta.gcpLocation : undefined) ??
        dialectPayload?.gcpLocation;
      sa = parseGcpServiceAccountJson(apiKey, locationHint);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid GCP Service Account JSON.';
      return {
        kind: 'error',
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
    const vPoll = await pollVertexVeoLiteOperation({ sa, operationName: providerJobId });
    if (vPoll.kind === 'running') {
      return {
        kind: 'ok',
        nextStatus: 'rendering',
        previewVideoUrl: null,
        previewExpiresAt: null,
        errorMessage: null,
        requiresMediaProxy: false,
        inlineVideoBase64: null,
        inlineVideoMimeType: null,
      };
    }
    if (vPoll.kind === 'failed') {
      return {
        kind: 'ok',
        nextStatus: 'failed',
        previewVideoUrl: null,
        previewExpiresAt: null,
        errorMessage: vPoll.error,
        normalizedError: normalizeBifrostUpstreamError({
          status: vPoll.status,
          rawMessage: vPoll.error,
          providerLabel,
          extraSecrets: [apiKey],
        }),
        requiresMediaProxy: false,
        inlineVideoBase64: null,
        inlineVideoMimeType: null,
      };
    }
    return {
      kind: 'ok',
      nextStatus: 'succeeded',
      previewVideoUrl: vPoll.httpsUrl,
      previewExpiresAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      errorMessage: null,
      requiresMediaProxy: Boolean(!vPoll.bytesBase64Encoded && vPoll.httpsUrl),
      inlineVideoBase64: vPoll.bytesBase64Encoded,
      inlineVideoMimeType: vPoll.mimeType,
    };
  }

  const persistedFalStatusUrl =
    byokProvider === 'fal_ai' || byokProvider === 'hailuo'
      ? (typeof providerMeta?.status_url === 'string' ? providerMeta.status_url : null) ??
        dialectPayload?.falStatusUrl ??
        null
      : null;

  let pollUrl =
    byokProvider === 'fal_ai' || byokProvider === 'hailuo'
      ? validateFalQueueControlUrl(persistedFalStatusUrl ?? dbStatusUrl ?? '')
      : validateProviderHostUrl(dbStatusUrl, byokProvider);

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
      const persistedFalResponseUrl =
        (typeof providerMeta?.response_url === 'string' ? providerMeta.response_url : null) ??
        dialectPayload?.falResponseUrl ??
        null;
      const responseUrlCandidate =
        persistedFalResponseUrl ??
        (typeof statusJson.response_url === 'string'
          ? statusJson.response_url
          : pollUrl.toString().replace(/\/status\/?$/, ''));
      const validatedResultUrl = validateFalQueueControlUrl(responseUrlCandidate);
      if (!validatedResultUrl) {
        nextStatus = 'failed';
        errorMessage = 'fal.ai completed, but result URL failed allowlist verification.';
      } else {
        try {
          const resultRes = await fetch(validatedResultUrl.toString(), {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(12_000),
            headers: { Authorization: `Key ${cleanFalApiKey(apiKey)}` },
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

  if (provider === 'vertex_veo') {
    let sa;
    try {
      sa = parseGcpServiceAccountJson(apiKey, providerConfig?.gcpLocation);
    } catch (err) {
      return makeResult(
        'invalid_key',
        err instanceof Error ? err.message : 'Invalid GCP Service Account JSON.'
      );
    }
    const tokenRes = await exchangeVertexAccessToken(sa);
    if (!tokenRes.ok) {
      const status: BifrostHealthStatus =
        tokenRes.status === 400 || tokenRes.status === 401 || tokenRes.status === 403
          ? 'invalid_key'
          : 'unreachable';
      return makeResult(status, tokenRes.error);
    }
    return makeResult(
      'verified',
      `Vertex Veo 3.1 Lite verified (${sa.projectId} · ${sa.location}).`
    );
  }

  if (provider === 'runware') {
    const cleanKey = cleanBearerApiKey(apiKey);
    const runwareUrl = validateAllowedUpstreamUrl('https://api.runware.ai/v1');
    if (!runwareUrl) {
      return makeResult('unreachable', 'Runware verification endpoint failed allowlist check.');
    }
    try {
      const rwRes = await fetch(runwareUrl.toString(), {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cleanKey}`,
        },
        body: JSON.stringify([{ taskType: 'authentication', apiKey: cleanKey }]),
      });
      if (rwRes.ok) {
        const json = (await rwRes.json().catch(() => null)) as unknown;
        if (isPlainRecord(json) && Array.isArray(json.errors) && json.errors.length > 0) {
          return makeResult('invalid_key', 'Runware rejected this API key.');
        }
        return makeResult(
          'verified',
          `Runware Wholesale Hub verified · Unlocks ${unlockedEngines.join(', ')}`
        );
      }
      if (rwRes.status === 401 || rwRes.status === 403) {
        return makeResult('invalid_key', `Runware rejected this API key (HTTP ${rwRes.status}).`);
      }
      if (rwRes.status === 402 || rwRes.status === 429) {
        return makeResult('quota_exceeded', `Runware rate/quota hit (HTTP ${rwRes.status}).`);
      }
      return makeResult('unreachable', `Runware verification returned HTTP ${rwRes.status}.`);
    } catch (err) {
      return makeResult(
        'unreachable',
        `Could not reach Runware within 4s (${redactSecrets(err instanceof Error ? err.message : 'Network error', [cleanKey])}).`
      );
    }
  }

  if (provider === 'comfyui') {
    const checked = validateComfyEndpointUrl(apiKey);
    if (!checked.valid) {
      return makeResult('invalid_key', checked.error ?? 'Invalid ComfyUI or Modal endpoint URL.');
    }
    if (checked.isLoopback) {
      return makeResult(
        'verified',
        'Local loopback ComfyUI endpoint saved. Browser connects directly when your GPU is running.'
      );
    }
    try {
      const comfyRes = await fetch(`${checked.httpBaseUrl}/system_stats`, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      });
      if (comfyRes.ok) {
        return makeResult('verified', 'Remote ComfyUI / Modal GPU endpoint is online.');
      }
      if (comfyRes.status === 401 || comfyRes.status === 403) {
        return makeResult('invalid_key', `Endpoint rejected request (HTTP ${comfyRes.status}).`);
      }
      return makeResult('unreachable', `Endpoint returned HTTP ${comfyRes.status}.`);
    } catch (err) {
      return makeResult(
        'unreachable',
        `Could not reach GPU endpoint within 4s (${redactSecrets(err instanceof Error ? err.message : 'Network error')}).`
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
  } else if (provider === 'groq') {
    verifyUrl = validateAllowedUpstreamUrl('https://api.groq.com/openai/v1/models');
    headers = { Authorization: `Bearer ${cleanBearerApiKey(apiKey)}` };
  } else if (provider === 'fal_ai' || provider === 'hailuo') {
    // Non-billing GET against a non-existent request ID returns 404/400 on valid auth and 401/403 on bad keys.
    verifyUrl = validateAllowedUpstreamUrl(
      'https://queue.fal.run/bytedance/seedance-2.5-flash/text-to-video/requests/00000000-0000-0000-0000-000000000000/status'
    );
    headers = { Authorization: `Key ${cleanFalApiKey(apiKey)}` };
  } else if (provider === 'seedance') {
    const baseArk = resolveSeedanceArkBaseUrl(providerConfig?.region);
    verifyUrl = validateAllowedUpstreamUrl(
      `${baseArk.origin}/api/v3/contents/generations/tasks/probe-nonexistent`
    );
    headers = { Authorization: `Bearer ${cleanBearerApiKey(apiKey)}` };
  } else if (provider === 'runway') {
    verifyUrl = validateAllowedUpstreamUrl('https://api.dev.runwayml.com/v1/organization');
    headers = {
      Authorization: `Bearer ${cleanBearerApiKey(apiKey)}`,
      'X-Runway-Version': '2024-11-06',
    };
  } else if (provider === 'luma') {
    verifyUrl = validateAllowedUpstreamUrl(
      'https://api.lumalabs.ai/dream-machine/v1/generations?limit=1'
    );
    headers = { Authorization: `Bearer ${cleanBearerApiKey(apiKey)}` };
  } else if (provider === 'kling') {
    verifyUrl = validateAllowedUpstreamUrl(
      'https://api.klingai.com/v1/videos/text2video?pageNum=1&pageSize=1'
    );
    headers = { Authorization: `Bearer ${cleanBearerApiKey(apiKey)}` };
  } else if (provider === 'higgsfield') {
    verifyUrl = validateAllowedUpstreamUrl('https://platform.higgsfield.ai/v1/requests/probe-nonexistent');
    headers = { Authorization: `Key ${cleanFalApiKey(apiKey)}` };
  } else if (provider === 'openrouter') {
    verifyUrl = validateAllowedUpstreamUrl('https://openrouter.ai/api/v1/auth/key');
    headers = { Authorization: `Bearer ${cleanBearerApiKey(apiKey)}` };
  } else if (provider === 'openai') {
    verifyUrl = validateAllowedUpstreamUrl('https://api.openai.com/v1/models');
    headers = { Authorization: `Bearer ${cleanBearerApiKey(apiKey)}` };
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
      signal: AbortSignal.timeout(4000),
      headers,
    });
  } catch (err) {
    const detail = redactSecrets(
      err instanceof Error ? err.message : 'Network error',
      [apiKey]
    );
    return makeResult(
      'unreachable',
      `Could not reach ${providerLabel} within 4s (${detail}).`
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
      providerConfig,
      hasReferenceImages: indexedReferences.length > 0,
    });
    targetUrl = validateFalQueueControlUrl(`https://queue.fal.run/${falModelPath}`);
    upstreamPayload = {
      prompt: compiledPrompt,
      aspect_ratio: wireAspectRatio,
      resolution:
        providerConfig?.falTier === 'standard_50ref' || providerConfig?.tier === 'standard_50ref'
          ? '1080p'
          : seedanceResolution,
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
  let falResponseUrl: string | null = null;
  let falCancelUrl: string | null = null;
  if (byokProvider === 'fal_ai') {
    const reqId = typeof upstreamJson.request_id === 'string' ? upstreamJson.request_id.trim() : '';
    if (reqId) providerJobId = reqId;
    const validatedStatus =
      typeof upstreamJson.status_url === 'string'
        ? validateFalQueueControlUrl(upstreamJson.status_url)
        : null;
    providerStatusUrl =
      validatedStatus?.toString() ??
      (reqId && falModelPath
        ? (validateFalQueueControlUrl(
            `https://queue.fal.run/${falModelPath}/requests/${encodeURIComponent(reqId)}/status`
          )?.toString() ?? null)
        : null);
    if (typeof upstreamJson.response_url === 'string') {
      falResponseUrl = validateFalQueueControlUrl(upstreamJson.response_url)?.toString() ?? null;
    }
    if (typeof upstreamJson.cancel_url === 'string') {
      falCancelUrl = validateFalQueueControlUrl(upstreamJson.cancel_url)?.toString() ?? null;
    }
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
      ...(providerStatusUrl && byokProvider === 'fal_ai' ? { falStatusUrl: providerStatusUrl } : {}),
      ...(falResponseUrl ? { falResponseUrl } : {}),
      ...(falCancelUrl ? { falCancelUrl } : {}),
    },
    estimatedCostUsd: Number((ratePerSec * clampedDuration).toFixed(3)),
    providerMeta:
      byokProvider === 'fal_ai'
        ? {
            provider: 'fal_ai',
            ...(falModelPath ? { falModelPath } : {}),
            ...(providerStatusUrl ? { status_url: providerStatusUrl } : {}),
            ...(falResponseUrl ? { response_url: falResponseUrl } : {}),
            ...(falCancelUrl ? { cancel_url: falCancelUrl } : {}),
          }
        : { provider: 'seedance' },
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
    targetUrl = validateFalQueueControlUrl(`https://queue.fal.run/${falModelPath}`);
    upstreamPayload =
      sanitizedMultiPrompt.length > 0
        ? {
            shot_type: 'customize',
            multi_prompt: sanitizedMultiPrompt.map((seg) => ({
              index: seg.index,
              prompt: seg.prompt,
              duration: String(seg.durationSeconds),
            })),
            aspect_ratio: wireAspectRatio,
            duration: String(clampedDuration),
            generate_audio: false,
            ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
            ...(safeFirstFrame ? { image_url: safeFirstFrame } : {}),
            ...(sanitizedElements.length > 0 ? { elements: sanitizedElements } : {}),
          }
        : {
            prompt: compiledPrompt,
            aspect_ratio: wireAspectRatio,
            duration: String(clampedDuration),
            generate_audio: false,
            ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
            ...(safeFirstFrame ? { image_url: safeFirstFrame } : {}),
            ...(safeLastFrame ? { tail_image_url: safeLastFrame } : {}),
            ...(sanitizedElements.length > 0 ? { elements: sanitizedElements } : {}),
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
  let falResponseUrl: string | null = null;
  let falCancelUrl: string | null = null;
  if (byokProvider === 'fal_ai') {
    const reqId = typeof upstreamJson.request_id === 'string' ? upstreamJson.request_id.trim() : '';
    if (reqId) providerJobId = reqId;
    const validatedStatus =
      typeof upstreamJson.status_url === 'string'
        ? validateFalQueueControlUrl(upstreamJson.status_url)
        : null;
    providerStatusUrl =
      validatedStatus?.toString() ??
      (reqId && falModelPath
        ? (validateFalQueueControlUrl(
            `https://queue.fal.run/${falModelPath}/requests/${encodeURIComponent(reqId)}/status`
          )?.toString() ?? null)
        : null);
    if (typeof upstreamJson.response_url === 'string') {
      falResponseUrl = validateFalQueueControlUrl(upstreamJson.response_url)?.toString() ?? null;
    }
    if (typeof upstreamJson.cancel_url === 'string') {
      falCancelUrl = validateFalQueueControlUrl(upstreamJson.cancel_url)?.toString() ?? null;
    }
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
      ...(providerStatusUrl && byokProvider === 'fal_ai' ? { falStatusUrl: providerStatusUrl } : {}),
      ...(falResponseUrl ? { falResponseUrl } : {}),
      ...(falCancelUrl ? { falCancelUrl } : {}),
    },
    estimatedCostUsd: Number((0.07 * clampedDuration).toFixed(3)),
    providerMeta:
      byokProvider === 'fal_ai'
        ? {
            provider: 'fal_ai',
            ...(falModelPath ? { falModelPath } : {}),
            ...(providerStatusUrl ? { status_url: providerStatusUrl } : {}),
            ...(falResponseUrl ? { response_url: falResponseUrl } : {}),
            ...(falCancelUrl ? { cancel_url: falCancelUrl } : {}),
          }
        : { provider: 'kling' },
  };
}

export interface DispatchHiggsfieldMagi2Params {
  apiKey: string;
  compiledPrompt: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  idempotencyKey?: string;
  dialectPayload?: Record<string, string>;
}

/**
 * Dispatches a Higgsfield MAGI-2 Omni EDL sequence render (`4..30s`, `1080p`).
 */
export async function dispatchHiggsfieldMagi2Render(
  params: DispatchHiggsfieldMagi2Params
): Promise<DispatchBifrostRenderResult> {
  const providerLabel = PROVIDER_DISPLAY_LABEL.higgsfield;
  const cleanHfKey = cleanFalApiKey(params.apiKey);
  const clampedDuration = Math.min(
    30,
    Math.max(4, Math.round(Number.isFinite(params.durationSeconds) ? params.durationSeconds : 10))
  );
  const idempotencyKey = (params.idempotencyKey?.trim() || randomUUID()).slice(0, 128);
  const targetUrl = validateAllowedUpstreamUrl('https://api.higgsfield.ai/sand/magi-2/text-to-video');
  if (!targetUrl) {
    return {
      ok: false,
      httpStatus: 400,
      error: 'Higgsfield MAGI-2 endpoint failed allowlist check.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 400,
        rawMessage: 'Endpoint blocked',
        providerLabel,
      }),
    };
  }

  let response: Response;
  try {
    response = await fetch(targetUrl.toString(), {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(20_000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${cleanHfKey}`,
        'Idempotency-Key': idempotencyKey,
      },
      body: JSON.stringify({
        prompt: params.compiledPrompt.trim().slice(0, 4000),
        duration: clampedDuration,
        resolution: '1080p',
        aspect_ratio: params.aspectRatio === '2.35:1' ? '21:9' : params.aspectRatio,
      }),
    });
  } catch (err) {
    const safeMsg = redactSecrets(
      err instanceof Error ? err.message : 'Unable to reach Higgsfield MAGI-2.',
      [cleanHfKey]
    );
    return {
      ok: false,
      httpStatus: 502,
      error: `Higgsfield MAGI-2 dispatch failed: ${safeMsg}`,
      normalizedError: normalizeBifrostUpstreamError({
        status: 504,
        rawMessage: safeMsg,
        providerLabel,
        extraSecrets: [cleanHfKey],
      }),
    };
  }

  if (!response.ok) {
    const safeErr = extractUpstreamErrorMessage(await response.text(), cleanHfKey);
    const httpStatus =
      response.status === 400 ||
      response.status === 401 ||
      response.status === 402 ||
      response.status === 403 ||
      response.status === 404 ||
      response.status === 429
        ? response.status
        : 502;
    return {
      ok: false,
      httpStatus,
      error: safeErr,
      normalizedError: normalizeBifrostUpstreamError({
        status: response.status,
        rawMessage: safeErr,
        providerLabel,
        extraSecrets: [cleanHfKey],
      }),
    };
  }

  const upstreamJson = (await response.json().catch(() => null)) as unknown;
  if (!isPlainRecord(upstreamJson)) {
    return {
      ok: false,
      httpStatus: 502,
      error: 'Unexpected response format from Higgsfield MAGI-2.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Unexpected response format',
        providerLabel,
      }),
    };
  }

  const rawJobId =
    (typeof upstreamJson.id === 'string' ? upstreamJson.id : null) ??
    (typeof upstreamJson.request_id === 'string' ? upstreamJson.request_id : null) ??
    (typeof upstreamJson.job_id === 'string' ? upstreamJson.job_id : null);
  const providerJobId = rawJobId?.trim() || '';
  if (!providerJobId) {
    return {
      ok: false,
      httpStatus: 502,
      error: 'Higgsfield MAGI-2 did not return a trackable job ID.',
      normalizedError: normalizeBifrostUpstreamError({
        status: 502,
        rawMessage: 'Missing MAGI-2 job ID',
        providerLabel,
      }),
    };
  }

  const statusCandidate =
    typeof upstreamJson.status_url === 'string'
      ? validateProviderHostUrl(upstreamJson.status_url, 'higgsfield')
      : null;
  const providerStatusUrl =
    statusCandidate?.toString() ??
    validateProviderHostUrl(
      `https://api.higgsfield.ai/v1/requests/${encodeURIComponent(providerJobId)}`,
      'higgsfield'
    )?.toString() ??
    null;

  return {
    ok: true,
    providerJobId,
    providerStatusUrl,
    effectiveDurationSeconds: clampedDuration,
    effectiveDialectPayload: {
      ...(params.dialectPayload ?? {}),
      byokProvider: 'higgsfield',
      sequenceTopologyMode: 'magi2_omni_edl',
      magi2IdempotencyKey: idempotencyKey,
      resolution: '1080p',
    },
    estimatedCostUsd: Number((0.075 * clampedDuration).toFixed(3)),
    providerMeta: {
      provider: 'higgsfield',
      model: 'sand/magi-2',
      resolution: '1080p',
      idempotencyKey,
      ...(providerStatusUrl ? { status_url: providerStatusUrl } : {}),
    },
  };
}
