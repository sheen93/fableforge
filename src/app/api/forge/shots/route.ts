import { NextRequest, NextResponse } from 'next/server';
import { redactSecrets } from '@/lib/forge/byok-crypto';
import { isBlockedHostnameOrIp } from '@/lib/forge/ffmpeg-worker-protocol';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  normalizeShotCardRow,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
  VALID_DIALOGUE_AUDIO_MODES,
  verifyEpisodePlanBelongsToSeries,
} from '@/lib/forge/ownership';
import {
  collectSeriesR2KeysBeforeDelete,
  purgeR2KeysAndDrainOutbox,
} from '@/lib/forge/r2-vault-service';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
  type SupabaseErrorLike,
} from '@/lib/supabase/errors';
import type {
  ForgeDialogueAudioMode,
  ForgeShotCard,
} from '@/lib/types/phase5-episodic-forge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

function sanitizePublicHttpsAudioUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    return null;
  }
  if (!isSafeExternalHttpUrl(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== '443') return null;
    const host = parsed.hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
    if (
      !host ||
      isBlockedHostnameOrIp(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      /^fe[89ab]/i.test(host)
    ) {
      return null;
    }
    return parsed.toString();
  } catch (err) {
    console.warn('[api/forge/shots] rejected invalid override_dialogue_audio_url:', err);
    return null;
  }
}

const APPRENTICE_SHOT_CAP = 6;
const APPRENTICE_SHOT_CAP_MESSAGE =
  'Apprentice Guided Mode caps each episode storyboard at 6 shots. Full unlimited shot sequencing unlocks at Maker Lv. 2 (Artisan).';

function extractEpisodePlanId(
  body: Record<string, unknown>,
  searchParams?: URLSearchParams
): string {
  const fromQuery =
    searchParams?.get('episodePlanId') ?? searchParams?.get('episode_plan_id') ?? '';
  if (fromQuery.trim()) return fromQuery.trim();
  if (typeof body.episodePlanId === 'string' && body.episodePlanId.trim()) {
    return body.episodePlanId.trim();
  }
  if (typeof body.episode_plan_id === 'string' && body.episode_plan_id.trim()) {
    return body.episode_plan_id.trim();
  }
  return '';
}

function buildNormalizedShot(
  raw: Record<string, unknown>,
  params: {
    shotId: string;
    episodePlanId: string;
    seriesId: string;
    shotNumber: number;
    seriesDefaultAspect: string | null | undefined;
    validAssetIds: Set<string> | null;
  }
): ForgeShotCard | null {
  const normalized = normalizeShotCardRow(
    {
      ...raw,
      id: params.shotId,
      episode_plan_id: params.episodePlanId,
      series_id: params.seriesId,
      shot_number: params.shotNumber,
      override_dialogue_audio_url: sanitizePublicHttpsAudioUrl(
        raw.override_dialogue_audio_url ?? raw.overrideDialogueAudioUrl
      ),
      dialogue_audio_mode:
        typeof (raw.dialogue_audio_mode ?? raw.dialogueAudioMode) === 'string' &&
        VALID_DIALOGUE_AUDIO_MODES.has(
          String(raw.dialogue_audio_mode ?? raw.dialogueAudioMode).trim() as ForgeDialogueAudioMode
        )
          ? String(raw.dialogue_audio_mode ?? raw.dialogueAudioMode).trim()
          : 'native_video',
      beat_role: raw.beat_role ?? raw.beatRole,
      cut_rhythm_seconds: raw.cut_rhythm_seconds ?? raw.cutRhythmSeconds,
      extreme_angle_preset: raw.extreme_angle_preset ?? raw.extremeAnglePreset,
      lock_snapback_end_frame:
        raw.lock_snapback_end_frame ?? raw.lockSnapbackEndFrame,
      driving_motion_r2_key: raw.driving_motion_r2_key ?? raw.drivingMotionR2Key,
      driving_motion_source: raw.driving_motion_source ?? raw.drivingMotionSource,
      keyframe_vectors_json: raw.keyframe_vectors_json ?? raw.keyframeVectorsJson,
      economy_tier_override: raw.economy_tier_override ?? raw.economyTierOverride,
    },
    params.seriesDefaultAspect
  );

  if (!normalized) return null;

  if (params.validAssetIds) {
    normalized.character_asset_ids = normalized.character_asset_ids.filter((id) =>
      params.validAssetIds?.has(id)
    );
    normalized.location_asset_id =
      normalized.location_asset_id && params.validAssetIds.has(normalized.location_asset_id)
        ? normalized.location_asset_id
        : null;
    normalized.lens_asset_id =
      normalized.lens_asset_id && params.validAssetIds.has(normalized.lens_asset_id)
        ? normalized.lens_asset_id
        : null;
  }

  return normalized;
}

function toShotInsertRow(shot: ForgeShotCard, now: string) {
  return {
    id: shot.id,
    episode_plan_id: shot.episode_plan_id,
    series_id: shot.series_id,
    shot_number: shot.shot_number,
    scene_slugline: shot.scene_slugline,
    shot_type: shot.shot_type,
    camera_motion: shot.camera_motion,
    aspect_ratio: shot.aspect_ratio,
    duration_seconds: shot.duration_seconds,
    target_model: shot.target_model,
    visual_prompt: shot.visual_prompt,
    negative_prompt: shot.negative_prompt,
    seed_used: shot.seed_used,
    sampler_cfg: shot.sampler_cfg,
    dialogue_line: shot.dialogue_line,
    speaker_name: shot.speaker_name,
    sfx_ambient_note: shot.sfx_ambient_note,
    override_dialogue_audio_url: shot.override_dialogue_audio_url ?? null,
    dialogue_audio_mode: shot.dialogue_audio_mode ?? 'native_video',
    first_frame_url: shot.first_frame_url,
    last_frame_url: shot.last_frame_url,
    links_from_prev_end_frame: shot.links_from_prev_end_frame,
    character_asset_ids: shot.character_asset_ids,
    wardrobe_variant_label: shot.wardrobe_variant_label,
    character_state_map: shot.character_state_map ?? {},
    dialogue_delivery_mode: shot.dialogue_delivery_mode ?? 'lip_sync',
    prompt_density_mode: shot.prompt_density_mode ?? 'auto',
    motion_blueprint_slug: shot.motion_blueprint_slug ?? null,
    tempo_pacing: shot.tempo_pacing ?? 'balanced',
    beat_role: shot.beat_role ?? 'standard',
    cut_rhythm_seconds: shot.cut_rhythm_seconds ?? null,
    extreme_angle_preset: shot.extreme_angle_preset ?? null,
    lock_snapback_end_frame: Boolean(shot.lock_snapback_end_frame),
    location_asset_id: shot.location_asset_id,
    lens_asset_id: shot.lens_asset_id,
    human_craft_note: shot.human_craft_note,
    render_status: shot.render_status,
    driving_motion_r2_key: shot.driving_motion_r2_key ?? null,
    driving_motion_source: shot.driving_motion_source ?? null,
    keyframe_vectors_json: shot.keyframe_vectors_json ?? [],
    economy_tier_override: shot.economy_tier_override ?? null,
    updated_at: now,
  };
}

type ShotInsertRow = ReturnType<typeof toShotInsertRow>;

function stripPhase26ShotColumns(
  row: ShotInsertRow
): Omit<
  ShotInsertRow,
  | 'driving_motion_r2_key'
  | 'driving_motion_source'
  | 'keyframe_vectors_json'
  | 'economy_tier_override'
> {
  const {
    driving_motion_r2_key: _dmrk,
    driving_motion_source: _dms,
    keyframe_vectors_json: _kvj,
    economy_tier_override: _eto,
    ...rest
  } = row;
  void _dmrk;
  void _dms;
  void _kvj;
  void _eto;
  return rest;
}

function stripPhase23ShotColumns(
  row: ShotInsertRow
): Omit<
  ReturnType<typeof stripPhase26ShotColumns>,
  | 'beat_role'
  | 'cut_rhythm_seconds'
  | 'extreme_angle_preset'
  | 'lock_snapback_end_frame'
> {
  const {
    beat_role: _br,
    cut_rhythm_seconds: _crs,
    extreme_angle_preset: _eap,
    lock_snapback_end_frame: _lsef,
    ...rest
  } = stripPhase26ShotColumns(row);
  void _br;
  void _crs;
  void _eap;
  void _lsef;
  return rest;
}

function stripPhase20ShotColumns(
  row: ShotInsertRow
): Omit<
  ReturnType<typeof stripPhase23ShotColumns>,
  'override_dialogue_audio_url' | 'dialogue_audio_mode'
> {
  const {
    override_dialogue_audio_url: _odau,
    dialogue_audio_mode: _dam,
    ...rest
  } = stripPhase23ShotColumns(row);
  void _odau;
  void _dam;
  return rest;
}

function stripPhase19ShotColumns(
  row: ShotInsertRow
): Omit<
  ReturnType<typeof stripPhase20ShotColumns>,
  'motion_blueprint_slug' | 'tempo_pacing'
> {
  const {
    motion_blueprint_slug: _mbs,
    tempo_pacing: _tp,
    ...rest
  } = stripPhase20ShotColumns(row);
  void _mbs;
  void _tp;
  return rest;
}

function stripPhase16ShotColumns(
  row: ShotInsertRow
): Omit<
  ReturnType<typeof stripPhase19ShotColumns>,
  'character_state_map' | 'dialogue_delivery_mode' | 'prompt_density_mode'
> {
  const {
    character_state_map: _csm,
    dialogue_delivery_mode: _ddm,
    prompt_density_mode: _pdm,
    ...rest
  } = stripPhase19ShotColumns(row);
  void _csm;
  void _ddm;
  void _pdm;
  return rest;
}

type ShotInsertPayload =
  | ShotInsertRow
  | ReturnType<typeof stripPhase26ShotColumns>
  | ReturnType<typeof stripPhase23ShotColumns>
  | ReturnType<typeof stripPhase20ShotColumns>
  | ReturnType<typeof stripPhase19ShotColumns>
  | ReturnType<typeof stripPhase16ShotColumns>;

function isShotTypeCheckConstraintError(
  error: SupabaseErrorLike | null | undefined
): boolean {
  if (!error || error.code !== '23514') return false;
  const text = `${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`;
  return /shot_type/i.test(text);
}

function hasExtendedShotTypePre0020(
  shot: { shot_type: ForgeShotCard['shot_type'] }
): boolean {
  return shot.shot_type === 'two_shot' || shot.shot_type === 'medium_close_up';
}

function downgradeShotTypesPre0020(row: ShotInsertPayload): ShotInsertPayload {
  if (!hasExtendedShotTypePre0020(row)) return row;
  return { ...row, shot_type: 'medium' };
}

function formatShotInsertRow(
  row: ShotInsertRow,
  columnStripLevel: 0 | 1 | 2 | 3 | 4 | 5,
  downgradeShotType: boolean
): ShotInsertPayload {
  const base: ShotInsertPayload =
    columnStripLevel === 1
      ? stripPhase26ShotColumns(row)
      : columnStripLevel === 2
        ? stripPhase23ShotColumns(row)
        : columnStripLevel === 3
          ? stripPhase20ShotColumns(row)
          : columnStripLevel === 4
            ? stripPhase19ShotColumns(row)
            : columnStripLevel === 5
              ? stripPhase16ShotColumns(row)
              : row;
  return downgradeShotType ? downgradeShotTypesPre0020(base) : base;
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

  const episodePlanId = extractEpisodePlanId(body);
  if (!episodePlanId) {
    return NextResponse.json({ error: 'episodePlanId is required.' }, { status: 400 });
  }

  const belongs = await verifyEpisodePlanBelongsToSeries(auth.db, episodePlanId, seriesId);
  if (!belongs) {
    return NextResponse.json(
      { error: 'Episode plan does not belong to this series or could not be verified.' },
      { status: 403 }
    );
  }

  const rawShot = isRecord(body.shot) ? body.shot : body;

  const [existingShotsRes, worldAssetsRes] = await Promise.all([
    auth.db
      .from('forge_shot_cards')
      .select('id, shot_number')
      .eq('episode_plan_id', episodePlanId)
      .eq('series_id', seriesId)
      .order('shot_number', { ascending: false }),
    auth.db
      .from('forge_world_assets')
      .select('id')
      .eq('series_id', seriesId),
  ]);

  const validAssetIds =
    !worldAssetsRes.error && Array.isArray(worldAssetsRes.data)
      ? new Set((worldAssetsRes.data as Array<{ id: string }>).map((a) => a.id))
      : null;

  if (existingShotsRes.error && isMissingSchemaError(existingShotsRes.error)) {
    const requestedNumber =
      typeof rawShot.shot_number === 'number' && Number.isFinite(rawShot.shot_number)
        ? Math.max(1, Math.round(rawShot.shot_number))
        : 1;
    const existingCount =
      typeof body.existingShotCount === 'number' && Number.isFinite(body.existingShotCount)
        ? body.existingShotCount
        : 0;

    if (
      !auth.capabilities.canUseAdvancedForge &&
      (existingCount >= APPRENTICE_SHOT_CAP || requestedNumber > APPRENTICE_SHOT_CAP)
    ) {
      return NextResponse.json({ error: APPRENTICE_SHOT_CAP_MESSAGE }, { status: 403 });
    }

    const syntheticShot = buildNormalizedShot(rawShot, {
      shotId: trimText(rawShot.id, 64) || crypto.randomUUID(),
      episodePlanId,
      seriesId,
      shotNumber: requestedNumber,
      seriesDefaultAspect: auth.series.primary_aspect_ratio,
      validAssetIds,
    });

    return NextResponse.json({
      ok: true,
      persistedToServer: false,
      migration0005Required: true,
      migration0020Required: false,
      shot: syntheticShot,
      shots: syntheticShot ? [syntheticShot] : [],
    });
  }

  if (existingShotsRes.error) {
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          existingShotsRes.error,
          'Unable to load existing episode shots.'
        ),
      },
      { status: 400 }
    );
  }

  const existingShots = (existingShotsRes.data ?? []) as Array<{
    id: string;
    shot_number: number;
  }>;

  if (!auth.capabilities.canUseAdvancedForge && existingShots.length >= APPRENTICE_SHOT_CAP) {
    return NextResponse.json({ error: APPRENTICE_SHOT_CAP_MESSAGE }, { status: 403 });
  }

  const nextShotNumber =
    existingShots.length > 0 ? Number(existingShots[0].shot_number) + 1 : 1;

  const preparedShot = buildNormalizedShot(rawShot, {
    shotId: crypto.randomUUID(),
    episodePlanId,
    seriesId,
    shotNumber: nextShotNumber,
    seriesDefaultAspect: auth.series.primary_aspect_ratio,
    validAssetIds,
  });

  if (!preparedShot) {
    return NextResponse.json({ error: 'Invalid shot payload.' }, { status: 400 });
  }

  const now = new Date().toISOString();
  const fullInsertRow = toShotInsertRow(preparedShot, now);
  const canDowngradeShotType = hasExtendedShotTypePre0020(preparedShot);
  let columnStripLevel: 0 | 1 | 2 | 3 | 4 | 5 = 0;
  let migration0015Required = false;
  let migration0017Required = false;
  let migration0018Required = false;
  let migration0020Required = false;
  let migration0021Required = false;
  let migration0023Required = false;
  let inserted: Record<string, unknown> | null = null;
  let insertError: SupabaseErrorLike | null = null;

  while (true) {
    const attempt = await auth.db
      .from('forge_shot_cards')
      .insert(formatShotInsertRow(fullInsertRow, columnStripLevel, migration0020Required))
      .select('*')
      .single();
    inserted = attempt.data as Record<string, unknown> | null;
    insertError = attempt.error;

    if (!insertError) break;
    if (isMissingColumnError(insertError) && columnStripLevel < 5) {
      columnStripLevel = (columnStripLevel + 1) as 1 | 2 | 3 | 4 | 5;
      if (columnStripLevel === 1) migration0023Required = true;
      else if (columnStripLevel === 2) migration0021Required = true;
      else if (columnStripLevel === 3) migration0018Required = true;
      else if (columnStripLevel === 4) migration0017Required = true;
      else migration0015Required = true;
      continue;
    }
    if (
      isShotTypeCheckConstraintError(insertError) &&
      !migration0020Required &&
      canDowngradeShotType
    ) {
      migration0020Required = true;
      continue;
    }
    break;
  }

  if (insertError) {
    if (isMissingSchemaError(insertError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        migration0015Required,
        migration0017Required,
        migration0018Required,
        migration0020Required,
        migration0021Required,
        migration0023Required,
        shot: preparedShot,
        shots: [preparedShot],
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(insertError, 'Unable to save shot card.') },
      { status: 400 }
    );
  }

  const rawNormalized = normalizeShotCardRow(inserted, auth.series.primary_aspect_ratio);
  const normalized = rawNormalized
    ? {
        ...rawNormalized,
        ...(migration0015Required
          ? {
              character_state_map: preparedShot.character_state_map ?? {},
              dialogue_delivery_mode: preparedShot.dialogue_delivery_mode ?? 'lip_sync',
              prompt_density_mode: preparedShot.prompt_density_mode ?? 'auto',
            }
          : {}),
        ...(migration0017Required
          ? {
              motion_blueprint_slug: preparedShot.motion_blueprint_slug ?? null,
              tempo_pacing: preparedShot.tempo_pacing ?? 'balanced',
            }
          : {}),
        ...(migration0018Required
          ? {
              override_dialogue_audio_url: preparedShot.override_dialogue_audio_url ?? null,
              dialogue_audio_mode: preparedShot.dialogue_audio_mode ?? 'native_video',
            }
          : {}),
        ...(migration0020Required
          ? {
              shot_type: preparedShot.shot_type,
            }
          : {}),
        ...(migration0021Required
          ? {
              beat_role: preparedShot.beat_role ?? 'standard',
              cut_rhythm_seconds: preparedShot.cut_rhythm_seconds ?? null,
              extreme_angle_preset: preparedShot.extreme_angle_preset ?? null,
              lock_snapback_end_frame: Boolean(preparedShot.lock_snapback_end_frame),
            }
          : {}),
        ...(migration0023Required
          ? {
              driving_motion_r2_key: preparedShot.driving_motion_r2_key ?? null,
              driving_motion_source: preparedShot.driving_motion_source ?? null,
              keyframe_vectors_json: preparedShot.keyframe_vectors_json ?? [],
              economy_tier_override: preparedShot.economy_tier_override ?? null,
            }
          : {}),
      }
    : null;

  return NextResponse.json(
    {
      ok: true,
      persistedToServer: true,
      migration0005Required: false,
      migration0015Required,
      migration0017Required,
      migration0018Required,
      migration0020Required,
      migration0021Required,
      migration0023Required,
      shot: normalized,
      shots: normalized ? [normalized] : [],
    },
    { status: 201 }
  );
}

export async function PUT(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const episodePlanId = extractEpisodePlanId(body);
  if (!episodePlanId) {
    return NextResponse.json({ error: 'episodePlanId is required.' }, { status: 400 });
  }

  const belongs = await verifyEpisodePlanBelongsToSeries(auth.db, episodePlanId, seriesId);
  if (!belongs) {
    return NextResponse.json(
      { error: 'Episode plan does not belong to this series or could not be verified.' },
      { status: 403 }
    );
  }

  if (!Array.isArray(body.shots)) {
    return NextResponse.json(
      { error: 'shots must be an array of shot cards.' },
      { status: 400 }
    );
  }

  const rawItems = body.shots.filter(isRecord);
  if (!auth.capabilities.canUseAdvancedForge && rawItems.length > APPRENTICE_SHOT_CAP) {
    return NextResponse.json({ error: APPRENTICE_SHOT_CAP_MESSAGE }, { status: 403 });
  }

  if (!UUID_RE.test(episodePlanId)) {
    const syntheticShots = rawItems
      .map((item, idx) =>
        buildNormalizedShot(item, {
          shotId: trimText(item.id, 64) || crypto.randomUUID(),
          episodePlanId,
          seriesId,
          shotNumber: idx + 1,
          seriesDefaultAspect: auth.series.primary_aspect_ratio,
          validAssetIds: null,
        })
      )
      .filter((item): item is ForgeShotCard => item !== null);

    return NextResponse.json({
      ok: true,
      persistedToServer: false,
      migration0005Required: true,
      migration0020Required: false,
      shots: syntheticShots,
    });
  }

  const [existingRes, worldAssetsRes] = await Promise.all([
    auth.db
      .from('forge_shot_cards')
      .select('id, shot_number')
      .eq('episode_plan_id', episodePlanId)
      .eq('series_id', seriesId),
    auth.db
      .from('forge_world_assets')
      .select('id')
      .eq('series_id', seriesId),
  ]);

  const validAssetIds =
    !worldAssetsRes.error && Array.isArray(worldAssetsRes.data)
      ? new Set((worldAssetsRes.data as Array<{ id: string }>).map((a) => a.id))
      : null;

  if (existingRes.error && isMissingSchemaError(existingRes.error)) {
    const syntheticShots = rawItems
      .map((item, idx) =>
        buildNormalizedShot(item, {
          shotId: trimText(item.id, 64) || crypto.randomUUID(),
          episodePlanId,
          seriesId,
          shotNumber: idx + 1,
          seriesDefaultAspect: auth.series.primary_aspect_ratio,
          validAssetIds,
        })
      )
      .filter((item): item is ForgeShotCard => item !== null);

    return NextResponse.json({
      ok: true,
      persistedToServer: false,
      migration0005Required: true,
      migration0020Required: false,
      shots: syntheticShots,
    });
  }

  if (existingRes.error) {
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          existingRes.error,
          'Unable to verify existing episode shots.'
        ),
      },
      { status: 400 }
    );
  }

  const existingRows = (existingRes.data ?? []) as Array<{ id: string; shot_number?: number }>;
  const existingIdsForEpisode = new Set(existingRows.map((row) => row.id));
  const usedIds = new Set<string>();

  const normalizedShots = rawItems
    .map((item, idx) => {
      const candidateId = trimText(item.id, 64);
      const canReuseId =
        UUID_RE.test(candidateId) &&
        existingIdsForEpisode.has(candidateId) &&
        !usedIds.has(candidateId);
      const assignedId = canReuseId ? candidateId : crypto.randomUUID();
      usedIds.add(assignedId);

      return buildNormalizedShot(item, {
        shotId: assignedId,
        episodePlanId,
        seriesId,
        shotNumber: idx + 1,
        seriesDefaultAspect: auth.series.primary_aspect_ratio,
        validAssetIds,
      });
    })
    .filter((item): item is ForgeShotCard => item !== null);

  if (normalizedShots.length === 0) {
    const explicitKeys = await collectSeriesR2KeysBeforeDelete({
      db: auth.db,
      seriesId,
      episodePlanId,
    });

    const { error: deleteError } = await auth.db
      .from('forge_shot_cards')
      .delete()
      .eq('episode_plan_id', episodePlanId)
      .eq('series_id', seriesId);

    if (deleteError) {
      if (isMissingSchemaError(deleteError)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0005Required: true,
          migration0020Required: false,
          shots: [],
        });
      }
      return NextResponse.json(
        { error: getReadableSupabaseError(deleteError, 'Unable to clear episode shots.') },
        { status: 400 }
      );
    }

    let deletedR2Count = 0;
    try {
      const purgeRes = await purgeR2KeysAndDrainOutbox({
        supabaseAdmin: createAdminClient(),
        db: auth.db,
        explicitKeys,
        seriesId,
      });
      deletedR2Count = purgeRes.deletedR2Count;
    } catch (err) {
      console.warn(
        '[api/forge/shots PUT] clear shots R2 purge warning:',
        redactSecrets(err instanceof Error ? err.message : 'R2 purge failed')
      );
    }

    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      migration0005Required: false,
      migration0020Required: false,
      deletedR2Count,
      shots: [],
    });
  }

  // Upsert-then-prune: shift existing shot_number values temporarily to avoid unique collisions without deleting data first.
  const maxShotNum = existingRows.reduce(
    (max, row) => Math.max(max, Number(row.shot_number ?? 0)),
    normalizedShots.length
  );
  const tempOffset = maxShotNum + 10000;
  for (let i = 0; i < existingRows.length; i += 1) {
    const { error: shiftErr } = await auth.db
      .from('forge_shot_cards')
      .update({ shot_number: tempOffset + i + 1 })
      .eq('id', existingRows[i].id)
      .eq('episode_plan_id', episodePlanId)
      .eq('series_id', seriesId);

    if (shiftErr) {
      if (isMissingSchemaError(shiftErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0005Required: true,
          migration0020Required: false,
          shots: normalizedShots,
        });
      }
      return NextResponse.json(
        { error: getReadableSupabaseError(shiftErr, 'Unable to re-sequence existing shots.') },
        { status: 400 }
      );
    }
  }

  const now = new Date().toISOString();
  const rowsToInsert = normalizedShots.map((shot) => toShotInsertRow(shot, now));
  const canDowngradeShotTypes = normalizedShots.some(hasExtendedShotTypePre0020);
  let columnStripLevel: 0 | 1 | 2 | 3 | 4 | 5 = 0;
  let migration0015Required = false;
  let migration0017Required = false;
  let migration0018Required = false;
  let migration0020Required = false;
  let migration0021Required = false;
  let migration0023Required = false;
  let insertedRows: Array<Record<string, unknown>> | null = null;
  let insertError: SupabaseErrorLike | null = null;

  while (true) {
    const attempt = await auth.db
      .from('forge_shot_cards')
      .upsert(
        rowsToInsert.map((row) =>
          formatShotInsertRow(row, columnStripLevel, migration0020Required)
        ),
        { onConflict: 'id' }
      )
      .select('*')
      .order('shot_number', { ascending: true });
    insertedRows = attempt.data as Array<Record<string, unknown>> | null;
    insertError = attempt.error;

    if (!insertError) break;
    if (isMissingColumnError(insertError) && columnStripLevel < 5) {
      columnStripLevel = (columnStripLevel + 1) as 1 | 2 | 3 | 4 | 5;
      if (columnStripLevel === 1) migration0023Required = true;
      else if (columnStripLevel === 2) migration0021Required = true;
      else if (columnStripLevel === 3) migration0018Required = true;
      else if (columnStripLevel === 4) migration0017Required = true;
      else if (columnStripLevel === 5) migration0015Required = true;
      continue;
    }
    if (
      isShotTypeCheckConstraintError(insertError) &&
      !migration0020Required &&
      canDowngradeShotTypes
    ) {
      migration0020Required = true;
      continue;
    }
    break;
  }

  if (insertError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(insertError, 'Unable to save sequenced shots.') },
      { status: 400 }
    );
  }

  // Only prune removed shots after the replacement upsert succeeds.
  const staleIds = existingRows
    .map((row) => row.id)
    .filter((existingId) => !usedIds.has(existingId));
  let deletedR2Count = 0;
  if (staleIds.length > 0) {
    const explicitKeys = await collectSeriesR2KeysBeforeDelete({
      db: auth.db,
      seriesId,
      shotIds: staleIds,
    });

    const { error: pruneError } = await auth.db
      .from('forge_shot_cards')
      .delete()
      .in('id', staleIds)
      .eq('episode_plan_id', episodePlanId)
      .eq('series_id', seriesId);
    if (pruneError) {
      console.warn('[api/forge/shots PUT] stale shot prune warning:', pruneError.message);
    } else {
      try {
        const purgeRes = await purgeR2KeysAndDrainOutbox({
          supabaseAdmin: createAdminClient(),
          db: auth.db,
          explicitKeys,
          seriesId,
        });
        deletedR2Count = purgeRes.deletedR2Count;
      } catch (err) {
        console.warn(
          '[api/forge/shots PUT] stale shot R2 purge warning:',
          redactSecrets(err instanceof Error ? err.message : 'R2 purge failed')
        );
      }
    }
  }

  const overlayById = new Map(
    normalizedShots.map((shot) => [
      shot.id,
      {
        shot_type: shot.shot_type,
        character_state_map: shot.character_state_map ?? {},
        dialogue_delivery_mode: shot.dialogue_delivery_mode ?? 'lip_sync',
        prompt_density_mode: shot.prompt_density_mode ?? 'auto',
        motion_blueprint_slug: shot.motion_blueprint_slug ?? null,
        tempo_pacing: shot.tempo_pacing ?? 'balanced',
        override_dialogue_audio_url: shot.override_dialogue_audio_url ?? null,
        dialogue_audio_mode: shot.dialogue_audio_mode ?? 'native_video',
        beat_role: shot.beat_role ?? 'standard',
        cut_rhythm_seconds: shot.cut_rhythm_seconds ?? null,
        extreme_angle_preset: shot.extreme_angle_preset ?? null,
        lock_snapback_end_frame: Boolean(shot.lock_snapback_end_frame),
        driving_motion_r2_key: shot.driving_motion_r2_key ?? null,
        driving_motion_source: shot.driving_motion_source ?? null,
        keyframe_vectors_json: shot.keyframe_vectors_json ?? [],
        economy_tier_override: shot.economy_tier_override ?? null,
      },
    ])
  );

  const persistedShots = (insertedRows ?? [])
    .map((row) => {
      const normalized = normalizeShotCardRow(row, auth.series.primary_aspect_ratio);
      if (
        !normalized ||
        (!migration0015Required &&
          !migration0017Required &&
          !migration0018Required &&
          !migration0020Required &&
          !migration0021Required &&
          !migration0023Required)
      ) {
        return normalized;
      }
      const overlay = overlayById.get(normalized.id);
      if (!overlay) return normalized;
      return {
        ...normalized,
        ...(migration0015Required
          ? {
              character_state_map: overlay.character_state_map,
              dialogue_delivery_mode: overlay.dialogue_delivery_mode,
              prompt_density_mode: overlay.prompt_density_mode,
            }
          : {}),
        ...(migration0017Required
          ? {
              motion_blueprint_slug: overlay.motion_blueprint_slug,
              tempo_pacing: overlay.tempo_pacing,
            }
          : {}),
        ...(migration0018Required
          ? {
              override_dialogue_audio_url: overlay.override_dialogue_audio_url,
              dialogue_audio_mode: overlay.dialogue_audio_mode,
            }
          : {}),
        ...(migration0020Required
          ? {
              shot_type: overlay.shot_type,
            }
          : {}),
        ...(migration0021Required
          ? {
              beat_role: overlay.beat_role,
              cut_rhythm_seconds: overlay.cut_rhythm_seconds,
              extreme_angle_preset: overlay.extreme_angle_preset,
              lock_snapback_end_frame: overlay.lock_snapback_end_frame,
            }
          : {}),
        ...(migration0023Required
          ? {
              driving_motion_r2_key: overlay.driving_motion_r2_key,
              driving_motion_source: overlay.driving_motion_source,
              keyframe_vectors_json: overlay.keyframe_vectors_json,
              economy_tier_override: overlay.economy_tier_override,
            }
          : {}),
      };
    })
    .filter((item): item is ForgeShotCard => item !== null);

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0005Required: false,
    migration0015Required,
    migration0017Required,
    migration0018Required,
    migration0020Required,
    migration0021Required,
    migration0023Required,
    deletedR2Count,
    shots: persistedShots,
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

  const episodePlanId = extractEpisodePlanId(body, searchParams);
  if (episodePlanId) {
    const belongs = await verifyEpisodePlanBelongsToSeries(auth.db, episodePlanId, seriesId);
    if (!belongs) {
      return NextResponse.json(
        { error: 'Episode plan does not belong to this series or could not be verified.' },
        { status: 403 }
      );
    }
  }

  const shotId = (
    searchParams.get('id') ??
    searchParams.get('shotId') ??
    trimText(body.id ?? body.shotId, 64)
  ).trim();

  if (!shotId) {
    return NextResponse.json({ error: 'Shot id is required.' }, { status: 400 });
  }

  if (!UUID_RE.test(shotId)) {
    const { error: probeError } = await auth.db
      .from('forge_shot_cards')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
      });
    }

    return NextResponse.json(
      { error: 'A valid shot id UUID is required.' },
      { status: 400 }
    );
  }

  const { data: targetShot, error: lookupError } = await auth.db
    .from('forge_shot_cards')
    .select('id, episode_plan_id, series_id')
    .eq('id', shotId)
    .eq('series_id', seriesId)
    .maybeSingle();

  if (lookupError) {
    if (isMissingSchemaError(lookupError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(lookupError, 'Unable to locate shot card.') },
      { status: 400 }
    );
  }

  if (!targetShot) {
    return NextResponse.json(
      { error: 'Shot card not found in this series.' },
      { status: 404 }
    );
  }

  const targetPlanId = (targetShot as { episode_plan_id: string }).episode_plan_id;
  if (episodePlanId && targetPlanId !== episodePlanId) {
    return NextResponse.json(
      { error: 'Shot card does not belong to the specified episode plan.' },
      { status: 403 }
    );
  }

  const explicitKeys = await collectSeriesR2KeysBeforeDelete({
    db: auth.db,
    seriesId,
    shotIds: [shotId],
  });

  const { error: deleteError } = await auth.db
    .from('forge_shot_cards')
    .delete()
    .eq('id', shotId)
    .eq('series_id', seriesId);

  if (deleteError) {
    if (isMissingSchemaError(deleteError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        deletedR2Count: 0,
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(deleteError, 'Unable to delete shot card.') },
      { status: 400 }
    );
  }

  let deletedR2Count = 0;
  try {
    const purgeRes = await purgeR2KeysAndDrainOutbox({
      supabaseAdmin: createAdminClient(),
      db: auth.db,
      explicitKeys,
      seriesId,
    });
    deletedR2Count = purgeRes.deletedR2Count;
  } catch (err) {
    console.warn(
      '[api/forge/shots DELETE] R2 purge warning:',
      redactSecrets(err instanceof Error ? err.message : 'R2 purge failed')
    );
  }

  // Compact remaining shot numbers 1..N sequentially in ascending order (strictly decreasing indices never collide).
  const { data: remainingRows } = await auth.db
    .from('forge_shot_cards')
    .select('id, shot_number')
    .eq('episode_plan_id', targetPlanId)
    .eq('series_id', seriesId)
    .order('shot_number', { ascending: true });

  const remaining = (remainingRows ?? []) as Array<{ id: string; shot_number: number }>;
  for (let i = 0; i < remaining.length; i += 1) {
    const expected = i + 1;
    if (remaining[i].shot_number !== expected) {
      await auth.db
        .from('forge_shot_cards')
        .update({ shot_number: expected })
        .eq('id', remaining[i].id)
        .eq('series_id', seriesId);
    }
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0005Required: false,
    deletedId: shotId,
    deletedR2Count,
  });
}
