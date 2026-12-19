import type { GeminiVideoResolution } from '@/lib/types/phase6-odin-bridge.types';

export const GEMINI_OMNI_MODEL = 'gemini-omni-1.2-flash' as const;
export const GEMINI_API_ORIGIN = 'https://generativelanguage.googleapis.com' as const;
export const GEMINI_INTERACTIONS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/interactions' as const;

export const GEMINI_VALID_RESOLUTIONS: ReadonlyArray<GeminiVideoResolution> = [
  '360p',
  '720p',
  '1080p',
];

export const GEMINI_COST_PER_SECOND: Record<GeminiVideoResolution, number> = {
  '360p': 0.023,
  '720p': 0.07,
  '1080p': 0.104,
};

const PRINTABLE_ASCII_NO_WS_RE = /^[!-~]{20,256}$/;
const DATA_IMAGE_RE = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/;
const GEMINI_FILES_PATH_RE = /^\/v1beta\/files\/([A-Za-z0-9._-]+)(?::download)?$/;
const FILE_RESOURCE_NAME_RE = /^files\/[A-Za-z0-9._-]+$/;

export type GeminiInteractionInputItem =
  | { type: 'text'; text: string }
  | { type: 'image'; uri: string }
  | { type: 'image'; data: string; mime_type: 'image/png' | 'image/jpeg' | 'image/webp' };

export interface GeminiOmniInteractionPayload {
  model: typeof GEMINI_OMNI_MODEL;
  input: GeminiInteractionInputItem[];
  background: true;
  store: true;
  response_format: {
    type: 'video';
    resolution: GeminiVideoResolution;
    aspect_ratio: '16:9' | '9:16';
    duration: string;
    delivery: 'uri';
  };
}

export interface BuildGeminiOmniParams {
  prompt: string;
  negativePrompt?: string | null;
  resolution?: GeminiVideoResolution | null;
  aspectRatio?: string | null;
  durationSeconds?: number | null;
  firstFrameUrl?: string | null;
  lastFrameUrl?: string | null;
}

export interface BuiltGeminiOmniRequest {
  payload: GeminiOmniInteractionPayload;
  normalizedDurationSeconds: number;
  normalizedAspectRatio: '16:9' | '9:16';
  normalizedResolution: GeminiVideoResolution;
  hasBothFrames: boolean;
}

export interface ParsedGeminiInteractionResult {
  status: 'running' | 'succeeded' | 'failed';
  interactionId: string | null;
  mediaUri: string | null;
  fileResourceName: string | null;
  inlineVideoBase64: string | null;
  inlineVideoMimeType: string | null;
  errorMessage: string | null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates both modern `AQ.` Google AI Studio auth keys and legacy `AIza` keys.
 */
export function isValidGeminiApiKeyFormat(key: string): boolean {
  if (typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!PRINTABLE_ASCII_NO_WS_RE.test(trimmed)) return false;
  return trimmed.startsWith('AQ.') || trimmed.startsWith('AIza');
}

export function normalizeGeminiResolution(
  raw: string | null | undefined
): GeminiVideoResolution {
  if (raw === '360p' || raw === '720p' || raw === '1080p') {
    return raw;
  }
  return '720p';
}

export function normalizeGeminiAspectRatio(
  ratio?: string | null
): '16:9' | '9:16' {
  const clean = typeof ratio === 'string' ? ratio.trim() : '';
  return clean === '9:16' ? '9:16' : '16:9';
}

/**
 * Clamps shot duration to whole seconds: 3..10s with both first+last frames, else 3..15s.
 */
export function clampGeminiDurationSeconds(
  seconds: number | null | undefined,
  hasBothFrames: boolean
): number {
  const numeric =
    typeof seconds === 'number' && Number.isFinite(seconds) ? seconds : 5;
  const rounded = Math.round(numeric);
  const maxSeconds = hasBothFrames ? 10 : 15;
  return Math.min(maxSeconds, Math.max(3, rounded));
}

export function estimateGeminiOmniCostUsd(
  resolution: GeminiVideoResolution,
  durationSeconds: number
): number {
  const rate = GEMINI_COST_PER_SECOND[resolution] ?? GEMINI_COST_PER_SECOND['720p'];
  const safeDuration =
    typeof durationSeconds === 'number' && Number.isFinite(durationSeconds)
      ? Math.max(1, durationSeconds)
      : 5;
  return Number((rate * safeDuration).toFixed(3));
}

function parseFrameInput(rawUrl: string | null | undefined): GeminiInteractionInputItem | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const dataMatch = DATA_IMAGE_RE.exec(trimmed);
  if (dataMatch) {
    const mime = dataMatch[1] as 'image/png' | 'image/jpeg' | 'image/webp';
    const data = dataMatch[2];
    if (data.length > 0 && data.length <= 12_000_000) {
      return { type: 'image', data, mime_type: mime };
    }
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) {
      return { type: 'image', uri: parsed.toString() };
    }
  } catch (err) {
    console.warn('[gemini-omni-protocol] Ignoring invalid frame URL:', err);
  }
  return null;
}

export function buildGeminiOmniInteractionPayload(
  params: BuildGeminiOmniParams
): BuiltGeminiOmniRequest {
  const normalizedResolution = normalizeGeminiResolution(params.resolution);
  const rawRatio = typeof params.aspectRatio === 'string' ? params.aspectRatio.trim() : '';
  const normalizedAspectRatio = normalizeGeminiAspectRatio(rawRatio);

  const firstInput = parseFrameInput(params.firstFrameUrl);
  const lastInput = parseFrameInput(params.lastFrameUrl);
  const hasBothFrames = Boolean(firstInput && lastInput);
  const normalizedDurationSeconds = clampGeminiDurationSeconds(
    params.durationSeconds,
    hasBothFrames
  );

  let finalPrompt = (params.prompt ?? '').trim();

  if (
    (rawRatio === '2.35:1' || rawRatio === '4:3' || rawRatio === '1:1') &&
    !finalPrompt.toLowerCase().includes(rawRatio.toLowerCase())
  ) {
    finalPrompt = `${finalPrompt}${finalPrompt ? ' ' : ''}Cinematic ${rawRatio} framing.`;
  }

  const cleanNegative =
    typeof params.negativePrompt === 'string' ? params.negativePrompt.trim() : '';
  if (cleanNegative) {
    finalPrompt = `${finalPrompt}${finalPrompt ? ' ' : ''}Avoid: ${cleanNegative.replace(/\.+$/, '')}.`;
  }

  const input: GeminiInteractionInputItem[] = [];
  if (firstInput) input.push(firstInput);
  if (lastInput) input.push(lastInput);
  input.push({ type: 'text', text: finalPrompt });

  return {
    payload: {
      model: GEMINI_OMNI_MODEL,
      input,
      background: true,
      store: true,
      response_format: {
        type: 'video',
        resolution: normalizedResolution,
        aspect_ratio: normalizedAspectRatio,
        duration: `${normalizedDurationSeconds}s`,
        delivery: 'uri',
      },
    },
    normalizedDurationSeconds,
    normalizedAspectRatio,
    normalizedResolution,
    hasBothFrames,
  };
}

function extractFileResourceName(rawUriOrName: string): string | null {
  const trimmed = rawUriOrName.trim();
  if (FILE_RESOURCE_NAME_RE.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.hostname.toLowerCase() !== 'generativelanguage.googleapis.com') {
      return null;
    }
    const match = GEMINI_FILES_PATH_RE.exec(parsed.pathname);
    if (match?.[1]) {
      return `files/${match[1]}`;
    }
  } catch (err) {
    console.warn('[gemini-omni-protocol] Could not inspect file resource URI:', err);
  }
  return null;
}

/**
 * Strict SSRF validator permitting ONLY `https://generativelanguage.googleapis.com/v1beta/files/...`.
 * Appends `alt=media` when missing so Google returns raw MP4 bytes.
 */
export function validateGeminiMediaDownloadUri(uri: string): string {
  if (typeof uri !== 'string') {
    throw new Error('Media URI must be a string.');
  }
  const trimmed = uri.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error('Invalid Gemini media URI length.');
  }
  if (
    /[\u0000-\u001f\u007f]/.test(trimmed) ||
    trimmed.includes('\\') ||
    /%(?:2e|2f)/i.test(trimmed) ||
    trimmed.includes('..')
  ) {
    throw new Error('Gemini media URI contains disallowed traversal or control characters.');
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Malformed Gemini media URI.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Gemini media URI must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Gemini media URI must not include credentials.');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('Gemini media URI must use the default HTTPS port.');
  }
  if (parsed.hostname.toLowerCase() !== 'generativelanguage.googleapis.com') {
    throw new Error('Gemini media URI hostname is not allowlisted.');
  }
  if (!GEMINI_FILES_PATH_RE.test(parsed.pathname)) {
    throw new Error('Gemini media URI path must point to /v1beta/files/.');
  }

  // Ensure :download?alt=media is present without allowing query injection of `key=`
  const cleanUrl = new URL(parsed.origin + parsed.pathname);
  cleanUrl.searchParams.set('alt', 'media');
  return cleanUrl.toString();
}

export function tryValidateGeminiMediaDownloadUri(uri: string | null | undefined): string | null {
  if (!uri) return null;
  try {
    return validateGeminiMediaDownloadUri(uri);
  } catch (err) {
    console.warn('[gemini-omni-protocol] Rejected media URI:', err);
    return null;
  }
}

export function isGeminiMediaProxyUri(uri: string | null | undefined): boolean {
  if (typeof uri !== 'string' || !uri.trim()) return false;
  return tryValidateGeminiMediaDownloadUri(uri) !== null;
}

function normalizeCandidateMediaUri(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (FILE_RESOURCE_NAME_RE.test(trimmed)) {
    return tryValidateGeminiMediaDownloadUri(
      `${GEMINI_API_ORIGIN}/v1beta/${trimmed}:download?alt=media`
    );
  }
  return tryValidateGeminiMediaDownloadUri(trimmed);
}

function extractVideoFromNode(node: unknown): {
  mediaUri: string | null;
  fileResourceName: string | null;
  inlineVideoBase64: string | null;
  inlineVideoMimeType: string | null;
} {
  if (!isPlainRecord(node)) {
    return {
      mediaUri: null,
      fileResourceName: null,
      inlineVideoBase64: null,
      inlineVideoMimeType: null,
    };
  }

  const videoSub = isPlainRecord(node.video) ? node.video : null;
  const candidateUris: unknown[] = [
    node.uri,
    node.url,
    node.file_uri,
    node.fileUri,
    node.name,
    videoSub?.uri,
    videoSub?.url,
    videoSub?.name,
  ];

  for (const candidate of candidateUris) {
    if (typeof candidate === 'string' && candidate.trim()) {
      const normalizedUri = normalizeCandidateMediaUri(candidate);
      if (normalizedUri) {
        return {
          mediaUri: normalizedUri,
          fileResourceName: extractFileResourceName(normalizedUri) ?? extractFileResourceName(candidate),
          inlineVideoBase64: null,
          inlineVideoMimeType: null,
        };
      }
    }
  }

  const inlineCandidate =
    typeof node.data === 'string' && node.data.trim().length > 0
      ? node.data.trim()
      : videoSub && typeof videoSub.data === 'string' && videoSub.data.trim().length > 0
        ? videoSub.data.trim()
        : null;

  if (inlineCandidate) {
    const rawMime =
      (typeof node.mime_type === 'string' ? node.mime_type : null) ??
      (typeof node.mimeType === 'string' ? node.mimeType : null) ??
      (videoSub && typeof videoSub.mime_type === 'string' ? videoSub.mime_type : null) ??
      'video/mp4';
    return {
      mediaUri: null,
      fileResourceName: null,
      inlineVideoBase64: inlineCandidate,
      inlineVideoMimeType: rawMime.trim() || 'video/mp4',
    };
  }

  return {
    mediaUri: null,
    fileResourceName: null,
    inlineVideoBase64: null,
    inlineVideoMimeType: null,
  };
}

export function parseGeminiOmniInteractionResponse(
  raw: unknown
): ParsedGeminiInteractionResult {
  if (!isPlainRecord(raw)) {
    return {
      status: 'failed',
      interactionId: null,
      mediaUri: null,
      fileResourceName: null,
      inlineVideoBase64: null,
      inlineVideoMimeType: null,
      errorMessage: 'Unexpected response payload from Gemini Interactions API.',
    };
  }

  const interactionId =
    (typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : null) ??
    (typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : null);

  const rawStatus =
    typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : '';

  if (
    rawStatus === 'failed' ||
    rawStatus === 'cancelled' ||
    rawStatus === 'incomplete' ||
    rawStatus === 'error'
  ) {
    const errorsArr = Array.isArray(raw.errors) ? raw.errors : [];
    const firstErr = isPlainRecord(errorsArr[0]) ? errorsArr[0] : null;
    const errorObj = isPlainRecord(raw.error) ? raw.error : null;
    const errMsg =
      (firstErr && typeof firstErr.message === 'string' ? firstErr.message : null) ??
      (typeof errorsArr[0] === 'string' ? errorsArr[0] : null) ??
      (errorObj && typeof errorObj.message === 'string' ? errorObj.message : null) ??
      (typeof raw.message === 'string' ? raw.message : null) ??
      `Gemini Omni render ${rawStatus || 'failed'}.`;

    return {
      status: 'failed',
      interactionId,
      mediaUri: null,
      fileResourceName: null,
      inlineVideoBase64: null,
      inlineVideoMimeType: null,
      errorMessage: errMsg.trim(),
    };
  }

  if (rawStatus === 'completed' || rawStatus === 'succeeded' || rawStatus === 'done') {
    const outputs = Array.isArray(raw.outputs) ? raw.outputs : [];
    const candidateNodes: unknown[] = [
      ...outputs.filter(
        (node) => isPlainRecord(node) && (node.type === 'video' || isPlainRecord(node.video))
      ),
      ...outputs,
      raw.output_video,
      raw.outputVideo,
      isPlainRecord(raw.response) ? raw.response.output_video : null,
      isPlainRecord(raw.response) ? raw.response.video : null,
    ];

    if (isPlainRecord(raw.response) && Array.isArray(raw.response.outputs)) {
      candidateNodes.push(...raw.response.outputs);
    }

    for (const node of candidateNodes) {
      const extracted = extractVideoFromNode(node);
      if (extracted.mediaUri || extracted.inlineVideoBase64) {
        return {
          status: 'succeeded',
          interactionId,
          ...extracted,
          errorMessage: null,
        };
      }
    }

    return {
      status: 'failed',
      interactionId,
      mediaUri: null,
      fileResourceName: null,
      inlineVideoBase64: null,
      inlineVideoMimeType: null,
      errorMessage: 'Gemini Omni interaction completed without returning a video output.',
    };
  }

  return {
    status: 'running',
    interactionId,
    mediaUri: null,
    fileResourceName: null,
    inlineVideoBase64: null,
    inlineVideoMimeType: null,
    errorMessage: null,
  };
}
