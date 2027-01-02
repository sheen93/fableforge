import { randomBytes } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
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
  isValidPosterDataUrl,
  normalizeGeminiByokProviderAlias,
  parseGeminiOmniInteractionResponse,
  validateGeminiMediaDownloadUri,
  validateGeminiMediaProxyTarget,
} from '@/lib/forge/gemini-omni-protocol';
import {
  normalizeTargetModelToPlatformSlug,
  ODIN_PLATFORM_SPECS,
} from '@/lib/forge/odin-platform-registry';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  filterUuidArray,
  FORGE_PRIVATE_NO_STORE_HEADERS,
  isRecord,
  optionalText,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
  VALID_BEAT_ROLES,
  verifyEpisodePlanBelongsToSeries,
} from '@/lib/forge/ownership';
import {
  isAllowedR2VideoContentType,
  R2_VAULT_DEFAULT_PUT_TTL_SECONDS,
  R2_VAULT_MAX_VIDEO_BYTES,
  type R2VaultSeriesSnapshot,
  type R2VaultTakeHydrationEntry,
} from '@/lib/forge/r2-vault-contract';
import {
  archiveTakeBinaryToR2Vault,
  hasValidVideoContainerMagicBytes,
  hydrateTakesWithR2PlaybackUrls,
  normalizeTakeR2Fields,
  pruneSupersededShotTakes,
  purgeR2KeysAndDrainOutbox,
} from '@/lib/forge/r2-vault-service';
import {
  buildCanonicalTakeR2Key,
  buildScopedVaultAssetR2Key,
  deleteR2VaultObjects,
  headR2VaultObject,
  isR2VaultConfigured,
  isValidOwnedTakeR2Key,
  isValidOwnedVaultAssetR2Key,
  signR2VaultGetUrl,
  signR2VaultPutUrl,
} from '@/lib/forge/r2-vault-sigv4';
import {
  R2_VAULT_MAX_CODE_CANVAS_BYTES,
  R2_VAULT_MAX_DRIVING_VIDEO_BYTES,
  R2_VAULT_MAX_MASK_BYTES,
  R2_VAULT_MAX_TTS_STEM_BYTES,
} from '@/lib/forge/nidavellir-contract';
import { resolveManagedEngineKey } from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';
import type { VideoProvider } from '@/lib/types/database.types';
import type { ForgeBeatRole } from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeShotTake,
  OdinExecutionMode,
  OdinPlatformSlug,
  OdinTakeEditMode,
  OdinTakeStatus,
  SequenceBeatTimecode,
} from '@/lib/types/phase6-odin-bridge.types';
import type { ShotTakeBillingMode } from '@/lib/types/spark-credits.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DOWNLOAD_TIMEOUT_MS = 45_000;
const PREFIX_FETCH_TIMEOUT_MS = 10_000;
const PREFIX_PROBE_BYTES = 16;
const MAX_EPISODE_SYNC_BATCH = 12;
const EPISODE_SYNC_CONCURRENCY = 2;
const R2_VAULT_POST_RATE_LIMIT_MAX = 30;
const R2_VAULT_POST_RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const R2_VAULT_RATE_MAP_MAX_KEYS = 500;
const r2VaultPostRateMap = new Map<string, number[]>();
const HTML_WATCH_HOSTS = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'vimeo.com',
  'dailymotion.com',
] as const;
const VALID_VIDEO_PROVIDERS = new Set<VideoProvider>([
  'youtube',
  'vimeo',
  'bunny_stream',
]);
const VALID_EXECUTION_MODES = new Set<OdinExecutionMode>([
  'launchpad',
  'byok_api',
  'manual_embed',
]);
const VALID_TAKE_EDIT_MODES = new Set<OdinTakeEditMode>([
  'fresh_generate',
  'surgical_edit',
  'extend',
]);

function checkR2VaultPostRateLimit(userId: string): {
  allowed: boolean;
  retryAfterSec: number;
} {
  const now = Date.now();
  const cutoff = now - R2_VAULT_POST_RATE_LIMIT_WINDOW_MS;
  const existing = r2VaultPostRateMap.get(userId) ?? [];
  const active = existing.filter((ts) => ts > cutoff);

  if (active.length >= R2_VAULT_POST_RATE_LIMIT_MAX) {
    const oldest = active[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + R2_VAULT_POST_RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    r2VaultPostRateMap.delete(userId);
    r2VaultPostRateMap.set(userId, active);
    return { allowed: false, retryAfterSec };
  }

  if (!r2VaultPostRateMap.has(userId) && r2VaultPostRateMap.size >= R2_VAULT_RATE_MAP_MAX_KEYS) {
    for (const [key, timestamps] of r2VaultPostRateMap.entries()) {
      const stillActive = timestamps.filter((ts) => ts > cutoff);
      if (stillActive.length === 0) {
        r2VaultPostRateMap.delete(key);
      } else {
        r2VaultPostRateMap.set(key, stillActive);
      }
    }
    if (r2VaultPostRateMap.size >= R2_VAULT_RATE_MAP_MAX_KEYS) {
      const oldestKey = r2VaultPostRateMap.keys().next().value;
      if (oldestKey !== undefined) {
        r2VaultPostRateMap.delete(oldestKey);
      }
    }
  }

  active.push(now);
  r2VaultPostRateMap.delete(userId);
  r2VaultPostRateMap.set(userId, active);
  return { allowed: true, retryAfterSec: 0 };
}

function normalizeTakeEditMode(raw: unknown): OdinTakeEditMode {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return VALID_TAKE_EDIT_MODES.has(clean as OdinTakeEditMode)
    ? (clean as OdinTakeEditMode)
    : 'fresh_generate';
}

function sanitizeBeatTimecodes(raw: unknown): SequenceBeatTimecode[] {
  if (!Array.isArray(raw)) return [];
  const out: SequenceBeatTimecode[] = [];
  for (let i = 0; i < raw.length && out.length < 64; i += 1) {
    const entry = raw[i];
    if (!isRecord(entry)) continue;
    const shotId = trimText(entry.shotId ?? entry.shot_id, 64);
    if (!shotId) continue;
    const roleRaw = trimText(entry.beatRole ?? entry.beat_role, 40);
    const beatRole: ForgeBeatRole = VALID_BEAT_ROLES.has(roleRaw as ForgeBeatRole)
      ? (roleRaw as ForgeBeatRole)
      : 'standard';
    const startSec = clampNumber(entry.startSec ?? entry.start_sec, 0, 300, 0, 2);
    const endSec = clampNumber(entry.endSec ?? entry.end_sec, startSec, 300, startSec + 1, 2);
    const durationSec = clampNumber(
      entry.durationSec ?? entry.duration_sec,
      0.25,
      60,
      Math.max(0.25, Number((endSec - startSec).toFixed(2))),
      2
    );
    const characterCode = optionalText(entry.characterCode ?? entry.character_code, 16);
    out.push({
      shotId,
      shotNumber: clampNumber(entry.shotNumber ?? entry.shot_number, 1, 9999, i + 1, 0),
      startSec,
      endSec,
      durationSec,
      beatRole,
      ...(characterCode ? { characterCode } : {}),
    });
  }
  return out;
}

function isExternalEmbedTake(take: ForgeShotTake): boolean {
  return Boolean(take.embed_provider && take.embed_external_id);
}

async function fetchR2ObjectPrefixBytes(
  objectKey: string,
  maxBytes = PREFIX_PROBE_BYTES
): Promise<
  { ok: true; bytes: Uint8Array } | { ok: false; status: number; error: string }
> {
  const signedGetUrl = signR2VaultGetUrl(objectKey, 60);
  let response: Response;
  try {
    response = await fetch(signedGetUrl, {
      method: 'GET',
      headers: { Range: `bytes=0-${Math.max(0, maxBytes - 1)}` },
      redirect: 'error',
      signal: AbortSignal.timeout(PREFIX_FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error:
        err instanceof Error
          ? err.message
          : 'Unable to fetch video container header from R2 Shot Vault.',
    };
  }

  if (response.status === 404) {
    return {
      ok: false,
      status: 404,
      error: 'Uploaded video object was not found in R2 Shot Vault.',
    };
  }
  if (!response.ok) {
    return {
      ok: false,
      status: 502,
      error: `R2 header probe failed with HTTP ${response.status}.`,
    };
  }
  if (!response.body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = response.body.getReader();
  const collected: number[] = [];
  let streamDone = false;
  try {
    while (collected.length < maxBytes) {
      const { done, value } = await reader.read();
      if (done) {
        streamDone = true;
        break;
      }
      if (value && value.byteLength > 0) {
        const remaining = maxBytes - collected.length;
        const sliceLen = Math.min(remaining, value.byteLength);
        for (let i = 0; i < sliceLen; i += 1) {
          collected.push(value[i]);
        }
      }
    }
    if (!streamDone) {
      await reader.cancel();
    }
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error:
        err instanceof Error
          ? err.message
          : 'Failed reading uploaded video container header.',
    };
  }

  return { ok: true, bytes: new Uint8Array(collected) };
}

async function deleteInvalidUploadedR2Object(params: {
  objectKey: string;
  seriesId: string;
  ownerUserId: string;
}): Promise<void> {
  const purgeRes = await purgeR2KeysAndDrainOutbox({
    supabaseAdmin: tryCreateAdminClient(),
    explicitKeys: [params.objectKey],
    seriesId: params.seriesId,
    ownerUserId: params.ownerUserId,
  });
  if (!purgeRes.ok) {
    console.warn(
      '[api/forge/r2-vault] invalid R2 object cleanup deferred to outbox:',
      params.objectKey
    );
  }
}

function jsonPrivate(payload: unknown, status = 200): NextResponse {
  return NextResponse.json(payload, {
    status,
    headers: FORGE_PRIVATE_NO_STORE_HEADERS,
  });
}

function tryCreateAdminClient(): SupabaseClient | null {
  try {
    return createAdminClient();
  } catch (err) {
    console.warn('[api/forge/r2-vault] admin client unavailable:', err);
    return null;
  }
}

function isOdinPlatformSlug(val: unknown): val is OdinPlatformSlug {
  return (
    typeof val === 'string' &&
    Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, val)
  );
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

  const executionRaw = trimText(raw.execution_mode, 32) as OdinExecutionMode;
  const executionMode: OdinExecutionMode = VALID_EXECUTION_MODES.has(executionRaw)
    ? executionRaw
    : 'launchpad';

  const statusRaw = trimText(raw.status, 32) as OdinTakeStatus;
  const status: OdinTakeStatus =
    statusRaw === 'awaiting_external' ||
    statusRaw === 'queued' ||
    statusRaw === 'rendering' ||
    statusRaw === 'succeeded' ||
    statusRaw === 'failed'
      ? statusRaw
      : 'queued';

  const embedProviderRaw = trimText(raw.embed_provider, 32) as VideoProvider;
  const embedProvider: VideoProvider | null = VALID_VIDEO_PROVIDERS.has(embedProviderRaw)
    ? embedProviderRaw
    : null;

  const billingModeRaw = trimText(raw.billing_mode, 32);
  const billingMode: ShotTakeBillingMode =
    billingModeRaw === 'spark_credits' ||
    billingModeRaw === 'launchpad' ||
    billingModeRaw === 'local_gpu'
      ? billingModeRaw
      : 'byok';
  const cleanDialect = sanitizeDialectPayload(raw.dialect_payload);
  const parentTakeIdRaw =
    optionalText(raw.parent_take_id, 64) ?? optionalText(cleanDialect._parentTakeId, 64);
  const parentTakeId =
    parentTakeIdRaw && UUID_RE.test(parentTakeIdRaw) ? parentTakeIdRaw : null;
  const editMode = normalizeTakeEditMode(raw.edit_mode ?? cleanDialect._editMode);
  const editInstruction =
    optionalText(raw.edit_instruction, 1500) ??
    optionalText(cleanDialect._editInstruction, 1500);

  const now = new Date().toISOString();
  return {
    id,
    shot_card_id: optionalText(raw.shot_card_id, 64),
    series_id: seriesId,
    episode_plan_id: optionalText(raw.episode_plan_id, 64),
    take_number: clampNumber(raw.take_number, 1, 50, 1),
    platform_slug: platformSlug,
    execution_mode: executionMode,
    compiled_prompt: trimText(raw.compiled_prompt, 8000),
    dialect_payload: cleanDialect,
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
    embed_provider: embedProvider,
    embed_external_id: optionalText(raw.embed_external_id, 200),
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
    billing_mode: billingMode,
    spark_credits_charged:
      raw.spark_credits_charged !== null && raw.spark_credits_charged !== undefined
        ? clampNumber(raw.spark_credits_charged, 0, 1_000_000, 0)
        : 0,
    spark_hold_id: optionalText(raw.spark_hold_id, 64),
    upstream_draft_id: optionalText(raw.upstream_draft_id, 120),
    compiler_signature: optionalText(raw.compiler_signature, 64),
    parent_take_id: parentTakeId,
    edit_mode: editMode,
    edit_instruction: editInstruction,
    is_sequence_master_take: Boolean(raw.is_sequence_master_take ?? raw.isSequenceMasterTake),
    covered_shot_ids: filterUuidArray(raw.covered_shot_ids ?? raw.coveredShotIds),
    beat_timecodes_json: sanitizeBeatTimecodes(
      raw.beat_timecodes_json ?? raw.beatTimecodesJson ?? raw.beatTimecodes
    ),
    ...normalizeTakeR2Fields(raw),
    created_at: trimText(raw.created_at, 64) || now,
    updated_at: trimText(raw.updated_at, 64) || now,
  };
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

function isSafePublicDownloadUrl(rawUrl: string): boolean {
  if (!isSafeExternalHttpUrl(rawUrl)) return false;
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
    if (parsed.hostname.toLowerCase() === 'generativelanguage.googleapis.com') return false;
    return true;
  } catch (err) {
    console.warn('[api/forge/r2-vault] rejected invalid download URL:', err);
    return false;
  }
}

async function readResponseBytesWithCap(
  response: Response,
  maxBytes: number
): Promise<{ ok: true; bytes: Buffer } | { ok: false; status: number; error: string }> {
  const rawLength = response.headers.get('content-length')?.trim() ?? '';
  if (rawLength && /^\d+$/.test(rawLength)) {
    const declaredLength = Number(rawLength);
    if (declaredLength > maxBytes) {
      return {
        ok: false,
        status: 413,
        error: 'Video file exceeds the 150 MB R2 Shot Vault limit.',
      };
    }
  }

  if (!response.body) {
    return {
      ok: false,
      status: 502,
      error: 'Upstream video response body was empty.',
    };
  }

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength > 0) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          return {
            ok: false,
            status: 413,
            error: 'Video file exceeds the 150 MB R2 Shot Vault limit.',
          };
        }
        chunks.push(Buffer.from(value));
      }
    }
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Failed reading upstream video stream.',
    };
  }

  if (totalBytes < 1) {
    return {
      ok: false,
      status: 502,
      error: 'Upstream video payload was empty.',
    };
  }

  return { ok: true, bytes: Buffer.concat(chunks, totalBytes) };
}

function normalizeDownloadedContentType(rawHeader: string | null): string {
  const clean = rawHeader?.split(';')[0]?.trim().toLowerCase() ?? '';
  return isAllowedR2VideoContentType(clean) ? clean : 'video/mp4';
}

async function resolveByokGeminiKey(params: {
  request: NextRequest;
  supabase: SupabaseClient;
  userId: string;
}): Promise<string | null> {
  const headerKey = params.request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const rawHeaderProvider = params.request.headers.get('x-ff-byok-provider')?.trim() ?? '';
  const headerProvider = rawHeaderProvider
    ? normalizeGeminiByokProviderAlias(rawHeaderProvider)
    : '';
  if (headerKey && (!headerProvider || headerProvider === 'gemini_veo')) {
    return headerKey;
  }

  if (isCloudEncryptionConfigured()) {
    const { data, error } = await params.supabase
      .from('maker_provider_connections')
      .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
      .eq('user_id', params.userId)
      .in('provider', [...getProviderLookupAliases('gemini_veo')])
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(1);

    const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
    if (error) {
      if (!isMissingSchemaError(error)) {
        console.warn('[api/forge/r2-vault] cloud key lookup warning:', error.message);
      }
    } else if (isRecord(row) && typeof row.encrypted_key_ciphertext === 'string') {
      try {
        return decryptByokKey(row.encrypted_key_ciphertext);
      } catch (err) {
        console.warn(
          '[api/forge/r2-vault] unable to decrypt stored BYOK key:',
          redactSecrets(err instanceof Error ? err.message : 'decrypt error')
        );
      }
    }
  }

  return null;
}

type DownloadTakeResult =
  | { ok: true; mp4Bytes: Buffer; contentType: string }
  | { ok: false; status: number; error: string };

function shouldUseGeminiDownloadPath(take: ForgeShotTake): boolean {
  const slug = take.platform_slug.toLowerCase();
  const preview = (take.preview_video_url ?? '').trim();
  const statusUrl = (take.provider_status_url ?? '').trim();
  const jobId = (take.provider_job_id ?? '').trim();
  const previewIsGemini = preview.toLowerCase().includes('generativelanguage.googleapis.com');
  const statusIsGemini = statusUrl.toLowerCase().includes('generativelanguage.googleapis.com');
  const hasDirectNonGemini =
    Boolean(preview) && !previewIsGemini && isSafePublicDownloadUrl(preview);

  if (previewIsGemini || statusIsGemini || jobId.startsWith('v1_')) {
    return true;
  }
  return (slug === 'veo' || slug === 'gemini_veo') && !hasDirectNonGemini;
}

async function downloadGeminiTakeMp4Bytes(params: {
  take: ForgeShotTake;
  request: NextRequest;
  supabase: SupabaseClient;
  userId: string;
}): Promise<DownloadTakeResult> {
  const { take } = params;
  let apiKey = '';

  const isSparkTake =
    take.billing_mode === 'spark_credits' ||
    take.dialect_payload?.billingMode === 'spark_credits';

  if (isSparkTake) {
    const managed = resolveManagedEngineKey('gemini_veo');
    if (!managed.configured || !managed.apiKey) {
      return {
        ok: false,
        status: 503,
        error: 'Managed video archiving is temporarily unavailable for Spark Credits takes.',
      };
    }
    apiKey = managed.apiKey;
  } else {
    const resolvedByok = await resolveByokGeminiKey({
      request: params.request,
      supabase: params.supabase,
      userId: params.userId,
    });
    if (!resolvedByok || !isValidGeminiApiKeyFormat(resolvedByok)) {
      return {
        ok: false,
        status: 400,
        error:
          'A valid Gemini API key ("AQ." or "AIza") is required to archive this BYOK take.',
      };
    }
    apiKey = resolvedByok;
  }

  const previewUri = take.preview_video_url ?? '';
  const statusUri = take.provider_status_url ?? '';
  const geminiUri = previewUri.toLowerCase().includes('generativelanguage.googleapis.com')
    ? previewUri
    : statusUri.toLowerCase().includes('generativelanguage.googleapis.com')
      ? statusUri
      : '';
  const interactionId =
    take.provider_job_id ||
    take.dialect_payload?.interactionId ||
    '';

  let target: { kind: 'file' | 'interaction'; url: string };
  try {
    target = validateGeminiMediaProxyTarget({
      mediaUri: geminiUri,
      interactionId,
    });
  } catch (err) {
    return {
      ok: false,
      status: 400,
      error: redactSecrets(
        err instanceof Error ? err.message : 'Invalid Gemini media target.',
        [apiKey]
      ),
    };
  }

  const downloadFromFileUri = async (fileUrl: string): Promise<DownloadTakeResult> => {
    let fileRes: Response;
    try {
      fileRes = await fetch(fileUrl, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
        headers: {
          'x-goog-api-key': apiKey,
        },
      });
    } catch (err) {
      return {
        ok: false,
        status: 502,
        error: redactSecrets(
          err instanceof Error ? err.message : 'Failed downloading Gemini video.',
          [apiKey]
        ),
      };
    }

    if (!fileRes.ok) {
      const safeStatus =
        fileRes.status === 401 || fileRes.status === 403 || fileRes.status === 404 || fileRes.status === 410
          ? fileRes.status
          : 502;
      return {
        ok: false,
        status: safeStatus,
        error: `Gemini media download failed with HTTP ${fileRes.status}.`,
      };
    }

    const bytesRes = await readResponseBytesWithCap(fileRes, R2_VAULT_MAX_VIDEO_BYTES);
    if (!bytesRes.ok) {
      return bytesRes;
    }

    return {
      ok: true,
      mp4Bytes: bytesRes.bytes,
      contentType: normalizeDownloadedContentType(fileRes.headers.get('content-type')),
    };
  };

  if (target.kind === 'file') {
    return downloadFromFileUri(target.url);
  }

  let interactionRes: Response;
  try {
    interactionRes = await fetch(target.url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
      headers: {
        'x-goog-api-key': apiKey,
      },
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: redactSecrets(
        err instanceof Error ? err.message : 'Failed fetching Gemini interaction.',
        [apiKey]
      ),
    };
  }

  if (!interactionRes.ok) {
    const safeStatus =
      interactionRes.status === 401 ||
      interactionRes.status === 403 ||
      interactionRes.status === 404 ||
      interactionRes.status === 410
        ? interactionRes.status
        : 502;
    return {
      ok: false,
      status: safeStatus,
      error: `Gemini interaction fetch failed with HTTP ${interactionRes.status}.`,
    };
  }

  let interactionJson: unknown;
  try {
    interactionJson = (await interactionRes.json()) as unknown;
  } catch (err) {
    console.warn(
      '[api/forge/r2-vault] invalid Gemini interaction JSON:',
      redactSecrets(err instanceof Error ? err.message : 'invalid JSON', [apiKey])
    );
    return {
      ok: false,
      status: 502,
      error: 'Gemini returned unreadable interaction metadata.',
    };
  }

  const parsed = parseGeminiOmniInteractionResponse(interactionJson);
  if (parsed.status === 'running') {
    return {
      ok: false,
      status: 409,
      error: 'Gemini render is still in progress.',
    };
  }
  if (parsed.status === 'failed') {
    return {
      ok: false,
      status: 422,
      error: redactSecrets(
        parsed.errorMessage ?? 'Gemini render failed upstream.',
        [apiKey]
      ).slice(0, 320),
    };
  }

  if (parsed.mediaUri) {
    let validatedFileUri: string;
    try {
      validatedFileUri = validateGeminiMediaDownloadUri(parsed.mediaUri);
    } catch (err) {
      console.warn('[api/forge/r2-vault] rejected nested Gemini file URI:', err);
      return {
        ok: false,
        status: 502,
        error: 'Gemini returned a media URI outside the allowlist.',
      };
    }
    return downloadFromFileUri(validatedFileUri);
  }

  if (parsed.inlineVideoBase64) {
    const withoutPrefix = parsed.inlineVideoBase64.includes(',')
      ? parsed.inlineVideoBase64.slice(parsed.inlineVideoBase64.indexOf(',') + 1)
      : parsed.inlineVideoBase64;
    const videoBuffer = Buffer.from(withoutPrefix.replace(/\s+/g, ''), 'base64');
    if (videoBuffer.byteLength < 1 || videoBuffer.byteLength > R2_VAULT_MAX_VIDEO_BYTES) {
      return {
        ok: false,
        status: videoBuffer.byteLength > R2_VAULT_MAX_VIDEO_BYTES ? 413 : 502,
        error: 'Gemini inline video payload size is invalid.',
      };
    }
    return {
      ok: true,
      mp4Bytes: videoBuffer,
      contentType: normalizeDownloadedContentType(parsed.inlineVideoMimeType),
    };
  }

  return {
    ok: false,
    status: 502,
    error: 'Gemini interaction completed without downloadable video bytes.',
  };
}

async function downloadTakeMp4Bytes(params: {
  take: ForgeShotTake;
  request: NextRequest;
  supabase: SupabaseClient;
  userId: string;
}): Promise<DownloadTakeResult> {
  if (shouldUseGeminiDownloadPath(params.take)) {
    return downloadGeminiTakeMp4Bytes(params);
  }

  const directUrl = params.take.preview_video_url?.trim() ?? '';
  if (!directUrl || !isSafePublicDownloadUrl(directUrl)) {
    return {
      ok: false,
      status: 422,
      error: 'Take has no downloadable HTTPS video source URL.',
    };
  }

  let response: Response;
  try {
    response = await fetch(directUrl, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS),
    });
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Unable to download source video.',
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      status: 502,
      error: `Source video download failed with HTTP ${response.status}.`,
    };
  }

  const bytesRes = await readResponseBytesWithCap(response, R2_VAULT_MAX_VIDEO_BYTES);
  if (!bytesRes.ok) {
    return bytesRes;
  }

  return {
    ok: true,
    mp4Bytes: bytesRes.bytes,
    contentType: normalizeDownloadedContentType(response.headers.get('content-type')),
  };
}

async function probeSchema0022Applied(db: SupabaseClient): Promise<boolean> {
  const { error } = await db
    .from('forge_shot_takes')
    .select('r2_object_key, storage_status, is_pinned')
    .limit(1);
  if (error) {
    if (isMissingColumnError(error) || isMissingSchemaError(error)) {
      return false;
    }
    console.warn('[api/forge/r2-vault] schema 0022 probe warning:', error.message);
    return false;
  }
  return true;
}

async function syncSingleTakeToR2(params: {
  db: SupabaseClient;
  supabase: SupabaseClient;
  userId: string;
  seriesId: string;
  take: ForgeShotTake;
  overrideShotId?: string | null;
  request: NextRequest;
}): Promise<
  | {
      ok: true;
      alreadyVaulted: boolean;
      take: ForgeShotTake;
      r2PlaybackUrl: string | null;
      r2SizeBytes: number | null;
    }
  | {
      ok: false;
      status: number;
      schema0022Missing?: boolean;
      error: string;
    }
> {
  const { take, seriesId } = params;

  if (
    take.storage_status === 'r2_synced' &&
    take.r2_object_key &&
    isValidOwnedTakeR2Key(take.r2_object_key, seriesId)
  ) {
    const hydrated = hydrateTakesWithR2PlaybackUrls([take], {
      includeDownloadUrl: true,
    })[0];
    return {
      ok: true,
      alreadyVaulted: true,
      take: hydrated ?? take,
      r2PlaybackUrl: hydrated?.r2PlaybackUrl ?? null,
      r2SizeBytes: take.r2_size_bytes ?? null,
    };
  }

  if (isExternalEmbedTake(take)) {
    return {
      ok: false,
      status: 422,
      error: 'External embed takes cannot be archived into the R2 Shot Vault.',
    };
  }

  if (!isR2VaultConfigured()) {
    return {
      ok: false,
      status: 503,
      error: 'R2 Shot Vault is not configured.',
    };
  }

  const candidateShotId =
    params.overrideShotId && UUID_RE.test(params.overrideShotId)
      ? params.overrideShotId
      : take.shot_card_id && UUID_RE.test(take.shot_card_id)
        ? take.shot_card_id
        : '';

  if (!candidateShotId) {
    return {
      ok: false,
      status: 400,
      error: 'A valid shotId UUID is required to archive this take.',
    };
  }

  if (params.overrideShotId && params.overrideShotId !== take.shot_card_id) {
    const { data: shotRow, error: shotErr } = await params.db
      .from('forge_shot_cards')
      .select('id')
      .eq('id', candidateShotId)
      .eq('series_id', seriesId)
      .maybeSingle();

    if (shotErr) {
      return {
        ok: false,
        status: isMissingSchemaError(shotErr) ? 409 : 400,
        error: getReadableSupabaseError(shotErr, 'Unable to verify shot card ownership.'),
      };
    }
    if (!shotRow) {
      return {
        ok: false,
        status: 404,
        error: 'Shot card not found in this series.',
      };
    }
  }

  const downloadRes = await downloadTakeMp4Bytes({
    take,
    request: params.request,
    supabase: params.supabase,
    userId: params.userId,
  });
  if (!downloadRes.ok) {
    return {
      ok: false,
      status: downloadRes.status,
      error: downloadRes.error,
    };
  }

  const archiveRes = await archiveTakeBinaryToR2Vault({
    db: params.db,
    supabaseAdmin: tryCreateAdminClient(),
    userId: params.userId,
    seriesId,
    shotId: candidateShotId,
    takeId: take.id,
    mp4Bytes: downloadRes.mp4Bytes,
    contentType: downloadRes.contentType,
    autoPruneOtherTakes: false,
  });

  if (!archiveRes.ok) {
    if (archiveRes.schema0022Missing) {
      return {
        ok: false,
        status: 409,
        schema0022Missing: true,
        error: 'Migration 0022 is required before archiving takes into the R2 Shot Vault.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: archiveRes.error ?? 'Unable to archive video into the R2 Shot Vault.',
    };
  }

  const updatedTake: ForgeShotTake = {
    ...take,
    r2_object_key: archiveRes.r2ObjectKey,
    r2_size_bytes: archiveRes.r2SizeBytes,
    r2_sha256: archiveRes.r2Sha256,
    r2_synced_at: archiveRes.r2SyncedAt,
    storage_status: 'r2_synced',
    updated_at: archiveRes.r2SyncedAt ?? take.updated_at,
  };
  const hydrated = hydrateTakesWithR2PlaybackUrls([updatedTake], {
    includeDownloadUrl: true,
  })[0];

  return {
    ok: true,
    alreadyVaulted: false,
    take: hydrated ?? updatedTake,
    r2PlaybackUrl: hydrated?.r2PlaybackUrl ?? archiveRes.r2PlaybackUrl,
    r2SizeBytes: archiveRes.r2SizeBytes,
  };
}

export async function GET(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const { searchParams } = request.nextUrl;
  const seriesId = extractSeriesId({}, searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  try {
    await purgeR2KeysAndDrainOutbox({
      supabaseAdmin: tryCreateAdminClient(),
      db: auth.db,
      seriesId,
      ownerUserId: auth.user.id,
    });
  } catch (err) {
    console.warn('[api/forge/r2-vault] best-effort outbox drain warning:', err);
  }

  const rawEpisodePlanId = (
    searchParams.get('episodePlanId') ??
    searchParams.get('episode_plan_id') ??
    ''
  ).trim();
  const validEpisodePlanId = UUID_RE.test(rawEpisodePlanId) ? rawEpisodePlanId : '';

  let query = auth.db
    .from('forge_shot_takes')
    .select('*')
    .eq('series_id', seriesId)
    .order('created_at', { ascending: false });

  if (validEpisodePlanId) {
    query = query.eq('episode_plan_id', validEpisodePlanId);
  }

  const { data: rawRows, error: queryErr } = await query;
  const r2VaultConfigured = isR2VaultConfigured();

  if (queryErr) {
    if (isMissingColumnError(queryErr) || isMissingSchemaError(queryErr)) {
      const emptySnapshot: R2VaultSeriesSnapshot = {
        ok: true,
        r2VaultConfigured,
        schema0022Applied: false,
        totalVaultedTakes: 0,
        totalVaultedBytes: 0,
        unvaultedCompletedTakes: 0,
        takes: {},
      };
      return jsonPrivate(emptySnapshot);
    }
    return jsonPrivate(
      { error: getReadableSupabaseError(queryErr, 'Unable to load R2 Shot Vault snapshot.') },
      400
    );
  }

  const rows = Array.isArray(rawRows) ? rawRows : [];
  const schema0022Applied =
    rows.length > 0 && isRecord(rows[0])
      ? Object.prototype.hasOwnProperty.call(rows[0], 'storage_status') &&
        Object.prototype.hasOwnProperty.call(rows[0], 'r2_object_key')
      : await probeSchema0022Applied(auth.db);

  const normalizedTakes: ForgeShotTake[] = [];
  for (const row of rows) {
    const normalized = normalizeTakeRow(row);
    if (normalized) {
      normalizedTakes.push(normalized);
    }
  }

  const hydratedTakes = hydrateTakesWithR2PlaybackUrls(normalizedTakes, {
    includeDownloadUrl: true,
  });

  let totalVaultedTakes = 0;
  let totalVaultedBytes = 0;
  let unvaultedCompletedTakes = 0;
  const takesMap: Record<string, R2VaultTakeHydrationEntry> = {};

  for (const take of hydratedTakes) {
    const isVaulted =
      take.storage_status === 'r2_synced' &&
      Boolean(take.r2_object_key) &&
      isValidOwnedTakeR2Key(take.r2_object_key, seriesId);

    if (isVaulted) {
      totalVaultedTakes += 1;
      if (typeof take.r2_size_bytes === 'number' && take.r2_size_bytes > 0) {
        totalVaultedBytes += take.r2_size_bytes;
      }
    } else if (take.status === 'succeeded' && !isExternalEmbedTake(take)) {
      unvaultedCompletedTakes += 1;
    }

    takesMap[take.id] = {
      r2PlaybackUrl: take.r2PlaybackUrl ?? null,
      r2DownloadUrl: take.r2DownloadUrl ?? null,
      r2SizeBytes: take.r2_size_bytes ?? null,
      storageStatus: take.storage_status ?? 'provider_ephemeral',
      isPinned: Boolean(take.is_pinned),
    };
  }

  const snapshot: R2VaultSeriesSnapshot = {
    ok: true,
    r2VaultConfigured,
    schema0022Applied,
    totalVaultedTakes,
    totalVaultedBytes,
    unvaultedCompletedTakes,
    takes: takesMap,
  };
  return jsonPrivate(snapshot);
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const rateLimit = checkR2VaultPostRateLimit(authPrecheck.user.id);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      {
        error:
          'Too many R2 Shot Vault requests. Please wait a moment and try again.',
      },
      {
        status: 429,
        headers: {
          ...FORGE_PRIVATE_NO_STORE_HEADERS,
          'Retry-After': String(rateLimit.retryAfterSec),
        },
      }
    );
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const action = trimText(body.action, 64);

  if (action === 'presign_replace_upload') {
    const shotId = trimText(body.shotId ?? body.shot_card_id, 64);
    if (!UUID_RE.test(shotId)) {
      return jsonPrivate({ error: 'A valid shotId UUID is required.' }, 400);
    }

    const rawFileSize = Number(body.fileSizeBytes ?? body.file_size_bytes);
    if (
      !Number.isFinite(rawFileSize) ||
      !Number.isInteger(rawFileSize) ||
      rawFileSize < 1 ||
      rawFileSize > R2_VAULT_MAX_VIDEO_BYTES
    ) {
      return jsonPrivate(
        { error: 'fileSizeBytes must be between 1 byte and 150 MB.' },
        400
      );
    }

    const rawContentType =
      typeof (body.contentType ?? body.content_type) === 'string'
        ? String(body.contentType ?? body.content_type)
            .split(';')[0]
            ?.trim()
            .toLowerCase() ?? 'video/mp4'
        : 'video/mp4';
    const contentType = rawContentType || 'video/mp4';
    if (!isAllowedR2VideoContentType(contentType)) {
      return jsonPrivate(
        { error: 'Unsupported video contentType. Allowed: video/mp4, video/webm, video/quicktime.' },
        400
      );
    }

    if (!isR2VaultConfigured()) {
      return jsonPrivate({ error: 'R2 Shot Vault is not configured.' }, 503);
    }

    const { data: shotRow, error: shotErr } = await auth.db
      .from('forge_shot_cards')
      .select('id')
      .eq('id', shotId)
      .eq('series_id', seriesId)
      .maybeSingle();

    if (shotErr) {
      return jsonPrivate(
        { error: getReadableSupabaseError(shotErr, 'Unable to verify shot card.') },
        isMissingSchemaError(shotErr) ? 409 : 400
      );
    }
    if (!shotRow) {
      return jsonPrivate({ error: 'Shot card not found in this series.' }, 404);
    }

    const candidateTakeId = trimText(body.takeId ?? body.take_id, 64);
    let takeId: string = crypto.randomUUID();
    if (candidateTakeId && UUID_RE.test(candidateTakeId)) {
      const { data: existingTake, error: takeErr } = await auth.db
        .from('forge_shot_takes')
        .select('id')
        .eq('id', candidateTakeId)
        .eq('series_id', seriesId)
        .eq('shot_card_id', shotId)
        .maybeSingle();
      if (!takeErr && existingTake) {
        takeId = candidateTakeId;
      }
    }

    const objectKey = buildCanonicalTakeR2Key({
      seriesId,
      shotId,
      takeId,
      revisionToken: randomBytes(4).toString('hex'),
    });
    const expiresSeconds = R2_VAULT_DEFAULT_PUT_TTL_SECONDS;
    const uploadUrl = signR2VaultPutUrl({
      objectKey,
      contentType,
      expiresSeconds,
    });

    return jsonPrivate({
      ok: true,
      takeId,
      uploadUrl,
      objectKey,
      contentType,
      expiresSeconds,
    });
  }

  if (action === 'commit_replace_upload') {
    const shotId = trimText(body.shotId ?? body.shot_card_id, 64);
    const objectKey = trimText(body.objectKey ?? body.object_key, 320);

    if (!UUID_RE.test(shotId)) {
      return jsonPrivate({ error: 'A valid shotId UUID is required.' }, 400);
    }
    if (!isValidOwnedTakeR2Key(objectKey, seriesId, shotId)) {
      return jsonPrivate({ error: 'Invalid R2 objectKey for this shot.' }, 400);
    }
    if (!isR2VaultConfigured()) {
      return jsonPrivate({ error: 'R2 Shot Vault is not configured.' }, 503);
    }

    const { data: shotRow, error: shotErr } = await auth.db
      .from('forge_shot_cards')
      .select('id, episode_plan_id')
      .eq('id', shotId)
      .eq('series_id', seriesId)
      .maybeSingle();

    if (shotErr) {
      return jsonPrivate(
        { error: getReadableSupabaseError(shotErr, 'Unable to verify shot card.') },
        isMissingSchemaError(shotErr) ? 409 : 400
      );
    }
    if (!shotRow || !isRecord(shotRow)) {
      return jsonPrivate({ error: 'Shot card not found in this series.' }, 404);
    }

    const schemaApplied = await probeSchema0022Applied(auth.db);
    if (!schemaApplied) {
      return jsonPrivate(
        {
          error: 'Migration 0022 is required before committing R2 Shot Vault replacements.',
          schema0022Missing: true,
        },
        409
      );
    }

    const head = await headR2VaultObject(objectKey);
    if (!head.exists) {
      return jsonPrivate(
        { error: 'Uploaded video object was not found in R2 Shot Vault.' },
        404
      );
    }
    if (head.exceedsMaxSize) {
      return jsonPrivate(
        { error: 'Uploaded video exceeds the 150 MB R2 Shot Vault limit.' },
        413
      );
    }
    if (!head.ok) {
      return jsonPrivate(
        { error: head.error ?? 'Unable to verify uploaded video in R2 Shot Vault.' },
        head.status >= 400 && head.status < 600 ? head.status : 502
      );
    }
    if (
      head.contentLength === null ||
      head.contentLength < 1 ||
      head.contentLength > R2_VAULT_MAX_VIDEO_BYTES
    ) {
      return jsonPrivate(
        { error: 'Uploaded video size must be between 1 byte and 150 MB.' },
        400
      );
    }

    if (head.contentType && !isAllowedR2VideoContentType(head.contentType)) {
      await deleteInvalidUploadedR2Object({
        objectKey,
        seriesId,
        ownerUserId: auth.user.id,
      });
      return jsonPrivate(
        {
          error:
            'Uploaded object MIME type is not allowed. Expected video/mp4, video/webm, or video/quicktime.',
        },
        422
      );
    }

    const prefixRes = await fetchR2ObjectPrefixBytes(objectKey, PREFIX_PROBE_BYTES);
    if (!prefixRes.ok) {
      return jsonPrivate({ error: prefixRes.error }, prefixRes.status);
    }
    if (!hasValidVideoContainerMagicBytes(prefixRes.bytes)) {
      await deleteInvalidUploadedR2Object({
        objectKey,
        seriesId,
        ownerUserId: auth.user.id,
      });
      return jsonPrivate(
        {
          error:
            'Uploaded file failed video container header verification. Expected MP4, MOV, or WebM.',
        },
        422
      );
    }

    // Ignore unverified caller-supplied hashes so integrity metadata stays truthful.
    const r2Sha256: string | null = null;

    const candidateTakeId = trimText(body.takeId ?? body.take_id, 64);
    let existingTake: ForgeShotTake | null = null;
    let takeId: string = crypto.randomUUID();

    if (candidateTakeId && UUID_RE.test(candidateTakeId)) {
      const { data: ownedRow, error: ownedErr } = await auth.db
        .from('forge_shot_takes')
        .select('*')
        .eq('id', candidateTakeId)
        .eq('series_id', seriesId)
        .eq('shot_card_id', shotId)
        .maybeSingle();

      if (!ownedErr && ownedRow) {
        existingTake = normalizeTakeRow(ownedRow);
        if (existingTake) {
          takeId = existingTake.id;
        }
      } else if (!ownedErr) {
        const { data: anyOwnedRow } = await auth.db
          .from('forge_shot_takes')
          .select('id')
          .eq('id', candidateTakeId)
          .maybeSingle();
        if (!anyOwnedRow) {
          takeId = candidateTakeId;
        }
      }
    }

    const shotEpisodePlanId =
      typeof shotRow.episode_plan_id === 'string' &&
      UUID_RE.test(shotRow.episode_plan_id.trim())
        ? shotRow.episode_plan_id.trim()
        : null;
    const now = new Date().toISOString();
    let persistedRawRow: unknown = null;

    if (existingTake) {
      const { data: updatedRow, error: updateErr } = await auth.db
        .from('forge_shot_takes')
        .update({
          is_winning_take: true,
          status: 'succeeded',
          execution_mode: 'manual_embed',
          platform_slug: existingTake.platform_slug || 'veo',
          r2_object_key: objectKey,
          r2_size_bytes: head.contentLength,
          r2_sha256: r2Sha256,
          r2_synced_at: now,
          storage_status: 'r2_synced',
          error_message: null,
          updated_at: now,
        })
        .eq('id', takeId)
        .eq('series_id', seriesId)
        .select('*')
        .single();

      if (updateErr) {
        if (isMissingColumnError(updateErr) || isMissingSchemaError(updateErr)) {
          return jsonPrivate(
            {
              error: 'Migration 0022 is required before committing R2 Shot Vault replacements.',
              schema0022Missing: true,
            },
            409
          );
        }
        return jsonPrivate(
          { error: getReadableSupabaseError(updateErr, 'Unable to update replacement take.') },
          400
        );
      }
      persistedRawRow = updatedRow;
    } else {
      const { data: latestTakes, error: latestErr } = await auth.db
        .from('forge_shot_takes')
        .select('take_number')
        .eq('series_id', seriesId)
        .eq('shot_card_id', shotId)
        .order('take_number', { ascending: false })
        .limit(1);

      if (latestErr && isMissingSchemaError(latestErr)) {
        return jsonPrivate(
          {
            error: 'Migration 0022 is required before committing R2 Shot Vault replacements.',
            schema0022Missing: true,
          },
          409
        );
      }

      const currentMax =
        Array.isArray(latestTakes) && latestTakes.length > 0 && isRecord(latestTakes[0])
          ? Number(latestTakes[0].take_number) || 0
          : 0;
      if (currentMax >= 50) {
        return jsonPrivate(
          {
            error:
              'Take Bin cap (50 takes per shot) reached. Delete or prune older takes before replacing.',
          },
          400
        );
      }

      const { data: insertedRow, error: insertErr } = await auth.db
        .from('forge_shot_takes')
        .insert({
          id: takeId,
          shot_card_id: shotId,
          series_id: seriesId,
          episode_plan_id: shotEpisodePlanId,
          take_number: Math.max(1, currentMax + 1),
          platform_slug: 'veo',
          execution_mode: 'manual_embed',
          compiled_prompt: '',
          dialect_payload: {},
          status: 'succeeded',
          is_winning_take: true,
          selection_rationale: '',
          r2_object_key: objectKey,
          r2_size_bytes: head.contentLength,
          r2_sha256: r2Sha256,
          r2_synced_at: now,
          storage_status: 'r2_synced',
          error_message: null,
          updated_at: now,
        })
        .select('*')
        .single();

      if (insertErr) {
        if (isMissingColumnError(insertErr) || isMissingSchemaError(insertErr)) {
          return jsonPrivate(
            {
              error: 'Migration 0022 is required before committing R2 Shot Vault replacements.',
              schema0022Missing: true,
            },
            409
          );
        }
        return jsonPrivate(
          { error: getReadableSupabaseError(insertErr, 'Unable to save replacement take.') },
          400
        );
      }
      persistedRawRow = insertedRow;
    }

    // Demote previous winning sibling takes ONLY after the replacement row write succeeded.
    const { error: clearWinnerErr } = await auth.db
      .from('forge_shot_takes')
      .update({
        is_winning_take: false,
        updated_at: now,
      })
      .eq('series_id', seriesId)
      .eq('shot_card_id', shotId)
      .neq('id', takeId)
      .eq('is_winning_take', true);

    if (clearWinnerErr && !isMissingSchemaError(clearWinnerErr)) {
      console.warn(
        '[api/forge/r2-vault] unable to demote previous winning takes:',
        clearWinnerErr.message
      );
    }

    const { error: lockErr } = await auth.db
      .from('forge_shot_cards')
      .update({
        render_status: 'locked',
        updated_at: now,
      })
      .eq('id', shotId)
      .eq('series_id', seriesId);

    if (lockErr && !isMissingSchemaError(lockErr)) {
      console.warn('[api/forge/r2-vault] unable to lock shot card:', lockErr.message);
    }

    let shouldAutoPrune = true;
    const resolvedEpisodePlanId =
      shotEpisodePlanId ??
      (existingTake?.episode_plan_id && UUID_RE.test(existingTake.episode_plan_id)
        ? existingTake.episode_plan_id
        : null);
    if (typeof body.autoPrune === 'boolean') {
      shouldAutoPrune = body.autoPrune;
    } else if (typeof body.autoPruneTakes === 'boolean') {
      shouldAutoPrune = body.autoPruneTakes;
    } else if (typeof body.auto_prune_takes === 'boolean') {
      shouldAutoPrune = body.auto_prune_takes;
    } else if (resolvedEpisodePlanId) {
      const { data: planRow, error: planErr } = await auth.db
        .from('forge_episode_plans')
        .select('auto_prune_takes')
        .eq('id', resolvedEpisodePlanId)
        .eq('series_id', seriesId)
        .maybeSingle();

      if (planErr) {
        if (!isMissingColumnError(planErr) && !isMissingSchemaError(planErr)) {
          console.warn(
            '[api/forge/r2-vault] auto_prune_takes lookup warning:',
            planErr.message
          );
        }
        shouldAutoPrune = true;
      } else if (
        planRow &&
        isRecord(planRow) &&
        typeof planRow.auto_prune_takes === 'boolean'
      ) {
        shouldAutoPrune = planRow.auto_prune_takes;
      } else {
        shouldAutoPrune = true;
      }
    }

    const adminClient = tryCreateAdminClient();
    let prunedTakeIds: string[] = [];
    let deletedR2Count = 0;

    if (shouldAutoPrune) {
      const pruneRes = await pruneSupersededShotTakes({
        db: auth.db,
        supabaseAdmin: adminClient,
        seriesId,
        shotId,
        keepTakeId: takeId,
      });
      prunedTakeIds = pruneRes.prunedTakeIds;
      deletedR2Count += pruneRes.deletedR2Count;
    }

    try {
      const drainRes = await purgeR2KeysAndDrainOutbox({
        supabaseAdmin: adminClient,
        db: auth.db,
        seriesId,
        ownerUserId: auth.user.id,
      });
      deletedR2Count += drainRes.deletedR2Count;
    } catch (err) {
      console.warn('[api/forge/r2-vault] post-commit outbox drain warning:', err);
    }

    const normalizedTake = normalizeTakeRow(persistedRawRow);
    const hydratedTake = normalizedTake
      ? (hydrateTakesWithR2PlaybackUrls([normalizedTake], {
          includeDownloadUrl: true,
        })[0] ?? normalizedTake)
      : null;

    return jsonPrivate({
      ok: true,
      take: hydratedTake,
      r2PlaybackUrl: hydratedTake?.r2PlaybackUrl ?? null,
      prunedTakeIds,
      deletedR2Count,
    });
  }

  if (action === 'sync_existing_take') {
    const takeId = trimText(body.takeId ?? body.take_id, 64);
    if (!UUID_RE.test(takeId)) {
      return jsonPrivate({ error: 'A valid takeId UUID is required.' }, 400);
    }

    const { data: rawTake, error: takeErr } = await auth.db
      .from('forge_shot_takes')
      .select('*')
      .eq('id', takeId)
      .eq('series_id', seriesId)
      .maybeSingle();

    if (takeErr) {
      if (isMissingColumnError(takeErr) || isMissingSchemaError(takeErr)) {
        return jsonPrivate(
          {
            error: 'Migration 0022 is required before archiving takes into the R2 Shot Vault.',
            schema0022Missing: true,
          },
          409
        );
      }
      return jsonPrivate(
        { error: getReadableSupabaseError(takeErr, 'Unable to load take record.') },
        400
      );
    }

    const take = normalizeTakeRow(rawTake);
    if (!take) {
      return jsonPrivate({ error: 'Take record not found in this series.' }, 404);
    }
    if (isExternalEmbedTake(take)) {
      return jsonPrivate(
        { error: 'External embed takes cannot be archived into the R2 Shot Vault.' },
        422
      );
    }

    const overrideShotId = trimText(body.shotId ?? body.shot_card_id, 64);
    const syncRes = await syncSingleTakeToR2({
      db: auth.db,
      supabase: auth.supabase,
      userId: auth.user.id,
      seriesId,
      take,
      overrideShotId: UUID_RE.test(overrideShotId) ? overrideShotId : null,
      request,
    });

    if (!syncRes.ok) {
      return jsonPrivate(
        {
          error: syncRes.error,
          ...(syncRes.schema0022Missing ? { schema0022Missing: true } : {}),
        },
        syncRes.status
      );
    }

    return jsonPrivate({
      ok: true,
      alreadyVaulted: syncRes.alreadyVaulted,
      take: syncRes.take,
      r2PlaybackUrl: syncRes.r2PlaybackUrl,
      r2SizeBytes: syncRes.r2SizeBytes,
    });
  }

  if (action === 'sync_episode_takes') {
    const rawEpisodePlanId = trimText(body.episodePlanId ?? body.episode_plan_id, 64);
    if (rawEpisodePlanId && !UUID_RE.test(rawEpisodePlanId)) {
      return jsonPrivate({ error: 'episodePlanId must be a valid UUID.' }, 400);
    }

    if (rawEpisodePlanId) {
      const belongs = await verifyEpisodePlanBelongsToSeries(
        auth.db,
        rawEpisodePlanId,
        seriesId
      );
      if (!belongs) {
        return jsonPrivate({ error: 'Episode plan does not belong to this series.' }, 403);
      }
    }

    if (!isR2VaultConfigured()) {
      return jsonPrivate({ error: 'R2 Shot Vault is not configured.' }, 503);
    }

    const schemaApplied = await probeSchema0022Applied(auth.db);
    if (!schemaApplied) {
      return jsonPrivate(
        {
          error: 'Migration 0022 is required before syncing episode takes into the R2 Shot Vault.',
          schema0022Missing: true,
        },
        409
      );
    }

    let query = auth.db
      .from('forge_shot_takes')
      .select('*')
      .eq('series_id', seriesId)
      .eq('status', 'succeeded')
      .order('updated_at', { ascending: false })
      .limit(60);

    if (rawEpisodePlanId) {
      query = query.eq('episode_plan_id', rawEpisodePlanId);
    }

    const { data: rawRows, error: listErr } = await query;
    if (listErr) {
      return jsonPrivate(
        { error: getReadableSupabaseError(listErr, 'Unable to list episode takes.') },
        isMissingSchemaError(listErr) ? 409 : 400
      );
    }

    const candidates: ForgeShotTake[] = [];
    for (const row of Array.isArray(rawRows) ? rawRows : []) {
      const take = normalizeTakeRow(row);
      if (!take || isExternalEmbedTake(take)) continue;
      const alreadySynced =
        take.storage_status === 'r2_synced' &&
        Boolean(take.r2_object_key) &&
        isValidOwnedTakeR2Key(take.r2_object_key, seriesId);
      if (!alreadySynced) {
        candidates.push(take);
      }
      if (candidates.length >= MAX_EPISODE_SYNC_BATCH) break;
    }

    const hydratedTakes: ForgeShotTake[] = [];
    const errors: Array<{ takeId: string; error: string }> = [];
    let syncedCount = 0;
    let failedCount = 0;
    let cursor = 0;

    const runWorker = async () => {
      while (cursor < candidates.length) {
        const index = cursor;
        cursor += 1;
        const candidate = candidates[index];
        if (!candidate) continue;

        const res = await syncSingleTakeToR2({
          db: auth.db,
          supabase: auth.supabase,
          userId: auth.user.id,
          seriesId,
          take: candidate,
          request,
        });
        if (res.ok) {
          syncedCount += 1;
          hydratedTakes.push(res.take);
        } else {
          failedCount += 1;
          errors.push({ takeId: candidate.id, error: res.error });
        }
      }
    };

    const workerCount = Math.min(EPISODE_SYNC_CONCURRENCY, candidates.length);
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

    return jsonPrivate({
      ok: true,
      syncedCount,
      failedCount,
      takes: hydratedTakes,
      errors,
    });
  }

  if (action === 'toggle_pin') {
    const takeId = trimText(body.takeId ?? body.take_id, 64);
    if (!UUID_RE.test(takeId)) {
      return jsonPrivate({ error: 'A valid takeId UUID is required.' }, 400);
    }

    const { data: rawTake, error: readErr } = await auth.db
      .from('forge_shot_takes')
      .select('*')
      .eq('id', takeId)
      .eq('series_id', seriesId)
      .maybeSingle();

    if (readErr) {
      if (isMissingColumnError(readErr) || isMissingSchemaError(readErr)) {
        return jsonPrivate(
          {
            error: 'Migration 0022 is required before pinning takes.',
            schema0022Missing: true,
          },
          409
        );
      }
      return jsonPrivate(
        { error: getReadableSupabaseError(readErr, 'Unable to load take record.') },
        400
      );
    }

    if (!rawTake || !isRecord(rawTake)) {
      return jsonPrivate({ error: 'Take record not found in this series.' }, 404);
    }

    if (!Object.prototype.hasOwnProperty.call(rawTake, 'is_pinned')) {
      return jsonPrivate(
        {
          error: 'Migration 0022 is required before pinning takes.',
          schema0022Missing: true,
        },
        409
      );
    }

    const nextPinned =
      typeof body.isPinned === 'boolean' ? body.isPinned : !Boolean(rawTake.is_pinned);
    const { data: updatedRaw, error: updateErr } = await auth.db
      .from('forge_shot_takes')
      .update({
        is_pinned: nextPinned,
        updated_at: new Date().toISOString(),
      })
      .eq('id', takeId)
      .eq('series_id', seriesId)
      .select('*')
      .single();

    if (updateErr) {
      if (isMissingColumnError(updateErr) || isMissingSchemaError(updateErr)) {
        return jsonPrivate(
          {
            error: 'Migration 0022 is required before pinning takes.',
            schema0022Missing: true,
          },
          409
        );
      }
      return jsonPrivate(
        { error: getReadableSupabaseError(updateErr, 'Unable to update pin state.') },
        400
      );
    }

    const normalized = normalizeTakeRow(updatedRaw);
    const hydratedTake = normalized
      ? (hydrateTakesWithR2PlaybackUrls([normalized], {
          includeDownloadUrl: true,
        })[0] ?? normalized)
      : null;

    return jsonPrivate({
      ok: true,
      take: hydratedTake,
      isPinned: nextPinned,
    });
  }

  if (action === 'drain_outbox') {
    const drainRes = await purgeR2KeysAndDrainOutbox({
      supabaseAdmin: tryCreateAdminClient(),
      db: auth.db,
      seriesId,
      ownerUserId: auth.user.id,
    });
    return jsonPrivate({
      ok: true,
      deletedR2Count: drainRes.deletedR2Count,
      failedR2Count: drainRes.failedR2Count,
    });
  }

  // Phase 26 Extended Asset Vault Scopes
  const hasPngMagicBytes = (bytes: Uint8Array): boolean =>
    bytes.byteLength >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a;

  const hasRiffWaveMagicBytes = (bytes: Uint8Array): boolean =>
    bytes.byteLength >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x41 &&
    bytes[10] === 0x56 &&
    bytes[11] === 0x45;

  const rawScope = trimText(body.scope, 40).toLowerCase();
  const effectiveAction =
    action === 'presign_scoped_upload'
      ? rawScope === 'driving_motion'
        ? 'presign_driving_motion'
        : rawScope === 'repair_mask'
          ? 'presign_repair_mask'
          : rawScope === 'code_canvas_take'
            ? 'presign_code_canvas_take'
            : rawScope === 'tts_stem'
              ? 'presign_tts_stem'
              : action
      : action === 'finalize_scoped_upload'
        ? rawScope === 'driving_motion'
          ? 'commit_driving_motion'
          : rawScope === 'repair_mask'
            ? 'commit_repair_mask'
            : rawScope === 'code_canvas_take'
              ? 'commit_code_canvas_take'
              : rawScope === 'tts_stem'
                ? 'commit_tts_stem'
                : action
        : action;

  if (
    effectiveAction === 'presign_driving_motion' ||
    effectiveAction === 'presign_repair_mask' ||
    effectiveAction === 'presign_code_canvas_take' ||
    effectiveAction === 'presign_tts_stem'
  ) {
    const shotId = trimText(body.shotId ?? body.shotCardId ?? body.shot_card_id, 64);
    if (!UUID_RE.test(shotId)) {
      return jsonPrivate({ error: 'A valid shotId UUID is required.' }, 400);
    }
    const rawFileSize = Number(body.fileSizeBytes ?? body.file_size_bytes ?? body.sizeBytes);
    const maxBytes =
      effectiveAction === 'presign_driving_motion'
        ? R2_VAULT_MAX_DRIVING_VIDEO_BYTES
        : effectiveAction === 'presign_repair_mask'
          ? R2_VAULT_MAX_MASK_BYTES
          : effectiveAction === 'presign_code_canvas_take'
            ? R2_VAULT_MAX_CODE_CANVAS_BYTES
            : R2_VAULT_MAX_TTS_STEM_BYTES;
    if (!Number.isFinite(rawFileSize) || !Number.isInteger(rawFileSize) || rawFileSize < 1 || rawFileSize > maxBytes) {
      return jsonPrivate(
        { error: `fileSizeBytes must be between 1 byte and ${Math.round(maxBytes / (1024 * 1024))} MB.` },
        400
      );
    }
    if (!isR2VaultConfigured()) {
      return jsonPrivate({ error: 'R2 Shot Vault is not configured.' }, 503);
    }
    const { data: shotRow, error: shotErr } = await auth.db
      .from('forge_shot_cards')
      .select('id')
      .eq('id', shotId)
      .eq('series_id', seriesId)
      .maybeSingle();
    if (shotErr || !shotRow) {
      return jsonPrivate({ error: 'Shot card not found in this series.' }, shotErr ? 400 : 404);
    }

    const rawMime =
      typeof (body.contentType ?? body.content_type) === 'string'
        ? String(body.contentType ?? body.content_type).split(';')[0]?.trim().toLowerCase() ?? ''
        : '';

    let objectKey = '';
    let contentType = '';
    let takeId: string | undefined;

    if (effectiveAction === 'presign_driving_motion') {
      if (rawMime !== 'video/mp4' && rawMime !== 'video/webm') {
        return jsonPrivate({ error: 'Driving motion clips must be video/mp4 or video/webm.' }, 400);
      }
      contentType = rawMime;
      objectKey = buildScopedVaultAssetR2Key({
        prefix: 'driving-clips',
        seriesId,
        shotId,
        extension: rawMime === 'video/webm' ? 'webm' : 'mp4',
      });
    } else if (effectiveAction === 'presign_repair_mask') {
      if (rawMime !== 'image/png') {
        return jsonPrivate({ error: 'Repair masks must be image/png.' }, 400);
      }
      contentType = 'image/png';
      objectKey = buildScopedVaultAssetR2Key({
        prefix: 'masks',
        seriesId,
        shotId,
        extension: 'png',
      });
    } else if (effectiveAction === 'presign_tts_stem') {
      if (rawMime !== 'audio/wav' && rawMime !== 'audio/x-wav' && rawMime !== 'audio/wave') {
        return jsonPrivate({ error: 'Voice stems must be audio/wav.' }, 400);
      }
      contentType = 'audio/wav';
      objectKey = buildScopedVaultAssetR2Key({
        prefix: 'stems',
        seriesId,
        shotId,
        extension: 'wav',
      });
    } else {
      if (rawMime !== 'video/webm' && rawMime !== 'video/mp4') {
        return jsonPrivate({ error: 'Code-Canvas plates must be video/webm or video/mp4.' }, 400);
      }
      contentType = rawMime;
      takeId = crypto.randomUUID();
      objectKey = buildCanonicalTakeR2Key({
        seriesId,
        shotId,
        takeId,
        revisionToken: randomBytes(4).toString('hex'),
        extension: rawMime === 'video/webm' ? 'webm' : 'mp4',
      });
    }

    const expiresSeconds = R2_VAULT_DEFAULT_PUT_TTL_SECONDS;
    const uploadUrl = signR2VaultPutUrl({ objectKey, contentType, expiresSeconds });
    return jsonPrivate({
      ok: true,
      ...(takeId ? { takeId } : {}),
      uploadUrl,
      objectKey,
      contentType,
      expiresSeconds,
    });
  }

  if (
    effectiveAction === 'commit_driving_motion' ||
    effectiveAction === 'commit_repair_mask' ||
    effectiveAction === 'commit_tts_stem' ||
    effectiveAction === 'commit_code_canvas_take'
  ) {
    const shotId = trimText(body.shotId ?? body.shotCardId ?? body.shot_card_id, 64);
    const objectKey = trimText(body.objectKey ?? body.object_key, 320);
    if (!UUID_RE.test(shotId)) {
      return jsonPrivate({ error: 'A valid shotId UUID is required.' }, 400);
    }
    const validKey =
      effectiveAction === 'commit_code_canvas_take'
        ? isValidOwnedTakeR2Key(objectKey, seriesId, shotId)
        : isValidOwnedVaultAssetR2Key(objectKey, seriesId, shotId);
    const expectedPrefix =
      effectiveAction === 'commit_driving_motion'
        ? 'driving-clips/'
        : effectiveAction === 'commit_repair_mask'
          ? 'masks/'
          : effectiveAction === 'commit_tts_stem'
            ? 'stems/'
            : 'takes/';
    if (!validKey || !objectKey.startsWith(expectedPrefix)) {
      return jsonPrivate({ error: 'Invalid R2 objectKey for this shot and scope.' }, 400);
    }
    if (!isR2VaultConfigured()) {
      return jsonPrivate({ error: 'R2 Shot Vault is not configured.' }, 503);
    }

    const { data: shotRow, error: shotErr } = await auth.db
      .from('forge_shot_cards')
      .select('id, episode_plan_id')
      .eq('id', shotId)
      .eq('series_id', seriesId)
      .maybeSingle();
    if (shotErr || !shotRow || !isRecord(shotRow)) {
      return jsonPrivate({ error: 'Shot card not found in this series.' }, shotErr ? 400 : 404);
    }

    const maxBytes =
      effectiveAction === 'commit_driving_motion'
        ? R2_VAULT_MAX_DRIVING_VIDEO_BYTES
        : effectiveAction === 'commit_repair_mask'
          ? R2_VAULT_MAX_MASK_BYTES
          : effectiveAction === 'commit_code_canvas_take'
            ? R2_VAULT_MAX_CODE_CANVAS_BYTES
            : R2_VAULT_MAX_TTS_STEM_BYTES;

    const head = await headR2VaultObject(objectKey);
    if (!head.exists || !head.ok || head.contentLength === null || head.contentLength < 1) {
      return jsonPrivate({ error: 'Uploaded object was not found in R2 Shot Vault.' }, 404);
    }
    if (head.contentLength > maxBytes) {
      await deleteR2VaultObjects([objectKey]);
      return jsonPrivate(
        { error: `Uploaded file exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.` },
        413
      );
    }

    const prefixRes = await fetchR2ObjectPrefixBytes(objectKey, PREFIX_PROBE_BYTES);
    if (!prefixRes.ok) {
      return jsonPrivate({ error: prefixRes.error }, prefixRes.status);
    }

    const validMagic =
      effectiveAction === 'commit_repair_mask'
        ? hasPngMagicBytes(prefixRes.bytes)
        : effectiveAction === 'commit_tts_stem'
          ? hasRiffWaveMagicBytes(prefixRes.bytes)
          : hasValidVideoContainerMagicBytes(prefixRes.bytes);

    if (!validMagic) {
      await deleteR2VaultObjects([objectKey]);
      const expectedDesc =
        effectiveAction === 'commit_repair_mask'
          ? 'PNG'
          : effectiveAction === 'commit_tts_stem'
            ? 'RIFF WAVE'
            : 'MP4 or WebM';
      return jsonPrivate(
        { error: `Uploaded file failed header verification. Expected ${expectedDesc}.` },
        422
      );
    }

    const now = new Date().toISOString();

    if (effectiveAction === 'commit_driving_motion') {
      const sourceRaw = trimText(body.drivingMotionSource ?? body.source ?? 'uploaded_clip', 32);
      const safeSource =
        sourceRaw === 'webcam_acting' || sourceRaw === 'odin_motion_rig'
          ? sourceRaw
          : 'uploaded_clip';
      const { error: updErr } = await auth.db
        .from('forge_shot_cards')
        .update({
          driving_motion_r2_key: objectKey,
          driving_motion_source: safeSource,
          updated_at: now,
        })
        .eq('id', shotId)
        .eq('series_id', seriesId);

      return jsonPrivate({
        ok: true,
        objectKey,
        sizeBytes: head.contentLength,
        drivingMotionSource: safeSource,
        signedUrl: signR2VaultGetUrl(objectKey, 3600),
        schema0023Missing: Boolean(updErr && isMissingColumnError(updErr)),
      });
    }

    if (effectiveAction === 'commit_repair_mask' || effectiveAction === 'commit_tts_stem') {
      return jsonPrivate({
        ok: true,
        objectKey,
        sizeBytes: head.contentLength,
        signedUrl: signR2VaultGetUrl(objectKey, 1800),
      });
    }

    // commit_code_canvas_take: create a crownable $0 / 0 Spark code_canvas_plate take
    const candidateTakeId = trimText(body.takeId ?? body.take_id, 64);
    const takeId = candidateTakeId && UUID_RE.test(candidateTakeId) ? candidateTakeId : crypto.randomUUID();
    const shotEpisodePlanId =
      typeof shotRow.episode_plan_id === 'string' && UUID_RE.test(shotRow.episode_plan_id.trim())
        ? shotRow.episode_plan_id.trim()
        : null;
    const durationSeconds = clampNumber(body.durationSeconds ?? body.duration_seconds, 1, 60, 4, 1);

    const { data: latestTakes } = await auth.db
      .from('forge_shot_takes')
      .select('take_number')
      .eq('series_id', seriesId)
      .eq('shot_card_id', shotId)
      .order('take_number', { ascending: false })
      .limit(1);
    const currentMax =
      Array.isArray(latestTakes) && isRecord(latestTakes[0])
        ? Number(latestTakes[0].take_number) || 0
        : 0;

    const baseInsert = {
      id: takeId,
      shot_card_id: shotId,
      series_id: seriesId,
      episode_plan_id: shotEpisodePlanId,
      take_number: Math.min(50, Math.max(1, currentMax + 1)),
      platform_slug: 'comfyui',
      execution_mode: 'manual_embed' as const,
      compiled_prompt: trimText(body.title ?? body.compiledPrompt ?? 'Code-Canvas Motion Plate', 400),
      dialect_payload: { passType: 'code_canvas_plate' },
      status: 'succeeded' as const,
      duration_seconds: durationSeconds,
      estimated_cost_usd: 0,
      is_winning_take: false,
      selection_rationale: '$0 Code-Canvas Plate',
      r2_object_key: objectKey,
      r2_size_bytes: head.contentLength,
      r2_synced_at: now,
      storage_status: 'r2_synced' as const,
      updated_at: now,
    };

    const with0023Insert = {
      ...baseInsert,
      billing_mode: 'local_gpu' as const,
      spark_credits_charged: 0,
      pass_type: 'code_canvas_plate' as const,
      provider_meta: {
        passType: 'code_canvas_plate',
        templateSlug: trimText(body.templateSlug ?? '', 64) || null,
      },
    };

    let persistedRaw: unknown = null;
    let schema0023Missing = false;
    const fullRes = await auth.db
      .from('forge_shot_takes')
      .insert(with0023Insert)
      .select('*')
      .single();
    if (!fullRes.error) {
      persistedRaw = fullRes.data;
    } else if (isMissingColumnError(fullRes.error)) {
      schema0023Missing = true;
      const fallbackRes = await auth.db
        .from('forge_shot_takes')
        .insert(baseInsert)
        .select('*')
        .single();
      if (fallbackRes.error) {
        return jsonPrivate(
          { error: getReadableSupabaseError(fallbackRes.error, 'Unable to save Code-Canvas take.') },
          400
        );
      }
      persistedRaw = fallbackRes.data;
    } else {
      return jsonPrivate(
        { error: getReadableSupabaseError(fullRes.error, 'Unable to save Code-Canvas take.') },
        400
      );
    }

    const normalizedTake = normalizeTakeRow(persistedRaw);
    const hydratedTake = normalizedTake
      ? (hydrateTakesWithR2PlaybackUrls([normalizedTake], { includeDownloadUrl: true })[0] ?? normalizedTake)
      : null;

    return jsonPrivate({
      ok: true,
      take: hydratedTake,
      newTake: hydratedTake,
      r2PlaybackUrl: hydratedTake?.r2PlaybackUrl ?? null,
      objectKey,
      sizeBytes: head.contentLength,
      schema0023Missing,
    });
  }

  return jsonPrivate({ error: 'Unsupported R2 Shot Vault action.' }, 400);
}
