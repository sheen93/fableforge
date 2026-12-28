import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import {
  decryptByokKey,
  isCloudEncryptionConfigured,
  redactSecrets,
} from '@/lib/forge/byok-crypto';
import {
  GEMINI_INTERACTIONS_ENDPOINT,
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  normalizeGeminiByokProviderAlias,
  validateGeminiInteractionId,
} from '@/lib/forge/gemini-omni-protocol';
import {
  buildLyriaInteractionPayload,
  detectVerifiedAudioMagicBytes,
  ensureRiffWavBuffer,
  getLyriaSparkCost,
  normalizeLyriaModel,
  ODIN_AUDIO_BUCKET,
  ODIN_MAX_UPLOAD_AUDIO_BYTES,
  parseLyriaInteractionAudioResponse,
  type OdinLyriaModelSlug,
} from '@/lib/forge/odin-audio-studio';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  optionalText,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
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

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const POST_RATE_LIMIT_MAX = 8;
const GET_RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60_000;
const MAX_RATE_MAP_KEYS = 500;
const AUDIO_BUCKET_MAX_BYTES = 16 * 1024 * 1024;
const LYRIA_POST_TIMEOUT_MS = 55_000;
const LYRIA_POLL_INTERVAL_MS = 3_500;
const LYRIA_POLL_WINDOW_MS = 40_000;
const LYRIA_GET_TIMEOUT_MS = 25_000;
const SAFE_AUDIO_MIME_TO_EXT: Readonly<Record<string, 'wav' | 'mp3' | 'ogg'>> = {
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
};

const userPostTimestamps = new Map<string, number[]>();
const userGetTimestamps = new Map<string, number[]>();

function checkRateLimit(
  bucket: Map<string, number[]>,
  maxRequests: number,
  userId: string
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (bucket.size > MAX_RATE_MAP_KEYS) {
    for (const [key, entries] of bucket.entries()) {
      const fresh = entries.filter((ts) => ts > windowStart);
      if (fresh.length === 0) {
        bucket.delete(key);
      } else {
        bucket.set(key, fresh);
      }
    }
  }

  const existing = (bucket.get(userId) ?? []).filter((ts) => ts > windowStart);
  if (existing.length >= maxRequests) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    bucket.set(userId, existing);
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  bucket.set(userId, existing);
  return { allowed: true, retryAfterSec: 0 };
}

function extractHeaderGeminiKey(request: NextRequest): {
  key: string | null;
  invalidFormat: boolean;
} {
  const explicitGemini = request.headers.get('x-ff-gemini-key')?.trim() ?? '';
  const legacyByok = request.headers.get('x-byok-key')?.trim() ?? '';
  const bifrostKey = request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const bifrostProvider = normalizeGeminiByokProviderAlias(
    request.headers.get('x-ff-byok-provider')?.trim() ?? ''
  );

  let candidate = '';
  if (explicitGemini) {
    candidate = explicitGemini;
  } else if (bifrostKey && (!bifrostProvider || bifrostProvider === 'gemini_veo')) {
    candidate = bifrostKey;
  } else if (legacyByok) {
    candidate = legacyByok;
  }

  if (!candidate) {
    return { key: null, invalidFormat: false };
  }
  if (!isValidGeminiApiKeyFormat(candidate)) {
    return { key: null, invalidFormat: true };
  }
  return { key: candidate, invalidFormat: false };
}

async function resolveStoredByokGeminiKey(
  supabase: SupabaseClient,
  userId: string
): Promise<string | null> {
  if (!isCloudEncryptionConfigured()) return null;

  const { data, error } = await supabase
    .from('maker_provider_connections')
    .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
    .eq('user_id', userId)
    .in('provider', [...getProviderLookupAliases('gemini_veo')])
    .eq('storage_mode', 'encrypted_cloud')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1);

  if (error) {
    if (!isMissingSchemaError(error) && !isMissingColumnError(error)) {
      console.warn('[api/forge/audio/music] stored Gemini key lookup warning:', error.message);
    }
    return null;
  }

  const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
  if (!isRecord(row) || typeof row.encrypted_key_ciphertext !== 'string') {
    return null;
  }

  try {
    const decrypted = decryptByokKey(row.encrypted_key_ciphertext);
    return isValidGeminiApiKeyFormat(decrypted) ? decrypted : null;
  } catch (err) {
    console.warn(
      '[api/forge/audio/music] failed to decrypt stored Gemini key:',
      redactSecrets(err instanceof Error ? err.message : 'decrypt error')
    );
    return null;
  }
}

async function ensureAudioBucket(
  admin: NonNullable<ReturnType<typeof createAdminClient>>
): Promise<boolean> {
  const { error: getErr } = await admin.storage.getBucket(ODIN_AUDIO_BUCKET);
  if (!getErr) {
    return true;
  }

  const { error: createErr } = await admin.storage.createBucket(ODIN_AUDIO_BUCKET, {
    public: true,
    fileSizeLimit: AUDIO_BUCKET_MAX_BYTES,
    allowedMimeTypes: ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3', 'audio/ogg'],
  });
  if (createErr && !/already exists/i.test(createErr.message)) {
    console.warn('[api/forge/audio/music] unable to create audio bucket:', createErr.message);
    return false;
  }
  return true;
}

function validateGoogleAudioDownloadUri(rawUri: string): string | null {
  const trimmed = rawUri.trim();
  if (
    !trimmed ||
    trimmed.length > 2048 ||
    /[\u0000-\u001f\u007f]/.test(trimmed) ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    /%(?:2e|2f)/i.test(trimmed)
  ) {
    return null;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    if (parsed.hostname.toLowerCase() !== 'generativelanguage.googleapis.com') {
      return null;
    }
    if (!parsed.pathname.startsWith('/v1beta/')) {
      return null;
    }
    parsed.searchParams.delete('key');
    if (parsed.pathname.startsWith('/v1beta/files/')) {
      parsed.searchParams.set('alt', 'media');
    }
    return parsed.toString();
  } catch (err) {
    console.warn('[api/forge/audio/music] rejected invalid audio URI:', err);
    return null;
  }
}

async function readResponseBytesWithLimit(
  res: Response,
  maxBytes: number
): Promise<Uint8Array | null> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return null;
    }
  }
  if (!res.body) {
    const ab = await res.arrayBuffer();
    return ab.byteLength <= maxBytes ? new Uint8Array(ab) : null;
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
          console.warn('[api/forge/audio/music] stream cancel warning:', cancelErr);
        });
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = Buffer.concat(
    chunks.map((c) => Buffer.from(c)),
    total
  );
  return new Uint8Array(merged);
}

function parseEpisodeNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 999) {
    return raw;
  }
  if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 999) {
      return parsed;
    }
  }
  return null;
}

function decodeBase64AudioBounded(
  raw: string,
  maxBytes: number
): Uint8Array | null {
  const trimmed = raw.trim();
  const stripped = trimmed.includes(',') && /^data:audio\//i.test(trimmed)
    ? trimmed.slice(trimmed.indexOf(',') + 1)
    : trimmed;
  const compact = stripped.replace(/\s+/g, '');
  const maxEncodedLen = Math.ceil((maxBytes * 4) / 3) + 16;
  if (
    !compact ||
    compact.length > maxEncodedLen ||
    !/^[A-Za-z0-9+/=]+$/.test(compact)
  ) {
    return null;
  }
  const buf = Buffer.from(compact, 'base64');
  if (buf.byteLength === 0 || buf.byteLength > maxBytes) {
    return null;
  }
  return new Uint8Array(buf);
}

async function resolveEpisodePlanIdForMusic(
  client: SupabaseClient,
  seriesId: string,
  episodeNumber: number | null,
  explicitEpisodePlanId: string | null
): Promise<string | null> {
  if (explicitEpisodePlanId && UUID_RE.test(explicitEpisodePlanId)) {
    const { data, error } = await client
      .from('forge_episode_plans')
      .select('id, series_id')
      .eq('id', explicitEpisodePlanId)
      .maybeSingle();
    if (!error && isRecord(data) && data.series_id === seriesId && typeof data.id === 'string') {
      return data.id;
    }
  }
  if (episodeNumber === null) return null;
  const { data, error } = await client
    .from('forge_episode_plans')
    .select('id')
    .eq('series_id', seriesId)
    .eq('episode_number', episodeNumber)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!error && isRecord(data) && typeof data.id === 'string') {
    return data.id;
  }
  return null;
}

async function persistFinishingMusicBestEffort(params: {
  client: SupabaseClient;
  seriesId: string;
  episodePlanId: string | null;
  musicTrackUrl: string;
  musicTitle: string;
  musicInteractionId: string | null;
}): Promise<void> {
  if (!params.episodePlanId || !params.musicTrackUrl.startsWith('https://')) {
    return;
  }

  const updateFields: Record<string, unknown> = {
    music_track_url: params.musicTrackUrl,
    music_title: params.musicTitle.slice(0, 160),
    updated_at: new Date().toISOString(),
  };
  if (params.musicInteractionId) {
    updateFields.music_interaction_id = params.musicInteractionId;
  }

  const { data: existing, error: readErr } = await params.client
    .from('forge_finishing_profiles')
    .select('id')
    .eq('series_id', params.seriesId)
    .eq('episode_plan_id', params.episodePlanId)
    .maybeSingle();

  if (readErr) {
    if (!isMissingSchemaError(readErr) && !isMissingColumnError(readErr)) {
      console.warn('[api/forge/audio/music] finishing lookup warning:', readErr.message);
    }
    return;
  }

  if (existing && isRecord(existing) && typeof existing.id === 'string') {
    const { error: updateErr } = await params.client
      .from('forge_finishing_profiles')
      .update(updateFields)
      .eq('id', existing.id)
      .eq('series_id', params.seriesId);
    if (
      updateErr &&
      !isMissingSchemaError(updateErr) &&
      !isMissingColumnError(updateErr)
    ) {
      console.warn('[api/forge/audio/music] finishing update warning:', updateErr.message);
    }
    return;
  }

  const { error: insertErr } = await params.client
    .from('forge_finishing_profiles')
    .insert({
      series_id: params.seriesId,
      episode_plan_id: params.episodePlanId,
      ...updateFields,
    });
  if (
    insertErr &&
    !isMissingSchemaError(insertErr) &&
    !isMissingColumnError(insertErr)
  ) {
    console.warn('[api/forge/audio/music] finishing insert warning:', insertErr.message);
  }
}

async function persistAudioAssetRowBestEffort(params: {
  admin: ReturnType<typeof createAdminClient>;
  userId: string;
  seriesId: string;
  audioKind: 'lyria_music' | 'uploaded_music';
  title: string;
  modelName: string | null;
  promptOrTranscript: string | null;
  storagePath: string | null;
  publicUrl: string;
  mimeType: string;
  externalInteractionId: string | null;
  sha256: string;
}): Promise<void> {
  if (!params.admin || !params.publicUrl.startsWith('https://')) return;
  const { error } = await params.admin.from('forge_audio_assets').insert({
    user_id: params.userId,
    series_id: params.seriesId,
    audio_kind: params.audioKind,
    title: params.title.slice(0, 160),
    model_name: params.modelName,
    prompt_or_transcript: params.promptOrTranscript,
    storage_path: params.storagePath,
    public_url: params.publicUrl,
    mime_type: params.mimeType,
    external_interaction_id: params.externalInteractionId,
    sha256_hash: params.sha256,
  });
  if (error && !isMissingSchemaError(error) && !isMissingColumnError(error)) {
    console.warn('[api/forge/audio/music] audio ledger insert warning:', error.message);
  }
}

async function uploadMusicOrFallbackDataUrl(params: {
  admin: ReturnType<typeof createAdminClient>;
  seriesId: string;
  bytes: Uint8Array;
  ext: 'wav' | 'mp3' | 'ogg';
  mimeType: string;
}): Promise<{ audioUrl: string; storagePath: string | null; storagePersisted: boolean }> {
  const buf = Buffer.from(params.bytes);
  const storagePath = `music/${params.seriesId}/${Date.now()}.${params.ext}`;

  if (params.admin) {
    const bucketReady = await ensureAudioBucket(params.admin);
    if (bucketReady) {
      const { error: uploadErr } = await params.admin.storage
        .from(ODIN_AUDIO_BUCKET)
        .upload(storagePath, buf, {
          contentType: params.mimeType,
          upsert: true,
          cacheControl: '31536000',
        });
      if (uploadErr) {
        console.warn(
          '[api/forge/audio/music] storage upload failed, returning data preview:',
          uploadErr.message
        );
      } else {
        const { data: pubData } = params.admin.storage
          .from(ODIN_AUDIO_BUCKET)
          .getPublicUrl(storagePath);
        const publicUrl = pubData?.publicUrl?.trim() ?? '';
        if (publicUrl && publicUrl.startsWith('https://')) {
          return { audioUrl: publicUrl, storagePath, storagePersisted: true };
        }
      }
    }
  }

  return {
    audioUrl: `data:${params.mimeType};base64,${buf.toString('base64')}`,
    storagePath: null,
    storagePersisted: false,
  };
}

async function finalizeLyriaSucceededAudio(params: {
  parsed: ReturnType<typeof parseLyriaInteractionAudioResponse>;
  apiKey: string;
  admin: ReturnType<typeof createAdminClient>;
  dbClient: SupabaseClient;
  userId: string;
  seriesId: string;
  episodePlanId: string | null;
  title: string;
  prompt: string | null;
  lyriaModel: OdinLyriaModelSlug | null;
}): Promise<
  | {
      ok: true;
      audioUrl: string;
      mimeType: string;
      sha256: string;
      storagePersisted: boolean;
    }
  | { ok: false; status: number; error: string }
> {
  let rawBytes: Uint8Array | null = null;
  let declaredMime = (params.parsed.audioMimeType ?? 'audio/mpeg').toLowerCase();

  if (params.parsed.audioBase64) {
    rawBytes = decodeBase64AudioBounded(
      params.parsed.audioBase64,
      AUDIO_BUCKET_MAX_BYTES
    );
    if (!rawBytes) {
      return {
        ok: false,
        status: 502,
        error: 'Generated music payload was empty, malformed, or exceeded the 16 MB limit.',
      };
    }
  } else if (params.parsed.audioUri) {
    const safeGoogleUri = validateGoogleAudioDownloadUri(params.parsed.audioUri);
    if (!safeGoogleUri) {
      return {
        ok: false,
        status: 502,
        error: 'Generated music URI failed Google origin security validation.',
      };
    }
    try {
      const audioRes = await fetch(safeGoogleUri, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(LYRIA_GET_TIMEOUT_MS),
        headers: { 'x-goog-api-key': params.apiKey },
      });
      if (!audioRes.ok) {
        return {
          ok: false,
          status: 502,
          error: `Unable to download generated music track (HTTP ${audioRes.status}).`,
        };
      }
      const headerMime =
        audioRes.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
      if (headerMime.startsWith('audio/')) {
        declaredMime = headerMime;
      }
      rawBytes = await readResponseBytesWithLimit(audioRes, AUDIO_BUCKET_MAX_BYTES);
      if (!rawBytes || rawBytes.byteLength === 0) {
        return {
          ok: false,
          status: 502,
          error: 'Generated music track was empty or exceeded the 16 MB limit.',
        };
      }
    } catch (err) {
      console.warn(
        '[api/forge/audio/music] Google audio URI download error:',
        redactSecrets(err instanceof Error ? err.message : 'network error', [params.apiKey])
      );
      return {
        ok: false,
        status: 502,
        error: 'Unable to safely download the generated music track.',
      };
    }
  } else {
    return {
      ok: false,
      status: 502,
      error: 'Lyria finished without returning playable audio data.',
    };
  }

  let finalBytes = rawBytes;
  let finalMime = declaredMime.split(';')[0]?.trim() || 'audio/mpeg';
  let ext: 'wav' | 'mp3' | 'ogg' = SAFE_AUDIO_MIME_TO_EXT[finalMime] ?? 'mp3';

  if (finalMime === 'audio/l16' || finalMime === 'audio/pcm') {
    finalBytes = ensureRiffWavBuffer(rawBytes, declaredMime, 24000);
    finalMime = 'audio/wav';
    ext = 'wav';
  }

  // Check active markup signatures even on 15..16 MB payloads and verify magic bytes on <=15 MB.
  const headProbeBytes =
    finalBytes.byteLength <= ODIN_MAX_UPLOAD_AUDIO_BYTES
      ? finalBytes
      : finalBytes.subarray(0, 4096);
  const headText = Array.from(headProbeBytes.subarray(0, 4096))
    .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : ' '))
    .join('');
  if (/<\s*script|<\s*html|<!doctype|<\s*svg|<\?php|javascript:|<\s*iframe/i.test(headText)) {
    return { ok: false, status: 502, error: 'Generated audio failed safety inspection.' };
  }
  if (finalBytes.byteLength <= ODIN_MAX_UPLOAD_AUDIO_BYTES) {
    const verified = detectVerifiedAudioMagicBytes(finalBytes);
    if (verified.ok) {
      finalMime = verified.mimeType;
      ext = verified.ext;
    } else if (/active markup|script signature/i.test(verified.error)) {
      return { ok: false, status: 502, error: 'Generated audio failed safety inspection.' };
    }
  }

  const sha256 = createHash('sha256').update(finalBytes).digest('hex');
  const uploaded = await uploadMusicOrFallbackDataUrl({
    admin: params.admin,
    seriesId: params.seriesId,
    bytes: finalBytes,
    ext,
    mimeType: finalMime,
  });

  if (uploaded.storagePersisted) {
    await Promise.all([
      persistFinishingMusicBestEffort({
        client: params.dbClient,
        seriesId: params.seriesId,
        episodePlanId: params.episodePlanId,
        musicTrackUrl: uploaded.audioUrl,
        musicTitle: params.title,
        musicInteractionId: params.parsed.interactionId,
      }),
      persistAudioAssetRowBestEffort({
        admin: params.admin,
        userId: params.userId,
        seriesId: params.seriesId,
        audioKind: 'lyria_music',
        title: params.title,
        modelName: params.lyriaModel,
        promptOrTranscript: params.prompt,
        storagePath: uploaded.storagePath,
        publicUrl: uploaded.audioUrl,
        mimeType: finalMime,
        externalInteractionId: params.parsed.interactionId,
        sha256,
      }),
    ]);
  }

  return {
    ok: true,
    audioUrl: uploaded.audioUrl,
    mimeType: finalMime,
    sha256,
    storagePersisted: uploaded.storagePersisted,
  };
}

async function verifyOwnedLyriaHold(
  admin: NonNullable<ReturnType<typeof createAdminClient>>,
  holdId: string,
  userId: string
): Promise<boolean> {
  if (!UUID_RE.test(holdId)) return false;
  const { data, error } = await admin
    .from('spark_credit_holds')
    .select('id, user_id, engine_slug, status')
    .eq('id', holdId)
    .maybeSingle();
  if (error || !isRecord(data)) return false;
  return (
    data.user_id === userId &&
    data.engine_slug === 'odin_lyria' &&
    data.status === 'held'
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  });
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rate = checkRateLimit(userPostTimestamps, POST_RATE_LIMIT_MAX, authPrecheck.user.id);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Too many soundtrack requests. Please wait a minute and try again.',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  const isMultipart = contentType.includes('multipart/form-data');

  let mode: 'upload_custom' | 'generate_lyria' = 'generate_lyria';
  let seriesId = '';
  let episodeNumber: number | null = null;
  let episodePlanIdRaw: string | null = null;
  let title = 'Episode Original Score';
  let uploadBytes: Uint8Array | null = null;
  let bodyRecord: Record<string, unknown> = {};

  if (isMultipart) {
    mode = 'upload_custom';
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch (err) {
      console.warn('[api/forge/audio/music] invalid multipart form data:', err);
      return NextResponse.json(
        { ok: false, error: 'Unable to parse uploaded audio form data.' },
        { status: 400 }
      );
    }

    seriesId = trimText(formData.get('seriesId') ?? formData.get('series_id'), 64);
    episodeNumber = parseEpisodeNumber(
      formData.get('episodeNumber') ?? formData.get('episode_number')
    );
    episodePlanIdRaw =
      optionalText(formData.get('episodePlanId') ?? formData.get('episode_plan_id'), 64);
    title =
      optionalText(formData.get('title'), 160) ?? 'Uploaded Episode Score';

    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      return NextResponse.json(
        { ok: false, error: 'An audio file (.mp3, .wav, or .ogg) is required.' },
        { status: 400 }
      );
    }
    if (fileEntry.size > ODIN_MAX_UPLOAD_AUDIO_BYTES) {
      return NextResponse.json(
        { ok: false, error: 'Audio file exceeds the 15 MB upload limit.' },
        { status: 400 }
      );
    }
    uploadBytes = new Uint8Array(await fileEntry.arrayBuffer());
  } else {
    const parsedBody = await parseJsonBodyObject(request);
    if (!parsedBody.ok) return parsedBody.response;
    bodyRecord = parsedBody.data;
    seriesId = extractSeriesId(bodyRecord);
    episodeNumber = parseEpisodeNumber(
      bodyRecord.episodeNumber ?? bodyRecord.episode_number
    );
    episodePlanIdRaw = optionalText(
      bodyRecord.episodePlanId ?? bodyRecord.episode_plan_id,
      64
    );
    title =
      optionalText(bodyRecord.title, 160) ??
      (bodyRecord.mode === 'upload_custom'
        ? 'Uploaded Episode Score'
        : 'Lyria Original Score');

    const requestedMode = trimText(bodyRecord.mode, 32).toLowerCase();
    if (requestedMode === 'upload_custom') {
      mode = 'upload_custom';
    } else if (requestedMode === 'generate_lyria') {
      mode = 'generate_lyria';
    } else if (typeof bodyRecord.audioBase64 === 'string' && bodyRecord.audioBase64.trim()) {
      mode = 'upload_custom';
    } else {
      mode = 'generate_lyria';
    }
  }

  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const admin = createAdminClient();
  const dbClient = admin ?? auth.db;
  const resolvedEpisodePlanId = await resolveEpisodePlanIdForMusic(
    dbClient,
    auth.series.id,
    episodeNumber,
    episodePlanIdRaw
  );

  // ── Mode A: Custom Audio Track Upload ($0 / 0 ⚡) ──────────────────────────
  if (mode === 'upload_custom') {
    if (!uploadBytes) {
      const rawB64 =
        typeof bodyRecord.audioBase64 === 'string'
          ? bodyRecord.audioBase64
          : typeof bodyRecord.audio_base64 === 'string'
            ? bodyRecord.audio_base64
            : '';
      if (!rawB64.trim()) {
        return NextResponse.json(
          { ok: false, error: 'audioBase64 or a multipart file is required for upload.' },
          { status: 400 }
        );
      }
      uploadBytes = decodeBase64AudioBounded(rawB64, ODIN_MAX_UPLOAD_AUDIO_BYTES);
      if (!uploadBytes) {
        return NextResponse.json(
          { ok: false, error: 'Uploaded audio is invalid or exceeds the 15 MB limit.' },
          { status: 400 }
        );
      }
    }

    const fmt = detectVerifiedAudioMagicBytes(uploadBytes);
    if (!fmt.ok) {
      return NextResponse.json({ ok: false, error: fmt.error }, { status: 400 });
    }

    const sha256 = createHash('sha256').update(uploadBytes).digest('hex');
    const uploaded = await uploadMusicOrFallbackDataUrl({
      admin,
      seriesId: auth.series.id,
      bytes: uploadBytes,
      ext: fmt.ext,
      mimeType: fmt.mimeType,
    });

    if (uploaded.storagePersisted) {
      await Promise.all([
        persistFinishingMusicBestEffort({
          client: dbClient,
          seriesId: auth.series.id,
          episodePlanId: resolvedEpisodePlanId,
          musicTrackUrl: uploaded.audioUrl,
          musicTitle: title,
          musicInteractionId: null,
        }),
        persistAudioAssetRowBestEffort({
          admin,
          userId: auth.user.id,
          seriesId: auth.series.id,
          audioKind: 'uploaded_music',
          title,
          modelName: null,
          promptOrTranscript: null,
          storagePath: uploaded.storagePath,
          publicUrl: uploaded.audioUrl,
          mimeType: fmt.mimeType,
          externalInteractionId: null,
          sha256,
        }),
      ]);
    }

    return NextResponse.json({
      ok: true,
      audioUrl: uploaded.audioUrl,
      title,
      mimeType: fmt.mimeType,
      sha256,
      storagePersisted: uploaded.storagePersisted,
    });
  }

  // ── Mode B: Google Lyria 3-Clip / Lyria 4 Soundtrack Generation ───────────
  const rawModel = trimText(
    bodyRecord.lyriaModel ?? bodyRecord.lyria_model ?? bodyRecord.model,
    64
  ).toLowerCase();
  if (rawModel === 'lyria-realtime-exp') {
    return NextResponse.json(
      {
        ok: false,
        error:
          'lyria-realtime-exp is discontinued. Choose lyria-3-clip-preview or lyria-4 instead.',
      },
      { status: 400 }
    );
  }

  const prompt = typeof bodyRecord.prompt === 'string' ? bodyRecord.prompt.trim() : '';
  if (!prompt) {
    return NextResponse.json(
      { ok: false, error: 'A musical direction prompt is required.' },
      { status: 400 }
    );
  }
  if (prompt.length > 1200) {
    return NextResponse.json(
      { ok: false, error: 'Musical prompt must be 1,200 characters or fewer.' },
      { status: 400 }
    );
  }

  const lyriaModel = normalizeLyriaModel(rawModel);
  const sparkCost = getLyriaSparkCost(lyriaModel);
  const previousInteractionId = validateGeminiInteractionId(
    typeof bodyRecord.previousInteractionId === 'string'
      ? bodyRecord.previousInteractionId
      : typeof bodyRecord.previous_interaction_id === 'string'
        ? bodyRecord.previous_interaction_id
        : null
  );
  const outputWav = bodyRecord.outputWav === true || bodyRecord.output_wav === true;

  // Dual-rail credential resolution
  const rawBillingMode = trimText(
    bodyRecord.billingMode ?? bodyRecord.billing_mode,
    32
  ).toLowerCase();
  let byokKey: string | null = null;
  if (rawBillingMode !== 'spark_credits') {
    const headerRes = extractHeaderGeminiKey(request);
    if (headerRes.invalidFormat) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza".',
        },
        { status: 400 }
      );
    }
    byokKey =
      headerRes.key ?? (await resolveStoredByokGeminiKey(auth.supabase, auth.user.id));
  }

  let billingRail: 'byok' | 'spark_credits';
  let apiKey = '';
  if (rawBillingMode === 'spark_credits') {
    billingRail = 'spark_credits';
  } else if (rawBillingMode === 'byok') {
    if (!byokKey) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Connect a valid personal Google AI Studio key in Bifrost to compose OST scores at zero Spark cost.',
        },
        { status: 400 }
      );
    }
    billingRail = 'byok';
    apiKey = byokKey;
  } else {
    billingRail = byokKey ? 'byok' : 'spark_credits';
    if (byokKey) apiKey = byokKey;
  }

  if (billingRail === 'spark_credits') {
    const managedGemini = resolveManagedEngineKey('gemini_veo');
    if (!managedGemini.configured || !managedGemini.apiKey) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Managed soundtrack generation is not currently available. Connect a personal Google AI Studio key in Bifrost to continue.',
        },
        { status: 503 }
      );
    }
    apiKey = managedGemini.apiKey;
  }

  let activeHoldId: string | null = null;
  let sparkCreditsCharged = 0;

  const refundHoldIfNeeded = async (reason: string): Promise<void> => {
    if (activeHoldId && admin) {
      const holdToRelease = activeHoldId;
      activeHoldId = null;
      await releaseSparkHoldRpc(holdToRelease, reason, admin);
    }
  };

  try {
    if (billingRail === 'spark_credits') {
      if (!admin) {
        return NextResponse.json(
          { ok: false, error: 'Spark Credits service is currently unavailable.' },
          { status: 503 }
        );
      }

      const reserve = await reserveSparkCreditsRpc(
        {
          userId: auth.user.id,
          seriesId: auth.series.id,
          shotCardId: null,
          idempotencyKey: `odin_lyria:${randomUUID()}`,
          engineSlug: 'odin_lyria',
          modelVariant: lyriaModel,
          resolution: 'stereo_ost',
          durationSeconds: 30,
          credits: sparkCost,
          wholesaleUsd: lyriaModel === 'lyria-4' ? 0.08 : 0.04,
          maxConcurrent: 3,
          ttlMinutes: 20,
        },
        admin
      );

      if (!reserve.ok) {
        if (reserve.schemaMissing || reserve.errorCode === 'admin_client_unavailable') {
          return NextResponse.json(
            {
              ok: false,
              error:
                'Spark Credits tables are pending activation. Connect a personal Google AI Studio key in Bifrost to generate scores.',
            },
            { status: 503 }
          );
        }
        if (reserve.errorCode === 'insufficient_credits') {
          return NextResponse.json(
            {
              ok: false,
              error: `Insufficient Spark Credits. Generating this soundtrack requires ${sparkCost} Spark Credits.`,
            },
            { status: 402 }
          );
        }
        if (reserve.errorCode === 'max_concurrent_holds') {
          return NextResponse.json(
            {
              ok: false,
              error: 'Too many soundtrack requests are already in flight. Please wait a moment.',
            },
            { status: 429, headers: { 'Retry-After': '5' } }
          );
        }
        return NextResponse.json(
          { ok: false, error: 'Unable to reserve Spark Credits for soundtrack generation.' },
          { status: 500 }
        );
      }

      activeHoldId = reserve.holdId;
      sparkCreditsCharged = sparkCost;
    }

    let lyriaPayload;
    try {
      lyriaPayload = buildLyriaInteractionPayload({
        prompt,
        model: lyriaModel,
        previousInteractionId,
        outputWav,
      });
    } catch (err) {
      await refundHoldIfNeeded('odin_lyria_invalid_model');
      return NextResponse.json(
        {
          ok: false,
          error:
            err instanceof Error ? err.message : 'Invalid Lyria score configuration.',
        },
        { status: 400 }
      );
    }

    const postRes = await fetch(GEMINI_INTERACTIONS_ENDPOINT, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(LYRIA_POST_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(lyriaPayload),
    });

    if (!postRes.ok) {
      const errBody = await postRes.text().catch((readErr: unknown) => {
        console.warn('[api/forge/audio/music] Lyria POST error body read failed:', readErr);
        return '';
      });
      console.warn(
        '[api/forge/audio/music] Lyria POST rejected:',
        lyriaModel,
        postRes.status,
        redactSecrets(errBody, [apiKey]).slice(0, 240)
      );
      await refundHoldIfNeeded('odin_lyria_upstream_rejected');
      return NextResponse.json(
        {
          ok: false,
          error:
            postRes.status === 401 || postRes.status === 403
              ? 'Google AI Studio rejected the configured API credentials for Lyria.'
              : postRes.status === 429
                ? 'Lyria soundtrack generation is temporarily rate-limited. Please retry shortly.'
                : 'Lyria could not start this soundtrack request. Your Spark Credits were refunded if charged.',
        },
        {
          status:
            postRes.status === 401 || postRes.status === 403
              ? 401
              : postRes.status === 429
                ? 429
                : 502,
        }
      );
    }

    const initialJson = (await postRes.json()) as unknown;
    let parsed = parseLyriaInteractionAudioResponse(initialJson);

    // Poll async Lyria interaction up to ~40s before returning 202 running
    const deadline = Date.now() + LYRIA_POLL_WINDOW_MS;
    while (
      parsed.status === 'running' &&
      parsed.interactionId &&
      Date.now() + LYRIA_POLL_INTERVAL_MS < deadline
    ) {
      await sleepMs(LYRIA_POLL_INTERVAL_MS);
      try {
        const pollRes = await fetch(
          `${GEMINI_INTERACTIONS_ENDPOINT}/${encodeURIComponent(parsed.interactionId)}`,
          {
            method: 'GET',
            redirect: 'error',
            signal: AbortSignal.timeout(LYRIA_GET_TIMEOUT_MS),
            headers: { 'x-goog-api-key': apiKey },
          }
        );
        if (!pollRes.ok) {
          console.warn(
            '[api/forge/audio/music] Lyria poll returned HTTP',
            pollRes.status
          );
          break;
        }
        const pollJson = (await pollRes.json()) as unknown;
        parsed = parseLyriaInteractionAudioResponse(pollJson);
      } catch (pollErr) {
        console.warn(
          '[api/forge/audio/music] Lyria poll error:',
          redactSecrets(pollErr instanceof Error ? pollErr.message : 'poll error', [apiKey])
        );
        break;
      }
    }

    if (parsed.status === 'failed') {
      await refundHoldIfNeeded('odin_lyria_generation_failed');
      return NextResponse.json(
        {
          ok: false,
          status: 'failed',
          interactionId: parsed.interactionId,
          error:
            redactSecrets(parsed.errorMessage ?? 'Lyria score generation failed.', [apiKey]),
        },
        { status: 502 }
      );
    }

    if (parsed.status === 'running') {
      return NextResponse.json(
        {
          ok: true,
          status: 'running',
          interactionId: parsed.interactionId,
          songPlanText: parsed.songPlanText,
          holdId: activeHoldId,
          lyriaModel,
          billingRail,
          billingMode: billingRail,
          sparkCreditsCharged: 0,
        },
        { status: 202 }
      );
    }

    const finalized = await finalizeLyriaSucceededAudio({
      parsed,
      apiKey,
      admin,
      dbClient,
      userId: auth.user.id,
      seriesId: auth.series.id,
      episodePlanId: resolvedEpisodePlanId,
      title,
      prompt,
      lyriaModel,
    });

    if (!finalized.ok) {
      await refundHoldIfNeeded('odin_lyria_audio_finalize_failed');
      return NextResponse.json(
        { ok: false, error: finalized.error },
        { status: finalized.status }
      );
    }

    if (activeHoldId && admin) {
      const holdToSettle = activeHoldId;
      activeHoldId = null;
      const settleRes = await settleSparkHoldRpc(holdToSettle, null, admin);
      if (!settleRes.ok) {
        console.warn(
          '[api/forge/audio/music] settle warning after Lyria audio:',
          settleRes.errorCode ?? 'unknown'
        );
      }
    }

    return NextResponse.json({
      ok: true,
      status: 'succeeded',
      audioUrl: finalized.audioUrl,
      interactionId: parsed.interactionId,
      songPlanText: parsed.songPlanText,
      mimeType: finalized.mimeType,
      sha256: finalized.sha256,
      lyriaModel,
      billingRail,
      billingMode: billingRail,
      sparkCreditsCharged,
      storagePersisted: finalized.storagePersisted,
    });
  } catch (err) {
    console.warn(
      '[api/forge/audio/music] unexpected POST error:',
      redactSecrets(err instanceof Error ? err.message : 'unknown error', [apiKey])
    );
    await refundHoldIfNeeded('odin_lyria_unexpected_error');
    return NextResponse.json(
      {
        ok: false,
        error: 'Soundtrack generation encountered an unexpected error. Please try again.',
      },
      { status: 502 }
    );
  }
}

export async function GET(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rate = checkRateLimit(userGetTimestamps, GET_RATE_LIMIT_MAX, authPrecheck.user.id);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Too many soundtrack status checks. Please wait a moment and try again.',
      },
      {
        status: 429,
        headers: { 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  const sp = request.nextUrl.searchParams;
  const seriesId = (sp.get('seriesId') ?? sp.get('series_id') ?? '').trim();
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const interactionId = validateGeminiInteractionId(
    sp.get('interactionId') ?? sp.get('interaction_id')
  );
  if (!interactionId) {
    return NextResponse.json(
      { ok: false, error: 'A valid interactionId is required.' },
      { status: 400 }
    );
  }

  const episodeNumber = parseEpisodeNumber(
    sp.get('episodeNumber') ?? sp.get('episode_number')
  );
  const episodePlanIdRaw = optionalText(
    sp.get('episodePlanId') ?? sp.get('episode_plan_id'),
    64
  );
  const title = optionalText(sp.get('title'), 160) ?? 'Lyria Original Score';
  const holdIdParam = optionalText(sp.get('holdId') ?? sp.get('hold_id'), 64);

  const admin = createAdminClient();
  const ownsActiveHold =
    holdIdParam && admin
      ? await verifyOwnedLyriaHold(admin, holdIdParam, auth.user.id)
      : false;

  // Prefer managed key when polling a Spark-billed hold; otherwise BYOK first -> managed fallback
  let apiKey = '';
  if (ownsActiveHold) {
    const managedGemini = resolveManagedEngineKey('gemini_veo');
    if (managedGemini.configured && managedGemini.apiKey) {
      apiKey = managedGemini.apiKey;
    }
  }
  if (!apiKey) {
    const headerRes = extractHeaderGeminiKey(request);
    if (headerRes.invalidFormat) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza".',
        },
        { status: 400 }
      );
    }
    const byokKey =
      headerRes.key ?? (await resolveStoredByokGeminiKey(auth.supabase, auth.user.id));
    if (byokKey) {
      apiKey = byokKey;
    } else {
      const managedGemini = resolveManagedEngineKey('gemini_veo');
      if (managedGemini.configured && managedGemini.apiKey) {
        apiKey = managedGemini.apiKey;
      }
    }
  }

  if (!apiKey) {
    return NextResponse.json(
      {
        ok: false,
        error:
          'No Google AI Studio credentials are available to check this soundtrack render.',
      },
      { status: 400 }
    );
  }

  let pollRes: Response;
  try {
    pollRes = await fetch(
      `${GEMINI_INTERACTIONS_ENDPOINT}/${encodeURIComponent(interactionId)}`,
      {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(LYRIA_GET_TIMEOUT_MS),
        headers: { 'x-goog-api-key': apiKey },
      }
    );
  } catch (err) {
    console.warn(
      '[api/forge/audio/music] GET poll network error:',
      redactSecrets(err instanceof Error ? err.message : 'network error', [apiKey])
    );
    return NextResponse.json(
      { ok: false, error: 'Unable to reach Google Lyria to check soundtrack status.' },
      { status: 502 }
    );
  }

  if (!pollRes.ok) {
    if (ownsActiveHold && holdIdParam && admin) {
      await releaseSparkHoldRpc(holdIdParam, 'odin_lyria_poll_http_error', admin);
    }
    return NextResponse.json(
      {
        ok: false,
        error:
          pollRes.status === 401 || pollRes.status === 403
            ? 'Google AI Studio rejected the credentials for this soundtrack job.'
            : `Unable to check soundtrack status (HTTP ${pollRes.status}).`,
      },
      { status: pollRes.status === 401 || pollRes.status === 403 ? 401 : 502 }
    );
  }

  try {
    const pollJson = (await pollRes.json()) as unknown;
    const parsed = parseLyriaInteractionAudioResponse(pollJson);

    if (parsed.status === 'running') {
      return NextResponse.json({
        ok: true,
        status: 'running',
        interactionId: parsed.interactionId ?? interactionId,
        songPlanText: parsed.songPlanText,
      });
    }

    if (parsed.status === 'failed') {
      if (ownsActiveHold && holdIdParam && admin) {
        await releaseSparkHoldRpc(holdIdParam, 'odin_lyria_poll_failed', admin);
      }
      return NextResponse.json({
        ok: false,
        status: 'failed',
        interactionId: parsed.interactionId ?? interactionId,
        error: redactSecrets(parsed.errorMessage ?? 'Lyria score generation failed.', [apiKey]),
      });
    }

    const dbClient = admin ?? auth.db;
    const resolvedEpisodePlanId = await resolveEpisodePlanIdForMusic(
      dbClient,
      auth.series.id,
      episodeNumber,
      episodePlanIdRaw
    );

    const finalized = await finalizeLyriaSucceededAudio({
      parsed,
      apiKey,
      admin,
      dbClient,
      userId: auth.user.id,
      seriesId: auth.series.id,
      episodePlanId: resolvedEpisodePlanId,
      title,
      prompt: null,
      lyriaModel: null,
    });

    if (!finalized.ok) {
      if (ownsActiveHold && holdIdParam && admin) {
        await releaseSparkHoldRpc(holdIdParam, 'odin_lyria_poll_finalize_failed', admin);
      }
      return NextResponse.json(
        {
          ok: false,
          status: 'failed',
          interactionId: parsed.interactionId ?? interactionId,
          error: finalized.error,
        },
        { status: finalized.status }
      );
    }

    if (ownsActiveHold && holdIdParam && admin) {
      await settleSparkHoldRpc(holdIdParam, null, admin);
    }

    return NextResponse.json({
      ok: true,
      status: 'succeeded',
      audioUrl: finalized.audioUrl,
      interactionId: parsed.interactionId ?? interactionId,
      songPlanText: parsed.songPlanText,
      mimeType: finalized.mimeType,
      sha256: finalized.sha256,
      storagePersisted: finalized.storagePersisted,
    });
  } catch (err) {
    console.error(
      '[api/forge/audio/music] unexpected error finalizing poll:',
      redactSecrets(err instanceof Error ? err.message : String(err), [apiKey])
    );
    if (ownsActiveHold && holdIdParam && admin) {
      await releaseSparkHoldRpc(holdIdParam, 'odin_lyria_poll_exception', admin);
    }
    return NextResponse.json(
      { ok: false, error: 'Unable to finalize soundtrack response.' },
      { status: 502 }
    );
  }
}
