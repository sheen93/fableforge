import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { compileForgeWorkspaceToShowBible } from '@/lib/forge/bible-compiler';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  normalizeEpisodePlanRow,
  normalizeShotCardRow,
  normalizeWorldAssetRow,
  parseJsonBodyObject,
  trimText,
} from '@/lib/forge/ownership';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { normalizeShowBible, type RawShowBibleRow } from '@/lib/types/database.types';
import type {
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';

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

  const [worldAssetsRes, episodePlansRes, shotCardsRes, showBibleRes] =
    await Promise.all([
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

  const worldMissing = isMissingSchemaError(worldAssetsRes.error);
  const plansMissing = isMissingSchemaError(episodePlansRes.error);
  const shotsMissing = isMissingSchemaError(shotCardsRes.error);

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

  const fallbackWorldAssets = sanitizeFallbackWorldAssets(
    body.worldAssets,
    seriesId,
    auth.series.creator_id
  );
  const fallbackEpisodePlans = sanitizeFallbackEpisodePlans(
    body.episodePlans,
    seriesId,
    auth.series.primary_aspect_ratio
  );
  const fallbackShotCards = sanitizeFallbackShotCards(
    body.shotCards,
    seriesId,
    auth.series.primary_aspect_ratio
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

  const existingBible = showBibleRes.data
    ? normalizeShowBible(showBibleRes.data as RawShowBibleRow)
    : null;

  const compiled = compileForgeWorkspaceToShowBible({
    seriesTitle: auth.series.title,
    creatorName,
    worldAssets,
    episodePlans,
    shotCards,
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

  try {
    revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);
    revalidatePath('/forge');
    revalidatePath(`/series/${auth.series.slug}`);
    revalidatePath(`/series/${auth.series.slug}/certificate`);
    revalidatePath('/');
    revalidatePath('/explore');
  } catch (err) {
    console.warn('[api/forge/compile-bible POST] cache revalidation warning:', err);
  }

  return NextResponse.json({
    showBible: normalizeShowBible(saveResult.data as RawShowBibleRow),
    summary: compiled.summary,
    uscoVerified,
  });
}
