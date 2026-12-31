import { NextRequest, NextResponse } from 'next/server';
import { redactSecrets } from '@/lib/forge/byok-crypto';
import {
  isValidPosterDataUrl,
  MAX_PERSISTED_POSTER_CHARS,
} from '@/lib/forge/gemini-omni-protocol';
import { detectShotMediumTag } from '@/lib/forge/odin-directory-guardrails';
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
  verifyEpisodePlanBelongsToSeries,
} from '@/lib/forge/ownership';
import {
  hydrateTakesWithR2PlaybackUrls,
  normalizeTakeR2Fields,
  pruneSupersededShotTakes,
  purgeR2KeysAndDrainOutbox,
} from '@/lib/forge/r2-vault-service';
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
import { isSafeExternalHttpUrl, parseVideoUrl } from '@/lib/video/providers';

const VALID_EXECUTION_MODES = new Set<OdinExecutionMode>([
  'launchpad',
  'byok_api',
  'manual_embed',
]);

const VALID_TAKE_STATUSES = new Set<OdinTakeStatus>([
  'awaiting_external',
  'queued',
  'rendering',
  'succeeded',
  'failed',
]);

const VALID_TAKE_EDIT_MODES = new Set<OdinTakeEditMode>([
  'fresh_generate',
  'surgical_edit',
  'extend',
]);

function normalizeTakeEditMode(raw: unknown): OdinTakeEditMode {
  const clean = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return VALID_TAKE_EDIT_MODES.has(clean as OdinTakeEditMode)
    ? (clean as OdinTakeEditMode)
    : 'fresh_generate';
}

const VALID_VIDEO_PROVIDERS = new Set<VideoProvider>([
  'youtube',
  'vimeo',
  'bunny_stream',
]);

function isOdinPlatformSlug(val: unknown): val is OdinPlatformSlug {
  return (
    typeof val === 'string' &&
    Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, val)
  );
}

function sanitizeDialectPayload(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {};
  const result: Record<string, string> = {};
  const entries = Object.entries(raw);
  for (let i = 0; i < entries.length && Object.keys(result).length < 32; i += 1) {
    const [key, value] = entries[i];
    const cleanKey = key.trim().slice(0, 80);
    if (!cleanKey) continue;
    if (cleanKey === 'posterDataUrl') {
      if (isValidPosterDataUrl(value)) {
        result[cleanKey] = value;
      }
      continue;
    }
    if (typeof value === 'string') {
      result[cleanKey] = value.trim().slice(0, 1000);
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      result[cleanKey] = String(value);
    }
  }
  return result;
}

function parseBunnyStreamUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.hostname.toLowerCase() !== 'iframe.mediadelivery.net') {
      return null;
    }
    const segments = parsed.pathname.split('/').filter(Boolean);
    if ((segments[0] === 'embed' || segments[0] === 'play') && segments[1] && segments[2]) {
      return `${segments[1]}/${segments[2]}`;
    }
    return null;
  } catch (err) {
    void err;
    return null;
  }
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID_RE = /^\d{5,15}$/;
const BUNNY_ID_RE = /^[A-Za-z0-9-]+\/[A-Za-z0-9-]+$/;

function isValidProviderExternalId(provider: VideoProvider, id: string): boolean {
  if (provider === 'youtube') return YOUTUBE_ID_RE.test(id);
  if (provider === 'vimeo') return VIMEO_ID_RE.test(id);
  if (provider === 'bunny_stream') return BUNNY_ID_RE.test(id);
  return false;
}

function resolveVideoSource(input: {
  videoUrl: string;
  explicitProvider: unknown;
  explicitExternalId: unknown;
}):
  | {
      ok: true;
      embed_provider: VideoProvider | null;
      embed_external_id: string | null;
      preview_video_url: string | null;
    }
  | { ok: false; error: string } {
  const providerRaw =
    typeof input.explicitProvider === 'string' ? input.explicitProvider.trim() : '';
  const externalIdRaw =
    typeof input.explicitExternalId === 'string' ? input.explicitExternalId.trim().slice(0, 200) : '';

  if (
    providerRaw &&
    VALID_VIDEO_PROVIDERS.has(providerRaw as VideoProvider) &&
    externalIdRaw
  ) {
    if (!isValidProviderExternalId(providerRaw as VideoProvider, externalIdRaw)) {
      return {
        ok: false,
        error: `Invalid external video ID format for provider "${providerRaw}".`,
      };
    }
    return {
      ok: true,
      embed_provider: providerRaw as VideoProvider,
      embed_external_id: externalIdRaw,
      preview_video_url: null,
    };
  }

  const urlTrimmed = input.videoUrl.trim();
  if (!urlTrimmed) {
    return {
      ok: true,
      embed_provider: null,
      embed_external_id: null,
      preview_video_url: null,
    };
  }

  const parsedEmbed = parseVideoUrl(urlTrimmed);
  if (parsedEmbed) {
    return {
      ok: true,
      embed_provider: parsedEmbed.provider,
      embed_external_id: parsedEmbed.externalId,
      preview_video_url: null,
    };
  }

  const bunnyId = parseBunnyStreamUrl(urlTrimmed);
  if (bunnyId) {
    return {
      ok: true,
      embed_provider: 'bunny_stream',
      embed_external_id: bunnyId,
      preview_video_url: null,
    };
  }

  if (isSafeExternalHttpUrl(urlTrimmed)) {
    return {
      ok: true,
      embed_provider: null,
      embed_external_id: null,
      preview_video_url: urlTrimmed.slice(0, 2000),
    };
  }

  return {
    ok: false,
    error: 'Video link must be a valid YouTube, Vimeo, Bunny Stream, or HTTP/HTTPS preview URL.',
  };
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

function normalizeShotTakeRow(raw: unknown): ForgeShotTake | null {
  if (!isRecord(raw)) return null;
  const id = trimText(raw.id, 64);
  const seriesId = trimText(raw.series_id, 64);
  if (!id || !seriesId) return null;

  const platformRaw = trimText(raw.platform_slug, 40).toLowerCase();
  const platformSlug: OdinPlatformSlug = isOdinPlatformSlug(platformRaw)
    ? platformRaw
    : normalizeTargetModelToPlatformSlug(platformRaw);

  const modeRaw = trimText(raw.execution_mode, 32) as OdinExecutionMode;
  const executionMode: OdinExecutionMode = VALID_EXECUTION_MODES.has(modeRaw)
    ? modeRaw
    : 'launchpad';

  const statusRaw = trimText(raw.status, 32) as OdinTakeStatus;
  const status: OdinTakeStatus = VALID_TAKE_STATUSES.has(statusRaw)
    ? statusRaw
    : 'queued';

  const embedProviderRaw = trimText(raw.embed_provider, 32) as VideoProvider;
  const embedProvider: VideoProvider | null = VALID_VIDEO_PROVIDERS.has(embedProviderRaw)
    ? embedProviderRaw
    : null;

  const now = new Date().toISOString();
  const durationNum =
    raw.duration_seconds !== null && raw.duration_seconds !== undefined
      ? clampNumber(raw.duration_seconds, 0.5, 120, 5, 1)
      : null;
  const costNum =
    raw.estimated_cost_usd !== null && raw.estimated_cost_usd !== undefined
      ? clampNumber(raw.estimated_cost_usd, 0, 999, 0, 3)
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
    duration_seconds: durationNum,
    estimated_cost_usd: costNum,
    is_winning_take: Boolean(raw.is_winning_take),
    selection_rationale: trimText(raw.selection_rationale, 1000),
    error_message: raw.error_message
      ? redactSecrets(trimText(raw.error_message, 500))
      : null,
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

async function verifyParentTakeOwnership(params: {
  db: Parameters<typeof authorizeForgeSeriesAccess>[0] extends string
    ? ReturnType<typeof createAdminClient>
    : never;
  fallbackDb: NonNullable<ReturnType<typeof createAdminClient>>;
  parentTakeId: string;
  seriesId: string;
}): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  const reader = params.db ?? params.fallbackDb;
  const { data: parentRow, error: parentErr } = await reader
    .from('forge_shot_takes')
    .select('id, series_id')
    .eq('id', params.parentTakeId)
    .maybeSingle();

  if (parentErr) {
    if (isMissingSchemaError(parentErr)) {
      return { ok: true };
    }
    return {
      ok: false,
      response: NextResponse.json(
        { error: getReadableSupabaseError(parentErr, 'Unable to verify parent take.') },
        { status: 400 }
      ),
    };
  }
  if (!parentRow || typeof parentRow !== 'object') {
    return {
      ok: false,
      response: NextResponse.json({ error: 'Parent take not found.' }, { status: 404 }),
    };
  }
  const rowSeriesId =
    'series_id' in parentRow && typeof parentRow.series_id === 'string'
      ? parentRow.series_id
      : '';
  if (rowSeriesId !== params.seriesId) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Parent take belongs to a different series.' },
        { status: 403 }
      ),
    };
  }
  return { ok: true };
}

export async function GET(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const searchParams = request.nextUrl.searchParams;
  const seriesId = searchParams.get('seriesId')?.trim() ?? '';
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const shotCardId = (
    searchParams.get('shotCardId') ??
    searchParams.get('shot_card_id') ??
    ''
  ).trim();

  if (shotCardId && !UUID_RE.test(shotCardId)) {
    const { error: probeError } = await auth.db
      .from('forge_shot_takes')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      return NextResponse.json({
        ok: true,
        takes: [] as ForgeShotTake[],
        schema0006Applied: false,
      });
    }

    return NextResponse.json({
      ok: true,
      takes: [] as ForgeShotTake[],
      schema0006Applied: true,
    });
  }

  let query = auth.db
    .from('forge_shot_takes')
    .select('*')
    .eq('series_id', seriesId);

  if (shotCardId) {
    query = query.eq('shot_card_id', shotCardId);
  }

  const { data, error } = await query
    .order('take_number', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error)) {
      return NextResponse.json({
        ok: true,
        takes: [] as ForgeShotTake[],
        schema0006Applied: false,
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(error, 'Unable to load shot takes.') },
      { status: 400 }
    );
  }

  const takes = (data ?? [])
    .map((row) => normalizeShotTakeRow(row))
    .filter((item): item is ForgeShotTake => item !== null);

  try {
    await purgeR2KeysAndDrainOutbox({
      supabaseAdmin: createAdminClient(),
      db: auth.db,
      seriesId,
    });
  } catch (err) {
    console.warn(
      '[api/forge/takes GET] R2 outbox drain warning:',
      redactSecrets(err instanceof Error ? err.message : 'R2 outbox drain failed')
    );
  }

  return NextResponse.json({
    ok: true,
    takes: hydrateTakesWithR2PlaybackUrls(takes),
    schema0006Applied: true,
  });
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

  const shotCardIdRaw = trimText(body.shotCardId ?? body.shot_card_id, 64) || null;
  let episodePlanIdRaw = trimText(body.episodePlanId ?? body.episode_plan_id, 64) || null;

  const rawPlatform = trimText(
    body.platformSlug ?? body.platform_slug ?? body.targetModel ?? body.target_model,
    60
  ).toLowerCase();
  const platformSlug: OdinPlatformSlug = isOdinPlatformSlug(rawPlatform)
    ? rawPlatform
    : normalizeTargetModelToPlatformSlug(rawPlatform);

  const rawVideoUrl = trimText(
    body.videoUrl ??
      body.video_url ??
      body.embedUrl ??
      body.embed_url ??
      body.previewVideoUrl ??
      body.preview_video_url,
    2000
  );

  const rawMode = trimText(body.executionMode ?? body.execution_mode, 32);
  let executionMode: OdinExecutionMode = 'launchpad';
  if (rawMode) {
    if (!VALID_EXECUTION_MODES.has(rawMode as OdinExecutionMode)) {
      return NextResponse.json(
        { error: 'executionMode must be launchpad, byok_api, or manual_embed.' },
        { status: 400 }
      );
    }
    executionMode = rawMode as OdinExecutionMode;
  } else if (rawVideoUrl) {
    executionMode = 'manual_embed';
  }

  const resolvedVideo = resolveVideoSource({
    videoUrl: rawVideoUrl,
    explicitProvider: body.embedProvider ?? body.embed_provider,
    explicitExternalId: body.embedExternalId ?? body.embed_external_id,
  });

  if (!resolvedVideo.ok) {
    return NextResponse.json({ error: resolvedVideo.error }, { status: 400 });
  }

  const hasVideo = Boolean(
    resolvedVideo.embed_external_id || resolvedVideo.preview_video_url
  );
  if (executionMode === 'manual_embed' && !hasVideo) {
    return NextResponse.json(
      { error: 'Paste a YouTube, Vimeo, Bunny Stream, or HTTPS preview link to log a take.' },
      { status: 400 }
    );
  }

  const rawStatus = trimText(body.status, 32);
  let status: OdinTakeStatus;
  if (rawStatus) {
    if (!VALID_TAKE_STATUSES.has(rawStatus as OdinTakeStatus)) {
      return NextResponse.json({ error: 'Invalid take status value.' }, { status: 400 });
    }
    status = rawStatus as OdinTakeStatus;
  } else if (hasVideo) {
    status = 'succeeded';
  } else if (executionMode === 'launchpad') {
    status = 'awaiting_external';
  } else {
    status = 'queued';
  }

  const compiledPrompt = trimText(body.compiledPrompt ?? body.compiled_prompt, 8000);
  const baseDialectPayload = sanitizeDialectPayload(body.dialectPayload ?? body.dialect_payload);
  const rawParentTakeId = trimText(body.parentTakeId ?? body.parent_take_id, 64);
  if (rawParentTakeId && !UUID_RE.test(rawParentTakeId)) {
    return NextResponse.json(
      { error: 'parentTakeId must be a valid UUID when provided.' },
      { status: 400 }
    );
  }
  const parentTakeId = rawParentTakeId || null;
  if (parentTakeId) {
    const parentCheck = await verifyParentTakeOwnership({
      db: createAdminClient(),
      fallbackDb: auth.db,
      parentTakeId,
      seriesId: auth.series.id,
    });
    if (!parentCheck.ok) return parentCheck.response;
  }
  const editMode = normalizeTakeEditMode(body.editMode ?? body.edit_mode);
  const editInstruction = optionalText(
    body.editInstruction ?? body.edit_instruction,
    1500
  );
  const dialectPayload: Record<string, string> = {
    ...baseDialectPayload,
    ...(parentTakeId ? { _parentTakeId: parentTakeId } : {}),
    ...(editMode !== 'fresh_generate' ? { _editMode: editMode } : {}),
    ...(editInstruction ? { _editInstruction: editInstruction.slice(0, 1000) } : {}),
  };
  const durationSeconds =
    body.durationSeconds !== undefined || body.duration_seconds !== undefined
      ? clampNumber(body.durationSeconds ?? body.duration_seconds, 0.5, 120, 5, 1)
      : null;
  const estimatedCostUsd =
    body.estimatedCostUsd !== undefined || body.estimated_cost_usd !== undefined
      ? clampNumber(body.estimatedCostUsd ?? body.estimated_cost_usd, 0, 999, 0, 3)
      : durationSeconds !== null
        ? Number((ODIN_PLATFORM_SPECS[platformSlug].typicalUsdPerSecond * durationSeconds).toFixed(3))
        : null;

  const selectionRationale = trimText(
    body.selectionRationale ?? body.selection_rationale,
    1000
  );
  const previewExpiresAt =
    optionalText(body.previewExpiresAt ?? body.preview_expires_at, 64) ??
    (resolvedVideo.preview_video_url
      ? new Date(Date.now() + 48 * 3600 * 1000).toISOString()
      : null);

  const isSequenceMasterTake = Boolean(
    body.is_sequence_master_take ?? body.isSequenceMasterTake
  );
  const coveredShotIds = filterUuidArray(body.covered_shot_ids ?? body.coveredShotIds);
  const beatTimecodesJson = sanitizeBeatTimecodes(
    body.beat_timecodes_json ?? body.beatTimecodesJson ?? body.beatTimecodes
  );

  const now = new Date().toISOString();
  const buildSyntheticTake = (takeNumber: number): ForgeShotTake => ({
    id: `local-take-${crypto.randomUUID()}`,
    shot_card_id: shotCardIdRaw,
    series_id: seriesId,
    episode_plan_id: episodePlanIdRaw,
    take_number: takeNumber,
    platform_slug: platformSlug,
    execution_mode: executionMode,
    compiled_prompt: compiledPrompt,
    dialect_payload: dialectPayload,
    provider_job_id: null,
    provider_status_url: null,
    status,
    preview_video_url: resolvedVideo.preview_video_url,
    preview_expires_at: previewExpiresAt,
    embed_provider: resolvedVideo.embed_provider,
    embed_external_id: resolvedVideo.embed_external_id,
    duration_seconds: durationSeconds,
    estimated_cost_usd: estimatedCostUsd,
    is_winning_take: false,
    selection_rationale: selectionRationale,
    error_message: null,
    billing_mode: 'byok',
    spark_credits_charged: 0,
    spark_hold_id: null,
    parent_take_id: parentTakeId,
    edit_mode: editMode,
    edit_instruction: editInstruction,
    is_sequence_master_take: isSequenceMasterTake,
    covered_shot_ids: coveredShotIds,
    beat_timecodes_json: beatTimecodesJson,
    created_at: now,
    updated_at: now,
  });

  // Verify episode plan ownership if UUID provided
  let dbEpisodePlanId: string | null = null;
  if (episodePlanIdRaw && UUID_RE.test(episodePlanIdRaw)) {
    const belongs = await verifyEpisodePlanBelongsToSeries(
      auth.db,
      episodePlanIdRaw,
      seriesId
    );
    if (!belongs) {
      return NextResponse.json(
        { error: 'Episode plan does not belong to this series.' },
        { status: 403 }
      );
    }
    const { data: planProbe, error: planProbeErr } = await auth.db
      .from('forge_episode_plans')
      .select('id')
      .eq('id', episodePlanIdRaw)
      .maybeSingle();
    if (!planProbeErr && planProbe) {
      dbEpisodePlanId = episodePlanIdRaw;
    }
  }

  // Verify shot card ownership if UUID provided
  let dbShotCardId: string | null = null;
  if (shotCardIdRaw && UUID_RE.test(shotCardIdRaw)) {
    const { data: shotRow, error: shotLookupErr } = await auth.db
      .from('forge_shot_cards')
      .select('id, series_id, episode_plan_id')
      .eq('id', shotCardIdRaw)
      .maybeSingle();

    if (shotLookupErr) {
      if (isMissingSchemaError(shotLookupErr)) {
        const synthetic = buildSyntheticTake(
          clampNumber(Number(body.existingTakeCount ?? 0) + 1, 1, 50, 1)
        );
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0006Required: true,
          take: synthetic,
        });
      }
      return NextResponse.json(
        { error: getReadableSupabaseError(shotLookupErr, 'Unable to verify shot card.') },
        { status: 400 }
      );
    }

    if (!shotRow) {
      return NextResponse.json(
        { error: 'Shot card not found in this series.' },
        { status: 404 }
      );
    }

    const typedShot = shotRow as {
      id: string;
      series_id: string;
      episode_plan_id: string | null;
    };
    if (typedShot.series_id !== seriesId) {
      return NextResponse.json(
        { error: 'Shot card belongs to a different series.' },
        { status: 403 }
      );
    }
    dbShotCardId = typedShot.id;
    if (!dbEpisodePlanId && typedShot.episode_plan_id) {
      dbEpisodePlanId = typedShot.episode_plan_id;
      episodePlanIdRaw = typedShot.episode_plan_id;
    }
  }

  // Compute next take_number
  let maxQuery = auth.db
    .from('forge_shot_takes')
    .select('take_number')
    .eq('series_id', seriesId);

  maxQuery = dbShotCardId
    ? maxQuery.eq('shot_card_id', dbShotCardId)
    : maxQuery.is('shot_card_id', null);

  const { data: latestTakes, error: latestErr } = await maxQuery
    .order('take_number', { ascending: false })
    .limit(1);

  if (latestErr) {
    if (isMissingSchemaError(latestErr)) {
      const synthetic = buildSyntheticTake(
        clampNumber(Number(body.existingTakeCount ?? 0) + 1, 1, 50, 1)
      );
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        take: synthetic,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(latestErr, 'Unable to determine take number.') },
      { status: 400 }
    );
  }

  const currentMax =
    Array.isArray(latestTakes) && latestTakes.length > 0
      ? Number((latestTakes[0] as { take_number: number }).take_number) || 0
      : 0;

  if (currentMax >= 50) {
    return NextResponse.json(
      {
        error:
          'Take Bin cap (50 takes per shot) reached. Delete an older take before logging a new one.',
      },
      { status: 400 }
    );
  }

  const nextTakeNumber = Math.max(1, currentMax + 1);

  const baseInsertPayload = {
    shot_card_id: dbShotCardId,
    series_id: seriesId,
    episode_plan_id: dbEpisodePlanId,
    take_number: nextTakeNumber,
    platform_slug: platformSlug,
    execution_mode: executionMode,
    compiled_prompt: compiledPrompt,
    dialect_payload: dialectPayload,
    status,
    preview_video_url: resolvedVideo.preview_video_url,
    preview_expires_at: previewExpiresAt,
    embed_provider: resolvedVideo.embed_provider,
    embed_external_id: resolvedVideo.embed_external_id,
    duration_seconds: durationSeconds,
    estimated_cost_usd: estimatedCostUsd,
    is_winning_take: false,
    selection_rationale: selectionRationale,
    updated_at: now,
  };

  const with0020InsertPayload = {
    ...baseInsertPayload,
    parent_take_id: parentTakeId,
    edit_mode: editMode,
    edit_instruction: editInstruction,
  };

  let migration0021Required = false;
  let { data: inserted, error: insertErr } = await auth.db
    .from('forge_shot_takes')
    .insert({
      ...with0020InsertPayload,
      is_sequence_master_take: isSequenceMasterTake,
      covered_shot_ids: coveredShotIds,
      beat_timecodes_json: beatTimecodesJson,
    })
    .select('*')
    .single();

  if (insertErr && isMissingColumnError(insertErr)) {
    migration0021Required = true;
    const pre0021Res = await auth.db
      .from('forge_shot_takes')
      .insert(with0020InsertPayload)
      .select('*')
      .single();
    inserted = pre0021Res.data;
    insertErr = pre0021Res.error;
  }

  if (insertErr && isMissingColumnError(insertErr)) {
    const retryRes = await auth.db
      .from('forge_shot_takes')
      .insert(baseInsertPayload)
      .select('*')
      .single();
    inserted = retryRes.data;
    insertErr = retryRes.error;
  }

  if (insertErr) {
    if (isMissingSchemaError(insertErr)) {
      const synthetic = buildSyntheticTake(nextTakeNumber);
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        migration0021Required,
        take: synthetic,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(insertErr, 'Unable to log take.') },
      { status: 400 }
    );
  }

  const normalizedTake = normalizeShotTakeRow(inserted);
  const responseTake =
    normalizedTake && migration0021Required
      ? {
          ...normalizedTake,
          is_sequence_master_take: isSequenceMasterTake,
          covered_shot_ids: coveredShotIds,
          beat_timecodes_json: beatTimecodesJson,
        }
      : normalizedTake;

  return NextResponse.json(
    {
      ok: true,
      persistedToServer: true,
      migration0006Required: false,
      migration0021Required,
      take: responseTake ? hydrateTakesWithR2PlaybackUrls([responseTake])[0] : null,
    },
    { status: 201 }
  );
}

export async function PATCH(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const takeId = trimText(body.takeId ?? body.id, 64);
  if (!takeId) {
    return NextResponse.json({ error: 'takeId is required.' }, { status: 400 });
  }

  const action = trimText(body.action, 48);
  const now = new Date().toISOString();

  // Pre-0006 / local synthetic take handling
  if (!UUID_RE.test(takeId)) {
    const { error: probeErr } = await auth.db
      .from('forge_shot_takes')
      .select('id')
      .limit(1);

    if (probeErr && isMissingSchemaError(probeErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        takeId,
        shotLocked: action === 'promote_winning_take',
      });
    }

    return NextResponse.json(
      { error: 'A valid takeId UUID is required.' },
      { status: 400 }
    );
  }

  const { data: existingTakeRow, error: lookupErr } = await auth.db
    .from('forge_shot_takes')
    .select('*')
    .eq('id', takeId)
    .eq('series_id', seriesId)
    .maybeSingle();

  if (lookupErr) {
    if (isMissingSchemaError(lookupErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        takeId,
        shotLocked: action === 'promote_winning_take',
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(lookupErr, 'Unable to look up take.') },
      { status: 400 }
    );
  }

  const existingTake = normalizeShotTakeRow(existingTakeRow);
  if (!existingTake) {
    return NextResponse.json(
      { error: 'Take not found in this series.' },
      { status: 404 }
    );
  }

  if (action === 'promote_winning_take') {
    const requestedShotId = trimText(body.shotCardId ?? body.shot_card_id, 64) || null;
    const targetShotCardId = existingTake.shot_card_id ?? requestedShotId;

    if (
      existingTake.shot_card_id &&
      requestedShotId &&
      existingTake.shot_card_id !== requestedShotId
    ) {
      return NextResponse.json(
        { error: 'Take does not belong to the specified shotCardId.' },
        { status: 403 }
      );
    }

    const selectionRationale = trimText(
      body.selectionRationale ?? body.selection_rationale ?? existingTake.selection_rationale,
      1000
    );

    if (targetShotCardId && UUID_RE.test(targetShotCardId)) {
      const { error: unsetErr } = await auth.db
        .from('forge_shot_takes')
        .update({ is_winning_take: false, updated_at: now })
        .eq('series_id', seriesId)
        .eq('shot_card_id', targetShotCardId)
        .neq('id', takeId);

      if (unsetErr && !isMissingSchemaError(unsetErr)) {
        return NextResponse.json(
          { error: getReadableSupabaseError(unsetErr, 'Unable to clear previous winning take.') },
          { status: 400 }
        );
      }
    }

    const { data: promotedRow, error: promoteErr } = await auth.db
      .from('forge_shot_takes')
      .update({
        is_winning_take: true,
        selection_rationale: selectionRationale,
        updated_at: now,
      })
      .eq('id', takeId)
      .eq('series_id', seriesId)
      .select('*')
      .single();

    if (promoteErr) {
      if (isMissingSchemaError(promoteErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0006Required: true,
          shotLocked: false,
        });
      }
      return NextResponse.json(
        { error: getReadableSupabaseError(promoteErr, 'Unable to promote winning take.') },
        { status: 400 }
      );
    }

    // Best-effort empirical win-rate loop: credit applied Eye of Odin Runes once per take crown
    if (!existingTake.is_winning_take) {
      const rawAppliedIds = existingTake.dialect_payload?.appliedRuneIds ?? '';
      const appliedIds = Array.from(
        new Set(
          rawAppliedIds
            .split(',')
            .map((part) => part.trim())
            .filter((part) => UUID_RE.test(part))
        )
      ).slice(0, 10);

      if (appliedIds.length > 0) {
        const admin = createAdminClient();
        if (admin) {
          try {
            for (const runeId of appliedIds) {
              const { data: runeRow, error: fetchRuneErr } = await admin
                .from('odin_knowledge_directory')
                .select('id, scope, status, owner_user_id, crowned_count')
                .eq('id', runeId)
                .maybeSingle();

              if (fetchRuneErr) {
                if (isMissingSchemaError(fetchRuneErr)) break;
                console.warn(
                  '[api/forge/takes] Odin Rune crown read warning:',
                  fetchRuneErr.message
                );
                continue;
              }
              if (!runeRow || !isRecord(runeRow)) continue;
              if (runeRow.status !== 'active') continue;
              if (runeRow.scope !== 'global' && runeRow.owner_user_id !== auth.user.id) continue;

              const currentCrowned = clampNumber(runeRow.crowned_count, 0, 1_000_000, 0);
              const { error: incErr } = await admin
                .from('odin_knowledge_directory')
                .update({
                  crowned_count: currentCrowned + 1,
                  updated_at: now,
                })
                .eq('id', runeId);

              if (incErr && !isMissingSchemaError(incErr)) {
                console.warn(
                  '[api/forge/takes] Odin Rune crown increment warning:',
                  incErr.message
                );
              }
            }
          } catch (err) {
            console.warn(
              '[api/forge/takes] best-effort Odin Rune crown update skipped:',
              redactSecrets(err instanceof Error ? err.message : 'crown error')
            );
          }
        }
      }
    }

    // Best-effort Phase 19 Odin Cortex v3 preference-pair capture & Shot DNA win_count bump
    {
      const admin = createAdminClient();
      if (admin) {
        try {
          let rejectedTakeCount = 0;
          if (targetShotCardId && UUID_RE.test(targetShotCardId)) {
            const { count: siblingCount, error: siblingErr } = await auth.db
              .from('forge_shot_takes')
              .select('id', { count: 'exact', head: true })
              .eq('series_id', seriesId)
              .eq('shot_card_id', targetShotCardId)
              .neq('id', takeId);
            if (!siblingErr && typeof siblingCount === 'number') {
              rejectedTakeCount = siblingCount;
            }
          }

          const promotedTake = normalizeShotTakeRow(promotedRow) ?? existingTake;
          const mediumTag = detectShotMediumTag({
            visualPrompt: promotedTake.compiled_prompt,
            targetModel: promotedTake.platform_slug,
            seriesGenres: Array.isArray(auth.series.genre_tags) ? auth.series.genre_tags : [],
          });
          const motionBlueprintSlug =
            optionalText(promotedTake.dialect_payload?.motionBlueprintSlug, 100) ?? null;

          const { error: prefErr } = await admin.from('odin_take_preference_pairs').upsert(
            {
              series_id: seriesId,
              shot_id: targetShotCardId && UUID_RE.test(targetShotCardId) ? targetShotCardId : null,
              user_id: auth.user.id,
              engine_slug: promotedTake.platform_slug,
              medium_tag: mediumTag,
              motion_blueprint_slug: motionBlueprintSlug,
              winning_take_id: takeId,
              rejected_take_count: rejectedTakeCount,
              compiler_signature:
                promotedTake.compiler_signature ??
                optionalText(promotedTake.dialect_payload?.compilerSignature, 64) ??
                null,
              shot_context_json: {
                tempoPacing: promotedTake.dialect_payload?.tempoPacing ?? 'balanced',
                durationSeconds: promotedTake.duration_seconds,
                aspectRatio: auth.series.primary_aspect_ratio ?? null,
                selectionRationale,
              },
            },
            { onConflict: 'shot_id,winning_take_id' }
          );

          if (prefErr && !isMissingSchemaError(prefErr)) {
            console.warn(
              '[api/forge/takes] Odin preference pair upsert warning:',
              prefErr.message
            );
          }

          if (!existingTake.is_winning_take) {
            const rawDnaSlugs = existingTake.dialect_payload?.appliedShotDnaSlugs ?? '';
            const dnaSlugs = Array.from(
              new Set(
                rawDnaSlugs
                  .split(',')
                  .map((s) => s.trim())
                  .filter((s) => s.length >= 2 && s.length <= 80)
              )
            ).slice(0, 8);

            for (const slug of dnaSlugs) {
              const { data: dnaRow, error: dnaReadErr } = await admin
                .from('odin_shot_dna_memory')
                .select('id, status, win_count, sample_count')
                .eq('slug', slug)
                .maybeSingle();

              if (dnaReadErr) {
                if (isMissingSchemaError(dnaReadErr)) break;
                console.warn(
                  '[api/forge/takes] Shot DNA read warning:',
                  dnaReadErr.message
                );
                continue;
              }
              if (
                !dnaRow ||
                !isRecord(dnaRow) ||
                typeof dnaRow.id !== 'string' ||
                dnaRow.status !== 'active'
              ) {
                continue;
              }

              const currentWins = clampNumber(dnaRow.win_count, 0, 1_000_000, 0);
              const currentSamples = clampNumber(dnaRow.sample_count, 0, 1_000_000, 0);
              const nextWins = currentWins + 1;
              const { error: dnaUpdateErr } = await admin
                .from('odin_shot_dna_memory')
                .update({
                  win_count: nextWins,
                  sample_count: Math.max(currentSamples + 1, nextWins),
                  updated_at: now,
                })
                .eq('id', dnaRow.id);

              if (dnaUpdateErr && !isMissingSchemaError(dnaUpdateErr)) {
                console.warn(
                  '[api/forge/takes] Shot DNA win_count update warning:',
                  dnaUpdateErr.message
                );
              }
            }
          }
        } catch (err) {
          console.warn(
            '[api/forge/takes] best-effort Odin Cortex preference capture skipped:',
            redactSecrets(err instanceof Error ? err.message : 'preference error')
          );
        }
      }
    }

    let shotLocked = false;
    let migration0005Required = false;

    if (targetShotCardId && UUID_RE.test(targetShotCardId)) {
      const { error: lockShotErr } = await auth.db
        .from('forge_shot_cards')
        .update({
          render_status: 'locked',
          updated_at: now,
        })
        .eq('id', targetShotCardId)
        .eq('series_id', seriesId);

      if (lockShotErr) {
        if (isMissingSchemaError(lockShotErr)) {
          migration0005Required = true;
        } else {
          console.warn('[api/forge/takes] unable to lock parent shot card:', lockShotErr.message);
        }
      } else {
        shotLocked = true;
      }
    }

    let shouldAutoPrune = true;
    if (typeof body.autoPruneTakes === 'boolean') {
      shouldAutoPrune = body.autoPruneTakes;
    } else if (typeof body.auto_prune_takes === 'boolean') {
      shouldAutoPrune = body.auto_prune_takes;
    } else if (
      existingTake.episode_plan_id &&
      UUID_RE.test(existingTake.episode_plan_id)
    ) {
      const { data: planRow, error: planErr } = await auth.db
        .from('forge_episode_plans')
        .select('auto_prune_takes')
        .eq('id', existingTake.episode_plan_id)
        .eq('series_id', seriesId)
        .maybeSingle();

      if (planErr) {
        if (!isMissingColumnError(planErr) && !isMissingSchemaError(planErr)) {
          console.warn(
            '[api/forge/takes PATCH] auto_prune_takes lookup warning:',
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

    let prunedTakeIds: string[] = [];
    let deletedR2Count = 0;
    if (shouldAutoPrune && targetShotCardId && UUID_RE.test(targetShotCardId)) {
      try {
        const pruneRes = await pruneSupersededShotTakes({
          db: auth.db,
          supabaseAdmin: createAdminClient(),
          seriesId,
          shotId: targetShotCardId,
          keepTakeId: takeId,
        });
        prunedTakeIds = pruneRes.prunedTakeIds;
        deletedR2Count = pruneRes.deletedR2Count;
      } catch (err) {
        console.warn(
          '[api/forge/takes PATCH] prune superseded takes warning:',
          redactSecrets(err instanceof Error ? err.message : 'prune failed')
        );
      }
    }

    const promotedNormalized = normalizeShotTakeRow(promotedRow);
    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      migration0006Required: false,
      ...(migration0005Required ? { migration0005Required: true } : {}),
      shotLocked,
      take: promotedNormalized
        ? hydrateTakesWithR2PlaybackUrls([promotedNormalized])[0]
        : null,
      prunedTakeIds,
      deletedR2Count,
    });
  }

  // Standard take patch: status / embed_url / preview_video_url / selection_rationale / error_message
  const patchFields: Record<string, unknown> = {
    updated_at: now,
  };

  if (body.status !== undefined) {
    const rawStatus = trimText(body.status, 32);
    if (!VALID_TAKE_STATUSES.has(rawStatus as OdinTakeStatus)) {
      return NextResponse.json({ error: 'Invalid take status value.' }, { status: 400 });
    }
    patchFields.status = rawStatus;
  }

  const rawEmbedInput =
    body.embed_url ??
    body.embedUrl ??
    body.video_url ??
    body.videoUrl ??
    body.preview_video_url ??
    body.previewVideoUrl;

  if (
    typeof rawEmbedInput === 'string' ||
    body.embed_provider !== undefined ||
    body.embedProvider !== undefined
  ) {
    const resolved = resolveVideoSource({
      videoUrl: typeof rawEmbedInput === 'string' ? rawEmbedInput : '',
      explicitProvider: body.embed_provider ?? body.embedProvider,
      explicitExternalId: body.embed_external_id ?? body.embedExternalId,
    });
    if (!resolved.ok) {
      return NextResponse.json({ error: resolved.error }, { status: 400 });
    }
    patchFields.embed_provider = resolved.embed_provider;
    patchFields.embed_external_id = resolved.embed_external_id;
    patchFields.preview_video_url = resolved.preview_video_url;
    patchFields.preview_expires_at = resolved.preview_video_url
      ? new Date(Date.now() + 48 * 3600 * 1000).toISOString()
      : null;

    if (
      body.status === undefined &&
      (resolved.embed_external_id || resolved.preview_video_url)
    ) {
      patchFields.status = 'succeeded';
      patchFields.error_message = null;
    }
  }

  if (body.selection_rationale !== undefined || body.selectionRationale !== undefined) {
    patchFields.selection_rationale = trimText(
      body.selection_rationale ?? body.selectionRationale,
      1000
    );
  }

  if (body.error_message !== undefined || body.errorMessage !== undefined) {
    const cleanErr = optionalText(body.error_message ?? body.errorMessage, 500);
    patchFields.error_message = cleanErr ? redactSecrets(cleanErr) : null;
  }

  const rawPosterInput =
    body.posterDataUrl !== undefined ? body.posterDataUrl : body.poster_data_url;
  const nextDialectUpdates: Record<string, string> = {};
  if (rawPosterInput !== undefined) {
    if (!isValidPosterDataUrl(rawPosterInput)) {
      return NextResponse.json(
        {
          error: `posterDataUrl must be a base64 JPEG or WebP data URL (${MAX_PERSISTED_POSTER_CHARS} chars max).`,
        },
        { status: 400 }
      );
    }
    nextDialectUpdates.posterDataUrl = rawPosterInput;
  }

  let hasPhase20Patch = false;
  if (body.parent_take_id !== undefined || body.parentTakeId !== undefined) {
    const rawParent = trimText(body.parent_take_id ?? body.parentTakeId, 64);
    if (rawParent && !UUID_RE.test(rawParent)) {
      return NextResponse.json(
        { error: 'parentTakeId must be a valid UUID or null.' },
        { status: 400 }
      );
    }
    if (rawParent) {
      const parentCheck = await verifyParentTakeOwnership({
        db: createAdminClient(),
        fallbackDb: auth.db,
        parentTakeId: rawParent,
        seriesId: auth.series.id,
      });
      if (!parentCheck.ok) return parentCheck.response;
    }
    patchFields.parent_take_id = rawParent || null;
    if (rawParent) nextDialectUpdates._parentTakeId = rawParent;
    hasPhase20Patch = true;
  }
  if (body.edit_mode !== undefined || body.editMode !== undefined) {
    const nextEditMode = normalizeTakeEditMode(body.edit_mode ?? body.editMode);
    patchFields.edit_mode = nextEditMode;
    nextDialectUpdates._editMode = nextEditMode;
    hasPhase20Patch = true;
  }
  if (body.edit_instruction !== undefined || body.editInstruction !== undefined) {
    const nextInstruction = optionalText(
      body.edit_instruction ?? body.editInstruction,
      1500
    );
    patchFields.edit_instruction = nextInstruction;
    if (nextInstruction) {
      nextDialectUpdates._editInstruction = nextInstruction.slice(0, 1000);
    }
    hasPhase20Patch = true;
  }

  let hasPhase23Patch = false;
  if (
    body.is_sequence_master_take !== undefined ||
    body.isSequenceMasterTake !== undefined
  ) {
    patchFields.is_sequence_master_take = Boolean(
      body.is_sequence_master_take ?? body.isSequenceMasterTake
    );
    hasPhase23Patch = true;
  }
  if (body.covered_shot_ids !== undefined || body.coveredShotIds !== undefined) {
    patchFields.covered_shot_ids = filterUuidArray(
      body.covered_shot_ids ?? body.coveredShotIds
    );
    hasPhase23Patch = true;
  }
  if (
    body.beat_timecodes_json !== undefined ||
    body.beatTimecodesJson !== undefined ||
    body.beatTimecodes !== undefined
  ) {
    patchFields.beat_timecodes_json = sanitizeBeatTimecodes(
      body.beat_timecodes_json ?? body.beatTimecodesJson ?? body.beatTimecodes
    );
    hasPhase23Patch = true;
  }

  let hasPhase25Patch = false;
  if (body.is_pinned !== undefined || body.isPinned !== undefined) {
    patchFields.is_pinned = Boolean(body.is_pinned ?? body.isPinned);
    hasPhase25Patch = true;
  }

  if (Object.keys(nextDialectUpdates).length > 0) {
    patchFields.dialect_payload = {
      ...existingTake.dialect_payload,
      ...nextDialectUpdates,
    };
  }

  let { data: updatedRow, error: updateErr } = await auth.db
    .from('forge_shot_takes')
    .update(patchFields)
    .eq('id', takeId)
    .eq('series_id', seriesId)
    .select('*')
    .single();

  let migration0022Required = false;
  let activePatchFields: Record<string, unknown> = patchFields;
  if (updateErr && hasPhase25Patch && isMissingColumnError(updateErr)) {
    migration0022Required = true;
    const { is_pinned: _isPinned, ...withoutPhase25 } = activePatchFields;
    void _isPinned;
    activePatchFields = withoutPhase25;
    const retry0022Res = await auth.db
      .from('forge_shot_takes')
      .update(activePatchFields)
      .eq('id', takeId)
      .eq('series_id', seriesId)
      .select('*')
      .single();
    updatedRow = retry0022Res.data;
    updateErr = retry0022Res.error;
  }

  if (updateErr && hasPhase23Patch && isMissingColumnError(updateErr)) {
    const {
      is_sequence_master_take: _ismt,
      covered_shot_ids: _csi,
      beat_timecodes_json: _btj,
      ...withoutPhase23
    } = activePatchFields;
    void _ismt;
    void _csi;
    void _btj;
    activePatchFields = withoutPhase23;
    const retry0021Res = await auth.db
      .from('forge_shot_takes')
      .update(activePatchFields)
      .eq('id', takeId)
      .eq('series_id', seriesId)
      .select('*')
      .single();
    updatedRow = retry0021Res.data;
    updateErr = retry0021Res.error;
  }

  if (updateErr && hasPhase20Patch && isMissingColumnError(updateErr)) {
    const {
      parent_take_id: _pti,
      edit_mode: _em,
      edit_instruction: _ei,
      ...fallbackPatchFields
    } = activePatchFields;
    void _pti;
    void _em;
    void _ei;
    const retryRes = await auth.db
      .from('forge_shot_takes')
      .update(fallbackPatchFields)
      .eq('id', takeId)
      .eq('series_id', seriesId)
      .select('*')
      .single();
    updatedRow = retryRes.data;
    updateErr = retryRes.error;
  }

  if (updateErr) {
    if (isMissingSchemaError(updateErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        takeId,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(updateErr, 'Unable to update take.') },
      { status: 400 }
    );
  }

  const updatedNormalized = normalizeShotTakeRow(updatedRow);
  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0006Required: false,
    ...(migration0022Required ? { migration0022Required: true } : {}),
    take: updatedNormalized
      ? hydrateTakesWithR2PlaybackUrls([updatedNormalized])[0]
      : null,
  });
}

export async function DELETE(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request, true);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const searchParams = request.nextUrl.searchParams;
  const seriesId = extractSeriesId(body, searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const takeId = (
    searchParams.get('id') ??
    searchParams.get('takeId') ??
    trimText(body.id ?? body.takeId, 64)
  ).trim();

  if (!takeId) {
    return NextResponse.json({ error: 'Take id is required.' }, { status: 400 });
  }

  if (!UUID_RE.test(takeId)) {
    const { error: probeErr } = await auth.db
      .from('forge_shot_takes')
      .select('id')
      .limit(1);

    if (probeErr && isMissingSchemaError(probeErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        deletedId: takeId,
      });
    }

    if (takeId.startsWith('local-')) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: false,
        deletedId: takeId,
      });
    }

    return NextResponse.json(
      { error: 'A valid take id UUID is required.' },
      { status: 400 }
    );
  }

  let r2Key: string | null = null;
  const { data: preDeleteTake, error: preDeleteErr } = await auth.db
    .from('forge_shot_takes')
    .select('id, r2_object_key')
    .eq('id', takeId)
    .eq('series_id', seriesId)
    .maybeSingle();

  if (preDeleteErr) {
    if (isMissingSchemaError(preDeleteErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        deletedId: takeId,
        deletedR2Count: 0,
      });
    }
    if (!isMissingColumnError(preDeleteErr)) {
      console.warn(
        '[api/forge/takes DELETE] pre-delete R2 key lookup warning:',
        preDeleteErr.message
      );
    }
  } else if (
    preDeleteTake &&
    isRecord(preDeleteTake) &&
    typeof preDeleteTake.r2_object_key === 'string' &&
    preDeleteTake.r2_object_key.trim()
  ) {
    r2Key = preDeleteTake.r2_object_key.trim();
  }

  const { error: deleteErr } = await auth.db
    .from('forge_shot_takes')
    .delete()
    .eq('id', takeId)
    .eq('series_id', seriesId);

  if (deleteErr) {
    if (isMissingSchemaError(deleteErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0006Required: true,
        deletedId: takeId,
        deletedR2Count: 0,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(deleteErr, 'Unable to delete take.') },
      { status: 400 }
    );
  }

  let deletedR2Count = 0;
  try {
    const purgeRes = await purgeR2KeysAndDrainOutbox({
      supabaseAdmin: createAdminClient(),
      db: auth.db,
      explicitKeys: r2Key ? [r2Key] : [],
      seriesId,
    });
    deletedR2Count = purgeRes.deletedR2Count;
  } catch (err) {
    console.warn(
      '[api/forge/takes DELETE] R2 purge warning:',
      redactSecrets(err instanceof Error ? err.message : 'R2 purge failed')
    );
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0006Required: false,
    deletedId: takeId,
    deletedR2Count,
  });
}
