import type { Metadata } from 'next';
import { ClaimInvitationBanner } from '@/components/claim/ClaimInvitationBanner';
import { SeriesTheater } from '@/components/theater/SeriesTheater';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingTableError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  normalizeShowBible,
  type CreatorTier,
  type Episode,
  type RawShowBibleRow,
  type Series,
  type SeriesRatingSummary,
  type ShowBible,
} from '@/lib/types/database.types';
import type {
  ClaimConflictInfo,
  ClaimCreatorPreview,
  ClaimPageViewModel,
  ClaimSeriesPreview,
  ClaimTokenStatus,
} from '@/lib/types/phase1-admin-claim.types';

export const dynamic = 'force-dynamic';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ClaimPageProps {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ ep?: string }>;
}

interface ClaimTokenDbRow {
  creator_id: string;
  claim_token: string;
  expires_at: string;
  claimed_at: string | null;
}

interface CreatorDbRow {
  id: string;
  auth_user_id: string | null;
  handle: string;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  x_handle: string | null;
  reddit_handle: string | null;
  youtube_channel_url: string | null;
  tier: CreatorTier;
  is_claimed: boolean;
}

const EMPTY_CONFLICT: ClaimConflictInfo = {
  hasExistingProfile: false,
  existingCreatorId: null,
  existingHandle: null,
  existingDisplayName: null,
  existingSeriesCount: 0,
  isAlreadyThisCreator: false,
};

const EMPTY_RATING_SUMMARY: SeriesRatingSummary = {
  average: null,
  count: 0,
  userRating: null,
};

function sortEpisodesChronological(list: Episode[]): Episode[] {
  return [...list].sort((a, b) => {
    if (a.season_number !== b.season_number) {
      return a.season_number - b.season_number;
    }
    return a.episode_number - b.episode_number;
  });
}

function buildRatingSummary(
  rows: Array<{ rating: number; user_id: string }>,
  viewerUserId: string | null
): SeriesRatingSummary {
  if (rows.length === 0) return EMPTY_RATING_SUMMARY;
  let sum = 0;
  let userRating: number | null = null;
  for (const row of rows) {
    sum += row.rating;
    if (viewerUserId && row.user_id === viewerUserId) {
      userRating = row.rating;
    }
  }
  return {
    average: Number((sum / rows.length).toFixed(1)),
    count: rows.length,
    userRating,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const normalizedToken = token.trim().toLowerCase();

  const baseRobots = { index: false, follow: false };
  const adminClient = createAdminClient();
  if (!adminClient || !UUID_PATTERN.test(normalizedToken)) {
    return {
      title: 'Claim Creator Channel',
      robots: baseRobots,
    };
  }

  const { data: tokenRow } = await adminClient
    .from('creator_claim_tokens')
    .select('creator_id, expires_at, claimed_at')
    .eq('claim_token', normalizedToken)
    .maybeSingle();

  if (!tokenRow || tokenRow.claimed_at !== null) {
    return {
      title: 'Claim Creator Channel',
      robots: baseRobots,
    };
  }

  const expiresMs = new Date(tokenRow.expires_at).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    return {
      title: 'Claim Invitation Expired',
      robots: baseRobots,
    };
  }

  const { data: creator } = await adminClient
    .from('creators')
    .select('handle, display_name, is_claimed')
    .eq('id', tokenRow.creator_id)
    .maybeSingle();

  if (!creator || creator.is_claimed) {
    return {
      title: 'Claim Creator Channel',
      robots: baseRobots,
    };
  }

  return {
    title: `Claim @${creator.handle} (${creator.display_name})`,
    description: `Verify ownership of @${creator.handle} on FableForge and unlock Creator Studio and Show Bible publishing.`,
    robots: baseRobots,
  };
}

export default async function ClaimTokenPage({ params, searchParams }: ClaimPageProps) {
  const [{ token }, queryParams] = await Promise.all([params, searchParams]);
  const normalizedToken = token.trim().toLowerCase();

  const adminClient = createAdminClient();
  if (!adminClient || !isSupabaseConfigured()) {
    const viewModel: ClaimPageViewModel = {
      status: 'not_configured',
      token: normalizedToken,
      expiresAt: null,
      claimedAt: null,
      targetCreator: null,
      targetSeries: [],
      primarySeries: null,
      authenticatedUser: null,
      conflict: EMPTY_CONFLICT,
    };
    return <ClaimInvitationBanner viewModel={viewModel} />;
  }

  let authenticatedUser: { id: string; email: string | null } | null = null;
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      authenticatedUser = {
        id: user.id,
        email: user.email ?? null,
      };
    }
  } catch (err) {
    console.warn('[claim/[token]/page] unable to read session user:', err);
  }

  if (!UUID_PATTERN.test(normalizedToken)) {
    const viewModel: ClaimPageViewModel = {
      status: 'not_found',
      token: normalizedToken,
      expiresAt: null,
      claimedAt: null,
      targetCreator: null,
      targetSeries: [],
      primarySeries: null,
      authenticatedUser,
      conflict: EMPTY_CONFLICT,
    };
    return <ClaimInvitationBanner viewModel={viewModel} />;
  }

  const [{ data: tokenRowRaw, error: tokenError }, existingCreatorRes] = await Promise.all([
    adminClient
      .from('creator_claim_tokens')
      .select('creator_id, claim_token, expires_at, claimed_at')
      .eq('claim_token', normalizedToken)
      .maybeSingle(),
    authenticatedUser
      ? adminClient
          .from('creators')
          .select('id, handle, display_name')
          .eq('auth_user_id', authenticatedUser.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (tokenError) {
    console.error('[claim/[token]/page] token lookup error:', tokenError.message);
  }

  const existingCreator = existingCreatorRes.data as {
    id: string;
    handle: string;
    display_name: string;
  } | null;

  let existingSeriesCount = 0;
  if (existingCreator) {
    const { count } = await adminClient
      .from('series')
      .select('id', { count: 'exact', head: true })
      .eq('creator_id', existingCreator.id);
    existingSeriesCount = count ?? 0;
  }

  const tokenRow = tokenRowRaw as ClaimTokenDbRow | null;
  if (!tokenRow) {
    const viewModel: ClaimPageViewModel = {
      status: 'not_found',
      token: normalizedToken,
      expiresAt: null,
      claimedAt: null,
      targetCreator: null,
      targetSeries: [],
      primarySeries: null,
      authenticatedUser,
      conflict: {
        hasExistingProfile: Boolean(existingCreator),
        existingCreatorId: existingCreator?.id ?? null,
        existingHandle: existingCreator?.handle ?? null,
        existingDisplayName: existingCreator?.display_name ?? null,
        existingSeriesCount,
        isAlreadyThisCreator: false,
      },
    };
    return <ClaimInvitationBanner viewModel={viewModel} />;
  }

  const { data: targetCreatorRaw, error: creatorError } = await adminClient
    .from('creators')
    .select(
      'id, auth_user_id, handle, display_name, bio, avatar_url, x_handle, reddit_handle, youtube_channel_url, tier, is_claimed'
    )
    .eq('id', tokenRow.creator_id)
    .maybeSingle();

  if (creatorError) {
    console.error('[claim/[token]/page] target creator lookup error:', creatorError.message);
  }

  const targetCreatorRow = targetCreatorRaw as CreatorDbRow | null;
  if (!targetCreatorRow) {
    const viewModel: ClaimPageViewModel = {
      status: 'not_found',
      token: normalizedToken,
      expiresAt: tokenRow.expires_at,
      claimedAt: tokenRow.claimed_at,
      targetCreator: null,
      targetSeries: [],
      primarySeries: null,
      authenticatedUser,
      conflict: {
        hasExistingProfile: Boolean(existingCreator),
        existingCreatorId: existingCreator?.id ?? null,
        existingHandle: existingCreator?.handle ?? null,
        existingDisplayName: existingCreator?.display_name ?? null,
        existingSeriesCount,
        isAlreadyThisCreator: false,
      },
    };
    return <ClaimInvitationBanner viewModel={viewModel} />;
  }

  const isAlreadyThisCreator = Boolean(
    authenticatedUser && targetCreatorRow.auth_user_id === authenticatedUser.id
  );
  const expiresMs = new Date(tokenRow.expires_at).getTime();
  const isExpired = !Number.isFinite(expiresMs) || expiresMs <= Date.now();
  const isClaimed =
    tokenRow.claimed_at !== null ||
    targetCreatorRow.is_claimed ||
    targetCreatorRow.auth_user_id !== null;

  let status: ClaimTokenStatus;
  if (isClaimed) {
    status = 'already_claimed';
  } else if (isExpired) {
    status = 'expired';
  } else {
    status = 'valid';
  }

  const conflict: ClaimConflictInfo = {
    hasExistingProfile: Boolean(existingCreator),
    existingCreatorId: existingCreator?.id ?? null,
    existingHandle: existingCreator?.handle ?? null,
    existingDisplayName: existingCreator?.display_name ?? null,
    existingSeriesCount,
    isAlreadyThisCreator,
  };

  // Never serialize private creator/series data if token is expired or claimed by someone else
  const shouldExposePreview = status === 'valid' || isAlreadyThisCreator;
  if (!shouldExposePreview) {
    const viewModel: ClaimPageViewModel = {
      status,
      token: normalizedToken,
      expiresAt: tokenRow.expires_at,
      claimedAt: tokenRow.claimed_at,
      targetCreator: null,
      targetSeries: [],
      primarySeries: null,
      authenticatedUser,
      conflict,
    };
    return <ClaimInvitationBanner viewModel={viewModel} />;
  }

  // Load concierge series (including unpublished previews) and episodes via adminClient
  const { data: seriesRowsRaw } = await adminClient
    .from('series')
    .select('*')
    .eq('creator_id', targetCreatorRow.id)
    .order('created_at', { ascending: false });

  const seriesRows = (seriesRowsRaw ?? []) as Series[];
  const seriesIds = seriesRows.map((s) => s.id);

  const { data: allEpisodesRaw } =
    seriesIds.length > 0
      ? await adminClient
          .from('episodes')
          .select('*')
          .in('series_id', seriesIds)
          .order('season_number', { ascending: true })
          .order('episode_number', { ascending: true })
      : { data: [] };

  const episodesBySeries = new Map<string, Episode[]>();
  for (const ep of (allEpisodesRaw ?? []) as Episode[]) {
    const list = episodesBySeries.get(ep.series_id) ?? [];
    list.push(ep);
    episodesBySeries.set(ep.series_id, list);
  }

  const targetSeries: ClaimSeriesPreview[] = seriesRows.map((series) => ({
    id: series.id,
    title: series.title,
    slug: series.slug,
    logline: series.logline,
    poster_url: series.cover_poster_url ?? series.hero_banner_url ?? null,
    format_type: series.format_type,
    primary_aspect_ratio: series.primary_aspect_ratio,
    genre_tags: Array.isArray(series.genre_tags) ? series.genre_tags : [],
    episode_count: episodesBySeries.get(series.id)?.length ?? 0,
    is_published: series.is_published,
  }));

  const primarySeriesRow =
    seriesRows.find((s) => (episodesBySeries.get(s.id)?.length ?? 0) > 0) ??
    seriesRows[0] ??
    null;

  const primarySeries: ClaimSeriesPreview | null = primarySeriesRow
    ? targetSeries.find((s) => s.id === primarySeriesRow.id) ?? null
    : null;

  const targetCreator: ClaimCreatorPreview = {
    id: targetCreatorRow.id,
    handle: targetCreatorRow.handle,
    display_name: targetCreatorRow.display_name,
    bio: targetCreatorRow.bio,
    avatar_url: targetCreatorRow.avatar_url,
    tier: targetCreatorRow.tier,
    is_claimed: targetCreatorRow.is_claimed,
    usco_verified: seriesRows.some((s) => Boolean(s.usco_human_authorship_verified)),
    x_handle: targetCreatorRow.x_handle,
    reddit_handle: targetCreatorRow.reddit_handle,
    youtube_channel_url: targetCreatorRow.youtube_channel_url,
  };

  let primaryEpisodes: Episode[] = [];
  let primaryShowBibles: ShowBible[] = [];
  let ratingSummary: SeriesRatingSummary = EMPTY_RATING_SUMMARY;
  let initialBookmarked = false;

  if (primarySeriesRow) {
    primaryEpisodes = sortEpisodesChronological(episodesBySeries.get(primarySeriesRow.id) ?? []);

    const [biblesRes, ratingsRes, bookmarkRes] = await Promise.all([
      adminClient.from('show_bibles').select('*').eq('series_id', primarySeriesRow.id),
      adminClient
        .from('series_ratings')
        .select('rating, user_id')
        .eq('series_id', primarySeriesRow.id),
      authenticatedUser
        ? adminClient
            .from('user_library_items')
            .select('id')
            .eq('user_id', authenticatedUser.id)
            .eq('series_id', primarySeriesRow.id)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ]);

    primaryShowBibles = ((biblesRes.data ?? []) as RawShowBibleRow[]).map(normalizeShowBible);

    if (ratingsRes.error) {
      if (!isMissingTableError(ratingsRes.error)) {
        console.warn('[claim/[token]/page] series_ratings error:', ratingsRes.error.message);
      }
    } else {
      ratingSummary = buildRatingSummary(
        (ratingsRes.data ?? []) as Array<{ rating: number; user_id: string }>,
        authenticatedUser?.id ?? null
      );
    }

    if (bookmarkRes.error) {
      if (!isMissingTableError(bookmarkRes.error)) {
        console.warn('[claim/[token]/page] user_library_items error:', bookmarkRes.error.message);
      }
    } else {
      initialBookmarked = Boolean(bookmarkRes.data);
    }
  }

  const requestedEp = Number.parseInt(queryParams.ep ?? '', 10);
  const matchedEpIndex = Number.isInteger(requestedEp)
    ? primaryEpisodes.findIndex((ep) => ep.episode_number === requestedEp)
    : -1;
  const initialEpisodeIndex = matchedEpIndex >= 0 ? matchedEpIndex : 0;

  const viewModel: ClaimPageViewModel = {
    status,
    token: normalizedToken,
    expiresAt: tokenRow.expires_at,
    claimedAt: tokenRow.claimed_at,
    targetCreator,
    targetSeries,
    primarySeries,
    authenticatedUser,
    conflict,
  };

  return (
    <div className="space-y-8">
      <ClaimInvitationBanner viewModel={viewModel} />

      {primarySeriesRow && (
        <section aria-label="Live Channel & Show Bible Preview" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 md:px-0">
            <div className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-[#C84B31]" aria-hidden="true" />
              <h2 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
                Live Theater &amp; Show Bible Preview
              </h2>
            </div>

            {!primarySeriesRow.is_published && (
              <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                Private Draft Preview
              </span>
            )}
          </div>

          <SeriesTheater
            seriesId={primarySeriesRow.id}
            seriesSlug={primarySeriesRow.slug}
            seriesTitle={primarySeriesRow.title}
            seriesLogline={primarySeriesRow.logline}
            seriesSynopsis={primarySeriesRow.synopsis}
            seriesPosterUrl={primarySeriesRow.cover_poster_url}
            genreTags={
              Array.isArray(primarySeriesRow.genre_tags) ? primarySeriesRow.genre_tags : []
            }
            endorsements={{
              consistency: Number(primarySeriesRow.endorsement_consistency ?? 0),
              lore: Number(primarySeriesRow.endorsement_lore ?? 0),
              sound: Number(primarySeriesRow.endorsement_sound ?? 0),
            }}
            creatorHandle={targetCreator.handle}
            creatorName={targetCreator.display_name}
            creatorAvatarUrl={targetCreator.avatar_url}
            uscoVerified={Boolean(primarySeriesRow.usco_human_authorship_verified)}
            episodes={primaryEpisodes}
            showBibles={primaryShowBibles}
            initialEpisodeIndex={initialEpisodeIndex}
            ratingSummary={ratingSummary}
            initialBookmarked={initialBookmarked}
            isAuthenticated={Boolean(authenticatedUser)}
          />
        </section>
      )}
    </div>
  );
}
