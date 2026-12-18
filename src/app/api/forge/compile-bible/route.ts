import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import {
  compileForgeWorkspaceToShowBible,
  normalizeCraftComparisonRow,
  normalizeFinishingProfileRow,
  type ForgeBibleShotTakeInput,
} from '@/lib/forge/bible-compiler';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  normalizeEpisodePlanRow,
  normalizeShotCardRow,
  normalizeWorldAssetRow,
  parseJsonBodyObject,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  normalizeShowBible,
  type Episode,
  type RawShowBibleRow,
} from '@/lib/types/database.types';
import type {
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeFinishingProfile,
  SeriesCraftComparison,
} from '@/lib/types/phase8-finishing-nle.types';
import { compileForgeShotsToXRayCues } from '@/lib/xray/timeline-cue-engine';

function sanitizeFallbackWorldAssets(
  raw: unknown,
  seriesId: string,
  creatorId: string
): ForgeWorldAsset[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecord)
    .slice(0, 120)
    .map((item) =>
      normalizeWorldAssetRow({
        ...item,
        id: trimText(item.id, 64) || crypto.randomUUID(),
        series_id: seriesId,
        creator_id: creatorId,
      })
    )
    .filter((asset): asset is ForgeWorldAsset => asset !== null);
}

function sanitizeFallbackEpisodePlans(
  raw: unknown,
  seriesId: string,
  seriesDefaultAspect: string | null | undefined
): ForgeEpisodePlan[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecord)
    .slice(0, 120)
    .map((item) =>
      normalizeEpisodePlanRow(
        {
          ...item,
          id: trimText(item.id, 64) || crypto.randomUUID(),
          series_id: seriesId,
        },
        seriesDefaultAspect
      )
    )
    .filter((plan): plan is ForgeEpisodePlan => plan !== null);
}

function sanitizeFallbackShotCards(
  raw: unknown,
  seriesId: string,
  seriesDefaultAspect: string | null | undefined
): ForgeShotCard[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(isRecord)
    .slice(0, 500)
    .map((item, idx) =>
      normalizeShotCardRow(
        {
          ...item,
          id: trimText(item.id, 64) || crypto.randomUUID(),
          episode_plan_id: trimText(item.episode_plan_id, 64) || crypto.randomUUID(),
          series_id: seriesId,
          shot_number:
            typeof item.shot_number === 'number' && Number.isFinite(item.shot_number)
              ? item.shot_number
              : idx + 1,
        },
        seriesDefaultAspect
      )
    )
    .filter((shot): shot is ForgeShotCard => shot !== null);
}

function sanitizeFallbackShotTakes(raw: unknown): ForgeBibleShotTakeInput[] {
  if (!Array.isArray(raw)) return [];
  const results: ForgeBibleShotTakeInput[] = [];

  for (const item of raw) {
    if (!isRecord(item)) continue;
    const dialectRaw = isRecord(item.dialect_payload) ? item.dialect_payload : undefined;
    results.push({
      id: trimText(item.id, 64) || undefined,
      shot_card_id:
        typeof item.shot_card_id === 'string' && item.shot_card_id.trim()
          ? item.shot_card_id.trim().slice(0, 64)
          : null,
      platform_slug: trimText(item.platform_slug, 40) || undefined,
      is_winning_take: Boolean(item.is_winning_take),
      selection_rationale: trimText(item.selection_rationale, 1000),
      dialect_payload: dialectRaw,
    });
    if (results.length >= 500) break;
  }

  return results;
}

function sanitizeFallbackCraftComparisons(
  raw: unknown,
  seriesId: string
): SeriesCraftComparison[] {
  if (!Array.isArray(raw)) return [];
  const results: SeriesCraftComparison[] = [];

  for (let i = 0; i < raw.length && results.length < 48; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;

    const normalized = normalizeCraftComparisonRow(
      {
        id: trimText(item.id, 64) || crypto.randomUUID(),
        series_id: seriesId,
        episode_number: item.episodeNumber ?? item.episode_number,
        shot_number: item.shotNumber ?? item.shot_number,
        title: item.title,
        raw_gen_image_url: item.rawGenImageUrl ?? item.raw_gen_image_url,
        crafted_final_image_url:
          item.craftedFinalImageUrl ?? item.crafted_final_image_url,
        craft_categories: item.craftCategories ?? item.craft_categories,
        human_delta_note: item.humanDeltaNote ?? item.human_delta_note,
        manual_minutes_logged:
          item.manualMinutesLogged ?? item.manual_minutes_logged,
        model_used: item.modelUsed ?? item.model_used,
        sort_order: item.sortOrder ?? item.sort_order ?? i,
        created_at: item.createdAt ?? item.created_at,
      },
      seriesId
    );
    if (normalized) {
      results.push(normalized);
    }
  }

  return results;
}

function sanitizeFallbackFinishingProfiles(
  raw: unknown,
  seriesId: string
): ForgeFinishingProfile[] {
  if (!Array.isArray(raw)) return [];
  const results: ForgeFinishingProfile[] = [];

  for (let i = 0; i < raw.length && results.length < 120; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;

    const episodePlanId = trimText(
      item.episodePlanId ?? item.episode_plan_id,
      64
    );
    if (!episodePlanId) continue;

    const normalized = normalizeFinishingProfileRow(
      {
        id: trimText(item.id, 64) || `local-finishing-${episodePlanId}`,
        series_id: seriesId,
        episode_plan_id: episodePlanId,
        fps: item.fps,
        look_preset_slug: item.lookPresetSlug ?? item.look_preset_slug,
        lut_parameters: item.lutParameters ?? item.lut_parameters,
        room_tone_preset: item.roomTonePreset ?? item.room_tone_preset,
        room_tone_url: item.roomToneUrl ?? item.room_tone_url,
        leitmotif_notes: item.leitmotifNotes ?? item.leitmotif_notes,
        shot_edit_decisions:
          item.shotEditDecisions ?? item.shot_edit_decisions,
        created_at: item.createdAt ?? item.created_at,
        updated_at: item.updatedAt ?? item.updated_at,
      },
      seriesId,
      episodePlanId
    );
    if (normalized) {
      results.push(normalized);
    }
  }

  return results;
}

async function requireAuthenticatedRequest(): Promise<NextResponse | null> {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 }
    );
  }
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) {
      return NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      );
    }
    return null;
  } catch (err) {
    console.warn('[api/forge/compile-bible] authentication probe failed:', err);
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 }
    );
  }
}

export async function POST(request: NextRequest) {
  const unauthenticatedResponse = await requireAuthenticatedRequest();
  if (unauthenticatedResponse) return unauthenticatedResponse;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  if (!auth.capabilities.canUseAdvancedForge) {
    return NextResponse.json(
      {
        error:
          'Compiling Forge World & Script into a public Show Bible unlocks at Maker Lv. 2 (Artisan) with an active Maker Badge.',
      },
      { status: 403 }
    );
  }

  let creatorName = auth.creator?.display_name?.trim() || 'Series Director';
  if (!auth.creator || auth.series.creator_id !== auth.creator.id) {
    const { data: seriesOwner } = await auth.db
      .from('creators')
      .select('display_name')
      .eq('id', auth.series.creator_id)
      .maybeSingle();
    const ownerName = (seriesOwner as { display_name?: string } | null)?.display_name?.trim();
    if (ownerName) {
      creatorName = ownerName;
    }
  }

  const [
    worldAssetsRes,
    episodePlansRes,
    shotCardsRes,
    showBibleRes,
    episodesRes,
    shotTakesRes,
    craftComparisonsRes,
    finishingProfilesRes,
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
      .from('show_bibles')
      .select('*')
      .eq('series_id', seriesId)
      .is('episode_id', null)
      .maybeSingle(),
    auth.db
      .from('episodes')
      .select('*')
      .eq('series_id', seriesId)
      .order('season_number', { ascending: true })
      .order('episode_number', { ascending: true }),
    auth.db
      .from('forge_shot_takes')
      .select(
        'id, shot_card_id, platform_slug, is_winning_take, selection_rationale, dialect_payload'
      )
      .eq('series_id', seriesId),
    auth.db
      .from('series_craft_comparisons')
      .select('*')
      .eq('series_id', seriesId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false }),
    auth.db
      .from('forge_finishing_profiles')
      .select('*')
      .eq('series_id', seriesId),
  ]);

  if (showBibleRes.error) {
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          showBibleRes.error,
          'Unable to load existing Show Bible.'
        ),
      },
      { status: 400 }
    );
  }

  if (episodesRes.error && !isMissingSchemaError(episodesRes.error)) {
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          episodesRes.error,
          'Unable to load series episodes for Show Bible compilation.'
        ),
      },
      { status: 400 }
    );
  }

  const worldMissing = isMissingSchemaError(worldAssetsRes.error);
  const plansMissing = isMissingSchemaError(episodePlansRes.error);
  const shotsMissing = isMissingSchemaError(shotCardsRes.error);
  const shotTakesMissing = isMissingSchemaError(shotTakesRes.error);
  const craftMissing = isMissingSchemaError(craftComparisonsRes.error);
  const finishingMissing = isMissingSchemaError(finishingProfilesRes.error);

  const unexpectedError =
    (!worldMissing ? worldAssetsRes.error : null) ??
    (!plansMissing ? episodePlansRes.error : null) ??
    (!shotsMissing ? shotCardsRes.error : null);

  if (unexpectedError) {
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          unexpectedError,
          'Unable to load Forge workspace records for Show Bible compilation.'
        ),
      },
      { status: 400 }
    );
  }

  if (shotTakesRes.error && !shotTakesMissing) {
    console.warn(
      '[api/forge/compile-bible POST] unable to load forge_shot_takes:',
      shotTakesRes.error
    );
  }
  if (craftComparisonsRes.error && !craftMissing) {
    console.warn(
      '[api/forge/compile-bible POST] unable to load series_craft_comparisons:',
      craftComparisonsRes.error
    );
  }
  if (finishingProfilesRes.error && !finishingMissing) {
    console.warn(
      '[api/forge/compile-bible POST] unable to load forge_finishing_profiles:',
      finishingProfilesRes.error
    );
  }

  const episodes: Episode[] = !episodesRes.error
    ? ((episodesRes.data ?? []) as Episode[])
    : [];

  const dbWorldAssets = !worldAssetsRes.error
    ? (worldAssetsRes.data ?? [])
        .map((row) => normalizeWorldAssetRow(row))
        .filter((item): item is ForgeWorldAsset => item !== null)
    : [];

  const dbEpisodePlans = !episodePlansRes.error
    ? (episodePlansRes.data ?? [])
        .map((row) => normalizeEpisodePlanRow(row, auth.series.primary_aspect_ratio))
        .filter((item): item is ForgeEpisodePlan => item !== null)
    : [];

  const dbShotCards = !shotCardsRes.error
    ? (shotCardsRes.data ?? [])
        .map((row) => normalizeShotCardRow(row, auth.series.primary_aspect_ratio))
        .filter((item): item is ForgeShotCard => item !== null)
    : [];

  const dbShotTakes = !shotTakesRes.error
    ? sanitizeFallbackShotTakes(shotTakesRes.data)
    : [];

  const dbCraftComparisons: SeriesCraftComparison[] = !craftComparisonsRes.error
    ? (craftComparisonsRes.data ?? [])
        .map((row) => normalizeCraftComparisonRow(row, seriesId))
        .filter((item): item is SeriesCraftComparison => item !== null)
    : [];

  const dbFinishingProfiles: ForgeFinishingProfile[] = !finishingProfilesRes.error
    ? (finishingProfilesRes.data ?? [])
        .map((row) => normalizeFinishingProfileRow(row, seriesId, ''))
        .filter((item): item is ForgeFinishingProfile => item !== null)
    : [];

  const fallbackWorkspace = isRecord(body.fallbackWorkspace)
    ? body.fallbackWorkspace
    : null;

  const fallbackWorldAssets = sanitizeFallbackWorldAssets(
    body.worldAssets ?? fallbackWorkspace?.worldAssets,
    seriesId,
    auth.series.creator_id
  );
  const fallbackEpisodePlans = sanitizeFallbackEpisodePlans(
    body.episodePlans ?? fallbackWorkspace?.episodePlans,
    seriesId,
    auth.series.primary_aspect_ratio
  );
  const fallbackShotCards = sanitizeFallbackShotCards(
    body.shotCards ?? fallbackWorkspace?.shotCards,
    seriesId,
    auth.series.primary_aspect_ratio
  );
  const fallbackShotTakes = sanitizeFallbackShotTakes(
    body.shotTakes ?? fallbackWorkspace?.shotTakes
  );

  const rawClientCraftComparisons =
    body.craftComparisons ??
    body.craft_comparisons ??
    fallbackWorkspace?.craftComparisons;
  const hasClientCraftComparisons = rawClientCraftComparisons !== undefined;
  const clientCraftComparisons = sanitizeFallbackCraftComparisons(
    rawClientCraftComparisons,
    seriesId
  );

  const rawClientFinishingProfiles =
    body.finishingProfiles ??
    body.finishing_profiles ??
    fallbackWorkspace?.finishingProfiles ??
    (body.finishingProfile ?? body.finishing_profile
      ? [body.finishingProfile ?? body.finishing_profile]
      : undefined);
  const hasClientFinishingProfiles = rawClientFinishingProfiles !== undefined;
  const clientFinishingProfiles = sanitizeFallbackFinishingProfiles(
    rawClientFinishingProfiles,
    seriesId
  );

  const worldAssets =
    worldMissing || (dbWorldAssets.length === 0 && fallbackWorldAssets.length > 0)
      ? fallbackWorldAssets
      : dbWorldAssets;

  const episodePlans =
    plansMissing || (dbEpisodePlans.length === 0 && fallbackEpisodePlans.length > 0)
      ? fallbackEpisodePlans
      : dbEpisodePlans;

  const shotCards =
    shotsMissing || (dbShotCards.length === 0 && fallbackShotCards.length > 0)
      ? fallbackShotCards
      : dbShotCards;

  const shotTakes =
    shotTakesMissing || (dbShotTakes.length === 0 && fallbackShotTakes.length > 0)
      ? fallbackShotTakes
      : dbShotTakes;

  // Merge craft comparisons (prefer client updates for matching IDs, keep DB-only rows)
  const dbCraftIdByContentKey = new Map<string, string>();
  for (const row of dbCraftComparisons) {
    const contentKey = `${row.episode_number}:${row.shot_number ?? 'none'}:${row.title}:${row.raw_gen_image_url}:${row.crafted_final_image_url}`;
    dbCraftIdByContentKey.set(contentKey, row.id);
  }

  const normalizedClientCraftComparisons: SeriesCraftComparison[] =
    clientCraftComparisons.map((item) => {
      const contentKey = `${item.episode_number}:${item.shot_number ?? 'none'}:${item.title}:${item.raw_gen_image_url}:${item.crafted_final_image_url}`;
      const matchedDbId = UUID_RE.test(item.id)
        ? item.id
        : dbCraftIdByContentKey.get(contentKey) ?? crypto.randomUUID();
      return {
        ...item,
        id: matchedDbId,
      };
    });

  const mergedCraftById = new Map<string, SeriesCraftComparison>();
  for (const row of dbCraftComparisons) {
    mergedCraftById.set(row.id, row);
  }
  for (const item of normalizedClientCraftComparisons) {
    mergedCraftById.set(item.id, item);
  }
  const mergedCraftComparisons = Array.from(mergedCraftById.values());

  const effectiveCraftComparisons: SeriesCraftComparison[] | undefined =
    mergedCraftComparisons.length > 0
      ? mergedCraftComparisons
      : craftMissing && !hasClientCraftComparisons
        ? undefined
        : [];

  // Merge finishing profiles by episode_plan_id
  const mergedFinishingByPlan = new Map<string, ForgeFinishingProfile>();
  for (const row of dbFinishingProfiles) {
    mergedFinishingByPlan.set(row.episode_plan_id, row);
  }
  for (const item of clientFinishingProfiles) {
    mergedFinishingByPlan.set(item.episode_plan_id, item);
  }
  const mergedFinishingProfiles = Array.from(mergedFinishingByPlan.values());

  const effectiveFinishingProfiles: ForgeFinishingProfile[] | undefined =
    mergedFinishingProfiles.length > 0
      ? mergedFinishingProfiles
      : finishingMissing && !hasClientFinishingProfiles
        ? undefined
        : [];

  const existingBible = showBibleRes.data
    ? normalizeShowBible(showBibleRes.data as RawShowBibleRow)
    : null;

  const compiled = compileForgeWorkspaceToShowBible({
    seriesTitle: auth.series.title,
    creatorName,
    worldAssets,
    episodePlans,
    shotCards,
    episodes,
    shotTakes,
    craftComparisons: effectiveCraftComparisons,
    finishingProfiles: effectiveFinishingProfiles,
    existingBible,
  });

  const payload = {
    series_id: seriesId,
    episode_id: null,
    generation_stack: compiled.generation_stack,
    character_sheets: compiled.character_sheets,
    prompt_ledger: compiled.prompt_ledger,
    world_lore_markdown: compiled.world_lore_markdown,
    timeline_rules_markdown: compiled.timeline_rules_markdown,
    human_authorship_log: compiled.human_authorship_log,
    updated_at: new Date().toISOString(),
  };

  const saveResult = existingBible?.id
    ? await auth.db
        .from('show_bibles')
        .update(payload)
        .eq('id', existingBible.id)
        .select('*')
        .single()
    : await auth.db.from('show_bibles').insert(payload).select('*').single();

  if (saveResult.error || !saveResult.data) {
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          saveResult.error,
          'Unable to save compiled Show Bible.'
        ),
      },
      { status: 400 }
    );
  }

  const uscoVerified = compiled.summary.uscoReady;

  const { error: seriesUpdateError } = await auth.db
    .from('series')
    .update({ usco_human_authorship_verified: uscoVerified })
    .eq('id', seriesId);

  if (seriesUpdateError) {
    console.warn(
      '[api/forge/compile-bible POST] failed updating usco_human_authorship_verified:',
      seriesUpdateError
    );
  }

  // Sync any client-passed craftComparisons into public.series_craft_comparisons (0008) when available
  let migration0008Required = craftMissing || finishingMissing;
  let craftComparisonsSynced = !craftMissing;

  if (normalizedClientCraftComparisons.length > 0) {
    try {
      const existingOwnedIds = new Set(
        dbCraftComparisons.map((existing) => existing.id)
      );
      const craftSyncRows = normalizedClientCraftComparisons.map((item) => ({
        id:
          UUID_RE.test(item.id) && existingOwnedIds.has(item.id)
            ? item.id
            : crypto.randomUUID(),
        series_id: seriesId,
        episode_number: item.episode_number,
        shot_number: item.shot_number,
        title: item.title,
        raw_gen_image_url: item.raw_gen_image_url,
        crafted_final_image_url: item.crafted_final_image_url,
        craft_categories: item.craft_categories,
        human_delta_note: item.human_delta_note,
        manual_minutes_logged: item.manual_minutes_logged,
        model_used: item.model_used,
        sort_order: item.sort_order,
      }));

      const { error: syncCraftErr } = await auth.db
        .from('series_craft_comparisons')
        .upsert(craftSyncRows, { onConflict: 'id' });

      if (syncCraftErr) {
        if (isMissingSchemaError(syncCraftErr)) {
          migration0008Required = true;
          craftComparisonsSynced = false;
        } else {
          console.warn(
            '[api/forge/compile-bible POST] series_craft_comparisons upsert warning:',
            syncCraftErr
          );
          craftComparisonsSynced = false;
        }
      } else {
        craftComparisonsSynced = true;
      }
    } catch (err) {
      console.warn(
        '[api/forge/compile-bible POST] craft comparison sync warning:',
        err
      );
      craftComparisonsSynced = false;
    }
  }

  // Sync compiled shot cues into public.episode_xray_cues (0007) when available
  const rawCompiledCues = compileForgeShotsToXRayCues({
    seriesId,
    episodes,
    episodePlans,
    shotCards,
    worldAssets,
  });

  const validEpisodeIds = new Set(episodes.map((ep) => ep.id));
  const seenCuePairs = new Set<string>();
  const xrayInsertRows = rawCompiledCues
    .filter((cue) => {
      const pairKey = `${cue.episode_number}:${cue.shot_number}`;
      if (seenCuePairs.has(pairKey)) return false;
      seenCuePairs.add(pairKey);
      return Number.isFinite(cue.start_seconds) && cue.end_seconds > cue.start_seconds;
    })
    .map((cue) => ({
      id: UUID_RE.test(cue.id) ? cue.id : crypto.randomUUID(),
      series_id: seriesId,
      episode_id:
        cue.episode_id && validEpisodeIds.has(cue.episode_id) ? cue.episode_id : null,
      episode_number: cue.episode_number,
      shot_number: cue.shot_number,
      start_seconds: cue.start_seconds,
      end_seconds: cue.end_seconds,
      scene_slugline: cue.scene_slugline,
      shot_type: cue.shot_type,
      camera_motion: cue.camera_motion,
      tool_slug: cue.tool_slug,
      model_label: cue.model_label,
      prompt_summary: cue.prompt_summary,
      negative_prompt: cue.negative_prompt,
      seed_lock: cue.seed_lock,
      character_names: cue.character_names,
      human_craft_note: cue.human_craft_note,
      provenance_hash: cue.provenance_hash,
      updated_at: new Date().toISOString(),
    }));

  let xraySynced = false;
  let migration0007Required = false;

  try {
    const { error: deleteCuesErr } = await auth.db
      .from('episode_xray_cues')
      .delete()
      .eq('series_id', seriesId);

    if (deleteCuesErr) {
      if (isMissingSchemaError(deleteCuesErr)) {
        migration0007Required = true;
      } else {
        console.warn(
          '[api/forge/compile-bible POST] episode_xray_cues delete warning:',
          deleteCuesErr
        );
      }
    } else if (xrayInsertRows.length > 0) {
      const { error: upsertCuesErr } = await auth.db
        .from('episode_xray_cues')
        .upsert(xrayInsertRows, {
          onConflict: 'series_id,episode_number,shot_number',
        });

      if (upsertCuesErr) {
        if (isMissingSchemaError(upsertCuesErr)) {
          migration0007Required = true;
        } else {
          console.warn(
            '[api/forge/compile-bible POST] episode_xray_cues upsert warning:',
            upsertCuesErr
          );
        }
      } else {
        xraySynced = true;
      }
    } else {
      xraySynced = true;
    }
  } catch (err) {
    console.warn('[api/forge/compile-bible POST] X-Ray cue sync warning:', err);
  }

  try {
    revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);
    revalidatePath('/forge');
    if (auth.series.slug) {
      revalidatePath(`/series/${auth.series.slug}`);
      revalidatePath(`/series/${auth.series.slug}/certificate`);
    }
    revalidatePath('/');
    revalidatePath('/explore');
  } catch (err) {
    console.warn('[api/forge/compile-bible POST] cache revalidation warning:', err);
  }

  return NextResponse.json({
    showBible: normalizeShowBible(saveResult.data as RawShowBibleRow),
    summary: compiled.summary,
    uscoVerified,
    xrayCuesCount: xrayInsertRows.length,
    xraySynced,
    migration0007Required,
    craftComparisonsCount:
      compiled.human_authorship_log.craft_comparisons?.length ?? 0,
    craftComparisonsSynced,
    migration0008Required,
  });
}
