import { NextRequest, NextResponse } from 'next/server';
import {
  isRenderCapableByokProvider,
  pollBifrostRenderStatus,
  type RenderCapableByokProvider,
} from '@/lib/forge/bifrost-server-adapters';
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
  isRecord,
  optionalText,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
  VALID_BEAT_ROLES,
} from '@/lib/forge/ownership';
import {
  isAllowedR2VideoContentType,
  R2_VAULT_MAX_VIDEO_BYTES,
} from '@/lib/forge/r2-vault-contract';
import {
  archiveTakeBinaryToR2Vault,
  hydrateTakesWithR2PlaybackUrls,
  normalizeTakeR2Fields,
} from '@/lib/forge/r2-vault-service';
import { isR2VaultConfigured } from '@/lib/forge/r2-vault-sigv4';
import {
  releaseSparkHoldRpc,
  resolveManagedEngineKey,
  settleSparkHoldRpc,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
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

const HTML_WATCH_HOSTS = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'vimeo.com',
  'dailymotion.com',
] as const;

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

const VALID_VIDEO_PROVIDERS = new Set<VideoProvider>([
  'youtube',
  'vimeo',
  'bunny_stream',
]);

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

const APPRENTICE_BYOK_BLOCK_MESSAGE =
  'Direct BYOK cloud rendering unlocks at Maker Level 2 (Artisan). Tier 1 Copy & Launchpad works immediately.';
const MISSING_KEY_MESSAGE =
  'Connect your personal API key in Bifrost / BYOK Vault or use 1-Click Studio Launchpad.';

function isOdinPlatformSlug(val: unknown): val is OdinPlatformSlug {
  return (
    typeof val === 'string' &&
    Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, val)
  );
}

async function resolveRenderByokKey(params: {
  request: NextRequest;
  supabase: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>['supabase'];
  userId: string;
  provider: RenderCapableByokProvider;
}): Promise<string | null> {
  const headerKey = params.request.headers.get('x-ff-byok-key')?.trim() ?? '';
  const rawHeaderProvider = params.request.headers.get('x-ff-byok-provider')?.trim() ?? '';
  const headerProvider = rawHeaderProvider
    ? normalizeGeminiByokProviderAlias(rawHeaderProvider)
    : '';
  if (headerKey.length >= 6 && (!headerProvider || headerProvider === params.provider)) {
    return headerKey;
  }

  if (isCloudEncryptionConfigured()) {
    const { data, error } = await params.supabase
      .from('maker_provider_connections')
      .select('encrypted_key_ciphertext, storage_mode, is_active, updated_at')
      .eq('user_id', params.userId)
      .in('provider', [...getProviderLookupAliases(params.provider)])
      .eq('storage_mode', 'encrypted_cloud')
      .eq('is_active', true)
      .order('updated_at', { ascending: false })
      .limit(1);

    const row = Array.isArray(data) && data.length > 0 ? data[0] : null;
    if (error) {
      if (!isMissingSchemaError(error)) {
        console.warn('[api/forge/render/status] cloud key lookup warning:', error.message);
      }
    } else if (isRecord(row) && typeof row.encrypted_key_ciphertext === 'string') {
      try {
        return decryptByokKey(row.encrypted_key_ciphertext);
      } catch (err) {
        console.warn(
          '[api/forge/render/status] unable to decrypt stored BYOK key:',
          redactSecrets(err instanceof Error ? err.message : 'decrypt error')
        );
      }
    }
  }

  if (params.provider === 'gemini_veo') {
    const envGeminiKey = process.env.GEMINI_API_KEY?.trim() ?? '';
    if (envGeminiKey && isValidGeminiApiKeyFormat(envGeminiKey)) {
      return envGeminiKey;
    }
  }

  return null;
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
    : 'byok_api';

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
  const sparkCreditsCharged =
    raw.spark_credits_charged !== null && raw.spark_credits_charged !== undefined
      ? clampNumber(raw.spark_credits_charged, 0, 1_000_000, 0)
      : 0;
  const sparkHoldId = optionalText(raw.spark_hold_id, 64);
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
    spark_credits_charged: sparkCreditsCharged,
    spark_hold_id: sparkHoldId,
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

function isBlockedVaultDownloadHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || isBlockedHostnameOrIp(host)) return true;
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

function isSafeNonGeminiHttpsDownloadUrl(rawUrl: string): boolean {
  if (!isSafeExternalHttpUrl(rawUrl)) return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (parsed.port && parsed.port !== '443') return false;
    if (isBlockedVaultDownloadHost(parsed.hostname)) return false;
    if (isHtmlWatchPageHost(parsed.hostname)) return false;
    if (parsed.hostname.toLowerCase() === 'generativelanguage.googleapis.com') return false;
    return true;
  } catch (err) {
    console.warn('[api/forge/render/status] rejected unsafe R2 download URL:', err);
    return false;
  }
}

async function readCappedVideoBytes(response: Response): Promise<Buffer | null> {
  const rawLen = response.headers.get('content-length')?.trim() ?? '';
  if (rawLen && /^\d+$/.test(rawLen) && Number(rawLen) > R2_VAULT_MAX_VIDEO_BYTES) {
    return null;
  }
  if (!response.body) return null;

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) {
      total += value.byteLength;
      if (total > R2_VAULT_MAX_VIDEO_BYTES) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  }
  if (total < 1) return null;
  return Buffer.concat(chunks, total);
}

function normalizeVaultVideoMime(raw: string | null | undefined): string {
  const clean = raw?.split(';')[0]?.trim().toLowerCase() ?? '';
  return isAllowedR2VideoContentType(clean) ? clean : 'video/mp4';
}

async function downloadRenderedVideoForVault(params: {
  inlineVideoBase64: string | null | undefined;
  inlineVideoMimeType: string | null | undefined;
  previewVideoUrl: string | null | undefined;
  apiKey: string;
}): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (typeof params.inlineVideoBase64 === 'string' && params.inlineVideoBase64.trim()) {
    const rawB64 = params.inlineVideoBase64.trim();
    const withoutPrefix = rawB64.includes(',')
      ? rawB64.slice(rawB64.indexOf(',') + 1)
      : rawB64;
    const decoded = Buffer.from(withoutPrefix.replace(/\s+/g, ''), 'base64');
    if (decoded.byteLength >= 1 && decoded.byteLength <= R2_VAULT_MAX_VIDEO_BYTES) {
      return {
        bytes: decoded,
        contentType: normalizeVaultVideoMime(params.inlineVideoMimeType),
      };
    }
  }

  const candidateUrl = params.previewVideoUrl?.trim() ?? '';
  if (!candidateUrl) return null;

  if (candidateUrl.toLowerCase().includes('generativelanguage.googleapis.com')) {
    const target = validateGeminiMediaProxyTarget({ mediaUri: candidateUrl });
    if (target.kind === 'file') {
      const fileRes = await fetch(target.url, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        headers: { 'x-goog-api-key': params.apiKey },
      });
      if (!fileRes.ok) return null;
      const bytes = await readCappedVideoBytes(fileRes);
      if (!bytes) return null;
      return {
        bytes,
        contentType: normalizeVaultVideoMime(fileRes.headers.get('content-type')),
      };
    }

    const interactionRes = await fetch(target.url, {
      method: 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
      headers: { 'x-goog-api-key': params.apiKey },
    });
    if (!interactionRes.ok) return null;
    const parsed = parseGeminiOmniInteractionResponse(await interactionRes.json());
    if (parsed.mediaUri) {
      const safeFileUri = validateGeminiMediaDownloadUri(parsed.mediaUri);
      const nestedRes = await fetch(safeFileUri, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
        headers: { 'x-goog-api-key': params.apiKey },
      });
      if (!nestedRes.ok) return null;
      const bytes = await readCappedVideoBytes(nestedRes);
      if (!bytes) return null;
      return {
        bytes,
        contentType: normalizeVaultVideoMime(nestedRes.headers.get('content-type')),
      };
    }
    if (parsed.inlineVideoBase64) {
      const withoutPrefix = parsed.inlineVideoBase64.includes(',')
        ? parsed.inlineVideoBase64.slice(parsed.inlineVideoBase64.indexOf(',') + 1)
        : parsed.inlineVideoBase64;
      const decoded = Buffer.from(withoutPrefix.replace(/\s+/g, ''), 'base64');
      if (decoded.byteLength >= 1 && decoded.byteLength <= R2_VAULT_MAX_VIDEO_BYTES) {
        return {
          bytes: decoded,
          contentType: normalizeVaultVideoMime(parsed.inlineVideoMimeType),
        };
      }
    }
    return null;
  }

  if (!isSafeNonGeminiHttpsDownloadUrl(candidateUrl)) {
    return null;
  }

  const directRes = await fetch(candidateUrl, {
    method: 'GET',
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  });
  if (!directRes.ok) return null;
  const bytes = await readCappedVideoBytes(directRes);
  if (!bytes) return null;
  return {
    bytes,
    contentType: normalizeVaultVideoMime(directRes.headers.get('content-type')),
  };
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const takeId = trimText(body.takeId ?? body.take_id, 64);
  if (!takeId) {
    return NextResponse.json({ error: 'takeId is required.' }, { status: 400 });
  }

  let dbTake: ForgeShotTake | null = null;
  let schema0006Missing = false;
  const requestedProviderJobId = optionalText(
    body.providerJobId ?? body.provider_job_id ?? body.interactionId ?? body.interaction_id,
    240
  );

  if (UUID_RE.test(takeId)) {
    const { data: takeRow, error: takeErr } = await auth.db
      .from('forge_shot_takes')
      .select('*')
      .eq('id', takeId)
      .eq('series_id', seriesId)
      .maybeSingle();

    if (takeErr) {
      if (isMissingSchemaError(takeErr)) {
        schema0006Missing = true;
      } else {
        return NextResponse.json(
          { error: getReadableSupabaseError(takeErr, 'Unable to load take record.') },
          { status: 400 }
        );
      }
    } else if (takeRow) {
      dbTake = normalizeTakeRow(takeRow);
    }
  }

  // Fallback lookup by (series_id, provider_job_id) when local/stale ID doesn't match DB row
  if (!dbTake && !schema0006Missing && requestedProviderJobId) {
    const { data: fallbackRows, error: fallbackErr } = await auth.db
      .from('forge_shot_takes')
      .select('*')
      .eq('series_id', seriesId)
      .eq('provider_job_id', requestedProviderJobId)
      .order('updated_at', { ascending: false })
      .limit(1);

    if (fallbackErr) {
      if (isMissingSchemaError(fallbackErr)) {
        schema0006Missing = true;
      } else {
        console.warn(
          '[api/forge/render/status] fallback provider_job_id lookup warning:',
          fallbackErr.message
        );
      }
    } else if (Array.isArray(fallbackRows) && fallbackRows.length > 0) {
      dbTake = normalizeTakeRow(fallbackRows[0]);
    }
  }

  if (!dbTake && !schema0006Missing && UUID_RE.test(takeId)) {
    return NextResponse.json(
      { error: 'Take record not found in this series.' },
      { status: 404 }
    );
  }

  const isSparkTake =
    dbTake?.billing_mode === 'spark_credits' ||
    dbTake?.dialect_payload?.billingMode === 'spark_credits';

  if (
    !auth.capabilities.canUseAdvancedForge &&
    !isSparkTake &&
    body.billingMode !== 'spark_credits' &&
    body.billing_mode !== 'spark_credits'
  ) {
    return NextResponse.json({ error: APPRENTICE_BYOK_BLOCK_MESSAGE }, { status: 403 });
  }

  const rawPlatform = trimText(
    dbTake?.platform_slug ?? body.platformSlug ?? body.platform_slug ?? '',
    40
  ).toLowerCase();
  const platformSlug: OdinPlatformSlug = isOdinPlatformSlug(rawPlatform)
    ? rawPlatform
    : normalizeTargetModelToPlatformSlug(rawPlatform);

  let byokProvider: RenderCapableByokProvider;
  let apiKey: string;

  if (isSparkTake) {
    const storedByokProvider = (dbTake?.dialect_payload?.byokProvider ?? '').trim().toLowerCase();
    const managedSlug =
      storedByokProvider === 'runware'
        ? 'runware'
        : storedByokProvider === 'vertex_veo'
          ? 'vertex_veo'
          : storedByokProvider === 'fal_ai'
            ? 'fal_queue'
            : platformSlug === 'seedance'
              ? 'seedance'
              : 'gemini_veo';
    const managed = resolveManagedEngineKey(managedSlug);
    if (!managed.configured || !managed.byokProvider || !managed.apiKey) {
      return NextResponse.json(
        {
          ok: false,
          code: 'managed_engine_unavailable',
          error:
            'Managed Spark Credits status polling is temporarily unavailable for this engine.',
        },
        { status: 503 }
      );
    }
    byokProvider = managed.byokProvider;
    apiKey = managed.apiKey;
  } else {
    const spec = ODIN_PLATFORM_SPECS[platformSlug];
    const dialectProvider = normalizeGeminiByokProviderAlias(
      dbTake?.dialect_payload?.byokProvider ?? ''
    );
    const bodyProvider = normalizeGeminiByokProviderAlias(
      trimText(body.byokProvider ?? body.byok_provider ?? '', 40)
    );
    const rawProvider =
      (isRenderCapableByokProvider(dialectProvider) ? dialectProvider : '') ||
      (isRenderCapableByokProvider(bodyProvider) ? bodyProvider : '') ||
      (spec.byokProviderSlug ?? '');

    if (!isRenderCapableByokProvider(rawProvider)) {
      return NextResponse.json(
        { error: 'Unsupported BYOK render provider.' },
        { status: 400 }
      );
    }
    byokProvider = rawProvider;

    const resolvedKey = await resolveRenderByokKey({
      request,
      supabase: auth.supabase,
      userId: auth.user.id,
      provider: byokProvider,
    });

    if (!resolvedKey) {
      return NextResponse.json({ error: MISSING_KEY_MESSAGE }, { status: 400 });
    }
    apiKey = resolvedKey;
  }

  if (byokProvider === 'gemini_veo' && !isValidGeminiApiKeyFormat(apiKey)) {
    return NextResponse.json(
      {
        error:
          'Invalid Gemini API key format. Expected a Google AI Studio key starting with "AQ." or "AIza".',
      },
      { status: 400 }
    );
  }

  // Only trust the server-persisted status URL from the DB row or adapter-derived canonical endpoint.
  const providerJobId = dbTake?.provider_job_id ?? requestedProviderJobId;
  const pollResult = await pollBifrostRenderStatus({
    byokProvider,
    platformSlug,
    apiKey,
    providerJobId,
    dbStatusUrl: dbTake?.provider_status_url ?? null,
    dialectPayload: dbTake?.dialect_payload,
    providerMeta: dbTake?.provider_meta,
  });

  if (pollResult.kind === 'transient') {
    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      status: 'rendering',
      transientRetryAfterMs: pollResult.transientRetryAfterMs,
      warning: isSparkTake
        ? redactSecrets(pollResult.warning, [apiKey])
        : pollResult.warning,
      normalizedError: pollResult.normalizedError,
      take: dbTake,
    });
  }

  if (pollResult.kind === 'error') {
    let sparkRefundFields: Record<string, unknown> = {};
    if (isSparkTake && dbTake?.spark_hold_id && !pollResult.normalizedError.retryable) {
      const releaseRes = await releaseSparkHoldRpc(
        dbTake.spark_hold_id,
        'upstream_poll_failed'
      );
      if (releaseRes.ok && !releaseRes.alreadySettled) {
        sparkRefundFields = {
          sparkOutcome: 'refunded',
          sparkCreditsRefunded:
            releaseRes.creditsRefunded || dbTake.spark_credits_charged || 0,
          availableCredits: releaseRes.availableCredits,
          heldCredits: releaseRes.heldCredits,
        };
      }
    }
    return NextResponse.json(
      {
        error: isSparkTake
          ? redactSecrets(pollResult.error, [apiKey])
          : pollResult.error,
        normalizedError: pollResult.normalizedError,
        ...sparkRefundFields,
      },
      { status: pollResult.httpStatus }
    );
  }

  const {
    nextStatus,
    previewVideoUrl,
    previewExpiresAt,
    errorMessage,
    normalizedError,
    requiresMediaProxy,
    inlineVideoBase64,
    inlineVideoMimeType,
  } = pollResult;
  const now = new Date().toISOString();
  const resolvedTakeId = dbTake?.id ?? (UUID_RE.test(takeId) ? takeId : null);

  if (schema0006Missing || !resolvedTakeId) {
    return NextResponse.json({
      ok: true,
      persistedToServer: false,
      migration0006Required: schema0006Missing,
      status: nextStatus,
      preview_video_url: previewVideoUrl,
      preview_expires_at: previewExpiresAt,
      error_message: errorMessage,
      ...(nextStatus === 'failed' && normalizedError ? { normalizedError } : {}),
      requiresMediaProxy,
      inlineVideoBase64,
      inlineVideoMimeType,
      interactionId: providerJobId,
      updated_at: now,
    });
  }

  const { data: updatedTakeRow, error: updateErr } = await auth.db
    .from('forge_shot_takes')
    .update({
      status: nextStatus,
      preview_video_url: previewVideoUrl,
      preview_expires_at: previewExpiresAt,
      error_message: errorMessage,
      updated_at: now,
    })
    .eq('id', resolvedTakeId)
    .eq('series_id', seriesId)
    .select('*')
    .single();

  if (updateErr) {
    if (isMissingSchemaError(updateErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        status: nextStatus,
        preview_video_url: previewVideoUrl,
        preview_expires_at: previewExpiresAt,
        error_message: errorMessage,
        ...(nextStatus === 'failed' && normalizedError ? { normalizedError } : {}),
        requiresMediaProxy,
        inlineVideoBase64,
        inlineVideoMimeType,
        interactionId: providerJobId,
        updated_at: now,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(updateErr, 'Unable to update render take status.') },
      { status: 400 }
    );
  }

  let sparkSettlementFields: Record<string, unknown> = {};
  if (nextStatus === 'succeeded' && isSparkTake && dbTake?.spark_hold_id) {
    const settleRes = await settleSparkHoldRpc(dbTake.spark_hold_id, resolvedTakeId);
    if (settleRes.ok) {
      sparkSettlementFields = {
        sparkOutcome: 'settled',
        sparkCreditsCharged: dbTake.spark_credits_charged ?? 0,
        availableCredits: settleRes.availableCredits,
        heldCredits: settleRes.heldCredits,
      };
    }
  } else if (nextStatus === 'failed' && isSparkTake && dbTake?.spark_hold_id) {
    const releaseRes = await releaseSparkHoldRpc(
      dbTake.spark_hold_id,
      'upstream_render_failed'
    );
    if (releaseRes.ok && !releaseRes.alreadySettled) {
      sparkSettlementFields = {
        sparkOutcome: 'refunded',
        sparkCreditsRefunded:
          releaseRes.creditsRefunded || dbTake.spark_credits_charged || 0,
        availableCredits: releaseRes.availableCredits,
        heldCredits: releaseRes.heldCredits,
      };
    }
  }

  const normalizedUpdatedTake = normalizeTakeRow(updatedTakeRow);
  const parentShotCardId = normalizedUpdatedTake?.shot_card_id ?? dbTake?.shot_card_id ?? null;

  if (nextStatus === 'succeeded' && parentShotCardId && UUID_RE.test(parentShotCardId)) {
    const { error: shotStatusErr } = await auth.db
      .from('forge_shot_cards')
      .update({
        render_status: 'rendered',
        updated_at: now,
      })
      .eq('id', parentShotCardId)
      .eq('series_id', seriesId)
      .in('render_status', ['planned', 'keyframed']);

    if (shotStatusErr && !isMissingSchemaError(shotStatusErr)) {
      console.warn(
        '[api/forge/render/status] unable to advance parent shot render_status:',
        shotStatusErr.message
      );
    }
  }

  let finalTake: ForgeShotTake | null = normalizedUpdatedTake;
  if (
    nextStatus === 'succeeded' &&
    isR2VaultConfigured() &&
    parentShotCardId &&
    UUID_RE.test(parentShotCardId) &&
    finalTake &&
    !(finalTake.storage_status === 'r2_synced' && finalTake.r2_object_key)
  ) {
    try {
      const videoAsset = await downloadRenderedVideoForVault({
        inlineVideoBase64,
        inlineVideoMimeType,
        previewVideoUrl,
        apiKey,
      });
      if (videoAsset) {
        let adminClient: ReturnType<typeof createAdminClient> | null = null;
        try {
          adminClient = createAdminClient();
        } catch (adminErr) {
          console.warn(
            '[api/forge/render/status] admin client unavailable for R2 outbox drain:',
            adminErr
          );
        }

        const archiveRes = await archiveTakeBinaryToR2Vault({
          db: auth.db,
          supabaseAdmin: adminClient,
          userId: auth.user.id,
          seriesId,
          shotId: parentShotCardId,
          takeId: resolvedTakeId,
          mp4Bytes: videoAsset.bytes,
          contentType: videoAsset.contentType,
          autoPruneOtherTakes: false,
        });

        if (archiveRes.ok) {
          finalTake = {
            ...finalTake,
            r2_object_key: archiveRes.r2ObjectKey,
            r2_size_bytes: archiveRes.r2SizeBytes,
            r2_sha256: archiveRes.r2Sha256,
            r2_synced_at: archiveRes.r2SyncedAt,
            storage_status: 'r2_synced',
            r2PlaybackUrl: archiveRes.r2PlaybackUrl,
          };
        } else {
          console.warn(
            '[api/forge/render/status] non-fatal R2 archive skipped:',
            archiveRes.error ?? 'archive failed'
          );
        }
      }
    } catch (r2Err) {
      console.warn(
        '[api/forge/render/status] non-fatal R2 archive error:',
        redactSecrets(r2Err instanceof Error ? r2Err.message : 'R2 archive error', [apiKey])
      );
    }
  } else if (finalTake) {
    finalTake = hydrateTakesWithR2PlaybackUrls([finalTake])[0] ?? finalTake;
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0006Required: false,
    status: nextStatus,
    preview_video_url: previewVideoUrl,
    preview_expires_at: previewExpiresAt,
    error_message: errorMessage,
    ...(nextStatus === 'failed' && normalizedError ? { normalizedError } : {}),
    ...sparkSettlementFields,
    requiresMediaProxy,
    inlineVideoBase64,
    inlineVideoMimeType,
    interactionId: providerJobId,
    ...(finalTake?.r2PlaybackUrl
      ? {
          r2PlaybackUrl: finalTake.r2PlaybackUrl,
          r2_object_key: finalTake.r2_object_key ?? null,
          r2_size_bytes: finalTake.r2_size_bytes ?? null,
          storage_status: finalTake.storage_status ?? 'r2_synced',
        }
      : {}),
    take: finalTake,
  });
}
