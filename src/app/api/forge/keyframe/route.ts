import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import { isBlockedHostnameOrIp } from '@/lib/forge/ffmpeg-worker-protocol';
import {
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  normalizeGeminiByokProviderAlias,
} from '@/lib/forge/gemini-omni-protocol';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  resolveAspectRatio,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import {
  releaseSparkHoldRpc,
  reserveSparkCreditsRpc,
  resolveManagedEngineKey,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { AspectRatio } from '@/lib/types/database.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX = 15;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const MAX_RATE_MAP_KEYS = 500;
const UPSTREAM_TIMEOUT_MS = 35_000;
const MAX_KEYFRAME_BYTES = 5_242_880;
const KEYFRAME_BUCKET = 'forge-keyframes';
const KEYFRAME_STYLE_SUFFIX =
  'single crisp animation keyframe still, no split screen, no subtitles, no UI text';

type KeyframeProvider = 'gemini_veo' | 'fal_ai';
type KeyframeBillingMode = 'byok' | 'spark_credits';
type AllowedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

interface GeneratedKeyframeBytes {
  bytes: Buffer;
  mimeType: AllowedImageMime;
  ext: 'png' | 'jpg' | 'webp';
}

interface UpstreamKeyframeOutcome {
  ok: true;
  image: GeneratedKeyframeBytes;
}

interface UpstreamKeyframeFailure {
  ok: false;
  authError?: boolean;
  message: string;
}

type UpstreamKeyframeResult = UpstreamKeyframeOutcome | UpstreamKeyframeFailure;

const userKeyframeTimestamps = new Map<string, number[]>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (userKeyframeTimestamps.size > MAX_RATE_MAP_KEYS) {
    for (const [key, entries] of userKeyframeTimestamps.entries()) {
      const fresh = entries.filter((ts) => ts > windowStart);
      if (fresh.length === 0) {
        userKeyframeTimestamps.delete(key);
      } else {
        userKeyframeTimestamps.set(key, fresh);
      }
    }
  }

  const existing = (userKeyframeTimestamps.get(userId) ?? []).filter(
    (ts) => ts > windowStart
  );
  if (existing.length >= RATE_LIMIT_MAX) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    userKeyframeTimestamps.set(userId, existing);
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  userKeyframeTimestamps.set(userId, existing);
  return { allowed: true, retryAfterSec: 0 };
}

function isBlockedTargetHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || isBlockedHostnameOrIp(host)) {
    return true;
  }
  if (host.includes(':')) {
    if (host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) {
      return true;
    }
  }
  return false;
}

function validatePublicImageHttpsUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    if (isBlockedTargetHost(parsed.hostname)) return null;
    return parsed.toString();
  } catch (err) {
    console.warn('[api/forge/keyframe] rejected invalid upstream image URL:', err);
    return null;
  }
}

function detectImageMimeFromBytes(buf: Buffer): AllowedImageMime | null {
  if (buf.byteLength < 12) return null;
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function mimeToExt(mime: AllowedImageMime): 'png' | 'jpg' | 'webp' {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/webp') return 'webp';
  return 'png';
}

function validateImageBuffer(
  buf: Buffer,
  declaredMime?: string | null
): GeneratedKeyframeBytes | null {
  if (buf.byteLength === 0 || buf.byteLength > MAX_KEYFRAME_BYTES) {
    return null;
  }
  const detected = detectImageMimeFromBytes(buf);
  if (!detected) return null;

  if (declaredMime) {
    const cleanDeclared = declaredMime.split(';')[0]?.trim().toLowerCase() ?? '';
    if (
      cleanDeclared &&
      cleanDeclared !== 'image/png' &&
      cleanDeclared !== 'image/jpeg' &&
      cleanDeclared !== 'image/jpg' &&
      cleanDeclared !== 'image/webp' &&
      cleanDeclared !== 'application/octet-stream'
    ) {
      return null;
    }
  }

  return { bytes: buf, mimeType: detected, ext: mimeToExt(detected) };
}

function decodeBase64Image(
  rawBase64: string,
  declaredMime?: string | null
): GeneratedKeyframeBytes | null {
  const compact = rawBase64.replace(/\s+/g, '');
  if (!compact || !/^[A-Za-z0-9+/=]+$/.test(compact)) {
    return null;
  }
  // Rough upper bound before decoding to prevent excessive memory allocation
  const maxEncodedLen = Math.ceil((MAX_KEYFRAME_BYTES * 4) / 3) + 16;
  if (compact.length > maxEncodedLen) {
    return null;
  }
  const buf = Buffer.from(compact, 'base64');
  return validateImageBuffer(buf, declaredMime);
}

async function readResponseBytesWithLimit(
  res: Response,
  maxBytes: number
): Promise<Buffer | null> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }
  if (!res.body) {
    const ab = await res.arrayBuffer();
    return ab.byteLength <= maxBytes ? Buffer.from(ab) : null;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch((cancelErr: unknown) => {
          console.warn('[api/forge/keyframe] stream cancel warning:', cancelErr);
        });
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

function stripMotionAndAudioClutter(input: string): string {
  if (!input.trim()) return '';
  let text = input
    // Remove bracketed/parenthesized audio, SFX, dialogue, or camera-motion tags
    .replace(/\[(?:sfx|audio|sound|foley|music|ambient|dialogue|vo|voice|camera(?:\s+motion|\s+movement)?)\s*:[^\]]*\]/gi, ' ')
    .replace(/\((?:sfx|audio|sound|foley|music|ambient|dialogue|vo|voice|camera(?:\s+motion|\s+movement)?)\s*:[^)]*\)/gi, ' ');

  // Remove labeled clauses line-by-line or sentence-by-sentence
  const keptLines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !/^(?:sfx|audio|sound|foley|music|ambient|dialogue|speaker|voice(?:-over|\s*over)?|lip[\s-]?sync|camera(?:\s+motion|\s+movement)?)\s*:/i.test(
          line
        )
    );

  text = keptLines.join('. ');

  // Strip common motion-verb camera directives inline
  text = text
    .replace(
      /\b(?:slow\s+push[\s-]in|push[\s-]in|pull[\s-]back|zoom[\s-]in|zoom[\s-]out|pan\s+left|pan\s+right|whip[\s-]pan|tracking\s+dolly|dolly\s+(?:in|out|left|right|zoom)|crane[\s-]up|crane[\s-]down|handheld\s+(?:shake|camera|motion)|camera\s+(?:slowly\s+)?(?:pans|tilts|tracks|dollies|zooms|pushes|pulls|orbits|shakes|moves|sweeps)(?:\s+[^.,;]+)?)\b/gi,
      ' '
    )
    .replace(/\b(?:sfx|audio|foley|sound\s+effect(?:s)?|ambient\s+noise|lip[\s-]?sync(?:ed)?)\s*[:=-]?\s*[^.,;]*/gi, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:fps|sec(?:onds?)?)\s+clip\b/gi, ' ')
    .replace(/\s*[,;.]\s*[,;.]+/g, ', ')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s,.;:]+|[\s,.;:]+$/g, '');

  return text;
}

function summarizeDescriptor(raw: unknown, maxLen = 320): string {
  if (typeof raw === 'string') {
    return stripMotionAndAudioClutter(trimText(raw, maxLen));
  }
  if (!isRecord(raw)) return '';
  const name = trimText(raw.name, 80);
  const prompt = trimText(raw.visual_prompt ?? raw.visualPrompt ?? raw.description ?? raw.prompt, 360);
  const stateDelta = trimText(
    raw.stateDelta ?? raw.state_delta ?? raw.wardrobe ?? raw.wardrobeLabel,
    180
  );
  const pieces = [
    name,
    stripMotionAndAudioClutter(prompt),
    stripMotionAndAudioClutter(stateDelta),
  ].filter(Boolean);
  return pieces.join(', ').slice(0, maxLen);
}

function summarizeLensLut(raw: unknown): string {
  if (typeof raw === 'string') {
    return stripMotionAndAudioClutter(trimText(raw, 240));
  }
  if (!isRecord(raw)) return '';
  const rules = isRecord(raw.camera_lut_rules) ? raw.camera_lut_rules : raw;
  const pieces = [
    trimText(rules.lensStock ?? rules.lens_stock, 120),
    trimText(rules.lightingPalette ?? rules.lighting_palette, 140),
    trimText(rules.colorLut ?? rules.color_lut, 120),
    trimText(raw.visual_prompt ?? raw.visualPrompt, 180),
  ]
    .map((p) => stripMotionAndAudioClutter(p))
    .filter(Boolean);
  return pieces.join(', ').slice(0, 260);
}

function buildKeyframePrompt(params: {
  rawPrompt: string;
  aspectRatio: AspectRatio;
  shot: Record<string, unknown> | null;
  characters: unknown[];
  location: unknown;
  lensLut: unknown;
}): string {
  const sections: string[] = [];

  const cleanedDirect = stripMotionAndAudioClutter(params.rawPrompt);
  if (cleanedDirect) {
    sections.push(cleanedDirect);
  } else if (params.shot) {
    const shotType = trimText(params.shot.shot_type ?? params.shot.shotType, 40).replace(
      /_/g,
      ' '
    );
    const slugline = stripMotionAndAudioClutter(
      trimText(params.shot.scene_slugline ?? params.shot.sceneSlugline, 160)
    );
    const visual = stripMotionAndAudioClutter(
      trimText(params.shot.visual_prompt ?? params.shot.visualPrompt, 900)
    );
    if (shotType) sections.push(`${shotType} shot framing`);
    if (slugline) sections.push(slugline);
    if (visual) sections.push(visual);
  }

  if (!cleanedDirect) {
    const charDescriptions = params.characters
      .slice(0, 6)
      .map((entry) => summarizeDescriptor(entry, 280))
      .filter(Boolean);
    if (charDescriptions.length > 0) {
      sections.push(`Characters: ${charDescriptions.join('; ')}`);
    }

    const locDesc = summarizeDescriptor(params.location, 280);
    if (locDesc) {
      sections.push(`Setting: ${locDesc}`);
    }

    const lensDesc = summarizeLensLut(params.lensLut);
    if (lensDesc) {
      sections.push(`Look and lighting: ${lensDesc}`);
    }
  }

  const base = sections.join('. ').replace(/\.\s*\./g, '.').trim();
  if (!base) return '';

  const aspectNote =
    params.aspectRatio === '2.35:1' && !base.toLowerCase().includes('2.35')
      ? 'anamorphic widescreen 2.35:1 composition'
      : '';

  const withAspect = aspectNote ? `${base}. ${aspectNote}` : base;
  const trimmedBase = withAspect.slice(0, 2400).replace(/[\s,.;]+$/g, '');
  if (trimmedBase.toLowerCase().includes('single crisp animation keyframe still')) {
    return trimmedBase;
  }
  return `${trimmedBase}, ${KEYFRAME_STYLE_SUFFIX}`;
}

function toImagenAspectRatio(aspectRatio: AspectRatio): '16:9' | '9:16' | '4:3' | '1:1' {
  switch (aspectRatio) {
    case '9:16':
      return '9:16';
    case '4:3':
      return '4:3';
    case '1:1':
      return '1:1';
    case '2.35:1':
    case '16:9':
    default:
      return '16:9';
  }
}

function toFalImageSize(
  aspectRatio: AspectRatio
): 'landscape_16_9' | 'portrait_16_9' | 'landscape_4_3' | 'square_hd' {
  switch (aspectRatio) {
    case '9:16':
      return 'portrait_16_9';
    case '4:3':
      return 'landscape_4_3';
    case '1:1':
      return 'square_hd';
    case '2.35:1':
    case '16:9':
    default:
      return 'landscape_16_9';
  }
}

function extractGeminiGenerateContentImage(raw: unknown): GeneratedKeyframeBytes | null {
  if (!isRecord(raw) || !Array.isArray(raw.candidates)) return null;
  for (const candidate of raw.candidates) {
    if (!isRecord(candidate)) continue;
    const content = isRecord(candidate.content) ? candidate.content : null;
    if (!content || !Array.isArray(content.parts)) continue;
    for (const part of content.parts) {
      if (!isRecord(part)) continue;
      const inline = isRecord(part.inlineData)
        ? part.inlineData
        : isRecord(part.inline_data)
          ? part.inline_data
          : null;
      if (!inline || typeof inline.data !== 'string') continue;
      const mime =
        typeof inline.mimeType === 'string'
          ? inline.mimeType
          : typeof inline.mime_type === 'string'
            ? inline.mime_type
            : null;
      const decoded = decodeBase64Image(inline.data, mime);
      if (decoded) return decoded;
    }
  }
  return null;
}

function extractImagenPredictImage(raw: unknown): GeneratedKeyframeBytes | null {
  if (!isRecord(raw) || !Array.isArray(raw.predictions)) return null;
  for (const prediction of raw.predictions) {
    if (!isRecord(prediction)) continue;
    const b64 =
      typeof prediction.bytesBase64Encoded === 'string'
        ? prediction.bytesBase64Encoded
        : null;
    if (!b64) continue;
    const mime =
      typeof prediction.mimeType === 'string'
        ? prediction.mimeType
        : typeof prediction.mime_type === 'string'
          ? prediction.mime_type
          : 'image/png';
    const decoded = decodeBase64Image(b64, mime);
    if (decoded) return decoded;
  }
  return null;
}

async function generateWithGemini(params: {
  apiKey: string;
  prompt: string;
  aspectRatio: AspectRatio;
}): Promise<UpstreamKeyframeResult> {
  if (!isValidGeminiApiKeyFormat(params.apiKey)) {
    return {
      ok: false,
      authError: true,
      message: 'The configured Gemini API key format is invalid.',
    };
  }

  const contentEndpoints = [
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-image-preview:generateContent',
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash-preview-image-generation:generateContent',
  ];

  for (const endpoint of contentEndpoints) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: params.prompt }] }],
          generationConfig: { responseModalities: ['IMAGE', 'TEXT'] },
        }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      });

      if (!res.ok) {
        const errText = await res.text().catch((readErr: unknown) => {
          console.warn('[api/forge/keyframe] Gemini error body read failed:', readErr);
          return '';
        });
        console.warn(
          '[api/forge/keyframe] Gemini keyframe endpoint rejected:',
          endpoint.split('/').pop(),
          res.status,
          redactSecrets(errText, [params.apiKey]).slice(0, 220)
        );
        if (res.status === 401 || res.status === 403) {
          return {
            ok: false,
            authError: true,
            message: 'Gemini rejected the API key credentials.',
          };
        }
        continue;
      }

      const json = (await res.json()) as unknown;
      const image = extractGeminiGenerateContentImage(json);
      if (image) {
        return { ok: true, image };
      }
      console.warn(
        '[api/forge/keyframe] Gemini response contained no valid image bytes:',
        endpoint.split('/').pop()
      );
    } catch (err) {
      console.warn(
        '[api/forge/keyframe] Gemini keyframe fetch failed:',
        endpoint.split('/').pop(),
        redactSecrets(err instanceof Error ? err.message : 'network error', [params.apiKey])
      );
    }
  }

  // Fallback to Imagen 3 predict
  const imagenEndpoint =
    'https://generativelanguage.googleapis.com/v1beta/models/imagen-3.0-generate-002:predict';
  try {
    const res = await fetch(imagenEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': params.apiKey,
      },
      body: JSON.stringify({
        instances: [{ prompt: params.prompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio: toImagenAspectRatio(params.aspectRatio),
        },
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'error',
    });

    if (!res.ok) {
      const errText = await res.text().catch((readErr: unknown) => {
        console.warn('[api/forge/keyframe] Imagen error body read failed:', readErr);
        return '';
      });
      console.warn(
        '[api/forge/keyframe] Imagen predict rejected:',
        res.status,
        redactSecrets(errText, [params.apiKey]).slice(0, 220)
      );
      return {
        ok: false,
        authError: res.status === 401 || res.status === 403,
        message: 'Unable to generate keyframe image from the configured image engine.',
      };
    }

    const json = (await res.json()) as unknown;
    const image = extractImagenPredictImage(json);
    if (image) {
      return { ok: true, image };
    }
    return {
      ok: false,
      message: 'The image engine completed without returning valid image bytes.',
    };
  } catch (err) {
    console.warn(
      '[api/forge/keyframe] Imagen predict fetch failed:',
      redactSecrets(err instanceof Error ? err.message : 'network error', [params.apiKey])
    );
    return {
      ok: false,
      message: 'Image generation timed out or failed to reach the provider.',
    };
  }
}

async function generateWithFal(params: {
  apiKey: string;
  prompt: string;
  aspectRatio: AspectRatio;
}): Promise<UpstreamKeyframeResult> {
  let falJson: unknown;
  try {
    const res = await fetch('https://fal.run/fal-ai/flux/schnell', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Key ${params.apiKey}`,
      },
      body: JSON.stringify({
        prompt: params.prompt,
        image_size: toFalImageSize(params.aspectRatio),
        num_images: 1,
        output_format: 'jpeg',
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'error',
    });

    if (!res.ok) {
      const errText = await res.text().catch((readErr: unknown) => {
        console.warn('[api/forge/keyframe] fal.ai error body read failed:', readErr);
        return '';
      });
      console.warn(
        '[api/forge/keyframe] fal.ai keyframe rejected:',
        res.status,
        redactSecrets(errText, [params.apiKey]).slice(0, 220)
      );
      return {
        ok: false,
        authError: res.status === 401 || res.status === 403,
        message: 'Unable to generate keyframe image from fal.ai.',
      };
    }

    falJson = (await res.json()) as unknown;
  } catch (err) {
    console.warn(
      '[api/forge/keyframe] fal.ai fetch failed:',
      redactSecrets(err instanceof Error ? err.message : 'network error', [params.apiKey])
    );
    return {
      ok: false,
      message: 'fal.ai keyframe generation timed out or failed.',
    };
  }

  let candidateUrl = '';
  let declaredMime: string | null = null;
  if (isRecord(falJson)) {
    const firstImg =
      Array.isArray(falJson.images) && isRecord(falJson.images[0])
        ? falJson.images[0]
        : isRecord(falJson.image)
          ? falJson.image
          : null;
    if (firstImg && typeof firstImg.url === 'string') {
      candidateUrl = firstImg.url.trim();
      declaredMime =
        typeof firstImg.content_type === 'string' ? firstImg.content_type : null;
    }
  }

  if (!candidateUrl) {
    return {
      ok: false,
      message: 'fal.ai completed without returning a keyframe image.',
    };
  }

  const dataMatch = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    candidateUrl
  );
  if (dataMatch) {
    const decoded = decodeBase64Image(dataMatch[2], dataMatch[1]);
    if (decoded) return { ok: true, image: decoded };
    return { ok: false, message: 'Generated keyframe image exceeded limits or was invalid.' };
  }

  const safeImageUrl = validatePublicImageHttpsUrl(candidateUrl);
  if (!safeImageUrl) {
    console.warn('[api/forge/keyframe] rejected non-public fal.ai image URL');
    return {
      ok: false,
      message: 'Generated keyframe URL failed security validation.',
    };
  }

  try {
    const imgRes = await fetch(safeImageUrl, {
      method: 'GET',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      redirect: 'error',
    });
    if (!imgRes.ok) {
      console.warn('[api/forge/keyframe] fal.ai image download failed:', imgRes.status);
      return { ok: false, message: 'Unable to download generated keyframe image.' };
    }
    const rawBuf = await readResponseBytesWithLimit(imgRes, MAX_KEYFRAME_BYTES);
    if (!rawBuf) {
      return { ok: false, message: 'Generated keyframe image exceeded the 5 MB limit.' };
    }
    const validated = validateImageBuffer(
      rawBuf,
      imgRes.headers.get('content-type') ?? declaredMime
    );
    if (!validated) {
      return { ok: false, message: 'Generated keyframe image format is unsupported.' };
    }
    return { ok: true, image: validated };
  } catch (err) {
    console.warn(
      '[api/forge/keyframe] fal.ai image fetch error:',
      redactSecrets(err instanceof Error ? err.message : 'network error', [params.apiKey])
    );
    return { ok: false, message: 'Unable to download generated keyframe image.' };
  }
}

async function resolveByokKeyframeCredential(params: {
  request: NextRequest;
  supabase: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['supabase'];
  userId: string;
  explicitProviderRaw: string;
}): Promise<{ provider: KeyframeProvider; apiKey: string } | null> {
  const headerKey = params.request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const rawHeaderProvider = params.request.headers.get('x-ff-byok-provider')?.trim() ?? '';
  const normHeaderProvider = normalizeGeminiByokProviderAlias(rawHeaderProvider);
  const normExplicit = normalizeGeminiByokProviderAlias(params.explicitProviderRaw);

  if (headerKey.length >= 6) {
    if (normHeaderProvider === 'gemini_veo' || normHeaderProvider === 'fal_ai') {
      return { provider: normHeaderProvider, apiKey: headerKey };
    }
    if (!normHeaderProvider) {
      const inferred: KeyframeProvider =
        normExplicit === 'fal_ai'
          ? 'fal_ai'
          : isValidGeminiApiKeyFormat(headerKey)
            ? 'gemini_veo'
            : 'fal_ai';
      return { provider: inferred, apiKey: headerKey };
    }
  }

  if (!isCloudEncryptionConfigured()) {
    return null;
  }

  const lookupProviders = [
    ...getProviderLookupAliases('gemini_veo'),
    'fal_ai',
  ];

  const { data, error } = await params.supabase
    .from('maker_provider_connections')
    .select('provider, encrypted_key_ciphertext, storage_mode, is_active, updated_at')
    .eq('user_id', params.userId)
    .in('provider', lookupProviders)
    .eq('storage_mode', 'encrypted_cloud')
    .eq('is_active', true)
    .order('updated_at', { ascending: false });

  if (error) {
    if (!isMissingSchemaError(error) && !isMissingColumnError(error)) {
      console.warn('[api/forge/keyframe] stored key lookup warning:', error.message);
    }
    return null;
  }

  const byProvider = new Map<KeyframeProvider, string>();
  if (Array.isArray(data)) {
    for (const row of data) {
      if (!isRecord(row) || typeof row.encrypted_key_ciphertext !== 'string') continue;
      const slug = normalizeGeminiByokProviderAlias(trimText(row.provider, 40));
      if (slug !== 'gemini_veo' && slug !== 'fal_ai') continue;
      if (byProvider.has(slug)) continue;
      try {
        const decrypted = decryptByokKey(row.encrypted_key_ciphertext);
        byProvider.set(slug, decrypted);
      } catch (err) {
        console.warn(
          '[api/forge/keyframe] failed to decrypt stored provider key:',
          redactSecrets(err instanceof Error ? err.message : 'decrypt error')
        );
      }
    }
  }

  if (normExplicit === 'fal_ai' && byProvider.has('fal_ai')) {
    return { provider: 'fal_ai', apiKey: byProvider.get('fal_ai') as string };
  }
  if (byProvider.has('gemini_veo')) {
    return { provider: 'gemini_veo', apiKey: byProvider.get('gemini_veo') as string };
  }
  if (byProvider.has('fal_ai')) {
    return { provider: 'fal_ai', apiKey: byProvider.get('fal_ai') as string };
  }
  return null;
}

function resolveManagedKeyframeCandidates(): Array<{
  provider: KeyframeProvider;
  apiKey: string;
}> {
  const candidates: Array<{ provider: KeyframeProvider; apiKey: string }> = [];
  const geminiManaged = resolveManagedEngineKey('gemini_veo');
  if (geminiManaged.configured && geminiManaged.apiKey) {
    candidates.push({ provider: 'gemini_veo', apiKey: geminiManaged.apiKey });
  }
  const falKey = process.env.BIFROST_MANAGED_FAL_KEY?.trim() ?? '';
  if (falKey.length >= 6) {
    candidates.push({ provider: 'fal_ai', apiKey: falKey });
  }
  return candidates;
}

async function ensureKeyframeBucket(
  admin: NonNullable<ReturnType<typeof createAdminClient>>
): Promise<boolean> {
  const { error: getErr } = await admin.storage.getBucket(KEYFRAME_BUCKET);
  if (!getErr) {
    return true;
  }

  const { error: createErr } = await admin.storage.createBucket(KEYFRAME_BUCKET, {
    public: true,
    fileSizeLimit: MAX_KEYFRAME_BYTES,
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
  });
  if (createErr && !/already exists/i.test(createErr.message)) {
    console.warn('[api/forge/keyframe] unable to create keyframe bucket:', createErr.message);
    return false;
  }
  return true;
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rate = checkRateLimit(authPrecheck.user.id);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Too many keyframe requests. Please wait a few minutes and try again.',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const rawShotId = trimText(body.shotId ?? body.shot_id, 64);
  let dbShotId: string | null = null;
  let dbShotAspectRatio: string | null = null;

  if (rawShotId && UUID_RE.test(rawShotId)) {
    const { data: shotRow, error: shotErr } = await auth.db
      .from('forge_shot_cards')
      .select('id, series_id, aspect_ratio')
      .eq('id', rawShotId)
      .maybeSingle();

    if (shotErr && !isMissingSchemaError(shotErr)) {
      console.warn('[api/forge/keyframe] shot lookup warning:', shotErr.message);
      return NextResponse.json(
        { ok: false, error: 'Unable to verify the referenced shot card.' },
        { status: 400 }
      );
    }

    if (shotRow && isRecord(shotRow)) {
      if (shotRow.series_id !== seriesId) {
        return NextResponse.json(
          { ok: false, error: 'Shot card does not belong to this series.' },
          { status: 403 }
        );
      }
      dbShotId = trimText(shotRow.id, 64) || null;
      dbShotAspectRatio =
        typeof shotRow.aspect_ratio === 'string' ? shotRow.aspect_ratio : null;
    }
  }

  const rawPrompt = trimText(body.prompt, 2400);
  let shotMeta: Record<string, unknown> | null = isRecord(body.shot) ? body.shot : null;
  let characters: unknown[] = Array.isArray(body.characters) ? body.characters : [];
  let location: unknown = body.location ?? null;
  let lensLut: unknown = body.lensLut ?? body.lens_lut ?? null;

  // Hydrate shot + world context from DB when caller omitted prompt and metadata
  if (!rawPrompt && !shotMeta && dbShotId) {
    const [fullShotRes, worldAssetsRes] = await Promise.all([
      auth.db
        .from('forge_shot_cards')
        .select('*')
        .eq('id', dbShotId)
        .eq('series_id', seriesId)
        .maybeSingle(),
      auth.db
        .from('forge_world_assets')
        .select('id, asset_type, name, visual_prompt, state_variants, camera_lut_rules')
        .eq('series_id', seriesId),
    ]);

    if (!fullShotRes.error && isRecord(fullShotRes.data)) {
      shotMeta = fullShotRes.data;
    }

    if (!worldAssetsRes.error && Array.isArray(worldAssetsRes.data) && shotMeta) {
      const assetsById = new Map<string, Record<string, unknown>>();
      for (const row of worldAssetsRes.data) {
        if (isRecord(row) && typeof row.id === 'string') {
          assetsById.set(row.id, row);
        }
      }

      if (characters.length === 0 && Array.isArray(shotMeta.character_asset_ids)) {
        const stateMap = isRecord(shotMeta.character_state_map)
          ? shotMeta.character_state_map
          : {};
        const fallbackWardrobe = trimText(shotMeta.wardrobe_variant_label, 80);

        characters = shotMeta.character_asset_ids
          .map((id): Record<string, unknown> | null => {
            if (typeof id !== 'string') return null;
            const asset = assetsById.get(id);
            if (!asset) return null;
            const desiredLabel =
              typeof stateMap[id] === 'string'
                ? trimText(stateMap[id], 80)
                : fallbackWardrobe;
            let stateDelta = '';
            if (desiredLabel && Array.isArray(asset.state_variants)) {
              const matched = asset.state_variants.find(
                (v) =>
                  isRecord(v) &&
                  typeof v.label === 'string' &&
                  v.label.toLowerCase() === desiredLabel.toLowerCase()
              );
              if (matched && isRecord(matched) && typeof matched.promptDelta === 'string') {
                stateDelta = matched.promptDelta;
              }
            }
            return {
              name: asset.name,
              visual_prompt: asset.visual_prompt,
              stateDelta: stateDelta || desiredLabel,
            };
          })
          .filter((item): item is Record<string, unknown> => item !== null);
      }

      if (
        !location &&
        typeof shotMeta.location_asset_id === 'string' &&
        assetsById.has(shotMeta.location_asset_id)
      ) {
        location = assetsById.get(shotMeta.location_asset_id) ?? null;
      }

      if (
        !lensLut &&
        typeof shotMeta.lens_asset_id === 'string' &&
        assetsById.has(shotMeta.lens_asset_id)
      ) {
        lensLut = assetsById.get(shotMeta.lens_asset_id) ?? null;
      }
    }
  }

  const safeAspectRatio: AspectRatio = resolveAspectRatio(
    body.aspectRatio ?? body.aspect_ratio ?? dbShotAspectRatio,
    auth.series.primary_aspect_ratio
  );

  const keyframePrompt = buildKeyframePrompt({
    rawPrompt,
    aspectRatio: safeAspectRatio,
    shot: shotMeta,
    characters,
    location,
    lensLut,
  });

  if (!keyframePrompt) {
    return NextResponse.json(
      { ok: false, error: 'A visual prompt or shot metadata is required to generate a keyframe.' },
      { status: 400 }
    );
  }

  const rawBillingMode = trimText(body.billingMode ?? body.billing_mode, 32).toLowerCase();
  const explicitProviderRaw = trimText(body.byokProvider ?? body.byok_provider, 40);

  let byokCred: { provider: KeyframeProvider; apiKey: string } | null = null;
  if (rawBillingMode !== 'spark_credits') {
    byokCred = await resolveByokKeyframeCredential({
      request,
      supabase: auth.supabase,
      userId: auth.user.id,
      explicitProviderRaw,
    });
  }

  let usedBillingMode: KeyframeBillingMode;
  if (rawBillingMode === 'spark_credits') {
    usedBillingMode = 'spark_credits';
  } else if (rawBillingMode === 'byok') {
    if (!byokCred) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Connect a personal Gemini or fal.ai API key in Bifrost to generate keyframes at no Spark cost.',
        },
        { status: 400 }
      );
    }
    usedBillingMode = 'byok';
  } else {
    usedBillingMode = byokCred ? 'byok' : 'spark_credits';
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: 'Keyframe storage service is currently unavailable.' },
      { status: 503 }
    );
  }

  let activeHoldId: string | null = null;
  let creditsCharged = 0;

  const refundHoldIfNeeded = async (reason: string): Promise<void> => {
    if (activeHoldId) {
      const holdToRelease = activeHoldId;
      activeHoldId = null;
      await releaseSparkHoldRpc(holdToRelease, reason, admin);
    }
  };

  try {
    let generatedImage: GeneratedKeyframeBytes | null = null;

    if (usedBillingMode === 'byok' && byokCred) {
      const upstream =
        byokCred.provider === 'gemini_veo'
          ? await generateWithGemini({
              apiKey: byokCred.apiKey,
              prompt: keyframePrompt,
              aspectRatio: safeAspectRatio,
            })
          : await generateWithFal({
              apiKey: byokCred.apiKey,
              prompt: keyframePrompt,
              aspectRatio: safeAspectRatio,
            });

      if (!upstream.ok) {
        return NextResponse.json(
          { ok: false, error: upstream.message },
          { status: upstream.authError ? 401 : 502 }
        );
      }
      generatedImage = upstream.image;
    } else {
      const managedCandidates = resolveManagedKeyframeCandidates();
      if (managedCandidates.length === 0) {
        return NextResponse.json(
          {
            ok: false,
            code: 'managed_engine_unavailable',
            error:
              'Managed keyframe generation is not enabled yet. Connect your personal Gemini or fal.ai API key in Bifrost.',
          },
          { status: 503 }
        );
      }

      const reserve = await reserveSparkCreditsRpc(
        {
          userId: auth.user.id,
          seriesId,
          shotCardId: dbShotId,
          idempotencyKey: `keyframe:${auth.user.id}:${seriesId}:${dbShotId ?? 'adhoc'}:${randomUUID()}`,
          engineSlug: 'keyframe_still',
          modelVariant: 'keyframe_still',
          resolution: '720p',
          durationSeconds: 1,
          credits: 1,
          wholesaleUsd: 0.02,
          maxConcurrent: 4,
        },
        admin
      );

      if (!reserve.ok) {
        if (reserve.schemaMissing || reserve.errorCode === 'admin_client_unavailable') {
          return NextResponse.json(
            {
              ok: false,
              code: 'spark_schema_pending',
              error:
                'Spark Credits tables are not active yet. Connect your personal API key in Bifrost.',
            },
            { status: 503 }
          );
        }
        if (reserve.errorCode === 'insufficient_credits') {
          return NextResponse.json(
            {
              ok: false,
              code: 'insufficient_spark_credits',
              error: 'Insufficient Spark Credits. Generating a keyframe requires 1 Spark.',
              requiredCredits: 1,
              availableCredits: reserve.availableCredits,
            },
            { status: 402 }
          );
        }
        if (reserve.errorCode === 'max_concurrent_holds') {
          return NextResponse.json(
            {
              ok: false,
              code: 'max_concurrent_holds',
              error: 'Too many Spark generations are currently in flight. Please wait a moment.',
            },
            { status: 429 }
          );
        }
        return NextResponse.json(
          { ok: false, error: 'Unable to reserve Spark Credits for keyframe generation.' },
          { status: 500 }
        );
      }

      activeHoldId = reserve.holdId;
      creditsCharged = 1;

      for (const candidate of managedCandidates) {
        const attempt =
          candidate.provider === 'gemini_veo'
            ? await generateWithGemini({
                apiKey: candidate.apiKey,
                prompt: keyframePrompt,
                aspectRatio: safeAspectRatio,
              })
            : await generateWithFal({
                apiKey: candidate.apiKey,
                prompt: keyframePrompt,
                aspectRatio: safeAspectRatio,
              });

        if (attempt.ok) {
          generatedImage = attempt.image;
          break;
        }
      }

      if (!generatedImage) {
        await refundHoldIfNeeded('keyframe_upstream_failed');
        return NextResponse.json(
          {
            ok: false,
            error:
              'Unable to generate keyframe image right now. Your Spark Credit was automatically refunded.',
            refunded: true,
          },
          { status: 502 }
        );
      }
    }

    const bucketReady = await ensureKeyframeBucket(admin);
    if (!bucketReady) {
      await refundHoldIfNeeded('keyframe_storage_bucket_failed');
      return NextResponse.json(
        {
          ok: false,
          error: 'Unable to prepare keyframe storage. Please try again shortly.',
          ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
        },
        { status: 502 }
      );
    }

    const safeShotId =
      dbShotId ??
      (rawShotId && /^[a-zA-Z0-9_-]{1,64}$/.test(rawShotId) ? rawShotId : 'shot');
    const storagePath = `${auth.user.id}/${seriesId}/${safeShotId}-${Date.now()}.${generatedImage.ext}`;

    const { error: uploadErr } = await admin.storage
      .from(KEYFRAME_BUCKET)
      .upload(storagePath, generatedImage.bytes, {
        contentType: generatedImage.mimeType,
        upsert: true,
        cacheControl: '31536000',
      });

    if (uploadErr) {
      console.warn('[api/forge/keyframe] storage upload failed:', uploadErr.message);
      await refundHoldIfNeeded('keyframe_storage_upload_failed');
      return NextResponse.json(
        {
          ok: false,
          error: 'Unable to save generated keyframe image.',
          ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
        },
        { status: 502 }
      );
    }

    const { data: publicData } = admin.storage
      .from(KEYFRAME_BUCKET)
      .getPublicUrl(storagePath);
    const imageUrl = publicData?.publicUrl?.trim() ?? '';
    if (!imageUrl) {
      await refundHoldIfNeeded('keyframe_public_url_failed');
      return NextResponse.json(
        {
          ok: false,
          error: 'Unable to resolve the saved keyframe image URL.',
          ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
        },
        { status: 502 }
      );
    }

    if (activeHoldId) {
      const holdToSettle = activeHoldId;
      activeHoldId = null;
      const settleRes = await settleSparkHoldRpc(holdToSettle, null, admin);
      if (!settleRes.ok) {
        console.warn(
          '[api/forge/keyframe] settle warning after keyframe upload:',
          settleRes.errorCode ?? 'unknown'
        );
      }
    }

    if (dbShotId) {
      const { error: updateErr } = await auth.db
        .from('forge_shot_cards')
        .update({
          first_frame_url: imageUrl,
          updated_at: new Date().toISOString(),
        })
        .eq('id', dbShotId)
        .eq('series_id', seriesId);

      if (updateErr) {
        console.warn(
          '[api/forge/keyframe] non-fatal shot first_frame_url update warning:',
          updateErr.message
        );
      }
    }

    return NextResponse.json({
      ok: true,
      imageUrl,
      aspectRatio: safeAspectRatio,
      billingMode: usedBillingMode,
      creditsCharged,
    });
  } catch (err) {
    console.warn(
      '[api/forge/keyframe] unexpected failure:',
      redactSecrets(err instanceof Error ? err.message : 'unknown error')
    );
    await refundHoldIfNeeded('keyframe_unexpected_error');
    return NextResponse.json(
      {
        ok: false,
        error: 'Keyframe generation failed unexpectedly. Please try again.',
        ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
      },
      { status: 502 }
    );
  }
}
