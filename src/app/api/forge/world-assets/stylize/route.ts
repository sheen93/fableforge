import { randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { BUILTIN_ARMORY_STYLE_GALLERY, type ArmoryStylePreset } from '@/lib/forge/armory-style-gallery';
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
  normalizeWorldAssetRow,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  sanitizeHttpUrlArray,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import { WORLD_ASSET_STYLIZE_SPARK_COST } from '@/lib/forge/spark-credit-pricing';
import {
  releaseSparkHoldRpc,
  reserveSparkCreditsRpc,
  resolveManagedEngineKey,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  CharacterReferenceSheet,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type { BifrostBillingMode } from '@/lib/types/spark-credits.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX = 15;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const MAX_RATE_MAP_KEYS = 500;
const UPSTREAM_TIMEOUT_MS = 45_000;
const SOURCE_FETCH_TIMEOUT_MS = 10_000;
const MAX_SOURCE_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_OUTPUT_IMAGE_BYTES = 5_242_880;
const KEYFRAME_BUCKET = 'forge-keyframes';

const GEMINI_BYOK_MODELS = [
  'gemini-2.5-flash-image',
  'gemini-3-pro-image-preview',
] as const;
const GEMINI_MANAGED_MODEL = 'gemini-2.5-flash-image';

type AllowedImageMime = 'image/png' | 'image/jpeg' | 'image/webp';

interface ValidatedImageBytes {
  bytes: Buffer;
  mimeType: AllowedImageMime;
  ext: 'png' | 'jpg' | 'webp';
}

interface StylizeUpstreamSuccess {
  ok: true;
  image: ValidatedImageBytes;
  modelUsed: string;
}

interface StylizeUpstreamFailure {
  ok: false;
  authError?: boolean;
  message: string;
}

type StylizeUpstreamResult = StylizeUpstreamSuccess | StylizeUpstreamFailure;

const userStylizeTimestamps = new Map<string, number[]>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (userStylizeTimestamps.size > MAX_RATE_MAP_KEYS) {
    for (const [key, entries] of userStylizeTimestamps.entries()) {
      const fresh = entries.filter((ts) => ts > windowStart);
      if (fresh.length === 0) {
        userStylizeTimestamps.delete(key);
      } else {
        userStylizeTimestamps.set(key, fresh);
      }
    }
  }

  const existing = (userStylizeTimestamps.get(userId) ?? []).filter(
    (ts) => ts > windowStart
  );
  if (existing.length >= RATE_LIMIT_MAX) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    userStylizeTimestamps.set(userId, existing);
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  userStylizeTimestamps.set(userId, existing);
  return { allowed: true, retryAfterSec: 0 };
}

function isBlockedTargetHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || isBlockedHostnameOrIp(host)) {
    return true;
  }
  if (host.includes(':')) {
    if (
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab][0-9a-f]?:/i.test(host)
    ) {
      return true;
    }
  }
  return false;
}

function validateSafePublicHttpsImageUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  if (!isSafeExternalHttpUrl(trimmed)) {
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
    console.warn('[api/forge/world-assets/stylize] rejected invalid source URL:', err);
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
  maxBytes: number,
  declaredMime?: string | null
): ValidatedImageBytes | null {
  if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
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

function decodeImageDataUrl(
  rawDataUrl: string,
  maxBytes: number
): ValidatedImageBytes | null {
  const match = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(
    rawDataUrl.trim()
  );
  if (!match) return null;
  const compact = match[2].replace(/\s+/g, '');
  if (!compact || !/^[A-Za-z0-9+/=]+$/.test(compact)) {
    return null;
  }
  const maxEncodedLen = Math.ceil((maxBytes * 4) / 3) + 16;
  if (compact.length > maxEncodedLen) {
    return null;
  }
  const buf = Buffer.from(compact, 'base64');
  return validateImageBuffer(buf, maxBytes, match[1]);
}

function decodeBase64Image(
  rawBase64: string,
  declaredMime: string | null,
  maxBytes: number
): ValidatedImageBytes | null {
  const compact = rawBase64.replace(/\s+/g, '');
  if (!compact || !/^[A-Za-z0-9+/=]+$/.test(compact)) {
    return null;
  }
  const maxEncodedLen = Math.ceil((maxBytes * 4) / 3) + 16;
  if (compact.length > maxEncodedLen) {
    return null;
  }
  const buf = Buffer.from(compact, 'base64');
  return validateImageBuffer(buf, maxBytes, declaredMime);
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
          console.warn('[api/forge/world-assets/stylize] stream cancel warning:', cancelErr);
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

function resolveStylePreset(slugRaw: string): ArmoryStylePreset | null {
  const clean = slugRaw.trim().toLowerCase();
  if (!clean) {
    return (
      BUILTIN_ARMORY_STYLE_GALLERY.find((p) => p.id === 'style-modern-tv-sakuga') ??
      BUILTIN_ARMORY_STYLE_GALLERY[0] ??
      null
    );
  }
  return (
    BUILTIN_ARMORY_STYLE_GALLERY.find(
      (p) =>
        p.id.toLowerCase() === clean ||
        p.recommendedLutPreset.toLowerCase() === clean
    ) ?? null
  );
}

function buildTurnaroundStylizerPrompt(params: {
  assetName: string;
  assetVisualPrompt: string;
  roleGearHint: string;
  preset: ArmoryStylePreset;
}): string {
  const gearClause = params.roleGearHint
    ? `Signature gear and outfit focus: ${params.roleGearHint}.`
    : 'Preserve recognizable silhouette proportions and signature accessories simplified into bold graphic shapes.';
  const designClause = params.assetVisualPrompt
    ? `Character notes: ${params.assetVisualPrompt.slice(0, 600)}.`
    : '';

  return [
    `Single-call 16:9 widescreen 2D character turnaround model sheet for "${params.assetName}", laid out cleanly across 3 panels on solid #EAE5D9 neutral warm paper backdrop.`,
    'Panel 1 (Left): Front Full-Body neutral standing turnaround pose.',
    `Panel 2 (Center): 3/4 Action Stance with Signature Gear. ${gearClause}`,
    'Panel 3 (Right): 3-Expression Strip stacked or aligned showing [Deadpan, Wide-Eyed Shock, Gritted-Teeth Focus].',
    `Style lock (${params.preset.name}): ${params.preset.promptSnippet}.`,
    'Enforce flat 2D ink and cel surface rendering strictly matching the selected style preset with clean variable-weight outlines and simplified planar shadows.',
    'Scrub and remove ALL corporate logos, chest branding, trademarked patches, text decals, photographic lighting noise, and watermarks.',
    `Zero photorealistic skin pores, zero live-action photography texture, zero 3D CGI plastic sheen, avoid: ${params.preset.negativeHint}.`,
    'No panel labels, no subtitles, no UI chrome, no frame borders.',
    designClause,
  ]
    .filter(Boolean)
    .join(' ');
}

function extractGeminiImage(raw: unknown): ValidatedImageBytes | null {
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
      const decoded = decodeBase64Image(inline.data, mime, MAX_OUTPUT_IMAGE_BYTES);
      if (decoded) return decoded;
    }
  }
  return null;
}

async function generateStylizedSheetWithGemini(params: {
  apiKey: string;
  models: ReadonlyArray<string>;
  prompt: string;
  sourceImage: ValidatedImageBytes;
}): Promise<StylizeUpstreamResult> {
  if (!isValidGeminiApiKeyFormat(params.apiKey)) {
    return {
      ok: false,
      authError: true,
      message: 'The configured Gemini API key format is invalid.',
    };
  }

  for (const modelName of params.models) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`;
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': params.apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  inline_data: {
                    mime_type: params.sourceImage.mimeType,
                    data: params.sourceImage.bytes.toString('base64'),
                  },
                },
                { text: params.prompt },
              ],
            },
          ],
          generationConfig: {
            responseModalities: ['IMAGE', 'TEXT'],
          },
        }),
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        redirect: 'error',
      });

      if (!res.ok) {
        const errText = await res.text().catch((readErr: unknown) => {
          console.warn('[api/forge/world-assets/stylize] error body read failed:', readErr);
          return '';
        });
        console.warn(
          '[api/forge/world-assets/stylize] Gemini model rejected:',
          modelName,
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
      const image = extractGeminiImage(json);
      if (image) {
        return { ok: true, image, modelUsed: modelName };
      }
      console.warn(
        '[api/forge/world-assets/stylize] Gemini returned no image bytes:',
        modelName
      );
    } catch (err) {
      console.warn(
        '[api/forge/world-assets/stylize] Gemini fetch failed:',
        modelName,
        redactSecrets(err instanceof Error ? err.message : 'network error', [params.apiKey])
      );
    }
  }

  return {
    ok: false,
    message: 'Unable to generate stylized turnaround sheet from Gemini.',
  };
}

async function resolveByokGeminiKey(params: {
  request: NextRequest;
  supabase: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['supabase'];
  userId: string;
}): Promise<string | null> {
  const headerKey =
    params.request.headers.get('x-byok-key')?.trim() ||
    params.request.headers.get('x-ff-byok-key')?.trim() ||
    '';
  const rawHeaderProvider =
    params.request.headers.get('x-byok-provider')?.trim() ||
    params.request.headers.get('x-ff-byok-provider')?.trim() ||
    '';
  const normalizedHeaderProvider = rawHeaderProvider
    ? normalizeGeminiByokProviderAlias(rawHeaderProvider)
    : '';

  if (
    headerKey.length >= 6 &&
    (!normalizedHeaderProvider || normalizedHeaderProvider === 'gemini_veo')
  ) {
    return headerKey;
  }

  if (!isCloudEncryptionConfigured()) {
    return null;
  }

  const { data, error } = await params.supabase
    .from('maker_provider_connections')
    .select('provider, encrypted_key_ciphertext, storage_mode, is_active, updated_at')
    .eq('user_id', params.userId)
    .in('provider', [...getProviderLookupAliases('gemini_veo')])
    .eq('storage_mode', 'encrypted_cloud')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1);

  if (error) {
    if (!isMissingSchemaError(error) && !isMissingColumnError(error)) {
      console.warn('[api/forge/world-assets/stylize] cloud key lookup warning:', error.message);
    }
    return null;
  }

  const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
  if (!isRecord(row) || typeof row.encrypted_key_ciphertext !== 'string') {
    return null;
  }

  try {
    return decryptByokKey(row.encrypted_key_ciphertext);
  } catch (err) {
    console.warn(
      '[api/forge/world-assets/stylize] failed to decrypt cloud Gemini key:',
      redactSecrets(err instanceof Error ? err.message : 'decrypt error')
    );
    return null;
  }
}

async function ensureKeyframeBucket(
  admin: NonNullable<ReturnType<typeof createAdminClient>>
): Promise<boolean> {
  const { error: getErr } = await admin.storage.getBucket(KEYFRAME_BUCKET);
  if (!getErr) return true;

  const { error: createErr } = await admin.storage.createBucket(KEYFRAME_BUCKET, {
    public: true,
    fileSizeLimit: MAX_OUTPUT_IMAGE_BYTES,
    allowedMimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
  });
  if (createErr && !/already exists/i.test(createErr.message)) {
    console.warn('[api/forge/world-assets/stylize] bucket create error:', createErr.message);
    return false;
  }
  return true;
}

async function uploadImageToBucket(params: {
  admin: NonNullable<ReturnType<typeof createAdminClient>>;
  storagePath: string;
  image: ValidatedImageBytes;
}): Promise<{ ok: true; publicUrl: string } | { ok: false; error: string }> {
  const { error: uploadErr } = await params.admin.storage
    .from(KEYFRAME_BUCKET)
    .upload(params.storagePath, params.image.bytes, {
      contentType: params.image.mimeType,
      upsert: true,
      cacheControl: '31536000',
    });

  if (uploadErr) {
    console.warn('[api/forge/world-assets/stylize] storage upload error:', uploadErr.message);
    return { ok: false, error: 'Unable to save stylized turnaround sheet.' };
  }

  const { data: publicData } = params.admin.storage
    .from(KEYFRAME_BUCKET)
    .getPublicUrl(params.storagePath);
  const publicUrl = publicData?.publicUrl?.trim() ?? '';
  if (!publicUrl || !isSafeExternalHttpUrl(publicUrl)) {
    return { ok: false, error: 'Unable to resolve public image URL.' };
  }
  return { ok: true, publicUrl };
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rate = checkRateLimit(authPrecheck.user.id);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Too many stylizer requests. Please wait a few minutes and try again.',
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

  const assetId = trimText(body.assetId ?? body.asset_id, 64);
  if (!UUID_RE.test(assetId)) {
    return NextResponse.json(
      { ok: false, error: 'A valid assetId UUID is required.' },
      { status: 400 }
    );
  }

  const rawPresetSlug = trimText(body.stylePresetSlug ?? body.style_preset_slug, 100);
  const preset = resolveStylePreset(rawPresetSlug);
  if (!preset) {
    return NextResponse.json(
      { ok: false, error: `Unknown stylePresetSlug "${rawPresetSlug}".` },
      { status: 400 }
    );
  }

  const roleGearHint = trimText(body.roleGearHint ?? body.role_gear_hint, 240);
  const rawBillingMode = trimText(body.billingMode ?? body.billing_mode, 32).toLowerCase();
  if (rawBillingMode && rawBillingMode !== 'byok' && rawBillingMode !== 'spark_credits') {
    return NextResponse.json(
      { ok: false, error: 'billingMode must be "byok" or "spark_credits".' },
      { status: 400 }
    );
  }

  // Validate source image input (reject unsafe SSRF URLs immediately)
  const rawSourceDataUrl =
    typeof (body.sourceImageDataUrl ?? body.source_image_data_url) === 'string'
      ? String(body.sourceImageDataUrl ?? body.source_image_data_url).trim()
      : '';
  const rawSourceUrl =
    typeof (body.sourceImageUrl ?? body.source_image_url) === 'string'
      ? String(body.sourceImageUrl ?? body.source_image_url).trim()
      : '';

  if (!rawSourceDataUrl && !rawSourceUrl) {
    return NextResponse.json(
      { ok: false, error: 'Either sourceImageDataUrl or sourceImageUrl is required.' },
      { status: 400 }
    );
  }

  let validatedSourceUrl: string | null = null;
  let sourceImageBytes: ValidatedImageBytes | null = null;
  let sourceFromDataUrl = false;

  if (rawSourceDataUrl) {
    sourceImageBytes = decodeImageDataUrl(rawSourceDataUrl, MAX_SOURCE_IMAGE_BYTES);
    if (!sourceImageBytes) {
      return NextResponse.json(
        { ok: false, error: 'sourceImageDataUrl must be a valid PNG, JPEG, or WebP data URL under 4 MB.' },
        { status: 400 }
      );
    }
    sourceFromDataUrl = true;
  } else {
    validatedSourceUrl = validateSafePublicHttpsImageUrl(rawSourceUrl);
    if (!validatedSourceUrl) {
      return NextResponse.json(
        { ok: false, error: 'sourceImageUrl must be a valid public HTTPS image URL.' },
        { status: 400 }
      );
    }
  }

  // Verify asset ownership in forge_world_assets
  const { data: assetRow, error: assetErr } = await auth.db
    .from('forge_world_assets')
    .select('*')
    .eq('id', assetId)
    .maybeSingle();

  if (assetErr) {
    if (isMissingSchemaError(assetErr)) {
      return NextResponse.json(
        { ok: false, error: 'World Vault schema is not installed yet.' },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { ok: false, error: 'Unable to verify World Vault asset ownership.' },
      { status: 400 }
    );
  }

  if (!assetRow || !isRecord(assetRow)) {
    return NextResponse.json(
      { ok: false, error: 'World Vault asset not found.' },
      { status: 404 }
    );
  }

  if (assetRow.series_id !== seriesId) {
    return NextResponse.json(
      { ok: false, error: 'World Vault asset belongs to a different series.' },
      { status: 403 }
    );
  }

  const existingAsset = normalizeWorldAssetRow(assetRow);
  if (!existingAsset) {
    return NextResponse.json(
      { ok: false, error: 'World Vault asset record is unreadable.' },
      { status: 500 }
    );
  }

  // Resolve billing mode & credentials
  let byokGeminiKey: string | null = null;
  if (rawBillingMode !== 'spark_credits') {
    byokGeminiKey = await resolveByokGeminiKey({
      request,
      supabase: auth.supabase,
      userId: auth.user.id,
    });
  }

  let usedBillingMode: BifrostBillingMode;
  if (rawBillingMode === 'spark_credits') {
    usedBillingMode = 'spark_credits';
  } else if (rawBillingMode === 'byok') {
    if (!byokGeminiKey) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Provide a personal Gemini API key via x-byok-key (or Bifrost Cloud Sync) for $0 Spark stylization.',
        },
        { status: 400 }
      );
    }
    usedBillingMode = 'byok';
  } else {
    usedBillingMode = byokGeminiKey ? 'byok' : 'spark_credits';
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json(
      { ok: false, error: 'Image storage service is currently unavailable.' },
      { status: 503 }
    );
  }

  let activeApiKey: string;
  let modelsToTry: ReadonlyArray<string>;

  if (usedBillingMode === 'byok') {
    activeApiKey = byokGeminiKey as string;
    modelsToTry = GEMINI_BYOK_MODELS;
  } else {
    const managed = resolveManagedEngineKey('world_asset_stylize');
    if (!managed.configured || !managed.apiKey) {
      return NextResponse.json(
        {
          ok: false,
          code: 'managed_engine_unavailable',
          error: 'Managed stylization is not enabled yet. Provide your personal Gemini key in Bifrost.',
        },
        { status: 503 }
      );
    }
    activeApiKey = managed.apiKey;
    modelsToTry = [GEMINI_MANAGED_MODEL];
  }

  // Fetch remote source image if URL was supplied (after auth & billing preflight)
  if (!sourceImageBytes && validatedSourceUrl) {
    try {
      const srcRes = await fetch(validatedSourceUrl, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(SOURCE_FETCH_TIMEOUT_MS),
      });
      if (!srcRes.ok) {
        return NextResponse.json(
          { ok: false, error: `Unable to fetch sourceImageUrl (HTTP ${srcRes.status}).` },
          { status: 400 }
        );
      }
      const rawBuf = await readResponseBytesWithLimit(srcRes, MAX_SOURCE_IMAGE_BYTES);
      if (!rawBuf) {
        return NextResponse.json(
          { ok: false, error: 'sourceImageUrl exceeded the 4 MB image size limit.' },
          { status: 400 }
        );
      }
      sourceImageBytes = validateImageBuffer(
        rawBuf,
        MAX_SOURCE_IMAGE_BYTES,
        srcRes.headers.get('content-type')
      );
      if (!sourceImageBytes) {
        return NextResponse.json(
          { ok: false, error: 'sourceImageUrl did not return a valid PNG, JPEG, or WebP image.' },
          { status: 400 }
        );
      }
    } catch (err) {
      console.warn(
        '[api/forge/world-assets/stylize] sourceImageUrl fetch failed:',
        err instanceof Error ? err.message : 'network error'
      );
      return NextResponse.json(
        { ok: false, error: 'Unable to fetch sourceImageUrl safely.' },
        { status: 400 }
      );
    }
  }

  if (!sourceImageBytes) {
    return NextResponse.json(
      { ok: false, error: 'Unable to decode source image.' },
      { status: 400 }
    );
  }

  let activeHoldId: string | null = null;
  let creditsCharged = 0;

  const refundHoldIfNeeded = async (reason: string): Promise<void> => {
    if (!activeHoldId) return;
    const holdId = activeHoldId;
    activeHoldId = null;
    await releaseSparkHoldRpc(holdId, reason, admin);
  };

  try {
    if (usedBillingMode === 'spark_credits') {
      const reserve = await reserveSparkCreditsRpc(
        {
          userId: auth.user.id,
          seriesId,
          shotCardId: null,
          idempotencyKey: `world_asset_stylize:${auth.user.id}:${seriesId}:${assetId}:${randomUUID()}`,
          engineSlug: 'world_asset_stylize',
          modelVariant: GEMINI_MANAGED_MODEL,
          resolution: '1024px',
          durationSeconds: 1,
          credits: WORLD_ASSET_STYLIZE_SPARK_COST,
          wholesaleUsd: 0.04,
          maxConcurrent: 3,
        },
        admin
      );

      if (!reserve.ok) {
        if (reserve.schemaMissing || reserve.errorCode === 'admin_client_unavailable') {
          return NextResponse.json(
            {
              ok: false,
              code: 'spark_schema_pending',
              error: 'Spark Credits tables are not active yet. Connect your personal Gemini API key.',
            },
            { status: 503 }
          );
        }
        if (reserve.errorCode === 'insufficient_credits') {
          return NextResponse.json(
            {
              ok: false,
              code: 'insufficient_spark_credits',
              error: `Character stylization requires ${WORLD_ASSET_STYLIZE_SPARK_COST} Spark Credits.`,
              requiredCredits: WORLD_ASSET_STYLIZE_SPARK_COST,
              availableCredits: reserve.availableCredits,
            },
            { status: 402 }
          );
        }
        return NextResponse.json(
          { ok: false, error: 'Unable to reserve Spark Credits for stylization.' },
          { status: reserve.errorCode === 'max_concurrent_holds' ? 429 : 500 }
        );
      }

      activeHoldId = reserve.holdId;
      creditsCharged = WORLD_ASSET_STYLIZE_SPARK_COST;
    }

    const prompt = buildTurnaroundStylizerPrompt({
      assetName: existingAsset.name,
      assetVisualPrompt: existingAsset.visual_prompt,
      roleGearHint,
      preset,
    });

    const upstream = await generateStylizedSheetWithGemini({
      apiKey: activeApiKey,
      models: modelsToTry,
      prompt,
      sourceImage: sourceImageBytes,
    });

    if (!upstream.ok) {
      await refundHoldIfNeeded('stylize_upstream_failed');
      return NextResponse.json(
        {
          ok: false,
          error:
            usedBillingMode === 'spark_credits'
              ? 'Unable to stylize turnaround sheet right now. Your Spark Credits were automatically refunded.'
              : upstream.message,
          ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
        },
        { status: upstream.authError ? 401 : 502 }
      );
    }

    const bucketReady = await ensureKeyframeBucket(admin);
    if (!bucketReady) {
      await refundHoldIfNeeded('stylize_storage_bucket_failed');
      return NextResponse.json(
        {
          ok: false,
          error: 'Unable to prepare image storage bucket.',
          ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
        },
        { status: 502 }
      );
    }

    const stamp = Date.now();
    const stylizedUpload = await uploadImageToBucket({
      admin,
      storagePath: `${auth.user.id}/${seriesId}/stylized-${assetId}-${stamp}.${upstream.image.ext}`,
      image: upstream.image,
    });

    if (!stylizedUpload.ok) {
      await refundHoldIfNeeded('stylize_storage_upload_failed');
      return NextResponse.json(
        {
          ok: false,
          error: stylizedUpload.error,
          ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
        },
        { status: 502 }
      );
    }

    let persistedRawSourceUrl: string | null = validatedSourceUrl;
    if (sourceFromDataUrl) {
      const rawUpload = await uploadImageToBucket({
        admin,
        storagePath: `${auth.user.id}/${seriesId}/raw-source-${assetId}-${stamp}.${sourceImageBytes.ext}`,
        image: sourceImageBytes,
      });
      if (rawUpload.ok) {
        persistedRawSourceUrl = rawUpload.publicUrl;
      }
    }

    const stylizedUrl = stylizedUpload.publicUrl;
    const nextElementUrls = sanitizeHttpUrlArray(
      [stylizedUrl, ...(existingAsset.element_sheet_urls ?? [])],
      8
    );
    const nextRefSheet: CharacterReferenceSheet = {
      ...(existingAsset.reference_sheet_json ?? {}),
      frontImageUrl: stylizedUrl,
    };
    const now = new Date().toISOString();

    let migration0021Required = false;
    let migration0017Required = false;

    const fullUpdate = {
      stylized_turnaround_url: stylizedUrl,
      raw_source_photo_url: persistedRawSourceUrl,
      element_sheet_urls: nextElementUrls,
      reference_binding_mode: 'stylized_element_sheet' as const,
      reference_image_url: stylizedUrl,
      reference_sheet_json: nextRefSheet,
      updated_at: now,
    };

    let { data: updatedRow, error: updateErr } = await auth.db
      .from('forge_world_assets')
      .update(fullUpdate)
      .eq('id', assetId)
      .eq('series_id', seriesId)
      .select('*')
      .maybeSingle();

    if (updateErr && isMissingColumnError(updateErr)) {
      migration0021Required = true;
      const pre0021Res = await auth.db
        .from('forge_world_assets')
        .update({
          reference_image_url: stylizedUrl,
          reference_sheet_json: nextRefSheet,
          updated_at: now,
        })
        .eq('id', assetId)
        .eq('series_id', seriesId)
        .select('*')
        .maybeSingle();
      updatedRow = pre0021Res.data;
      updateErr = pre0021Res.error;
    }

    if (updateErr && isMissingColumnError(updateErr)) {
      migration0017Required = true;
      const legacyRes = await auth.db
        .from('forge_world_assets')
        .update({
          reference_image_url: stylizedUrl,
          updated_at: now,
        })
        .eq('id', assetId)
        .eq('series_id', seriesId)
        .select('*')
        .maybeSingle();
      updatedRow = legacyRes.data;
      updateErr = legacyRes.error;
    }

    if (updateErr) {
      console.warn('[api/forge/world-assets/stylize] asset update warning:', updateErr.message);
    }

    // Best-effort USCO series_craft_comparisons Before/After proof row
    let craftComparisonId: string | null = null;
    if (persistedRawSourceUrl && isSafeExternalHttpUrl(persistedRawSourceUrl)) {
      const comparisonId = randomUUID();
      const { error: compErr } = await auth.db
        .from('series_craft_comparisons')
        .insert({
          id: comparisonId,
          series_id: seriesId,
          episode_number: 1,
          shot_number: null,
          title: `${existingAsset.name} — Stylized Turnaround (${preset.shortTag})`.slice(0, 160),
          raw_gen_image_url: persistedRawSourceUrl,
          crafted_final_image_url: stylizedUrl,
          craft_categories: ['Manual Overpaint', 'Compositing & VFX'],
          human_delta_note: `Single-call 16:9 3-panel turnaround sheet stylized into "${preset.name}" with chest/corporate logo scrubbing and flat 2D cel surface lock.${roleGearHint ? ` Signature gear: ${roleGearHint}.` : ''}`.slice(0, 2000),
          manual_minutes_logged: 15,
          model_used: upstream.modelUsed,
          sort_order: 0,
        });

      if (!compErr) {
        craftComparisonId = comparisonId;
      } else if (!isMissingSchemaError(compErr)) {
        console.warn('[api/forge/world-assets/stylize] craft comparison insert warning:', compErr.message);
      }
    }

    if (activeHoldId) {
      const holdToSettle = activeHoldId;
      activeHoldId = null;
      await settleSparkHoldRpc(holdToSettle, null, admin);
    }

    const baseNormalized =
      (updatedRow ? normalizeWorldAssetRow(updatedRow) : null) ?? existingAsset;
    const finalAsset: ForgeWorldAsset = {
      ...baseNormalized,
      reference_image_url: stylizedUrl,
      stylized_turnaround_url: stylizedUrl,
      raw_source_photo_url: persistedRawSourceUrl,
      element_sheet_urls: nextElementUrls,
      reference_binding_mode: 'stylized_element_sheet',
      ...(migration0017Required ? { reference_sheet_json: nextRefSheet } : {}),
    };

    return NextResponse.json({
      ok: true,
      assetId,
      stylizedTurnaroundUrl: stylizedUrl,
      rawSourcePhotoUrl: persistedRawSourceUrl,
      elementSheetUrls: nextElementUrls,
      referenceBindingMode: 'stylized_element_sheet',
      stylePresetSlug: preset.id,
      modelUsed: upstream.modelUsed,
      billingMode: usedBillingMode,
      creditsCharged,
      sparkCreditsCharged: creditsCharged,
      craftComparisonId,
      migration0021Required,
      asset: finalAsset,
    });
  } catch (err) {
    await refundHoldIfNeeded('stylize_unexpected_error');
    console.warn(
      '[api/forge/world-assets/stylize] unexpected error:',
      redactSecrets(err instanceof Error ? err.message : 'unknown error', [activeApiKey])
    );
    return NextResponse.json(
      {
        ok: false,
        error: 'Unable to complete character turnaround stylization right now.',
        ...(usedBillingMode === 'spark_credits' ? { refunded: true } : {}),
      },
      { status: 500 }
    );
  }
}
