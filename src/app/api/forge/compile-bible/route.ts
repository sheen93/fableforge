import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import {
  compileForgeWorkspaceToShowBible,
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

export async function POST(request: NextRequest) {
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
  });
}
