import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { decryptByokKey, isCloudEncryptionConfigured, redactSecrets } from '@/lib/forge/byok-crypto';
import {
  calculateEpisodeAssembleSparkCost,
  isBlockedHostnameOrIp,
  mapRoomToneIdToWorkerPreset,
  resolveFfmpegWorkerConfig,
  resolvePublicHttpsBaseUrl,
  resolveWorkerLookMapping,
  shouldEnableWorkerGrain,
  signFfmpegWorkerPayload,
  signFallbackRenderHoldToken,
  signScopedClipProxyToken,
  type AssembleAspectRatio,
  type AssembleResolution,
  type AssembleWorkerEpisodePayload,
  type AssembleWorkerShotPayload,
  type WorkerAudioPolicy,
  type WorkerImpactFlashPayload,
  type WorkerSilenceWindowPayload,
  type WorkerSpotFoleyCuePayload,
} from '@/lib/forge/ffmpeg-worker-protocol';
import {
  getProviderLookupAliases,
  isValidGeminiApiKeyFormat,
  validateGeminiMediaProxyTarget,
} from '@/lib/forge/gemini-omni-protocol';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  isRecord,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
  type ForgeSeriesAuthorization,
} from '@/lib/forge/ownership';
import { R2_VAULT_ASSEMBLE_GET_TTL_SECONDS } from '@/lib/forge/r2-vault-contract';
import {
  isR2VaultConfigured,
  isValidOwnedTakeR2Key,
  signR2VaultGetUrl,
} from '@/lib/forge/r2-vault-sigv4';
import {
  releaseSparkHoldRpc,
  reserveSparkCreditsRpc,
  resolveManagedEngineKey,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingColumnError, isMissingSchemaError } from '@/lib/supabase/errors';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MAX = 10;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const CLIP_PROXY_TTL_SECONDS = 900;
const FALLBACK_TOKEN_TTL_SECONDS = 86_400;
const MAX_RATE_MAP_KEYS = 500;

const VALID_ASSEMBLE_ASPECT_RATIOS = new Set<AssembleAspectRatio>([
  '16:9',
  '2.35:1',
  '9:16',
  '4:3',
  '1:1',
]);
const VALID_ASSEMBLE_RESOLUTIONS = new Set<AssembleResolution>(['720p', '1080p']);
const HTML_WATCH_HOSTS = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'vimeo.com',
  'dailymotion.com',
] as const;

const userAssembleTimestamps = new Map<string, number[]>();

interface TakeLookupRow {
  id: string;
  series_id: string;
  shot_card_id: string | null;
  platform_slug: string;
  billing_mode: string;
  preview_video_url: string | null;
  provider_status_url: string | null;
  provider_job_id: string | null;
  dialect_payload: Record<string, unknown> | null;
  status: string;
  is_sequence_master_take: boolean;
  covered_shot_ids: string[];
  r2_object_key: string | null;
  storage_status: string;
}

const VALID_AUDIO_POLICIES = new Set<WorkerAudioPolicy>([
  'preserve_native',
  'foley_score_only',
  'mute_bed_under_gates',
]);
const VALID_FOLEY_PRESETS = new Set<WorkerSpotFoleyCuePayload['preset']>([
  'blink_pop',
  'dry_cough',
  'boxing_bell',
  'sub_punch_crack',
  'custom_url',
]);

function sanitizeWorkerSilenceWindows(raw: unknown): WorkerSilenceWindowPayload[] {
  if (!Array.isArray(raw)) return [];
  const out: WorkerSilenceWindowPayload[] = [];
  for (let i = 0; i < raw.length && out.length < 64; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const startSec = clampNumber(item.startSec ?? item.start_sec, 0, 300, 0, 2);
    const endSec = clampNumber(item.endSec ?? item.end_sec, startSec, 300, startSec + 0.5, 2);
    if (endSec <= startSec) continue;
    out.push({
      ...(typeof item.id === 'string' && item.id.trim() ? { id: item.id.trim().slice(0, 64) } : {}),
      startSec,
      endSec,
      fadeMs: clampNumber(item.fadeMs ?? item.fade_ms ?? item.rampMs, 5, 250, 15, 0),
      ...(typeof item.label === 'string' && item.label.trim()
        ? { label: item.label.trim().slice(0, 120) }
        : {}),
    });
  }
  return out;
}

function sanitizeWorkerImpactFlashes(raw: unknown): WorkerImpactFlashPayload[] {
  if (!Array.isArray(raw)) return [];
  const out: WorkerImpactFlashPayload[] = [];
  for (let i = 0; i < raw.length && out.length < 64; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const rawFrames = Number(item.durationFrames ?? item.duration_frames ?? item.frameCount ?? 2);
    const durationFrames: 2 | 3 = rawFrames === 3 ? 3 : 2;
    const rawContrast = trimText(item.contrastMode ?? item.contrast_mode, 32);
    const contrastMode: 'bw_high_contrast' | 'inverted_ink' =
      rawContrast === 'inverted_ink' || item.invert === true
        ? 'inverted_ink'
        : 'bw_high_contrast';
    out.push({
      ...(typeof item.id === 'string' && item.id.trim() ? { id: item.id.trim().slice(0, 64) } : {}),
      atSec: clampNumber(item.atSec ?? item.at_sec, 0, 300, 0, 2),
      durationFrames,
      contrastMode,
      ...(typeof item.label === 'string' && item.label.trim()
        ? { label: item.label.trim().slice(0, 120) }
        : {}),
    });
  }
  return out;
}

function sanitizeWorkerSpotFoleyCues(raw: unknown): WorkerSpotFoleyCuePayload[] {
  if (!Array.isArray(raw)) return [];
  const out: WorkerSpotFoleyCuePayload[] = [];
  for (let i = 0; i < raw.length && out.length < 64; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const rawPreset = trimText(item.preset, 40);
    const preset: WorkerSpotFoleyCuePayload['preset'] = VALID_FOLEY_PRESETS.has(
      rawPreset as WorkerSpotFoleyCuePayload['preset']
    )
      ? (rawPreset as WorkerSpotFoleyCuePayload['preset'])
      : 'blink_pop';
    const rawCustomUrl = trimText(item.customUrl ?? item.custom_url, 2048);
    const customUrl =
      rawCustomUrl && isValidPublicHttpsMediaUrl(rawCustomUrl) ? rawCustomUrl : null;
    if (preset === 'custom_url' && !customUrl) continue;
    out.push({
      ...(typeof item.id === 'string' && item.id.trim() ? { id: item.id.trim().slice(0, 64) } : {}),
      preset,
      atSec: clampNumber(item.atSec ?? item.at_sec, 0, 300, 0, 2),
      gainDb: clampNumber(item.gainDb ?? item.gain_db, -36, 12, 0, 1),
      ...(customUrl ? { customUrl } : {}),
      ...(typeof item.label === 'string' && item.label.trim()
        ? { label: item.label.trim().slice(0, 120) }
        : {}),
    });
  }
  return out;
}

interface ShotAudioLookupRow {
  id: string;
  series_id: string;
  override_dialogue_audio_url: string | null;
  dialogue_audio_mode: string;
}

function isValidPublicHttpsMediaUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    if (isBlockedTargetHost(parsed.hostname)) return false;
    if (isHtmlWatchPageHost(parsed.hostname)) return false;
    return true;
  } catch (err) {
    console.warn('[api/forge/finish/assemble] rejected invalid public HTTPS media URL:', err);
    return false;
  }
}

function checkRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (userAssembleTimestamps.size > MAX_RATE_MAP_KEYS) {
    for (const [key, entries] of userAssembleTimestamps.entries()) {
      const fresh = entries.filter((ts) => ts > windowStart);
      if (fresh.length === 0) {
        userAssembleTimestamps.delete(key);
      } else {
        userAssembleTimestamps.set(key, fresh);
      }
    }
  }

  const existing = (userAssembleTimestamps.get(userId) ?? []).filter(
    (ts) => ts > windowStart
  );
  if (existing.length >= RATE_LIMIT_MAX) {
    const oldest = existing[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    userAssembleTimestamps.set(userId, existing);
    return { allowed: false, retryAfterSec };
  }

  existing.push(now);
  userAssembleTimestamps.set(userId, existing);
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

function isHtmlWatchPageHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '');
  return HTML_WATCH_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
}

function isValidDirectClipUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return false;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    if (isBlockedTargetHost(parsed.hostname)) return false;
    if (isHtmlWatchPageHost(parsed.hostname)) return false;
    return true;
  } catch (err) {
    console.warn('[api/forge/finish/assemble] rejected invalid direct clip URL:', err);
    return false;
  }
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

function normalizeTakeRow(raw: unknown, defaultBillingMode: string): TakeLookupRow | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.series_id !== 'string') {
    return null;
  }
  const shotCardIdRaw =
    typeof raw.shot_card_id === 'string' && UUID_RE.test(raw.shot_card_id.trim())
      ? raw.shot_card_id.trim()
      : null;
  return {
    id: raw.id.trim(),
    series_id: raw.series_id.trim(),
    shot_card_id: shotCardIdRaw,
    platform_slug: typeof raw.platform_slug === 'string' ? raw.platform_slug.trim() : '',
    billing_mode:
      typeof raw.billing_mode === 'string' && raw.billing_mode.trim()
        ? raw.billing_mode.trim()
        : defaultBillingMode,
    preview_video_url:
      typeof raw.preview_video_url === 'string' ? raw.preview_video_url.trim() : null,
    provider_status_url:
      typeof raw.provider_status_url === 'string' ? raw.provider_status_url.trim() : null,
    provider_job_id:
      typeof raw.provider_job_id === 'string' ? raw.provider_job_id.trim() : null,
    dialect_payload: isRecord(raw.dialect_payload) ? raw.dialect_payload : null,
    status: typeof raw.status === 'string' ? raw.status.trim().toLowerCase() : '',
    is_sequence_master_take: Boolean(raw.is_sequence_master_take),
    covered_shot_ids: Array.isArray(raw.covered_shot_ids)
      ? raw.covered_shot_ids.filter(
          (id): id is string => typeof id === 'string' && UUID_RE.test(id.trim())
        )
      : [],
    r2_object_key:
      typeof raw.r2_object_key === 'string' && raw.r2_object_key.trim()
        ? raw.r2_object_key.trim()
        : null,
    storage_status:
      typeof raw.storage_status === 'string' && raw.storage_status.trim()
        ? raw.storage_status.trim().toLowerCase()
        : 'provider_ephemeral',
  };
}

function canBuildGeminiProxyTarget(takeRow: TakeLookupRow): boolean {
  const previewUri = takeRow.preview_video_url ?? '';
  const statusUri = takeRow.provider_status_url ?? '';
  const geminiUri = previewUri.toLowerCase().includes('generativelanguage.googleapis.com')
    ? previewUri
    : statusUri.toLowerCase().includes('generativelanguage.googleapis.com')
      ? statusUri
      : '';
  const dialectInteractionId =
    takeRow.dialect_payload && typeof takeRow.dialect_payload.interactionId === 'string'
      ? takeRow.dialect_payload.interactionId.trim()
      : '';
  const interactionId = takeRow.provider_job_id || dialectInteractionId;

  if (!geminiUri && !interactionId) {
    return false;
  }
  try {
    validateGeminiMediaProxyTarget({
      mediaUri: geminiUri,
      interactionId,
    });
    return true;
  } catch (err) {
    console.warn('[api/forge/finish/assemble] take has unusable Gemini proxy target:', err);
    return false;
  }
}

async function resolveSeriesOwnerAuthUserId(
  auth: Extract<ForgeSeriesAuthorization, { ok: true }>
): Promise<string | null> {
  if (auth.creator && auth.series.creator_id === auth.creator.id) {
    return auth.user.id;
  }
  const admin = createAdminClient();
  const client = admin ?? auth.db;
  const { data: creatorRow, error } = await client
    .from('creators')
    .select('auth_user_id')
    .eq('id', auth.series.creator_id)
    .maybeSingle();
  if (error) {
    console.warn('[api/forge/finish/assemble] owner lookup warning:', error.message);
    return null;
  }
  return isRecord(creatorRow) &&
    typeof creatorRow.auth_user_id === 'string' &&
    UUID_RE.test(creatorRow.auth_user_id.trim())
    ? creatorRow.auth_user_id.trim()
    : null;
}

async function ownerHasDecryptableGeminiCloudKey(
  auth: Extract<ForgeSeriesAuthorization, { ok: true }>
): Promise<boolean> {
  if (!isCloudEncryptionConfigured()) {
    return false;
  }
  const ownerAuthUserId = await resolveSeriesOwnerAuthUserId(auth);
  if (!ownerAuthUserId) {
    return false;
  }

  const admin = createAdminClient();
  const client = admin ?? auth.supabase;
  const { data, error } = await client
    .from('maker_provider_connections')
    .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
    .eq('user_id', ownerAuthUserId)
    .in('provider', [...getProviderLookupAliases('gemini_veo')])
    .eq('storage_mode', 'encrypted_cloud')
    .eq('is_active', true)
    .order('updated_at', { ascending: false })
    .limit(1);

  if (error) {
    if (!isMissingSchemaError(error)) {
      console.warn('[api/forge/finish/assemble] Gemini cloud key lookup warning:', error.message);
    }
    return false;
  }

  const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
  if (!isRecord(row) || typeof row.encrypted_key_ciphertext !== 'string') {
    return false;
  }

  try {
    const decrypted = decryptByokKey(row.encrypted_key_ciphertext);
    return isValidGeminiApiKeyFormat(decrypted);
  } catch (err) {
    console.warn(
      '[api/forge/finish/assemble] stored Gemini cloud key decryption failed:',
      redactSecrets(err instanceof Error ? err.message : 'decrypt error')
    );
    return false;
  }
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rate = checkRateLimit(authPrecheck.user.id);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: 'Too many cloud assembly requests. Please wait a few minutes and try again.',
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

  const episodeNumber = parseEpisodeNumber(body.episodeNumber ?? body.episode_number);
  if (episodeNumber === null) {
    return NextResponse.json(
      { error: 'episodeNumber must be a whole number between 1 and 999.' },
      { status: 400 }
    );
  }

  const aspectRatioRaw = trimText(body.aspectRatio ?? body.aspect_ratio, 16);
  if (!VALID_ASSEMBLE_ASPECT_RATIOS.has(aspectRatioRaw as AssembleAspectRatio)) {
    return NextResponse.json(
      { error: 'aspectRatio must be one of 16:9, 2.35:1, 9:16, 4:3, or 1:1.' },
      { status: 400 }
    );
  }
  const aspectRatio = aspectRatioRaw as AssembleAspectRatio;

  const resolutionRaw = trimText(body.resolution, 16);
  if (!VALID_ASSEMBLE_RESOLUTIONS.has(resolutionRaw as AssembleResolution)) {
    return NextResponse.json(
      { error: 'resolution must be 720p or 1080p.' },
      { status: 400 }
    );
  }
  const resolution = resolutionRaw as AssembleResolution;

  const rawGrain =
    body.grainEnabled !== undefined ? body.grainEnabled : body.grain_enabled;
  if (rawGrain !== undefined && typeof rawGrain !== 'boolean') {
    return NextResponse.json(
      { error: 'grainEnabled must be a boolean.' },
      { status: 400 }
    );
  }
  const lookPresetSlug = trimText(
    body.lookPresetSlug ?? body.look_preset_slug ?? body.lutPreset ?? body.lut_preset,
    80
  );
  const lookMapping = resolveWorkerLookMapping(lookPresetSlug);
  const grainEnabled = shouldEnableWorkerGrain(lookPresetSlug, rawGrain === true);
  const roomTonePresetInput = trimText(body.roomTonePreset ?? body.room_tone_preset, 80);
  const lutPreset = lookMapping.lutPreset;
  const roomTonePreset = mapRoomToneIdToWorkerPreset(roomTonePresetInput);

  if (!Array.isArray(body.shots) || body.shots.length < 1 || body.shots.length > 16) {
    return NextResponse.json(
      { error: 'shots must contain between 1 and 16 storyboard clips.' },
      { status: 400 }
    );
  }

  const rawShots: Record<string, unknown>[] = [];
  for (const item of body.shots) {
    if (!isRecord(item)) {
      return NextResponse.json(
        { error: 'Each shot entry must be a JSON object.' },
        { status: 400 }
      );
    }
    rawShots.push(item);
  }

  const workerConfig = resolveFfmpegWorkerConfig();
  if (!workerConfig.configured || !workerConfig.workerUrl || !workerConfig.workerSecret) {
    return NextResponse.json(
      { error: 'Cloud episode assembly service is currently offline.' },
      { status: 503 }
    );
  }

  const jobId = `ffep_${randomBytes(10).toString('hex')}`;
  const publicBaseUrl = resolvePublicHttpsBaseUrl(
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.VERCEL_PROJECT_PRODUCTION_URL
  );

  const uniqueTakeIds = Array.from(
    new Set(
      rawShots
        .map((shot) => trimText(shot.takeId ?? shot.take_id, 64))
        .filter((id) => UUID_RE.test(id))
    )
  );

  const takeRowsById = new Map<string, TakeLookupRow>();
  if (uniqueTakeIds.length > 0) {
    const primaryRes = await auth.db
      .from('forge_shot_takes')
      .select(
        'id, series_id, shot_card_id, platform_slug, billing_mode, preview_video_url, provider_status_url, provider_job_id, dialect_payload, status, is_sequence_master_take, covered_shot_ids, r2_object_key, storage_status'
      )
      .eq('series_id', auth.series.id)
      .in('id', uniqueTakeIds);

    let takeData: unknown = primaryRes.data;
    let takeError = primaryRes.error;

    if (takeError && isMissingColumnError(takeError)) {
      const pre0022Res = await auth.db
        .from('forge_shot_takes')
        .select(
          'id, series_id, shot_card_id, platform_slug, billing_mode, preview_video_url, provider_status_url, provider_job_id, dialect_payload, status, is_sequence_master_take, covered_shot_ids'
        )
        .eq('series_id', auth.series.id)
        .in('id', uniqueTakeIds);
      takeData = pre0022Res.data;
      takeError = pre0022Res.error;
    }

    if (takeError && isMissingColumnError(takeError)) {
      const pre0021Res = await auth.db
        .from('forge_shot_takes')
        .select(
          'id, series_id, shot_card_id, platform_slug, billing_mode, preview_video_url, provider_status_url, provider_job_id, dialect_payload, status'
        )
        .eq('series_id', auth.series.id)
        .in('id', uniqueTakeIds);
      takeData = pre0021Res.data;
      takeError = pre0021Res.error;
    }

    if (takeError && isMissingColumnError(takeError)) {
      const fallbackRes = await auth.db
        .from('forge_shot_takes')
        .select(
          'id, series_id, shot_card_id, platform_slug, preview_video_url, provider_status_url, provider_job_id, dialect_payload, status'
        )
        .eq('series_id', auth.series.id)
        .in('id', uniqueTakeIds);
      takeData = fallbackRes.data;
      takeError = fallbackRes.error;
    }

    if (takeError) {
      if (!isMissingSchemaError(takeError)) {
        console.warn('[api/forge/finish/assemble] take lookup failed:', takeError.message);
        return NextResponse.json(
          { error: 'Unable to verify referenced shot takes.' },
          { status: 500 }
        );
      }
    } else if (Array.isArray(takeData)) {
      for (const item of takeData) {
        const normalized = normalizeTakeRow(item, 'byok');
        if (normalized && normalized.series_id === auth.series.id) {
          takeRowsById.set(normalized.id, normalized);
        }
      }
    }
  }

  // Best-effort Phase 20 shot A1 dialogue stem lookup (pre-0018 tolerant)
  const candidateShotIds = new Set<string>();
  for (const shot of rawShots) {
    const explicitShotId = trimText(shot.shotCardId ?? shot.shot_card_id ?? shot.shotId, 64);
    if (UUID_RE.test(explicitShotId)) {
      candidateShotIds.add(explicitShotId);
    }
    const takeIdRaw = trimText(shot.takeId ?? shot.take_id, 64);
    const matchedTake = UUID_RE.test(takeIdRaw) ? takeRowsById.get(takeIdRaw) : undefined;
    if (matchedTake?.shot_card_id && UUID_RE.test(matchedTake.shot_card_id)) {
      candidateShotIds.add(matchedTake.shot_card_id);
    }
  }

  const shotAudioById = new Map<string, ShotAudioLookupRow>();
  if (candidateShotIds.size > 0) {
    const { data: shotAudioRows, error: shotAudioErr } = await auth.db
      .from('forge_shot_cards')
      .select('id, series_id, override_dialogue_audio_url, dialogue_audio_mode')
      .eq('series_id', auth.series.id)
      .in('id', Array.from(candidateShotIds));

    if (shotAudioErr) {
      if (!isMissingColumnError(shotAudioErr) && !isMissingSchemaError(shotAudioErr)) {
        console.warn('[api/forge/finish/assemble] shot audio lookup warning:', shotAudioErr.message);
      }
    } else if (Array.isArray(shotAudioRows)) {
      for (const row of shotAudioRows) {
        if (!isRecord(row) || typeof row.id !== 'string' || typeof row.series_id !== 'string') {
          continue;
        }
        if (row.series_id !== auth.series.id) continue;
        shotAudioById.set(row.id.trim(), {
          id: row.id.trim(),
          series_id: row.series_id.trim(),
          override_dialogue_audio_url:
            typeof row.override_dialogue_audio_url === 'string'
              ? row.override_dialogue_audio_url.trim()
              : null,
          dialogue_audio_mode:
            typeof row.dialogue_audio_mode === 'string'
              ? row.dialogue_audio_mode.trim()
              : 'native_video',
        });
      }
    }
  }

  // Best-effort Phase 20/23 episode-level A3 music & soundstage profile lookup (pre-0018/0021 tolerant)
  let profileMusicTrackUrl: string | null = null;
  let profileMusicVolumeDb = -14;
  let profileMusicAutoDuck = true;
  let profileSilenceWindows: WorkerSilenceWindowPayload[] = [];
  let profileImpactFlashes: WorkerImpactFlashPayload[] = [];
  let profileSpotFoleyCues: WorkerSpotFoleyCuePayload[] = [];
  let profileAudioPolicy: WorkerAudioPolicy = 'preserve_native';
  let profileStaticPaperTexture = false;
  const explicitEpisodePlanId = trimText(
    body.episodePlanId ?? body.episode_plan_id,
    64
  );
  let lookupPlanId = UUID_RE.test(explicitEpisodePlanId) ? explicitEpisodePlanId : '';
  if (!lookupPlanId) {
    const { data: planRow, error: planErr } = await auth.db
      .from('forge_episode_plans')
      .select('id')
      .eq('series_id', auth.series.id)
      .eq('episode_number', episodeNumber)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!planErr && isRecord(planRow) && typeof planRow.id === 'string') {
      lookupPlanId = planRow.id;
    }
  }
  if (lookupPlanId) {
    let finishingRow: unknown = null;
    let finishingErr: { code?: string | null; message?: string | null; details?: string | null } | null = null;
    const fullFinRes = await auth.db
      .from('forge_finishing_profiles')
      .select(
        'music_track_url, music_volume_db, music_auto_duck, silence_windows_json, impact_flash_markers_json, spot_foley_cues_json, audio_policy, static_paper_texture_enabled'
      )
      .eq('series_id', auth.series.id)
      .eq('episode_plan_id', lookupPlanId)
      .maybeSingle();
    finishingRow = fullFinRes.data;
    finishingErr = fullFinRes.error;

    if (finishingErr && isMissingColumnError(finishingErr)) {
      const pre0021FinRes = await auth.db
        .from('forge_finishing_profiles')
        .select('music_track_url, music_volume_db, music_auto_duck')
        .eq('series_id', auth.series.id)
        .eq('episode_plan_id', lookupPlanId)
        .maybeSingle();
      finishingRow = pre0021FinRes.data;
      finishingErr = pre0021FinRes.error;
    }

    if (finishingErr) {
      if (!isMissingColumnError(finishingErr) && !isMissingSchemaError(finishingErr)) {
        console.warn('[api/forge/finish/assemble] finishing lookup warning:', finishingErr.message);
      }
    } else if (finishingRow && isRecord(finishingRow)) {
      const candidateUrl =
        typeof finishingRow.music_track_url === 'string'
          ? finishingRow.music_track_url.trim()
          : '';
      if (candidateUrl && isValidPublicHttpsMediaUrl(candidateUrl)) {
        profileMusicTrackUrl = candidateUrl;
      }
      if (
        finishingRow.music_volume_db !== undefined &&
        finishingRow.music_volume_db !== null
      ) {
        profileMusicVolumeDb = clampNumber(finishingRow.music_volume_db, -28, -6, -14, 1);
      }
      if (typeof finishingRow.music_auto_duck === 'boolean') {
        profileMusicAutoDuck = finishingRow.music_auto_duck;
      }
      profileSilenceWindows = sanitizeWorkerSilenceWindows(finishingRow.silence_windows_json);
      profileImpactFlashes = sanitizeWorkerImpactFlashes(finishingRow.impact_flash_markers_json);
      profileSpotFoleyCues = sanitizeWorkerSpotFoleyCues(finishingRow.spot_foley_cues_json);
      if (
        typeof finishingRow.audio_policy === 'string' &&
        VALID_AUDIO_POLICIES.has(finishingRow.audio_policy as WorkerAudioPolicy)
      ) {
        profileAudioPolicy = finishingRow.audio_policy as WorkerAudioPolicy;
      }
      if (typeof finishingRow.static_paper_texture_enabled === 'boolean') {
        profileStaticPaperTexture = finishingRow.static_paper_texture_enabled;
      }
    }
  }

  const rawBodySilence = body.silenceWindows ?? body.silence_windows;
  const resolvedSilenceWindows = Array.isArray(rawBodySilence)
    ? sanitizeWorkerSilenceWindows(rawBodySilence)
    : profileSilenceWindows;
  const rawBodyFlashes = body.impactFlashes ?? body.impact_flashes;
  const resolvedImpactFlashes = Array.isArray(rawBodyFlashes)
    ? sanitizeWorkerImpactFlashes(rawBodyFlashes)
    : profileImpactFlashes;
  const rawBodyFoley = body.spotFoleyCues ?? body.spot_foley_cues;
  const resolvedSpotFoleyCues = Array.isArray(rawBodyFoley)
    ? sanitizeWorkerSpotFoleyCues(rawBodyFoley)
    : profileSpotFoleyCues;
  const rawBodyPolicy = trimText(body.audioPolicy ?? body.audio_policy, 40);
  const resolvedAudioPolicy: WorkerAudioPolicy = VALID_AUDIO_POLICIES.has(
    rawBodyPolicy as WorkerAudioPolicy
  )
    ? (rawBodyPolicy as WorkerAudioPolicy)
    : profileAudioPolicy;
  const rawBodyStaticPaper =
    body.staticPaperTexture !== undefined
      ? body.staticPaperTexture
      : body.static_paper_texture;
  const resolvedStaticPaperTexture =
    typeof rawBodyStaticPaper === 'boolean'
      ? rawBodyStaticPaper
      : profileStaticPaperTexture;

  const rawBodyMusicUrl = trimText(body.musicTrackUrl ?? body.music_track_url, 2048);
  const resolvedMusicTrackUrl =
    rawBodyMusicUrl && isValidPublicHttpsMediaUrl(rawBodyMusicUrl)
      ? rawBodyMusicUrl
      : profileMusicTrackUrl;
  const rawBodyMusicVol = body.musicVolumeDb ?? body.music_volume_db;
  const resolvedMusicVolumeDb =
    rawBodyMusicVol !== undefined && rawBodyMusicVol !== null
      ? clampNumber(rawBodyMusicVol, -28, -6, profileMusicVolumeDb, 1)
      : profileMusicVolumeDb;
  const rawBodyAutoDuck = body.musicAutoDuck ?? body.music_auto_duck;
  const resolvedMusicAutoDuck =
    typeof rawBodyAutoDuck === 'boolean' ? rawBodyAutoDuck : profileMusicAutoDuck;

  let checkedOwnerCloudKey: boolean | null = null;
  const checkOwnerCloudKey = async (): Promise<boolean> => {
    if (checkedOwnerCloudKey === null) {
      checkedOwnerCloudKey = await ownerHasDecryptableGeminiCloudKey(auth);
    }
    return checkedOwnerCloudKey;
  };

  // Deduplicate Shot 01 / marked Sequence Master Spine takes so 1 unbroken clip is sent (never duplicated across covered shots).
  let masterTakeId: string | null = null;
  const masterCoveredShotIds = new Set<string>();
  const orderedShotsForMasterCheck = [...rawShots].sort((a, b) => {
    const numA = clampNumber(a.shotNumber ?? a.shot_number, 1, 999, 999, 0);
    const numB = clampNumber(b.shotNumber ?? b.shot_number, 1, 999, 999, 0);
    return numA - numB;
  });
  for (const candidateShot of orderedShotsForMasterCheck) {
    const takeIdRaw = trimText(candidateShot.takeId ?? candidateShot.take_id, 64);
    const takeRow = UUID_RE.test(takeIdRaw) ? (takeRowsById.get(takeIdRaw) ?? null) : null;
    if (
      takeRow &&
      takeRow.is_sequence_master_take &&
      takeRow.status !== 'failed' &&
      takeRow.status !== 'cancelled'
    ) {
      masterTakeId = takeRow.id;
      for (const coveredId of takeRow.covered_shot_ids) {
        if (coveredId !== takeRow.shot_card_id) {
          masterCoveredShotIds.add(coveredId);
        }
      }
      break;
    }
  }
  let masterEmitted = false;

  const resolvedShots: AssembleWorkerShotPayload[] = [];
  for (let idx = 0; idx < rawShots.length; idx += 1) {
    const shot = rawShots[idx];
    const takeIdRaw = trimText(shot.takeId ?? shot.take_id, 64);
    const takeRow = UUID_RE.test(takeIdRaw) ? (takeRowsById.get(takeIdRaw) ?? null) : null;
    const explicitShotIdForDedup = trimText(
      shot.shotCardId ?? shot.shot_card_id ?? shot.shotId,
      64
    );

    if (masterTakeId) {
      const isMasterEntry = takeRow?.id === masterTakeId;
      if (isMasterEntry && masterEmitted) {
        continue;
      }
      if (!isMasterEntry) {
        const coveredById =
          (explicitShotIdForDedup && masterCoveredShotIds.has(explicitShotIdForDedup)) ||
          Boolean(takeRow?.shot_card_id && masterCoveredShotIds.has(takeRow.shot_card_id));
        if (coveredById) {
          continue;
        }
      }
    }

    if (takeRow && (takeRow.status === 'failed' || takeRow.status === 'cancelled')) {
      continue;
    }

    const platformSlug = takeRow ? takeRow.platform_slug.toLowerCase() : '';
    const rowPreviewUrl = takeRow?.preview_video_url ?? '';
    const rowJobId = takeRow?.provider_job_id ?? '';
    const previewHasGeminiHost = rowPreviewUrl
      .toLowerCase()
      .includes('generativelanguage.googleapis.com');
    const hasNonGeminiDirectTakeUrl = Boolean(
      rowPreviewUrl && !previewHasGeminiHost && isValidDirectClipUrl(rowPreviewUrl)
    );

    const requiresGeminiProxy = Boolean(
      takeRow &&
        (platformSlug === 'veo' ||
          platformSlug === 'gemini_veo' ||
          previewHasGeminiHost ||
          (rowJobId.startsWith('v1_') && !hasNonGeminiDirectTakeUrl))
    );

    let clipUrl: string | null = null;

    if (
      isR2VaultConfigured() &&
      takeRow?.r2_object_key &&
      takeRow.storage_status === 'r2_synced' &&
      isValidOwnedTakeR2Key(takeRow.r2_object_key, auth.series.id)
    ) {
      clipUrl = signR2VaultGetUrl(
        takeRow.r2_object_key,
        R2_VAULT_ASSEMBLE_GET_TTL_SECONDS
      );
    } else if (requiresGeminiProxy && takeRow) {
      if (canBuildGeminiProxyTarget(takeRow)) {
        if (!publicBaseUrl) {
          return NextResponse.json(
            {
              error:
                'Protected Gemini takes require a public HTTPS production origin to assemble.',
            },
            { status: 422 }
          );
        }

        const hasCreds =
          takeRow.billing_mode === 'spark_credits'
            ? resolveManagedEngineKey('gemini_veo').configured
            : await checkOwnerCloudKey();

        if (!hasCreds) {
          return NextResponse.json(
            {
              error:
                'Enable Cloud Sync for your Gemini key in Bifrost (or render with Spark Credits) before cloud assembly.',
            },
            { status: 422 }
          );
        }

        const expiresAtSec = Math.floor(Date.now() / 1000) + CLIP_PROXY_TTL_SECONDS;
        const sig = signScopedClipProxyToken(
          { takeId: takeRow.id, jobId, expiresAtSec },
          workerConfig.workerSecret
        );
        clipUrl = `${publicBaseUrl}/api/forge/finish/clip-proxy?takeId=${encodeURIComponent(
          takeRow.id
        )}&jobId=${encodeURIComponent(jobId)}&exp=${expiresAtSec}&sig=${sig}`;
      } else if (hasNonGeminiDirectTakeUrl) {
        clipUrl = rowPreviewUrl;
      } else {
        continue;
      }
    } else {
      const candidateUrl = rowPreviewUrl || trimText(shot.clipUrl ?? shot.clip_url, 2048);
      if (
        !candidateUrl ||
        candidateUrl.toLowerCase().includes('generativelanguage.googleapis.com')
      ) {
        continue;
      }
      if (!isValidDirectClipUrl(candidateUrl)) {
        continue;
      }
      clipUrl = candidateUrl;
    }

    if (!clipUrl) continue;

    const rawTrimDuration = shot.trimDurationSec ?? shot.trim_duration_sec;
    const trimDurationSec =
      rawTrimDuration === null || rawTrimDuration === undefined || rawTrimDuration === ''
        ? null
        : clampNumber(rawTrimDuration, 0.5, 60, 5, 2);

    const shotLookupId =
      trimText(shot.shotCardId ?? shot.shot_card_id ?? shot.shotId, 64) ||
      takeRow?.shot_card_id ||
      '';
    const shotAudio = UUID_RE.test(shotLookupId)
      ? (shotAudioById.get(shotLookupId) ?? null)
      : null;
    const explicitDialogueUrl = trimText(
      shot.dialogueAudioUrl ?? shot.dialogue_audio_url,
      2048
    );
    const shouldIncludeDbAudio = Boolean(
      shotAudio &&
        shotAudio.dialogue_audio_mode !== 'native_video' &&
        shotAudio.override_dialogue_audio_url
    );
    const candidateDialogueUrl =
      explicitDialogueUrl ||
      (shouldIncludeDbAudio ? (shotAudio?.override_dialogue_audio_url ?? '') : '');
    const dialogueAudioUrl =
      candidateDialogueUrl && isValidPublicHttpsMediaUrl(candidateDialogueUrl)
        ? candidateDialogueUrl
        : null;
    const replaceClipAudioWithDialogue = dialogueAudioUrl
      ? typeof shot.replaceClipAudioWithDialogue === 'boolean'
        ? shot.replaceClipAudioWithDialogue
        : typeof shot.replace_clip_audio_with_dialogue === 'boolean'
          ? shot.replace_clip_audio_with_dialogue
          : shotAudio?.dialogue_audio_mode === 'tts_replace_audio'
      : false;

    if (masterTakeId && takeRow?.id === masterTakeId) {
      masterEmitted = true;
    }

    resolvedShots.push({
      shotNumber: clampNumber(shot.shotNumber ?? shot.shot_number, 1, 24, idx + 1, 0),
      clipUrl,
      trimStartSec: clampNumber(shot.trimStartSec ?? shot.trim_start_sec, 0, 60, 0, 2),
      trimDurationSec,
      audioOffsetSec: clampNumber(shot.audioOffsetSec ?? shot.audio_offset_sec, -3.0, 3.0, 0, 2),
      muteClipAudio: Boolean(shot.muteClipAudio ?? shot.mute_clip_audio),
      ...(dialogueAudioUrl
        ? {
            dialogueAudioUrl,
            replaceClipAudioWithDialogue,
          }
        : {}),
    });
  }

  if (resolvedShots.length < 1) {
    return NextResponse.json(
      {
        error:
          'At least one shot with a playable direct HTTPS MP4 clip or a Cloud Synced Gemini take is required for cloud assembly.',
      },
      { status: 422 }
    );
  }

  const creditsRequired = calculateEpisodeAssembleSparkCost(
    resolution,
    resolvedShots.length
  );
  const totalDurationSec = resolvedShots.reduce(
    (sum, shot) => sum + (shot.trimDurationSec ?? 5),
    0
  );

  const reserve = await reserveSparkCreditsRpc({
    userId: auth.user.id,
    seriesId: auth.series.id,
    shotCardId: null,
    idempotencyKey: `ffmpeg_assemble:${jobId}`,
    engineSlug: 'ffmpeg_assemble',
    modelVariant: 'cloud_run_ffmpeg_v1',
    resolution,
    durationSeconds: Math.min(30, Math.max(1, Math.round(totalDurationSec))),
    credits: creditsRequired,
    wholesaleUsd: Number((creditsRequired * 0.004).toFixed(4)),
    maxConcurrent: 3,
    ttlMinutes: 25,
  });

  if (!reserve.ok) {
    if (reserve.schemaMissing) {
      return NextResponse.json(
        { error: 'Spark Credits ledger setup is pending before cloud assembly.' },
        { status: 503 }
      );
    }
    if (reserve.errorCode === 'insufficient_credits') {
      return NextResponse.json(
        {
          error: 'Insufficient Spark Credits for cloud episode assembly.',
          requiredCredits: creditsRequired,
          availableCredits: reserve.availableCredits,
        },
        { status: 402 }
      );
    }
    return NextResponse.json(
      { error: 'Unable to reserve Spark Credits for assembly right now.' },
      { status: 409 }
    );
  }

  const assembleRequestBody: AssembleWorkerEpisodePayload = {
    jobId,
    seriesId: auth.series.id,
    episodeNumber,
    aspectRatio,
    resolution,
    lutPreset,
    grainEnabled,
    roomTonePreset,
    musicTrackUrl: resolvedMusicTrackUrl,
    musicVolumeDb: resolvedMusicVolumeDb,
    musicAutoDuck: resolvedMusicAutoDuck,
    silenceWindows: resolvedSilenceWindows,
    impactFlashes: resolvedImpactFlashes,
    spotFoleyCues: resolvedSpotFoleyCues,
    audioPolicy: resolvedAudioPolicy,
    staticPaperTexture: resolvedStaticPaperTexture,
    callbackUrl: publicBaseUrl ? `${publicBaseUrl}/api/webhooks/ffmpeg-worker` : null,
    shots: resolvedShots,
  };

  const rawJsonBody = JSON.stringify(assembleRequestBody);
  const { timestamp, signature } = signFfmpegWorkerPayload(
    rawJsonBody,
    workerConfig.workerSecret
  );

  let workerRes: Response;
  try {
    workerRes = await fetch(`${workerConfig.workerUrl}/v1/assemble`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-FF-Timestamp': timestamp,
        'X-FF-Signature': signature,
      },
      body: rawJsonBody,
      signal: AbortSignal.timeout(12_000),
      redirect: 'error',
    });
  } catch (err) {
    console.warn(
      '[api/forge/finish/assemble] worker dispatch failed:',
      redactSecrets(err instanceof Error ? err.message : 'network error', [
        workerConfig.workerSecret,
      ])
    );
    await releaseSparkHoldRpc(reserve.holdId, 'ffmpeg_dispatch_failed');
    return NextResponse.json(
      {
        error:
          'Cloud assembly worker could not start this render. Your Spark Credits were automatically refunded.',
        refunded: true,
      },
      { status: 502 }
    );
  }

  if (!workerRes.ok) {
    const errText = await workerRes.text().catch((readErr: unknown) => {
      console.warn('[api/forge/finish/assemble] unable to read worker error body:', readErr);
      return '';
    });
    console.warn(
      '[api/forge/finish/assemble] worker rejected dispatch:',
      workerRes.status,
      redactSecrets(errText, [workerConfig.workerSecret]).slice(0, 240)
    );
    await releaseSparkHoldRpc(reserve.holdId, 'ffmpeg_dispatch_failed');
    return NextResponse.json(
      {
        error:
          'Cloud assembly worker could not start this render. Your Spark Credits were automatically refunded.',
        refunded: true,
      },
      { status: 502 }
    );
  }

  await workerRes.arrayBuffer().catch((drainErr: unknown) => {
    console.warn('[api/forge/finish/assemble] unable to drain worker response:', drainErr);
    return new ArrayBuffer(0);
  });

  let schema0014Applied = true;
  let fallbackToken: string | null = null;
  const admin = createAdminClient();

  if (!admin) {
    schema0014Applied = false;
  } else {
    const { error: insertErr } = await admin.from('forge_episode_renders').insert({
      job_id: jobId,
      user_id: auth.user.id,
      series_id: auth.series.id,
      episode_number: episodeNumber,
      aspect_ratio: aspectRatio,
      resolution,
      lut_preset: lutPreset,
      room_tone_preset: roomTonePreset,
      shot_count: resolvedShots.length,
      spark_hold_id: reserve.holdId,
      spark_credits_charged: creditsRequired,
      status: 'queued',
      stage: 'queued',
      progress_pct: 5,
    });

    if (insertErr) {
      if (isMissingSchemaError(insertErr)) {
        schema0014Applied = false;
      } else {
        console.warn(
          '[api/forge/finish/assemble] render row insert warning:',
          insertErr.message
        );
        schema0014Applied = false;
      }
    }
  }

  if (!schema0014Applied) {
    fallbackToken = signFallbackRenderHoldToken(
      {
        jobId,
        userId: auth.user.id,
        holdId: reserve.holdId,
        creditsHeld: creditsRequired,
        expiresAtSec: Math.floor(Date.now() / 1000) + FALLBACK_TOKEN_TTL_SECONDS,
      },
      workerConfig.workerSecret
    );
  }

  return NextResponse.json(
    {
      ok: true,
      jobId,
      status: 'queued',
      stage: 'queued',
      progressPct: 5,
      creditsHeld: creditsRequired,
      availableCredits: reserve.availableCredits,
      heldCredits: reserve.heldCredits,
      schema0014Applied,
      fallbackToken,
    },
    { status: 202 }
  );
}
