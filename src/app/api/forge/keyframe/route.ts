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
import { isSafeOdinCitationHttpsUrl } from '@/lib/forge/odin-directory-guardrails';
import {
  buildMotionRigKeyframePairPrompts,
  getMotionBlueprintBySlug,
  isAnimeMediumFromGenres,
  type OdinMotionBlueprint,
} from '@/lib/forge/odin-motion-blueprints';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  normalizeShotCardRow,
  normalizeWorldAssetRow,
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
import type {
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX = 15;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const MAX_RATE_MAP_KEYS = 500;
const UPSTREAM_TIMEOUT_MS = 35_000;
const REFERENCE_IMAGE_TIMEOUT_MS = 10_000;
const MAX_REFERENCE_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_KEYFRAME_BYTES = 5_242_880;
const KEYFRAME_BUCKET = 'forge-keyframes';
const KEYFRAME_STYLE_SUFFIX =
  'single crisp animation keyframe still, no split screen, no subtitles, no UI text';

type KeyframeProvider = 'gemini_veo' | 'fal_ai';
type KeyframeBillingMode = 'byok' | 'spark_credits';
type AllowedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';
type KeyframeGenerationMode = 'single_start' | 'motion_rig_pair' | 'character_turnaround';
type CharacterTurnaroundSlot = 'front' | 'three_quarter' | 'expression';

interface GeminiInlineImagePart {
  inline_data: {
    mime_type: AllowedImageMime;
    data: string;
  };
}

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
    if (host.startsWith('fc') || host.startsWith('fd') || /^fe[89ab][0-9a-f]?:/i.test(host)) {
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

async function fetchReferenceImageInlinePart(
  url: string
): Promise<GeminiInlineImagePart | null> {
  const safeUrl = validatePublicImageHttpsUrl(url);
  if (!safeUrl) {
    return null;
  }

  try {
    const res = await fetch(safeUrl, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(REFERENCE_IMAGE_TIMEOUT_MS),
    });
    if (!res.ok) {
      return null;
    }
    const rawBuf = await readResponseBytesWithLimit(res, MAX_REFERENCE_IMAGE_BYTES);
    if (!rawBuf) {
      return null;
    }
    const validated = validateImageBuffer(rawBuf, res.headers.get('content-type'));
    if (!validated) {
      return null;
    }
    return {
      inline_data: {
        mime_type: validated.mimeType,
        data: validated.bytes.toString('base64'),
      },
    };
  } catch (err) {
    console.warn(
      '[api/forge/keyframe] reference image inline fetch skipped:',
      err instanceof Error ? err.message : 'network error'
    );
    return null;
  }
}

async function fetchReferencePartsFromUrls(
  urls: ReadonlyArray<string>,
  maxCount: number
): Promise<GeminiInlineImagePart[]> {
  const unique: string[] = [];
  for (const raw of urls) {
    const trimmed = raw.trim();
    if (!trimmed || !/^https:\/\//i.test(trimmed) || unique.includes(trimmed)) continue;
    unique.push(trimmed);
    if (unique.length >= maxCount) break;
  }
  const results = await Promise.all(unique.map((u) => fetchReferenceImageInlinePart(u)));
  return results.filter((p): p is GeminiInlineImagePart => p !== null);
}

function collectCharacterRefUrlsFromObjects(
  characters: ReadonlyArray<unknown>,
  maxCount = 2
): string[] {
  const urls: string[] = [];
  for (const entry of characters) {
    if (!isRecord(entry)) continue;
    const sheet = isRecord(entry.reference_sheet_json) ? entry.reference_sheet_json : null;
    const candidates = [
      sheet && typeof sheet.frontImageUrl === 'string' ? sheet.frontImageUrl : '',
      typeof entry.reference_image_url === 'string' ? entry.reference_image_url : '',
      typeof entry.referenceImageUrl === 'string' ? entry.referenceImageUrl : '',
      sheet && typeof sheet.threeQuarterImageUrl === 'string' ? sheet.threeQuarterImageUrl : '',
    ];
    for (const url of candidates) {
      const clean = url.trim();
      if (clean && /^https:\/\//i.test(clean) && !urls.includes(clean)) {
        urls.push(clean);
        break;
      }
    }
    if (urls.length >= maxCount) break;
  }
  return urls;
}

function buildCharacterTurnaroundPrompt(params: {
  slot: CharacterTurnaroundSlot;
  assetName: string;
  visualPrompt: string;
  negativePrompt?: string;
  aspectRatio: AspectRatio;
}): string {
  const cleanName = params.assetName.trim() || 'Character';
  const cleanDesc = stripMotionAndAudioClutter(params.visualPrompt).slice(0, 1200);
  const slotDirective =
    params.slot === 'three_quarter'
      ? '3/4 action angle character turnaround sheet, clean light backdrop, preserving exact face, hair, costume colors, and proportions from the reference image'
      : params.slot === 'expression'
        ? '3-expression neutral/determined/smirk bust sheet on clean light backdrop, preserving exact character design, hair, and outfit from the reference image'
        : 'clean front-facing portrait turnaround reference sheet, neutral pose, plain light backdrop';
  const avoidNote =
    params.negativePrompt && params.negativePrompt.trim()
      ? `Avoid: ${params.negativePrompt.trim().slice(0, 260)}.`
      : '';
  const aspectNote = params.aspectRatio === '2.35:1' ? 'balanced studio framing' : `${params.aspectRatio} framing`;

  return [
    `${cleanName} — ${slotDirective}.`,
    cleanDesc ? `Design lock: ${cleanDesc}.` : '',
    avoidNote,
    aspectNote,
    'crisp consistent linework and lighting, no UI text, no watermarks',
  ]
    .filter(Boolean)
    .join(' ');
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
  referenceParts?: ReadonlyArray<GeminiInlineImagePart>;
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

  const requestParts: Array<GeminiInlineImagePart | { text: string }> = [
    ...(params.referenceParts ?? []),
    { text: params.prompt },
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
          contents: [{ parts: requestParts }],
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

async function uploadKeyframeToStorage(params: {
  admin: NonNullable<ReturnType<typeof createAdminClient>>;
  storagePath: string;
  image: GeneratedKeyframeBytes;
}): Promise<{ ok: true; publicUrl: string } | { ok: false; error: string }> {
  const { error: uploadErr } = await params.admin.storage
    .from(KEYFRAME_BUCKET)
    .upload(params.storagePath, params.image.bytes, {
      contentType: params.image.mimeType,
      upsert: true,
      cacheControl: '31536000',
    });

  if (uploadErr) {
    console.warn('[api/forge/keyframe] storage upload failed:', uploadErr.message);
    return { ok: false, error: 'Unable to save generated keyframe image.' };
  }

  const { data: publicData } = params.admin.storage
    .from(KEYFRAME_BUCKET)
    .getPublicUrl(params.storagePath);
  const publicUrl = publicData?.publicUrl?.trim() ?? '';
  if (!publicUrl) {
    return { ok: false, error: 'Unable to resolve the saved keyframe image URL.' };
  }
  return { ok: true, publicUrl };
}

async function generateWithCandidatePool(params: {
  usedBillingMode: KeyframeBillingMode;
  byokCred: { provider: KeyframeProvider; apiKey: string } | null;
  managedCandidates: ReadonlyArray<{ provider: KeyframeProvider; apiKey: string }>;
  prompt: string;
  aspectRatio: AspectRatio;
  referenceParts: ReadonlyArray<GeminiInlineImagePart>;
}): Promise<UpstreamKeyframeResult> {
  if (params.usedBillingMode === 'byok' && params.byokCred) {
    return params.byokCred.provider === 'gemini_veo'
      ? generateWithGemini({
          apiKey: params.byokCred.apiKey,
          prompt: params.prompt,
          aspectRatio: params.aspectRatio,
          referenceParts: params.referenceParts,
        })
      : generateWithFal({
          apiKey: params.byokCred.apiKey,
          prompt: params.prompt,
          aspectRatio: params.aspectRatio,
        });
  }

  let lastResult: UpstreamKeyframeResult = {
    ok: false,
    message: 'Unable to generate keyframe image right now.',
  };
  for (const candidate of params.managedCandidates) {
    const attempt =
      candidate.provider === 'gemini_veo'
        ? await generateWithGemini({
            apiKey: candidate.apiKey,
            prompt: params.prompt,
            aspectRatio: params.aspectRatio,
            referenceParts: params.referenceParts,
          })
        : await generateWithFal({
            apiKey: candidate.apiKey,
            prompt: params.prompt,
            aspectRatio: params.aspectRatio,
          });
    if (attempt.ok) return attempt;
    lastResult = attempt;
  }
  return lastResult;
}

async function loadMotionBlueprintFromDbOrBuiltin(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  slug: string | null | undefined,
  isAnime: boolean
): Promise<OdinMotionBlueprint> {
  const fallbackSlug = isAnime ? 'sakuga_barrier_impact' : 'dop_anamorphic_rack_push';
  const cleanSlug = (slug ?? '').trim();

  if (cleanSlug) {
    const { data, error } = await admin
      .from('odin_motion_blueprints')
      .select('*')
      .eq('slug', cleanSlug)
      .eq('is_active', true)
      .maybeSingle();

    if (!error && isRecord(data) && typeof data.slug === 'string' && typeof data.title === 'string') {
      const overrides = isRecord(data.engine_overrides_json) ? data.engine_overrides_json : {};
      const tempoRaw = trimText(overrides.recommendedTempo, 32);
      const validTempo =
        tempoRaw === 'snappy_sakuga' ||
        tempoRaw === 'measured_cinema' ||
        tempoRaw === 'slow_burn'
          ? tempoRaw
          : 'balanced';
      const catRaw = trimText(data.category, 40);
      const validCat =
        catRaw === 'anime_sakuga' ||
        catRaw === 'action_choreography' ||
        catRaw === 'commercial_product'
          ? catRaw
          : 'cinema_dop';
      return {
        id: typeof data.id === 'string' ? data.id : undefined,
        slug: data.slug,
        title: data.title,
        category: validCat,
        mediumTags: Array.isArray(data.medium_tags)
          ? data.medium_tags.filter((m): m is string => typeof m === 'string')
          : ['all'],
        recommendedEngines: Array.isArray(data.recommended_engines)
          ? data.recommended_engines.filter((e): e is string => typeof e === 'string')
          : ['veo', 'kling'],
        previewClipUrl:
          typeof data.preview_clip_url === 'string' &&
          isSafeOdinCitationHttpsUrl(data.preview_clip_url)
            ? data.preview_clip_url.trim()
            : null,
        startPoseDirective: trimText(data.start_pose_directive, 400),
        endPoseDirective: trimText(data.end_pose_directive, 400),
        trajectoryDirective: trimText(data.trajectory_directive, 400),
        secondaryPhysicsRule: trimText(data.secondary_physics_rule, 400),
        defaultDurationSeconds:
          typeof data.default_duration_seconds === 'number' &&
          Number.isFinite(data.default_duration_seconds)
            ? data.default_duration_seconds
            : 4.5,
        recommendedTempo: validTempo,
        engineOverridesJson: overrides,
        isActive: true,
        isBuiltin: false,
        sha256Hash: trimText(data.sha256_hash, 128),
      };
    }
    if (error && !isMissingSchemaError(error)) {
      console.warn('[api/forge/keyframe] custom motion blueprint lookup warning:', error.message);
    }
  }

  return (
    getMotionBlueprintBySlug(cleanSlug) ??
    getMotionBlueprintBySlug(fallbackSlug) ??
    (getMotionBlueprintBySlug('dop_anamorphic_rack_push') as OdinMotionBlueprint)
  );
}

async function loadWorldAssetsSafe(
  db: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['db'],
  seriesId: string
): Promise<Array<Record<string, unknown>>> {
  const fullRes = await db
    .from('forge_world_assets')
    .select(
      'id, series_id, creator_id, asset_type, name, role_tag, visual_prompt, negative_prompt, reference_image_url, reference_sheet_json, state_variants, camera_lut_rules, sort_order, created_at, updated_at'
    )
    .eq('series_id', seriesId);

  if (!fullRes.error && Array.isArray(fullRes.data)) {
    return fullRes.data.filter(isRecord);
  }

  if (fullRes.error && isMissingColumnError(fullRes.error)) {
    const legacyRes = await db
      .from('forge_world_assets')
      .select(
        'id, series_id, creator_id, asset_type, name, role_tag, visual_prompt, negative_prompt, reference_image_url, state_variants, camera_lut_rules, sort_order, created_at, updated_at'
      )
      .eq('series_id', seriesId);
    if (!legacyRes.error && Array.isArray(legacyRes.data)) {
      return legacyRes.data.filter(isRecord);
    }
  }
  return [];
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

  const rawMode = trimText(body.generationMode ?? body.generation_mode, 40).toLowerCase();
  const generationMode: KeyframeGenerationMode =
    rawMode === 'motion_rig_pair' || rawMode === 'character_turnaround'
      ? rawMode
      : 'single_start';

  const rawSlot = trimText(body.characterSlot ?? body.character_slot, 32).toLowerCase();
  const characterSlot: CharacterTurnaroundSlot =
    rawSlot === 'three_quarter' || rawSlot === 'expression' ? rawSlot : 'front';

  const motionBlueprintSlug = trimText(
    body.motionBlueprintSlug ?? body.motion_blueprint_slug,
    100
  );
  const rawAssetId = trimText(body.assetId ?? body.asset_id, 64);

  const rawShotId = trimText(
    body.shotId ?? body.shot_id ?? body.shotCardId ?? body.shot_card_id,
    64
  );
  let dbShotId: string | null = null;
  let dbShotAspectRatio: string | null = null;
  let fullShotRow: Record<string, unknown> | null = null;

  if (rawShotId && UUID_RE.test(rawShotId)) {
    const { data: shotRow, error: shotErr } = await auth.db
      .from('forge_shot_cards')
      .select('*')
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
      fullShotRow = shotRow;
    }
  }

  const rawPrompt = trimText(body.prompt, 2400);
  const shotMeta: Record<string, unknown> | null = isRecord(body.shot)
    ? body.shot
    : fullShotRow;
  let characters: unknown[] = Array.isArray(body.characters) ? body.characters : [];
  let location: unknown = body.location ?? null;
  let lensLut: unknown = body.lensLut ?? body.lens_lut ?? null;

  const worldAssetRows = await loadWorldAssetsSafe(auth.db, seriesId);
  const normalizedWorldAssets: ForgeWorldAsset[] = worldAssetRows
    .map((row) => normalizeWorldAssetRow(row))
    .filter((a): a is ForgeWorldAsset => a !== null);
  const rawAssetsById = new Map<string, Record<string, unknown>>();
  for (const row of worldAssetRows) {
    if (typeof row.id === 'string') {
      rawAssetsById.set(row.id, row);
    }
  }

  // Hydrate world context from DB when caller omitted explicit metadata
  if (shotMeta && characters.length === 0 && Array.isArray(shotMeta.character_asset_ids)) {
    const stateMap = isRecord(shotMeta.character_state_map)
      ? shotMeta.character_state_map
      : {};
    const fallbackWardrobe = trimText(shotMeta.wardrobe_variant_label, 80);

    characters = shotMeta.character_asset_ids
      .map((id): Record<string, unknown> | null => {
        if (typeof id !== 'string') return null;
        const asset = rawAssetsById.get(id);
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
          reference_image_url: asset.reference_image_url,
          reference_sheet_json: asset.reference_sheet_json,
          stateDelta: stateDelta || desiredLabel,
        };
      })
      .filter((item): item is Record<string, unknown> => item !== null);
  }

  if (
    !location &&
    shotMeta &&
    typeof shotMeta.location_asset_id === 'string' &&
    rawAssetsById.has(shotMeta.location_asset_id)
  ) {
    location = rawAssetsById.get(shotMeta.location_asset_id) ?? null;
  }

  if (
    !lensLut &&
    shotMeta &&
    typeof shotMeta.lens_asset_id === 'string' &&
    rawAssetsById.has(shotMeta.lens_asset_id)
  ) {
    lensLut = rawAssetsById.get(shotMeta.lens_asset_id) ?? null;
  }

  const safeAspectRatio: AspectRatio = resolveAspectRatio(
    body.aspectRatio ?? body.aspect_ratio ?? dbShotAspectRatio,
    auth.series.primary_aspect_ratio
  );

  // Verify billing credentials early before spending effort fetching refs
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

  const managedCandidates =
    usedBillingMode === 'spark_credits' ? resolveManagedKeyframeCandidates() : [];
  if (usedBillingMode === 'spark_credits' && managedCandidates.length === 0) {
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
    // ── Mode A: Multi-Angle Character Turnaround Sheet ──────────────────────
    if (generationMode === 'character_turnaround') {
      let targetAsset: ForgeWorldAsset | null = null;
      if (rawAssetId && UUID_RE.test(rawAssetId)) {
        targetAsset =
          normalizedWorldAssets.find((a) => a.id === rawAssetId) ?? null;
        if (!targetAsset) {
          return NextResponse.json(
            { ok: false, error: 'Character asset not found in this series.' },
            { status: 404 }
          );
        }
      }

      const fallbackName = trimText(body.assetName ?? body.name, 120) || 'Character';
      const baseDesc = rawPrompt || targetAsset?.visual_prompt || '';
      if (!baseDesc.trim()) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Character visual description or prompt is required for turnaround generation.',
          },
          { status: 400 }
        );
      }

      const turnaroundPrompt = buildCharacterTurnaroundPrompt({
        slot: characterSlot,
        assetName: targetAsset?.name ?? fallbackName,
        visualPrompt: baseDesc,
        negativePrompt: targetAsset?.negative_prompt ?? '',
        aspectRatio: safeAspectRatio,
      });

      const refUrls: string[] = [];
      if (characterSlot === 'three_quarter' || characterSlot === 'expression') {
        const frontUrl =
          targetAsset?.reference_sheet_json?.frontImageUrl?.trim() ||
          targetAsset?.reference_image_url?.trim() ||
          trimText(body.frontImageUrl ?? body.referenceImageUrl, 2000);
        if (frontUrl && /^https:\/\//i.test(frontUrl)) {
          refUrls.push(frontUrl);
        }
      }
      const referenceParts = await fetchReferencePartsFromUrls(refUrls, 1);

      if (usedBillingMode === 'spark_credits') {
        const reserve = await reserveSparkCreditsRpc(
          {
            userId: auth.user.id,
            seriesId,
            shotCardId: null,
            idempotencyKey: `turnaround:${auth.user.id}:${seriesId}:${targetAsset?.id ?? 'adhoc'}:${characterSlot}:${randomUUID()}`,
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
                error: 'Spark Credits tables are not active yet. Connect your personal API key in Bifrost.',
              },
              { status: 503 }
            );
          }
          if (reserve.errorCode === 'insufficient_credits') {
            return NextResponse.json(
              {
                ok: false,
                code: 'insufficient_spark_credits',
                error: 'Insufficient Spark Credits. Generating a character turnaround sheet requires 1 Spark.',
                requiredCredits: 1,
                availableCredits: reserve.availableCredits,
              },
              { status: 402 }
            );
          }
          return NextResponse.json(
            { ok: false, error: 'Unable to reserve Spark Credits for turnaround generation.' },
            { status: reserve.errorCode === 'max_concurrent_holds' ? 429 : 500 }
          );
        }
        activeHoldId = reserve.holdId;
        creditsCharged = 1;
      }

      const upstream = await generateWithCandidatePool({
        usedBillingMode,
        byokCred,
        managedCandidates,
        prompt: turnaroundPrompt,
        aspectRatio: safeAspectRatio,
        referenceParts,
      });

      if (!upstream.ok) {
        await refundHoldIfNeeded('turnaround_upstream_failed');
        return NextResponse.json(
          {
            ok: false,
            error:
              usedBillingMode === 'spark_credits'
                ? 'Unable to generate character sheet right now. Your Spark Credit was automatically refunded.'
                : upstream.message,
            ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
          },
          { status: upstream.authError ? 401 : 502 }
        );
      }

      const bucketReady = await ensureKeyframeBucket(admin);
      if (!bucketReady) {
        await refundHoldIfNeeded('turnaround_storage_bucket_failed');
        return NextResponse.json(
          { ok: false, error: 'Unable to prepare keyframe storage.', ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}) },
          { status: 502 }
        );
      }

      const safeAssetId = targetAsset?.id ?? 'char';
      const uploadRes = await uploadKeyframeToStorage({
        admin,
        storagePath: `${auth.user.id}/${seriesId}/char-${safeAssetId}-${characterSlot}-${Date.now()}.${upstream.image.ext}`,
        image: upstream.image,
      });
      if (!uploadRes.ok) {
        await refundHoldIfNeeded('turnaround_storage_upload_failed');
        return NextResponse.json(
          { ok: false, error: uploadRes.error, ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}) },
          { status: 502 }
        );
      }

      if (activeHoldId) {
        const holdToSettle = activeHoldId;
        activeHoldId = null;
        await settleSparkHoldRpc(holdToSettle, null, admin);
      }

      return NextResponse.json({
        ok: true,
        imageUrl: uploadRes.publicUrl,
        characterSlot,
        aspectRatio: safeAspectRatio,
        billingMode: usedBillingMode,
        creditsCharged,
      });
    }

    // ── Mode B: Motion Rig Matched Start + End Keyframe Pair ────────────────
    if (generationMode === 'motion_rig_pair') {
      const normalizedShot: ForgeShotCard =
        normalizeShotCardRow(shotMeta, auth.series.primary_aspect_ratio) ?? {
          id: dbShotId ?? 'adhoc',
          episode_plan_id: '',
          series_id: seriesId,
          shot_number: 1,
          scene_slugline: trimText(body.sceneSlugline, 200),
          shot_type: 'medium',
          camera_motion: 'slow_push_in',
          aspect_ratio: safeAspectRatio,
          duration_seconds: 5,
          target_model: 'Gemini Omni',
          visual_prompt: rawPrompt,
          negative_prompt: '',
          seed_used: null,
          sampler_cfg: null,
          dialogue_line: '',
          speaker_name: '',
          sfx_ambient_note: '',
          first_frame_url: null,
          last_frame_url: null,
          links_from_prev_end_frame: false,
          character_asset_ids: [],
          wardrobe_variant_label: null,
          location_asset_id: null,
          lens_asset_id: null,
          human_craft_note: '',
          render_status: 'planned',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };

      const isAnime = isAnimeMediumFromGenres(
        Array.isArray(auth.series.genre_tags) ? auth.series.genre_tags : [],
        normalizedWorldAssets
      );
      const blueprint = await loadMotionBlueprintFromDbOrBuiltin(
        admin,
        motionBlueprintSlug || normalizedShot.motion_blueprint_slug,
        isAnime
      );

      const pairPrompts = buildMotionRigKeyframePairPrompts({
        shot: normalizedShot,
        worldAssets: normalizedWorldAssets,
        blueprint,
      });

      const refUrls =
        pairPrompts.referenceImageUrls.length > 0
          ? pairPrompts.referenceImageUrls
          : collectCharacterRefUrlsFromObjects(characters, 2);
      const startRefParts = await fetchReferencePartsFromUrls(refUrls, 2);

      if (usedBillingMode === 'spark_credits') {
        const reserve = await reserveSparkCreditsRpc(
          {
            userId: auth.user.id,
            seriesId,
            shotCardId: dbShotId,
            idempotencyKey: `rigpair:${auth.user.id}:${seriesId}:${dbShotId ?? 'adhoc'}:${blueprint.slug}:${randomUUID()}`,
            engineSlug: 'keyframe_still',
            modelVariant: 'motion_rig_pair',
            resolution: '720p',
            durationSeconds: 2,
            credits: 2,
            wholesaleUsd: 0.04,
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
                error: 'Spark Credits tables are not active yet. Connect your personal API key in Bifrost.',
              },
              { status: 503 }
            );
          }
          if (reserve.errorCode === 'insufficient_credits') {
            return NextResponse.json(
              {
                ok: false,
                code: 'insufficient_spark_credits',
                error: 'Insufficient Spark Credits. Generating a Motion Rig keyframe pair requires 2 Sparks.',
                requiredCredits: 2,
                availableCredits: reserve.availableCredits,
              },
              { status: 402 }
            );
          }
          return NextResponse.json(
            { ok: false, error: 'Unable to reserve Spark Credits for keyframe pair generation.' },
            { status: reserve.errorCode === 'max_concurrent_holds' ? 429 : 500 }
          );
        }
        activeHoldId = reserve.holdId;
        creditsCharged = 2;
      }

      const startOutcome = await generateWithCandidatePool({
        usedBillingMode,
        byokCred,
        managedCandidates,
        prompt: pairPrompts.startKeyframePrompt,
        aspectRatio: safeAspectRatio,
        referenceParts: startRefParts,
      });

      if (!startOutcome.ok) {
        await refundHoldIfNeeded('rigpair_start_upstream_failed');
        return NextResponse.json(
          {
            ok: false,
            error:
              usedBillingMode === 'spark_credits'
                ? 'Unable to generate Start keyframe right now. Your 2 Spark Credits were automatically refunded.'
                : startOutcome.message,
            ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
          },
          { status: startOutcome.authError ? 401 : 502 }
        );
      }

      const bucketReady = await ensureKeyframeBucket(admin);
      if (!bucketReady) {
        await refundHoldIfNeeded('rigpair_storage_bucket_failed');
        return NextResponse.json(
          { ok: false, error: 'Unable to prepare keyframe storage.', ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}) },
          { status: 502 }
        );
      }

      const safeShotId =
        dbShotId ??
        (rawShotId && /^[a-zA-Z0-9_-]{1,64}$/.test(rawShotId) ? rawShotId : 'shot');
      const stamp = Date.now();
      const startUpload = await uploadKeyframeToStorage({
        admin,
        storagePath: `${auth.user.id}/${seriesId}/${safeShotId}-${stamp}-start.${startOutcome.image.ext}`,
        image: startOutcome.image,
      });
      if (!startUpload.ok) {
        await refundHoldIfNeeded('rigpair_start_upload_failed');
        return NextResponse.json(
          { ok: false, error: startUpload.error, ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}) },
          { status: 502 }
        );
      }

      // Condition End frame on Start frame bytes + up to 1 character reference
      const endRefParts: GeminiInlineImagePart[] = [
        {
          inline_data: {
            mime_type: startOutcome.image.mimeType,
            data: startOutcome.image.bytes.toString('base64'),
          },
        },
        ...startRefParts.slice(0, 1),
      ];

      const endOutcome = await generateWithCandidatePool({
        usedBillingMode,
        byokCred,
        managedCandidates,
        prompt: pairPrompts.endKeyframePrompt,
        aspectRatio: safeAspectRatio,
        referenceParts: endRefParts,
      });

      if (!endOutcome.ok) {
        await refundHoldIfNeeded('rigpair_end_upstream_failed');
        return NextResponse.json(
          {
            ok: false,
            error:
              usedBillingMode === 'spark_credits'
                ? 'Unable to generate matched End keyframe. Your 2 Spark Credits were automatically refunded.'
                : endOutcome.message,
            ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
          },
          { status: endOutcome.authError ? 401 : 502 }
        );
      }

      const endUpload = await uploadKeyframeToStorage({
        admin,
        storagePath: `${auth.user.id}/${seriesId}/${safeShotId}-${stamp}-end.${endOutcome.image.ext}`,
        image: endOutcome.image,
      });
      if (!endUpload.ok) {
        await refundHoldIfNeeded('rigpair_end_upload_failed');
        return NextResponse.json(
          { ok: false, error: endUpload.error, ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}) },
          { status: 502 }
        );
      }

      if (activeHoldId) {
        const holdToSettle = activeHoldId;
        activeHoldId = null;
        await settleSparkHoldRpc(holdToSettle, null, admin);
      }

      if (dbShotId) {
        const { error: updateErr } = await auth.db
          .from('forge_shot_cards')
          .update({
            first_frame_url: startUpload.publicUrl,
            last_frame_url: endUpload.publicUrl,
            updated_at: new Date().toISOString(),
          })
          .eq('id', dbShotId)
          .eq('series_id', seriesId);
        if (updateErr) {
          console.warn(
            '[api/forge/keyframe] non-fatal shot frame pair update warning:',
            updateErr.message
          );
        }
      }

      return NextResponse.json({
        ok: true,
        imageUrl: startUpload.publicUrl,
        firstFrameUrl: startUpload.publicUrl,
        lastFrameUrl: endUpload.publicUrl,
        motionBlueprintSlug: blueprint.slug,
        aspectRatio: safeAspectRatio,
        billingMode: usedBillingMode,
        creditsCharged,
      });
    }

    // ── Mode C: Single Start Keyframe (with up to 2 Character Reference Inline Parts) ──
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
        {
          ok: false,
          error: 'A visual prompt or shot metadata is required to generate a keyframe.',
        },
        { status: 400 }
      );
    }

    const singleRefUrls = collectCharacterRefUrlsFromObjects(characters, 2);
    const singleRefParts = await fetchReferencePartsFromUrls(singleRefUrls, 2);

    if (usedBillingMode === 'spark_credits') {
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
    }

    const upstream = await generateWithCandidatePool({
      usedBillingMode,
      byokCred,
      managedCandidates,
      prompt: keyframePrompt,
      aspectRatio: safeAspectRatio,
      referenceParts: singleRefParts,
    });

    if (!upstream.ok) {
      await refundHoldIfNeeded('keyframe_upstream_failed');
      return NextResponse.json(
        {
          ok: false,
          error:
            usedBillingMode === 'spark_credits'
              ? 'Unable to generate keyframe image right now. Your Spark Credit was automatically refunded.'
              : upstream.message,
          ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
        },
        { status: upstream.authError ? 401 : 502 }
      );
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
    const uploadRes = await uploadKeyframeToStorage({
      admin,
      storagePath: `${auth.user.id}/${seriesId}/${safeShotId}-${Date.now()}.${upstream.image.ext}`,
      image: upstream.image,
    });

    if (!uploadRes.ok) {
      await refundHoldIfNeeded('keyframe_storage_upload_failed');
      return NextResponse.json(
        {
          ok: false,
          error: uploadRes.error,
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
          first_frame_url: uploadRes.publicUrl,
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
      imageUrl: uploadRes.publicUrl,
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
