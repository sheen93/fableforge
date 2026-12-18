import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  normalizeEpisodePlanRow,
  normalizeShotCardRow,
  normalizeWorldAssetRow,
  resolveAspectRatio,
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
  ForgeWorkspaceSnapshot,
} from '@/lib/types/phase5-episodic-forge.types';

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

  const [worldAssetsRes, episodePlansRes, shotCardsRes, episodesRes, showBibleRes] =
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

  const snapshot: ForgeWorkspaceSnapshot = {
    seriesId,
    schema0005Applied: true,
    worldAssets,
    episodePlans,
    shotCards,
    existingShowBible,
    publishedEpisodes,
    capabilities: auth.capabilities,
  };

  return NextResponse.json(snapshot);
}
