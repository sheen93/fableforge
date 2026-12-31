import { NextRequest, NextResponse } from 'next/server';
import { redactSecrets } from '@/lib/forge/byok-crypto';
import { isValidPosterDataUrl } from '@/lib/forge/gemini-omni-protocol';
import {
  normalizeTargetModelToPlatformSlug,
  ODIN_PLATFORM_SPECS,
} from '@/lib/forge/odin-platform-registry';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  filterUuidArray,
  isRecord,
  normalizeEpisodePlanRow,
  normalizeShotCardRow,
  normalizeWorldAssetRow,
  optionalText,
  resolveAspectRatio,
  trimText,
  UUID_RE,
  VALID_BEAT_ROLES,
} from '@/lib/forge/ownership';
import {
  hydrateTakesWithR2PlaybackUrls,
  normalizeTakeR2Fields,
} from '@/lib/forge/r2-vault-service';
import { isR2VaultConfigured } from '@/lib/forge/r2-vault-sigv4';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import {
  normalizeShowBible,
  type Episode,
  type RawShowBibleRow,
  type VideoProvider,
} from '@/lib/types/database.types';
import type {
  ForgeBeatRole,
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeWorldAsset,
  ForgeWorkspaceSnapshot,
} from '@/lib/types/phase5-episodic-forge.types';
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

function sanitizeWorkspaceDialectPayload(raw: unknown): Record<string, string> {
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

function sanitizeWorkspaceBeatTimecodes(raw: unknown): SequenceBeatTimecode[] {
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

function normalizeWorkspaceShotTakeRow(raw: unknown): ForgeShotTake | null {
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
  const cleanDialect = sanitizeWorkspaceDialectPayload(raw.dialect_payload);
  const parentTakeIdRaw =
    optionalText(raw.parent_take_id, 64) ?? optionalText(cleanDialect._parentTakeId, 64);
  const parentTakeId =
    parentTakeIdRaw && UUID_RE.test(parentTakeIdRaw) ? parentTakeIdRaw : null;
  const editModeRaw = trimText(raw.edit_mode ?? cleanDialect._editMode, 32).toLowerCase();
  const editMode: OdinTakeEditMode = VALID_TAKE_EDIT_MODES.has(editModeRaw as OdinTakeEditMode)
    ? (editModeRaw as OdinTakeEditMode)
    : 'fresh_generate';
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
    spark_hold_id: optionalText(raw.spark_hold_id, 64),
    upstream_draft_id: optionalText(raw.upstream_draft_id, 120),
    compiler_signature: optionalText(raw.compiler_signature, 64),
    parent_take_id: parentTakeId,
    edit_mode: editMode,
    edit_instruction: editInstruction,
    is_sequence_master_take: Boolean(raw.is_sequence_master_take ?? raw.isSequenceMasterTake),
    covered_shot_ids: filterUuidArray(raw.covered_shot_ids ?? raw.coveredShotIds),
    beat_timecodes_json: sanitizeWorkspaceBeatTimecodes(
      raw.beat_timecodes_json ?? raw.beatTimecodesJson ?? raw.beatTimecodes
    ),
    ...normalizeTakeR2Fields(raw),
    created_at: trimText(raw.created_at, 64) || now,
    updated_at: trimText(raw.updated_at, 64) || now,
  };
}

function mapPublishedEpisodesToStarterPlans(
  seriesId: string,
  publishedEpisodes: Episode[],
  seriesDefaultAspect: string | null | undefined
): ForgeEpisodePlan[] {
  return publishedEpisodes.map((ep) => ({
    id: ep.id,
    series_id: seriesId,
    linked_episode_id: ep.id,
    season_number: clampNumber(ep.season_number, 1, 99, 1),
    episode_number: clampNumber(ep.episode_number, 1, 999, 1),
    title: ep.title.trim() || `Episode ${String(ep.episode_number).padStart(2, '0')}`,
    status: 'published',
    logline_beat: ep.summary?.trim() ?? '',
    a_plot_beat: '',
    b_plot_beat: '',
    cliffhanger_hook: '',
    continuity_notes: '',
    script_markdown: '',
    target_duration_seconds: clampNumber(ep.duration_seconds, 15, 3600, 120),
    target_aspect_ratio: resolveAspectRatio(ep.aspect_ratio, seriesDefaultAspect),
    created_at: ep.created_at,
    updated_at: ep.created_at,
  }));
}

export async function GET(request: NextRequest) {
  const seriesId = request.nextUrl.searchParams.get('seriesId')?.trim() ?? '';
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) {
    return auth.response;
  }

  const [
    worldAssetsRes,
    episodePlansRes,
    shotCardsRes,
    takesRes,
    episodesRes,
    showBibleRes,
  ] = await Promise.all([
    auth.db
      .from('forge_world_assets')
      .select('*')
      .eq('series_id', seriesId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    auth.db
      .from('forge_episode_plans')
      .select('*')
      .eq('series_id', seriesId)
      .order('season_number', { ascending: true })
      .order('episode_number', { ascending: true }),
    auth.db
      .from('forge_shot_cards')
      .select('*')
      .eq('series_id', seriesId)
      .order('shot_number', { ascending: true }),
    auth.db
      .from('forge_shot_takes')
      .select('*')
      .eq('series_id', seriesId)
      .order('take_number', { ascending: false })
      .order('created_at', { ascending: false }),
    auth.db
      .from('episodes')
      .select('*')
      .eq('series_id', seriesId)
      .order('season_number', { ascending: true })
      .order('episode_number', { ascending: true }),
    auth.db
      .from('show_bibles')
      .select('*')
      .eq('series_id', seriesId)
      .is('episode_id', null)
      .maybeSingle(),
  ]);

  if (episodesRes.error) {
    return NextResponse.json(
      { error: getReadableSupabaseError(episodesRes.error, 'Unable to load series episodes.') },
      { status: 400 }
    );
  }

  const publishedEpisodes = (episodesRes.data ?? []) as Episode[];
  const existingShowBible =
    !showBibleRes.error && showBibleRes.data
      ? normalizeShowBible(showBibleRes.data as RawShowBibleRow)
      : null;

  const missing0005 =
    isMissingSchemaError(worldAssetsRes.error) ||
    isMissingSchemaError(episodePlansRes.error) ||
    isMissingSchemaError(shotCardsRes.error);

  const r2VaultConfigured = isR2VaultConfigured();

  if (missing0005) {
    const starterPlans = mapPublishedEpisodesToStarterPlans(
      seriesId,
      publishedEpisodes,
      auth.series.primary_aspect_ratio
    );

    const snapshot: ForgeWorkspaceSnapshot = {
      seriesId,
      schema0005Applied: false,
      worldAssets: [],
      episodePlans: starterPlans,
      shotCards: [],
      takes: [],
      r2VaultConfigured,
      existingShowBible,
      publishedEpisodes,
      capabilities: auth.capabilities,
    };

    return NextResponse.json(snapshot);
  }

  const firstUnexpectedError =
    worldAssetsRes.error ?? episodePlansRes.error ?? shotCardsRes.error;
  if (firstUnexpectedError) {
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          firstUnexpectedError,
          'Unable to load Forge Production workspace.'
        ),
      },
      { status: 400 }
    );
  }

  const worldAssets: ForgeWorldAsset[] = (worldAssetsRes.data ?? [])
    .map((row) => normalizeWorldAssetRow(row))
    .filter((item): item is ForgeWorldAsset => item !== null);

  const episodePlans: ForgeEpisodePlan[] = (episodePlansRes.data ?? [])
    .map((row) => normalizeEpisodePlanRow(row, auth.series.primary_aspect_ratio))
    .filter((item): item is ForgeEpisodePlan => item !== null);

  const shotCards: ForgeShotCard[] = (shotCardsRes.data ?? [])
    .map((row) => normalizeShotCardRow(row, auth.series.primary_aspect_ratio))
    .filter((item): item is ForgeShotCard => item !== null);

  let takes: ForgeShotTake[] = [];
  if (takesRes.error) {
    if (!isMissingSchemaError(takesRes.error)) {
      console.warn(
        '[api/forge/workspace GET] shot takes load warning:',
        takesRes.error.message
      );
    }
  } else {
    const normalizedTakes: ForgeShotTake[] = (takesRes.data ?? [])
      .map((row) => normalizeWorkspaceShotTakeRow(row))
      .filter((item): item is ForgeShotTake => item !== null);
    takes = hydrateTakesWithR2PlaybackUrls(normalizedTakes, {
      includeDownloadUrl: true,
    });
  }

  const snapshot: ForgeWorkspaceSnapshot = {
    seriesId,
    schema0005Applied: true,
    worldAssets,
    episodePlans,
    shotCards,
    takes,
    r2VaultConfigured,
    existingShowBible,
    publishedEpisodes,
    capabilities: auth.capabilities,
  };

  return NextResponse.json(snapshot);
}
