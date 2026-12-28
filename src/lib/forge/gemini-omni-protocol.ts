import type { GeminiVideoResolution } from '@/lib/types/phase6-odin-bridge.types';

export const GEMINI_OMNI_MODEL = 'gemini-omni-1.2-flash' as const;
export const GEMINI_API_ORIGIN = 'https://generativelanguage.googleapis.com' as const;
export const GEMINI_INTERACTIONS_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/interactions' as const;

export const GEMINI_BYOK_PROVIDER_ALIASES = ['gemini_veo', 'gemini', 'veo'] as const;
export const MAX_PERSISTED_POSTER_CHARS = 45_000;
export const POSTER_DATA_URL_RE =
  /^data:image\/(?:jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

export function normalizeGeminiByokProviderAlias(raw: string): string {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (clean === 'gemini' || clean === 'veo') {
    return 'gemini_veo';
  }
  return clean;
}

export function getProviderLookupAliases(provider: string): ReadonlyArray<string> {
  const normalized = normalizeGeminiByokProviderAlias(provider);
  if (normalized === 'gemini_veo') {
    return GEMINI_BYOK_PROVIDER_ALIASES;
  }
  return normalized ? [normalized] : [];
}

export function isValidPosterDataUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  if (raw.length === 0 || raw.length > MAX_PERSISTED_POSTER_CHARS) return false;
  return POSTER_DATA_URL_RE.test(raw);
}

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
const GEMINI_INTERACTION_ID_RE = /^[A-Za-z0-9._-]{1,240}$/;
const GEMINI_INTERACTIONS_PATH_RE = /^\/v1beta\/interactions\/([A-Za-z0-9._-]{1,240})$/;
const FILE_RESOURCE_NAME_RE = /^files\/[A-Za-z0-9._-]+$/;
const ALLOWED_VIDEO_CONTAINER_TYPES = new Set<string>([
  'video',
  'file',
  'media',
  'output',
  'model_output',
]);

export interface GeminiMediaProxyTarget {
  kind: 'file' | 'interaction';
  url: string;
}

export type GeminiInteractionInputItem =
  | { type: 'text'; text: string }
  | { type: 'image'; uri: string }
  | { type: 'image'; data: string; mime_type: 'image/png' | 'image/jpeg' | 'image/webp' };

export interface GeminiOmniInteractionPayload {
  model: typeof GEMINI_OMNI_MODEL;
  input: GeminiInteractionInputItem[];
  background: true;
  store: true;
  previous_interaction_id?: string;
  generation_config?: {
    thinking_level: 'low' | 'high';
  };
  response_format: {
    type: 'video';
    resolution: GeminiVideoResolution;
    aspect_ratio: '16:9' | '9:16';
    duration: string;
    delivery: 'uri';
  };
}

export type GeminiOmniEditMode = 'fresh_generate' | 'surgical_edit' | 'extend';

export interface BuildGeminiOmniParams {
  prompt: string;
  negativePrompt?: string | null;
  resolution?: GeminiVideoResolution | null;
  aspectRatio?: string | null;
  durationSeconds?: number | null;
  firstFrameUrl?: string | null;
  lastFrameUrl?: string | null;
  previousInteractionId?: string | null;
  editMode?: GeminiOmniEditMode | null;
  editInstruction?: string | null;
  referenceImageUrls?: ReadonlyArray<string> | null;
  thinkingLevel?: 'low' | 'high' | null;
}

export interface BuiltGeminiOmniRequest {
  payload: GeminiOmniInteractionPayload;
  normalizedDurationSeconds: number;
  normalizedAspectRatio: '16:9' | '9:16';
  normalizedResolution: GeminiVideoResolution;
  hasBothFrames: boolean;
  isStatefulEdit: boolean;
  editMode: GeminiOmniEditMode;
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

export function validateGeminiInteractionId(
  raw: string | null | undefined
): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^interactions\//, '');
  if (!trimmed || trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    return null;
  }
  return GEMINI_INTERACTION_ID_RE.test(trimmed) ? trimmed : null;
}

function isBlockedFrameHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '::' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    /^\d+$/.test(host) ||
    /^0x[0-9a-f]+$/i.test(host) ||
    host.startsWith('::ffff:')
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab]/i.test(host)
    ) {
      return true;
    }
  }
  return false;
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
    if (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      (!parsed.port || parsed.port === '443') &&
      !isBlockedFrameHost(parsed.hostname)
    ) {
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

  const validPrevId = validateGeminiInteractionId(params.previousInteractionId);
  const requestedMode: GeminiOmniEditMode =
    params.editMode === 'surgical_edit' || params.editMode === 'extend'
      ? params.editMode
      : 'fresh_generate';
  const effectiveEditMode: GeminiOmniEditMode =
    validPrevId && requestedMode !== 'fresh_generate'
      ? requestedMode
      : 'fresh_generate';
  const isStatefulEdit = effectiveEditMode !== 'fresh_generate';

  const firstInput = parseFrameInput(params.firstFrameUrl);
  const lastInput = parseFrameInput(params.lastFrameUrl);
  const hasBothFrames = Boolean(firstInput && lastInput);
  const clampBothFrames = hasBothFrames || effectiveEditMode === 'extend';
  const normalizedDurationSeconds = clampGeminiDurationSeconds(
    params.durationSeconds,
    clampBothFrames
  );

  const baseDirective =
    isStatefulEdit && typeof params.editInstruction === 'string' && params.editInstruction.trim()
      ? params.editInstruction.trim()
      : (params.prompt ?? '').trim();

  let finalPrompt = baseDirective;
  if (effectiveEditMode === 'surgical_edit') {
    finalPrompt = `Edit this video while keeping scene framing, character identities, and background intact: ${baseDirective}`;
  } else if (effectiveEditMode === 'extend') {
    finalPrompt = `Seamlessly extend and continue this video from its final frame: ${baseDirective}`;
  }

  if (
    !isStatefulEdit &&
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
  const seenImageKeys = new Set<string>();
  const pushUniqueImage = (item: GeminiInteractionInputItem | null): void => {
    if (!item || item.type !== 'image' || input.length >= 6) return;
    const dedupeKey = 'uri' in item ? `uri:${item.uri}` : `data:${item.data.slice(0, 64)}:${item.data.length}`;
    if (seenImageKeys.has(dedupeKey)) return;
    seenImageKeys.add(dedupeKey);
    input.push(item);
  };

  pushUniqueImage(firstInput);
  pushUniqueImage(lastInput);
  if (Array.isArray(params.referenceImageUrls)) {
    for (const rawRef of params.referenceImageUrls) {
      if (input.length >= 6) break;
      pushUniqueImage(parseFrameInput(rawRef));
    }
  }
  input.push({ type: 'text', text: finalPrompt });

  const thinkingLevel =
    params.thinkingLevel === 'low' || params.thinkingLevel === 'high'
      ? params.thinkingLevel
      : null;

  const payload: GeminiOmniInteractionPayload = {
    model: GEMINI_OMNI_MODEL,
    input,
    background: true,
    store: true,
    ...(validPrevId && isStatefulEdit ? { previous_interaction_id: validPrevId } : {}),
    ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
    response_format: {
      type: 'video',
      resolution: normalizedResolution,
      aspect_ratio: normalizedAspectRatio,
      duration: `${normalizedDurationSeconds}s`,
      delivery: 'uri',
    },
  };

  return {
    payload,
    normalizedDurationSeconds,
    normalizedAspectRatio,
    normalizedResolution,
    hasBothFrames,
    isStatefulEdit,
    editMode: effectiveEditMode,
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

function assertSafeGeminiHttpsUrl(uri: string, label: string): URL {
  if (typeof uri !== 'string') {
    throw new Error(`${label} must be a string.`);
  }
  const trimmed = uri.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new Error(`Invalid ${label} length.`);
  }
  if (
    /[\u0000-\u001f\u007f]/.test(trimmed) ||
    trimmed.includes('\\') ||
    /%(?:2e|2f)/i.test(trimmed) ||
    trimmed.includes('..')
  ) {
    throw new Error(`${label} contains disallowed traversal or control characters.`);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(`Malformed ${label}.`);
  }

  if (parsed.protocol !== 'https:') {
    throw new Error(`${label} must use HTTPS.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label} must not include credentials.`);
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error(`${label} must use the default HTTPS port.`);
  }
  if (parsed.hostname.toLowerCase() !== 'generativelanguage.googleapis.com') {
    throw new Error(`${label} hostname is not allowlisted.`);
  }
  return parsed;
}

/**
 * Strict SSRF validator permitting ONLY `https://generativelanguage.googleapis.com/v1beta/files/...`.
 * Appends `alt=media` when missing so Google returns raw MP4 bytes.
 */
export function validateGeminiMediaDownloadUri(uri: string): string {
  const parsed = assertSafeGeminiHttpsUrl(uri, 'Gemini media URI');
  if (!GEMINI_FILES_PATH_RE.test(parsed.pathname)) {
    throw new Error('Gemini media URI path must point to /v1beta/files/.');
  }

  // Ensure :download?alt=media is present without allowing query injection of `key=`
  const cleanUrl = new URL(parsed.origin + parsed.pathname);
  cleanUrl.searchParams.set('alt', 'media');
  return cleanUrl.toString();
}

/**
 * Strict SSRF validator permitting ONLY `https://generativelanguage.googleapis.com/v1beta/interactions/<id>`.
 * Strips query parameters and hashes so untrusted callers cannot inject query-string credentials or flags.
 */
export function validateGeminiInteractionUri(uri: string): string {
  const parsed = assertSafeGeminiHttpsUrl(uri, 'Gemini interaction URI');
  if (!GEMINI_INTERACTIONS_PATH_RE.test(parsed.pathname)) {
    throw new Error('Gemini interaction URI path must point to /v1beta/interactions/.');
  }
  return `${parsed.origin}${parsed.pathname}`;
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

export function tryValidateGeminiInteractionUri(uri: string | null | undefined): string | null {
  if (!uri) return null;
  try {
    return validateGeminiInteractionUri(uri);
  } catch (err) {
    console.warn('[gemini-omni-protocol] Rejected interaction URI:', err);
    return null;
  }
}

export function buildGeminiInteractionUri(
  interactionId: string | null | undefined
): string | null {
  if (typeof interactionId !== 'string') return null;
  const clean = interactionId.trim().replace(/^interactions\//, '');
  if (!GEMINI_INTERACTION_ID_RE.test(clean)) return null;
  return tryValidateGeminiInteractionUri(
    `${GEMINI_INTERACTIONS_ENDPOINT}/${encodeURIComponent(clean)}`
  );
}

export function validateGeminiMediaProxyTarget(input: {
  mediaUri?: string | null;
  interactionId?: string | null;
}): GeminiMediaProxyTarget {
  const rawUri = typeof input.mediaUri === 'string' ? input.mediaUri.trim() : '';
  if (rawUri) {
    let parsedPath = '';
    try {
      parsedPath = new URL(rawUri).pathname;
    } catch {
      throw new Error('Malformed Gemini media URI.');
    }
    if (parsedPath.startsWith('/v1beta/files/')) {
      return { kind: 'file', url: validateGeminiMediaDownloadUri(rawUri) };
    }
    if (parsedPath.startsWith('/v1beta/interactions/')) {
      return { kind: 'interaction', url: validateGeminiInteractionUri(rawUri) };
    }
    throw new Error(
      'Media URI must point to an allowlisted Gemini /v1beta/files/ or /v1beta/interactions/ endpoint.'
    );
  }

  const rawInteractionId =
    typeof input.interactionId === 'string' ? input.interactionId.trim() : '';
  if (rawInteractionId) {
    const resolved = buildGeminiInteractionUri(rawInteractionId);
    if (resolved) {
      return { kind: 'interaction', url: resolved };
    }
    throw new Error('Invalid Gemini interaction ID.');
  }

  throw new Error('Either mediaUri or interactionId is required.');
}

export function isGeminiMediaProxyUri(uri: string | null | undefined): boolean {
  if (typeof uri !== 'string' || !uri.trim()) return false;
  return Boolean(
    tryValidateGeminiMediaDownloadUri(uri) || tryValidateGeminiInteractionUri(uri)
  );
}

function getNormalizedNodeMime(node: Record<string, unknown>): string {
  const videoSub = isPlainRecord(node.video) ? node.video : null;
  const inlineSnake = isPlainRecord(node.inline_data) ? node.inline_data : null;
  const inlineCamel = isPlainRecord(node.inlineData) ? node.inlineData : null;
  const rawMime =
    (typeof node.mime_type === 'string' ? node.mime_type : null) ??
    (typeof node.mimeType === 'string' ? node.mimeType : null) ??
    (videoSub && typeof videoSub.mime_type === 'string' ? videoSub.mime_type : null) ??
    (videoSub && typeof videoSub.mimeType === 'string' ? videoSub.mimeType : null) ??
    (inlineSnake && typeof inlineSnake.mime_type === 'string'
      ? inlineSnake.mime_type
      : null) ??
    (inlineCamel && typeof inlineCamel.mimeType === 'string'
      ? inlineCamel.mimeType
      : null) ??
    '';
  return rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
}

function isExplicitNonVideoNode(node: Record<string, unknown>): boolean {
  if (isPlainRecord(node.video)) return false;

  const nodeType = typeof node.type === 'string' ? node.type.trim().toLowerCase() : '';
  if (nodeType && !ALLOWED_VIDEO_CONTAINER_TYPES.has(nodeType)) {
    return true;
  }

  const rawMime = getNormalizedNodeMime(node);
  if (rawMime && !rawMime.startsWith('video/') && rawMime !== 'application/octet-stream') {
    return true;
  }

  return false;
}

function isExplicitVideoNode(node: unknown): boolean {
  if (!isPlainRecord(node)) return false;
  const nodeType = typeof node.type === 'string' ? node.type.trim().toLowerCase() : '';
  if (nodeType === 'video' || isPlainRecord(node.video)) return true;
  return getNormalizedNodeMime(node).startsWith('video/');
}

function collectNestedContainerItems(container: Record<string, unknown>): unknown[] {
  const items: unknown[] = [];
  if (Array.isArray(container.content)) {
    items.push(...container.content);
  } else if (isPlainRecord(container.content)) {
    items.push(container.content);
  }
  if (Array.isArray(container.outputs)) {
    items.push(...container.outputs);
  }
  if (Array.isArray(container.parts)) {
    items.push(...container.parts);
  }
  items.push(container);
  return items;
}

function collectCandidatesFromStepsAndOutputs(raw: Record<string, unknown>): unknown[] {
  const responseRec = isPlainRecord(raw.response) ? raw.response : null;
  const allSteps: unknown[] = [
    ...(Array.isArray(raw.steps) ? raw.steps : []),
    ...(responseRec && Array.isArray(responseRec.steps) ? responseRec.steps : []),
  ];

  const modelOutputSteps: Record<string, unknown>[] = [];
  const otherSteps: Record<string, unknown>[] = [];
  for (const step of allSteps) {
    if (!isPlainRecord(step)) continue;
    const stepType = typeof step.type === 'string' ? step.type.trim().toLowerCase() : '';
    if (stepType === 'thought') continue;
    if (stepType === 'model_output') {
      modelOutputSteps.push(step);
    } else {
      otherSteps.push(step);
    }
  }

  const combined: unknown[] = [];
  for (const step of [...modelOutputSteps, ...otherSteps]) {
    combined.push(...collectNestedContainerItems(step));
  }

  const allOutputs: unknown[] = [
    ...(Array.isArray(raw.outputs) ? raw.outputs : []),
    ...(responseRec && Array.isArray(responseRec.outputs) ? responseRec.outputs : []),
  ];
  for (const output of allOutputs) {
    if (isPlainRecord(output)) {
      if (Array.isArray(output.content)) {
        combined.push(...output.content);
      } else if (isPlainRecord(output.content)) {
        combined.push(output.content);
      }
      if (Array.isArray(output.parts)) {
        combined.push(...output.parts);
      }
    }
    combined.push(output);
  }

  combined.push(
    raw.output_video,
    raw.outputVideo,
    responseRec ? responseRec.output_video : null,
    responseRec ? responseRec.video : null
  );

  const explicitVideoNodes: unknown[] = [];
  const genericNodes: unknown[] = [];
  for (const node of combined) {
    if (isExplicitVideoNode(node)) {
      explicitVideoNodes.push(node);
    } else {
      genericNodes.push(node);
    }
  }

  return [...explicitVideoNodes, ...genericNodes];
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
  if (!isPlainRecord(node) || isExplicitNonVideoNode(node)) {
    return {
      mediaUri: null,
      fileResourceName: null,
      inlineVideoBase64: null,
      inlineVideoMimeType: null,
    };
  }

  const videoSub = isPlainRecord(node.video) ? node.video : null;
  const inlineSnake = isPlainRecord(node.inline_data) ? node.inline_data : null;
  const inlineCamel = isPlainRecord(node.inlineData) ? node.inlineData : null;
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
        : inlineSnake &&
            typeof inlineSnake.data === 'string' &&
            inlineSnake.data.trim().length > 0
          ? inlineSnake.data.trim()
          : inlineCamel &&
              typeof inlineCamel.data === 'string' &&
              inlineCamel.data.trim().length > 0
            ? inlineCamel.data.trim()
            : null;

  if (inlineCandidate) {
    const normalizedMime = getNormalizedNodeMime(node);
    return {
      mediaUri: null,
      fileResourceName: null,
      inlineVideoBase64: inlineCandidate,
      inlineVideoMimeType: normalizedMime.startsWith('video/') ? normalizedMime : 'video/mp4',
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
    const candidateNodes = collectCandidatesFromStepsAndOutputs(raw);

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
