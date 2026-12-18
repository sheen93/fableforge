import type { User } from '@supabase/supabase-js';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  getReadableSupabaseError,
  isMissingSchemaError,
  isMissingTableError,
} from '@/lib/supabase/errors';
import {
  normalizeShowBible,
  type Creator,
  type CreatorChannelData,
  type CreatorSummary,
  type Episode,
  type FeedSeriesItem,
  type LibraryVaultData,
  type LocalWatchProgressEntry,
  type RawShowBibleRow,
  type Series,
  type SeriesRating,
  type SeriesRatingSummary,
  type ShowBible,
  type UserLibraryItem,
  type WatchProgress,
} from '@/lib/types/database.types';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';

const CREATOR_SUMMARY_BASE_COLUMNS =
  'id, handle, display_name, bio, avatar_url, tier, is_claimed';
const CREATOR_SUMMARY_EXTENDED_COLUMNS =
  'id, handle, display_name, bio, avatar_url, tier, is_claimed, profile_class, maker_level, maker_badge_active, studio_bridge_eligible';

export interface CurrentUserContext {
  isConfigured: boolean;
  user: User | null;
  creator: Creator | null;
  isCurator: boolean;
}

type SeriesWithCreatorRow = Series & {
  creators: CreatorSummary | CreatorSummary[] | null;
};

function unwrapCreatorSummary(
  raw: CreatorSummary | CreatorSummary[] | null | undefined,
  fallbackId: string
): CreatorSummary {
  const picked = Array.isArray(raw) ? raw[0] : raw;
  if (picked) return picked;
  return {
    id: fallbackId,
    handle: 'creator',
    display_name: 'FableForge Auteur',
    bio: null,
    avatar_url: null,
  };
}

function sortEpisodesChronological(list: Episode[]): Episode[] {
  return [...list].sort((a, b) => {
    if (a.season_number !== b.season_number) {
      return a.season_number - b.season_number;
    }
    return a.episode_number - b.episode_number;
  });
}

function buildRatingSummaryMap(
  ratings: Array<{ series_id: string; rating: number; user_id: string }>,
  viewerUserId: string | null
): Map<string, SeriesRatingSummary> {
  const accumulator = new Map<
    string,
    { sum: number; count: number; userRating: number | null }
  >();

  for (const row of ratings) {
    const prev = accumulator.get(row.series_id) ?? {
      sum: 0,
      count: 0,
      userRating: null,
    };
    prev.sum += row.rating;
    prev.count += 1;
    if (viewerUserId && row.user_id === viewerUserId) {
      prev.userRating = row.rating;
    }
    accumulator.set(row.series_id, prev);
  }

  const result = new Map<string, SeriesRatingSummary>();
  for (const [seriesId, stats] of accumulator.entries()) {
    result.set(seriesId, {
      average: stats.count > 0 ? Number((stats.sum / stats.count).toFixed(1)) : null,
      count: stats.count,
      userRating: stats.userRating,
    });
  }

  return result;
}

const EMPTY_RATING_SUMMARY: SeriesRatingSummary = {
  average: null,
  count: 0,
  userRating: null,
};

function rethrowIfDynamicUsageError(err: unknown): void {
  if (
    typeof err === 'object' &&
    err !== null &&
    'digest' in err &&
    (err as { digest?: unknown }).digest === 'DYNAMIC_SERVER_USAGE'
  ) {
    throw err;
  }
}

export async function getCurrentUserContext(): Promise<CurrentUserContext> {
  if (!isSupabaseConfigured()) {
    return { isConfigured: false, user: null, creator: null, isCurator: false };
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return { isConfigured: true, user: null, creator: null, isCurator: false };
    }

    const { data: creator, error: creatorError } = await supabase
      .from('creators')
      .select('*')
      .eq('auth_user_id', user.id)
      .maybeSingle();

    if (creatorError) {
      console.error('[getCurrentUserContext] creator lookup error:', creatorError.message);
    }

    return {
      isConfigured: true,
      user,
      creator: (creator as Creator | null) ?? null,
      isCurator: isUserAdmin(user.email ?? null),
    };
  } catch (err) {
    rethrowIfDynamicUsageError(err);
    console.error('[getCurrentUserContext] unexpected error:', err);
    return { isConfigured: true, user: null, creator: null, isCurator: false };
  }
}

export async function getFeedData(viewerUserId: string | null): Promise<{
  items: FeedSeriesItem[];
  migration0002Missing: boolean;
  error: string | null;
}> {
  if (!isSupabaseConfigured()) {
    return { items: [], migration0002Missing: false, error: null };
  }

  try {
    const supabase = await createClient();
    let { data: seriesRows, error: seriesError } = await supabase
      .from('series')
      .select(`*, creators ( ${CREATOR_SUMMARY_EXTENDED_COLUMNS} )`)
      .eq('is_published', true)
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false });

    if (seriesError && isMissingSchemaError(seriesError)) {
      const fallbackRes = await supabase
        .from('series')
        .select(`*, creators ( ${CREATOR_SUMMARY_BASE_COLUMNS} )`)
        .eq('is_published', true)
        .order('is_featured', { ascending: false })
        .order('created_at', { ascending: false });
      seriesRows = fallbackRes.data;
      seriesError = fallbackRes.error;
    }

    if (seriesError) {
      return {
        items: [],
        migration0002Missing: false,
        error: getReadableSupabaseError(seriesError, 'Unable to load published series feed.'),
      };
    }

    const typedSeriesRows = (seriesRows ?? []) as SeriesWithCreatorRow[];
    if (typedSeriesRows.length === 0) {
      return { items: [], migration0002Missing: false, error: null };
    }

    const seriesIds = typedSeriesRows.map((s) => s.id);

    const [episodesRes, biblesRes, ratingsRes, libraryRes] = await Promise.all([
      supabase
        .from('episodes')
        .select('*')
        .in('series_id', seriesIds)
        .order('season_number', { ascending: true })
        .order('episode_number', { ascending: true }),
      supabase.from('show_bibles').select('*').in('series_id', seriesIds),
      supabase
        .from('series_ratings')
        .select('series_id, rating, user_id')
        .in('series_id', seriesIds),
      viewerUserId
        ? supabase
            .from('user_library_items')
            .select('series_id')
            .eq('user_id', viewerUserId)
            .not('series_id', 'is', null)
        : Promise.resolve({ data: [], error: null }),
    ]);

    let migration0002Missing = false;

    if (ratingsRes.error) {
      if (isMissingTableError(ratingsRes.error)) {
        migration0002Missing = true;
      } else {
        console.warn('[getFeedData] series_ratings error:', ratingsRes.error.message);
      }
    }

    if (libraryRes.error) {
      if (isMissingTableError(libraryRes.error)) {
        migration0002Missing = true;
      } else {
        console.warn('[getFeedData] user_library_items error:', libraryRes.error.message);
      }
    }

    const episodesBySeries = new Map<string, Episode[]>();
    for (const ep of (episodesRes.data ?? []) as Episode[]) {
      const existing = episodesBySeries.get(ep.series_id) ?? [];
      existing.push(ep);
      episodesBySeries.set(ep.series_id, existing);
    }

    const biblesBySeries = new Map<string, ShowBible>();
    for (const rawBible of (biblesRes.data ?? []) as RawShowBibleRow[]) {
      const normalized = normalizeShowBible(rawBible);
      const existing = biblesBySeries.get(rawBible.series_id);
      if (!existing || rawBible.episode_id === null) {
        biblesBySeries.set(rawBible.series_id, normalized);
      }
    }

    const ratingsList = ratingsRes.error
      ? []
      : ((ratingsRes.data ?? []) as Array<{ series_id: string; rating: number; user_id: string }>);
    const ratingMap = buildRatingSummaryMap(ratingsList, viewerUserId);

    const bookmarkedIds = new Set<string>();
    if (!libraryRes.error && Array.isArray(libraryRes.data)) {
      for (const row of libraryRes.data as Array<{ series_id: string | null }>) {
        if (row.series_id) {
          bookmarkedIds.add(row.series_id);
        }
      }
    }

    const items: FeedSeriesItem[] = typedSeriesRows.map((row) => {
      const { creators: creatorRaw, ...seriesOnly } = row;
      const creator = unwrapCreatorSummary(creatorRaw, seriesOnly.creator_id);
      const episodes = sortEpisodesChronological(episodesBySeries.get(seriesOnly.id) ?? []);

      return {
        series: seriesOnly,
        creator,
        episodes,
        leadEpisode: episodes[0] ?? null,
        showBible: biblesBySeries.get(seriesOnly.id) ?? null,
        ratingSummary: ratingMap.get(seriesOnly.id) ?? EMPTY_RATING_SUMMARY,
        isBookmarked: bookmarkedIds.has(seriesOnly.id),
      };
    });

    return { items, migration0002Missing, error: null };
  } catch (err) {
    rethrowIfDynamicUsageError(err);
    console.error('[getFeedData] unexpected error:', err);
    return {
      items: [],
      migration0002Missing: false,
      error: 'Unexpected error loading discovery feed.',
    };
  }
}

export async function getCreatorChannelData(
  handle: string,
  viewerUserId: string | null
): Promise<CreatorChannelData | null> {
  if (!isSupabaseConfigured()) return null;

  const normalizedHandle = handle.trim().toLowerCase();
  if (!normalizedHandle) return null;

  try {
    const supabase = await createClient();
    const { data: creatorRow, error: creatorError } = await supabase
      .from('creators')
      .select('*')
      .eq('handle', normalizedHandle)
      .maybeSingle();

    if (creatorError || !creatorRow) {
      return null;
    }

    const creator = creatorRow as Creator;

    const { data: seriesRows } = await supabase
      .from('series')
      .select('*')
      .eq('creator_id', creator.id)
      .eq('is_published', true)
      .order('is_featured', { ascending: false })
      .order('created_at', { ascending: false });

    const seriesListRaw = (seriesRows ?? []) as Series[];
    const seriesIds = seriesListRaw.map((s) => s.id);

    const [episodesRes, biblesRes, ratingsRes, followRes] = await Promise.all([
      seriesIds.length > 0
        ? supabase
            .from('episodes')
            .select('*')
            .in('series_id', seriesIds)
            .order('season_number', { ascending: true })
            .order('episode_number', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      seriesIds.length > 0
        ? supabase.from('show_bibles').select('*').in('series_id', seriesIds)
        : Promise.resolve({ data: [], error: null }),
      seriesIds.length > 0
        ? supabase
            .from('series_ratings')
            .select('series_id, rating, user_id')
            .in('series_id', seriesIds)
        : Promise.resolve({ data: [], error: null }),
      viewerUserId
        ? supabase
            .from('user_library_items')
            .select('id')
            .eq('user_id', viewerUserId)
            .eq('followed_creator_id', creator.id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    let migration0002Missing = false;
    if (ratingsRes.error && isMissingTableError(ratingsRes.error)) {
      migration0002Missing = true;
    }
    if (followRes.error && isMissingTableError(followRes.error)) {
      migration0002Missing = true;
    }

    const episodesBySeries = new Map<string, Episode[]>();
    for (const ep of (episodesRes.data ?? []) as Episode[]) {
      const list = episodesBySeries.get(ep.series_id) ?? [];
      list.push(ep);
      episodesBySeries.set(ep.series_id, list);
    }

    const biblesBySeries = new Map<string, ShowBible>();
    for (const rawBible of (biblesRes.data ?? []) as RawShowBibleRow[]) {
      const normalized = normalizeShowBible(rawBible);
      const existing = biblesBySeries.get(rawBible.series_id);
      if (!existing || rawBible.episode_id === null) {
        biblesBySeries.set(rawBible.series_id, normalized);
      }
    }

    const ratingsList = ratingsRes.error
      ? []
      : ((ratingsRes.data ?? []) as Array<{ series_id: string; rating: number; user_id: string }>);
    const ratingMap = buildRatingSummaryMap(ratingsList, viewerUserId);

    const seriesTitleMap = new Map<string, { slug: string; title: string }>();
    for (const s of seriesListRaw) {
      seriesTitleMap.set(s.id, { slug: s.slug, title: s.title });
    }

    const seriesList = seriesListRaw.map((series) => ({
      series,
      episodes: sortEpisodesChronological(episodesBySeries.get(series.id) ?? []),
      ratingSummary: ratingMap.get(series.id) ?? EMPTY_RATING_SUMMARY,
      showBible: biblesBySeries.get(series.id) ?? null,
    }));

    const blueprints: CreatorChannelData['blueprints'] = seriesList
      .filter((entry): entry is typeof entry & { showBible: ShowBible } => entry.showBible !== null)
      .map((entry) => ({
        series: entry.series,
        showBible: entry.showBible,
        leadEpisode: entry.episodes[0] ?? null,
      }));

    const allEpisodes = seriesList.flatMap((entry) =>
      entry.episodes.map((episode) => ({
        episode,
        seriesSlug: entry.series.slug,
        seriesTitle: entry.series.title,
        seriesRatingAverage: entry.ratingSummary.average,
      }))
    );

    const seenTools = new Set<string>();
    const aggregatedTools: CreatorChannelData['aggregatedTools'] = [];

    for (const rawBible of (biblesRes.data ?? []) as RawShowBibleRow[]) {
      const bible = normalizeShowBible(rawBible);
      const seriesMeta = seriesTitleMap.get(bible.series_id);
      if (!seriesMeta) continue;

      for (const tool of bible.generation_stack) {
        if (!tool.tool_slug || seenTools.has(tool.tool_slug)) continue;
        seenTools.add(tool.tool_slug);
        aggregatedTools.push({
          tool_slug: tool.tool_slug,
          tool_name: tool.tool_name,
          category: tool.category,
          seriesSlug: seriesMeta.slug,
          seriesTitle: seriesMeta.title,
        });
      }
    }

    const featuredSeries = seriesList[0];
    const bannerImageUrl =
      featuredSeries?.series.hero_banner_url ||
      featuredSeries?.series.cover_poster_url ||
      (featuredSeries?.episodes[0] ? getEpisodeThumbnailUrl(featuredSeries.episodes[0]) : null) ||
      null;

    const uscoVerifiedCount = seriesListRaw.filter((s) => s.usco_human_authorship_verified).length;

    return {
      creator,
      bannerImageUrl,
      seriesList,
      allEpisodes,
      blueprints,
      aggregatedTools,
      uscoVerifiedCount,
      isFollowing: Boolean(!followRes.error && followRes.data),
      followerCount: null,
      migration0002Missing,
    };
  } catch (err) {
    rethrowIfDynamicUsageError(err);
    console.error('[getCreatorChannelData] error:', err);
    return null;
  }
}

export async function getSeriesInteractionState(
  seriesId: string,
  creatorId: string,
  viewerUserId: string | null
): Promise<{
  ratingSummary: SeriesRatingSummary;
  isBookmarked: boolean;
  isFollowingCreator: boolean;
  migration0002Missing: boolean;
}> {
  if (!isSupabaseConfigured()) {
    return {
      ratingSummary: EMPTY_RATING_SUMMARY,
      isBookmarked: false,
      isFollowingCreator: false,
      migration0002Missing: false,
    };
  }

  try {
    const supabase = await createClient();
    const [ratingsRes, libraryRes] = await Promise.all([
      supabase
        .from('series_ratings')
        .select('series_id, rating, user_id')
        .eq('series_id', seriesId),
      viewerUserId
        ? supabase
            .from('user_library_items')
            .select('series_id, followed_creator_id')
            .eq('user_id', viewerUserId)
        : Promise.resolve({ data: [], error: null }),
    ]);

    let migration0002Missing = false;
    if (ratingsRes.error && isMissingTableError(ratingsRes.error)) {
      migration0002Missing = true;
    }
    if (libraryRes.error && isMissingTableError(libraryRes.error)) {
      migration0002Missing = true;
    }

    const ratings = ratingsRes.error
      ? []
      : ((ratingsRes.data ?? []) as Array<{ series_id: string; rating: number; user_id: string }>);
    const ratingMap = buildRatingSummaryMap(ratings, viewerUserId);

    let isBookmarked = false;
    let isFollowingCreator = false;
    if (!libraryRes.error && Array.isArray(libraryRes.data)) {
      for (const item of libraryRes.data as Array<{
        series_id: string | null;
        followed_creator_id: string | null;
      }>) {
        if (item.series_id === seriesId) isBookmarked = true;
        if (item.followed_creator_id === creatorId) isFollowingCreator = true;
      }
    }

    return {
      ratingSummary: ratingMap.get(seriesId) ?? EMPTY_RATING_SUMMARY,
      isBookmarked,
      isFollowingCreator,
      migration0002Missing,
    };
  } catch (err) {
    rethrowIfDynamicUsageError(err);
    console.warn('[getSeriesInteractionState] fallback error:', err);
    return {
      ratingSummary: EMPTY_RATING_SUMMARY,
      isBookmarked: false,
      isFollowingCreator: false,
      migration0002Missing: false,
    };
  }
}

export async function getLibraryData(userId: string): Promise<LibraryVaultData> {
  if (!isSupabaseConfigured()) {
    return {
      continueWatching: [],
      savedSeries: [],
      followedCreators: [],
      ratedShows: [],
      migration0002Missing: false,
      error: null,
    };
  }

  try {
    const supabase = await createClient();

    const [progressRes, libraryRes, userRatingsRes] = await Promise.all([
      supabase
        .from('watch_progress')
        .select('*')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false }),
      supabase
        .from('user_library_items')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
      supabase
        .from('series_ratings')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false }),
    ]);

    let migration0002Missing = false;
    for (const res of [progressRes, libraryRes, userRatingsRes]) {
      if (res.error) {
        if (isMissingTableError(res.error)) {
          migration0002Missing = true;
        } else {
          console.warn('[getLibraryData] query error:', res.error.message);
        }
      }
    }

    const progressRows = progressRes.error ? [] : ((progressRes.data ?? []) as WatchProgress[]);
    const libraryRows = libraryRes.error ? [] : ((libraryRes.data ?? []) as UserLibraryItem[]);
    const userRatingRows = userRatingsRes.error
      ? []
      : ((userRatingsRes.data ?? []) as SeriesRating[]);

    const neededSeriesIds = new Set<string>();
    const neededCreatorIds = new Set<string>();

    for (const row of progressRows) neededSeriesIds.add(row.series_id);
    for (const row of libraryRows) {
      if (row.series_id) neededSeriesIds.add(row.series_id);
      if (row.followed_creator_id) neededCreatorIds.add(row.followed_creator_id);
    }
    for (const row of userRatingRows) neededSeriesIds.add(row.series_id);

    const seriesIdArray = Array.from(neededSeriesIds);
    const creatorIdArray = Array.from(neededCreatorIds);

    const [initialSeriesRes, episodesRes, biblesRes, allRatingsRes, initialCreatorsRes] =
      await Promise.all([
        seriesIdArray.length > 0
          ? supabase
              .from('series')
              .select(`*, creators ( ${CREATOR_SUMMARY_EXTENDED_COLUMNS} )`)
              .in('id', seriesIdArray)
          : Promise.resolve({ data: [], error: null }),
        seriesIdArray.length > 0
          ? supabase
              .from('episodes')
              .select('*')
              .in('series_id', seriesIdArray)
              .order('season_number', { ascending: true })
              .order('episode_number', { ascending: true })
          : Promise.resolve({ data: [], error: null }),
        seriesIdArray.length > 0
          ? supabase.from('show_bibles').select('*').in('series_id', seriesIdArray)
          : Promise.resolve({ data: [], error: null }),
        seriesIdArray.length > 0
          ? supabase
              .from('series_ratings')
              .select('series_id, rating, user_id')
              .in('series_id', seriesIdArray)
          : Promise.resolve({ data: [], error: null }),
        creatorIdArray.length > 0
          ? supabase
              .from('creators')
              .select(CREATOR_SUMMARY_EXTENDED_COLUMNS)
              .in('id', creatorIdArray)
          : Promise.resolve({ data: [], error: null }),
      ]);

    const seriesRes =
      initialSeriesRes.error && isMissingSchemaError(initialSeriesRes.error) && seriesIdArray.length > 0
        ? await supabase
            .from('series')
            .select(`*, creators ( ${CREATOR_SUMMARY_BASE_COLUMNS} )`)
            .in('id', seriesIdArray)
        : initialSeriesRes;

    const creatorsRes =
      initialCreatorsRes.error &&
      isMissingSchemaError(initialCreatorsRes.error) &&
      creatorIdArray.length > 0
        ? await supabase
            .from('creators')
            .select(CREATOR_SUMMARY_BASE_COLUMNS)
            .in('id', creatorIdArray)
        : initialCreatorsRes;

    const seriesMap = new Map<string, { series: Series; creator: CreatorSummary }>();
    for (const row of (seriesRes.data ?? []) as SeriesWithCreatorRow[]) {
      const { creators: creatorRaw, ...seriesOnly } = row;
      seriesMap.set(seriesOnly.id, {
        series: seriesOnly,
        creator: unwrapCreatorSummary(creatorRaw, seriesOnly.creator_id),
      });
    }

    const episodesBySeries = new Map<string, Episode[]>();
    const episodeById = new Map<string, Episode>();
    for (const ep of (episodesRes.data ?? []) as Episode[]) {
      episodeById.set(ep.id, ep);
      const list = episodesBySeries.get(ep.series_id) ?? [];
      list.push(ep);
      episodesBySeries.set(ep.series_id, list);
    }

    const biblesBySeries = new Map<string, ShowBible>();
    for (const rawBible of (biblesRes.data ?? []) as RawShowBibleRow[]) {
      const normalized = normalizeShowBible(rawBible);
      const existing = biblesBySeries.get(rawBible.series_id);
      if (!existing || rawBible.episode_id === null) {
        biblesBySeries.set(rawBible.series_id, normalized);
      }
    }

    const ratingSummaryMap =
      allRatingsRes.error
        ? new Map<string, SeriesRatingSummary>()
        : buildRatingSummaryMap(
            (allRatingsRes.data ?? []) as Array<{
              series_id: string;
              rating: number;
              user_id: string;
            }>,
            userId
          );

    const continueWatching: LocalWatchProgressEntry[] = [];
    for (const row of progressRows) {
      const sEntry = seriesMap.get(row.series_id);
      const ep = episodeById.get(row.episode_id);
      if (!sEntry || !ep) continue;
      continueWatching.push({
        seriesId: sEntry.series.id,
        seriesSlug: sEntry.series.slug,
        seriesTitle: sEntry.series.title,
        seriesPosterUrl: sEntry.series.cover_poster_url,
        creatorHandle: sEntry.creator.handle,
        episodeId: ep.id,
        episodeNumber: ep.episode_number,
        seasonNumber: ep.season_number,
        episodeTitle: ep.title,
        videoProvider: ep.video_provider,
        videoExternalId: ep.video_external_id,
        aspectRatio: ep.aspect_ratio,
        thumbnailUrl: getEpisodeThumbnailUrl(ep),
        lastPositionSeconds: row.last_position_seconds,
        durationSeconds: ep.duration_seconds,
        updatedAt: row.updated_at,
      });
    }

    const savedSeries: LibraryVaultData['savedSeries'] = [];
    for (const row of libraryRows) {
      if (!row.series_id) continue;
      const sEntry = seriesMap.get(row.series_id);
      if (!sEntry) continue;
      const eps = sortEpisodesChronological(episodesBySeries.get(row.series_id) ?? []);
      savedSeries.push({
        series: sEntry.series,
        creator: sEntry.creator,
        episodesCount: eps.length,
        leadEpisode: eps[0] ?? null,
        showBible: biblesBySeries.get(row.series_id) ?? null,
        ratingSummary: ratingSummaryMap.get(row.series_id) ?? EMPTY_RATING_SUMMARY,
        savedAt: row.created_at,
      });
    }

    let creatorSeriesCounts = new Map<string, number>();
    if (creatorIdArray.length > 0) {
      const { data: followedSeriesRows } = await supabase
        .from('series')
        .select('creator_id')
        .in('creator_id', creatorIdArray)
        .eq('is_published', true);

      creatorSeriesCounts = new Map<string, number>();
      for (const s of (followedSeriesRows ?? []) as Array<{ creator_id: string }>) {
        creatorSeriesCounts.set(s.creator_id, (creatorSeriesCounts.get(s.creator_id) ?? 0) + 1);
      }
    }

    const creatorMap = new Map<string, CreatorSummary>();
    for (const c of (creatorsRes.data ?? []) as CreatorSummary[]) {
      creatorMap.set(c.id, c);
    }

    const followedCreators: LibraryVaultData['followedCreators'] = [];
    for (const row of libraryRows) {
      if (!row.followed_creator_id) continue;
      const c = creatorMap.get(row.followed_creator_id);
      if (!c) continue;
      followedCreators.push({
        creator: c,
        seriesCount: creatorSeriesCounts.get(c.id) ?? 0,
        followedAt: row.created_at,
      });
    }

    const ratedShows: LibraryVaultData['ratedShows'] = [];
    for (const row of userRatingRows) {
      const sEntry = seriesMap.get(row.series_id);
      if (!sEntry) continue;
      const eps = sortEpisodesChronological(episodesBySeries.get(row.series_id) ?? []);
      ratedShows.push({
        series: sEntry.series,
        creator: sEntry.creator,
        episodesCount: eps.length,
        leadEpisode: eps[0] ?? null,
        userRating: row.rating,
        ratingSummary: ratingSummaryMap.get(row.series_id) ?? EMPTY_RATING_SUMMARY,
        ratedAt: row.created_at,
      });
    }

    return {
      continueWatching,
      savedSeries,
      followedCreators,
      ratedShows,
      migration0002Missing,
      error: null,
    };
  } catch (err) {
    rethrowIfDynamicUsageError(err);
    console.error('[getLibraryData] unexpected error:', err);
    return {
      continueWatching: [],
      savedSeries: [],
      followedCreators: [],
      ratedShows: [],
      migration0002Missing: false,
      error: 'Unable to load your personal library right now.',
    };
  }
}

export async function getExploreDirectoryData(): Promise<{
  seriesItems: Array<{
    series: Series;
    creator: CreatorSummary;
    episodesCount: number;
    leadEpisode: Episode | null;
    ratingSummary: SeriesRatingSummary;
    toolNames: string[];
  }>;
  creators: Array<{
    creator: CreatorSummary;
    seriesCount: number;
  }>;
  error: string | null;
}> {
  if (!isSupabaseConfigured()) {
    return { seriesItems: [], creators: [], error: null };
  }

  try {
    const supabase = await createClient();
    const [initialSeriesRes, initialCreatorsRes] = await Promise.all([
      supabase
        .from('series')
        .select(`*, creators ( ${CREATOR_SUMMARY_EXTENDED_COLUMNS} )`)
        .eq('is_published', true)
        .order('is_featured', { ascending: false })
        .order('created_at', { ascending: false }),
      supabase
        .from('creators')
        .select(CREATOR_SUMMARY_EXTENDED_COLUMNS)
        .order('created_at', { ascending: false }),
    ]);

    const seriesRes =
      initialSeriesRes.error && isMissingSchemaError(initialSeriesRes.error)
        ? await supabase
            .from('series')
            .select(`*, creators ( ${CREATOR_SUMMARY_BASE_COLUMNS} )`)
            .eq('is_published', true)
            .order('is_featured', { ascending: false })
            .order('created_at', { ascending: false })
        : initialSeriesRes;

    const creatorsRes =
      initialCreatorsRes.error && isMissingSchemaError(initialCreatorsRes.error)
        ? await supabase
            .from('creators')
            .select(CREATOR_SUMMARY_BASE_COLUMNS)
            .order('created_at', { ascending: false })
        : initialCreatorsRes;

    if (seriesRes.error) {
      return {
        seriesItems: [],
        creators: [],
        error: getReadableSupabaseError(seriesRes.error, 'Unable to load explore directory.'),
      };
    }

    const typedSeries = (seriesRes.data ?? []) as SeriesWithCreatorRow[];
    const seriesIds = typedSeries.map((s) => s.id);

    const [episodesRes, biblesRes, ratingsRes] = await Promise.all([
      seriesIds.length > 0
        ? supabase
            .from('episodes')
            .select('*')
            .in('series_id', seriesIds)
            .order('season_number', { ascending: true })
            .order('episode_number', { ascending: true })
        : Promise.resolve({ data: [], error: null }),
      seriesIds.length > 0
        ? supabase.from('show_bibles').select('*').in('series_id', seriesIds)
        : Promise.resolve({ data: [], error: null }),
      seriesIds.length > 0
        ? supabase
            .from('series_ratings')
            .select('series_id, rating, user_id')
            .in('series_id', seriesIds)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const episodesBySeries = new Map<string, Episode[]>();
    for (const ep of (episodesRes.data ?? []) as Episode[]) {
      const list = episodesBySeries.get(ep.series_id) ?? [];
      list.push(ep);
      episodesBySeries.set(ep.series_id, list);
    }

    const toolsBySeries = new Map<string, Set<string>>();
    for (const rawBible of (biblesRes.data ?? []) as RawShowBibleRow[]) {
      const bible = normalizeShowBible(rawBible);
      const set = toolsBySeries.get(bible.series_id) ?? new Set<string>();
      for (const tool of bible.generation_stack) {
        if (tool.tool_name) set.add(tool.tool_name);
        if (tool.tool_slug) set.add(tool.tool_slug);
      }
      toolsBySeries.set(bible.series_id, set);
    }

    const ratingMap =
      ratingsRes.error
        ? new Map<string, SeriesRatingSummary>()
        : buildRatingSummaryMap(
            (ratingsRes.data ?? []) as Array<{
              series_id: string;
              rating: number;
              user_id: string;
            }>,
            null
          );

    const seriesCountByCreator = new Map<string, number>();
    const seriesItems = typedSeries.map((row) => {
      const { creators: creatorRaw, ...seriesOnly } = row;
      const creator = unwrapCreatorSummary(creatorRaw, seriesOnly.creator_id);
      seriesCountByCreator.set(
        seriesOnly.creator_id,
        (seriesCountByCreator.get(seriesOnly.creator_id) ?? 0) + 1
      );
      const eps = sortEpisodesChronological(episodesBySeries.get(seriesOnly.id) ?? []);
      return {
        series: seriesOnly,
        creator,
        episodesCount: eps.length,
        leadEpisode: eps[0] ?? null,
        ratingSummary: ratingMap.get(seriesOnly.id) ?? EMPTY_RATING_SUMMARY,
        toolNames: Array.from(toolsBySeries.get(seriesOnly.id) ?? []),
      };
    });

    const creators = ((creatorsRes.data ?? []) as CreatorSummary[]).map((creator) => ({
      creator,
      seriesCount: seriesCountByCreator.get(creator.id) ?? 0,
    }));

    return { seriesItems, creators, error: null };
  } catch (err) {
    rethrowIfDynamicUsageError(err);
    console.error('[getExploreDirectoryData] error:', err);
    return {
      seriesItems: [],
      creators: [],
      error: 'Unexpected error loading explore directory.',
    };
  }
}
