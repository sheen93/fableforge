import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import {
  isMakerCriteriaEnforced,
  normalizeCreatorClassState,
} from '@/lib/constants/classes';
import {
  getCachedOpenCanonBounties,
  getCurrentUserContext,
} from '@/lib/data/queries';
import {
  FALLBACK_SHOWCASE_BOUNTIES,
  computeGuildProgression,
} from '@/lib/progression/guild-progression';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient } from '@/lib/supabase/server';
import type {
  AspectRatio,
  RawShowBibleRow,
  SeriesAspectRatio,
  SeriesFormat,
  VideoProvider,
} from '@/lib/types/database.types';
import type {
  CanonBountySubmissionStatus,
  CanonBountyWithHost,
  MakerHubBountyEntryItem,
  MakerHubSeriesItem,
  MakerHubSnapshot,
  MakerHubVideoItem,
} from '@/lib/types/phase4-bounties-maker.types';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';
import { MakerPassportView } from '@/components/maker/MakerPassportView';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Maker Hub · Shows, Guild & Althing',
  description:
    'Manage your published AI cinema shows and pilots, Apprentice-to-Master Guild ranks, Open-Canon Bounties, and Althing placement.',
};

interface NestedEpisodeRow {
  id: string;
  title: string;
  season_number: number;
  episode_number: number;
  video_provider: VideoProvider;
  video_external_id: string;
  aspect_ratio: AspectRatio;
  duration_seconds: number;
  thumbnail_url: string | null;
  created_at: string;
}

interface NestedSeriesRow {
  id: string;
  slug: string;
  title: string;
  logline: string;
  format_type: SeriesFormat;
  primary_aspect_ratio: SeriesAspectRatio;
  genre_tags: string[] | null;
  cover_poster_url: string | null;
  is_published: boolean;
  usco_human_authorship_verified: boolean;
  endorsement_consistency: number;
  endorsement_lore: number;
  endorsement_sound: number;
  created_at: string;
  episodes: NestedEpisodeRow[] | null;
  show_bibles: RawShowBibleRow[] | null;
}

interface RawBountySubmissionRow {
  id: string;
  title: string;
  status: CanonBountySubmissionStatus;
  video_provider: VideoProvider;
  video_external_id: string;
  aspect_ratio: AspectRatio;
  duration_seconds: number;
  created_at: string;
  canon_bounties:
    | { slug: string; title: string }
    | Array<{ slug: string; title: string }>
    | null;
}

interface MakerPageProps {
  searchParams?: Promise<{ tab?: string }>;
}

export default async function MakerHubPage({ searchParams }: MakerPageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : {};
  if (resolvedSearchParams.tab === 'toolkit' || resolvedSearchParams.tab === 'armory') {
    redirect('/forge?mode=armory');
  }
  const initialTab =
    resolvedSearchParams.tab === 'guild'
      ? 'guild'
      : resolvedSearchParams.tab === 'studio-bridge' ||
          resolvedSearchParams.tab === 'althing'
        ? 'studio-bridge'
        : 'videos';

  const { isConfigured, user, creator, isCurator } =
    await getCurrentUserContext();
  const normalized = normalizeCreatorClassState(creator);
  const criteriaEnforced = isMakerCriteriaEnforced();

  if (!isConfigured || !user) {
    let openBounties: CanonBountyWithHost[] = FALLBACK_SHOWCASE_BOUNTIES;
    let schema0004Applied = false;
    try {
      const bountiesRes = await getCachedOpenCanonBounties();
      openBounties = bountiesRes.bounties;
      schema0004Applied = bountiesRes.schema0004Applied;
    } catch (err) {
      console.warn('[MakerHubPage] signed-out bounties fallback:', err);
    }

    const progression = computeGuildProgression({
      creator: null,
      seriesCount: 0,
      episodeCount: 0,
      showBibleCount: 0,
      uscoVerifiedCount: 0,
      totalEndorsements: 0,
      bountySubmissionsCount: 0,
      acceptedCanonCount: 0,
      isCurator: false,
    });

    const signedOutSnapshot: MakerHubSnapshot = {
      isConfigured,
      isAuthenticated: false,
      isCurator: false,
      criteriaEnforced,
      schema0004Applied,
      userEmail: null,
      creatorId: null,
      creatorHandle: null,
      creatorDisplayName: null,
      creatorBio: null,
      avatarUrl: null,
      xHandle: null,
      youtubeChannelUrl: null,
      profileClass: normalized.profile_class,
      makerLevel: normalized.maker_level,
      makerBadgeActive: normalized.maker_badge_active,
      makerCriteriaExempt: normalized.maker_criteria_exempt,
      studioBridgeEligible: normalized.studio_bridge_eligible,
      creatorTier: null,
      videos: [],
      seriesList: [],
      bountySubmissions: [],
      toolkitItems: [],
      autoExtractedTools: [],
      progression,
    };

    return (
      <MakerPassportView
        snapshot={signedOutSnapshot}
        openBounties={openBounties}
        isSignedIn={false}
        initialTab={initialTab}
      />
    );
  }

  let seriesRows: NestedSeriesRow[] = [];
  let bountySubmissions: MakerHubBountyEntryItem[] = [];
  let openBounties: CanonBountyWithHost[] = FALLBACK_SHOWCASE_BOUNTIES;
  let schema0004Applied = false;

  try {
    const supabase = await createClient();

    const [seriesRes, submissionsRes, bountiesRes] = await Promise.all([
      creator
        ? supabase
            .from('series')
            .select(
              `
              id,
              slug,
              title,
              logline,
              format_type,
              primary_aspect_ratio,
              genre_tags,
              cover_poster_url,
              is_published,
              usco_human_authorship_verified,
              endorsement_consistency,
              endorsement_lore,
              endorsement_sound,
              created_at,
              episodes (
                id,
                title,
                season_number,
                episode_number,
                video_provider,
                video_external_id,
                aspect_ratio,
                duration_seconds,
                thumbnail_url,
                created_at
              ),
              show_bibles (
                id,
                series_id,
                episode_id,
                generation_stack,
                character_sheets,
                prompt_ledger,
                world_lore_markdown,
                timeline_rules_markdown,
                human_authorship_log,
                updated_at
              )
            `
            )
            .eq('creator_id', creator.id)
            .order('created_at', { ascending: false })
        : Promise.resolve({ data: [], error: null }),
      supabase
        .from('canon_bounty_submissions')
        .select(
          `
          id,
          title,
          status,
          video_provider,
          video_external_id,
          aspect_ratio,
          duration_seconds,
          created_at,
          canon_bounties (
            slug,
            title
          )
        `
        )
        .eq('submitter_user_id', user.id)
        .order('created_at', { ascending: false }),
      getCachedOpenCanonBounties().catch((err) => {
        console.warn('[MakerHubPage] cached open bounties fallback:', err);
        return {
          bounties: FALLBACK_SHOWCASE_BOUNTIES,
          schema0004Applied: false,
        };
      }),
    ]);

    openBounties = bountiesRes.bounties;
    schema0004Applied = bountiesRes.schema0004Applied;

    if (seriesRes.error) {
      console.warn('[MakerHubPage] series query warning:', seriesRes.error.message);
    } else {
      seriesRows = (seriesRes.data ?? []) as NestedSeriesRow[];
    }

    if (submissionsRes.error) {
      if (isMissingSchemaError(submissionsRes.error)) {
        schema0004Applied = false;
      } else {
        console.warn(
          '[MakerHubPage] bounty submissions warning:',
          submissionsRes.error.message
        );
      }
    } else {
      const rawSubs = (submissionsRes.data ?? []) as RawBountySubmissionRow[];
      bountySubmissions = rawSubs.map((row) => {
        const rawBounty = Array.isArray(row.canon_bounties)
          ? row.canon_bounties[0]
          : row.canon_bounties;
        return {
          submissionId: row.id,
          bountySlug: rawBounty?.slug ?? 'sector-9-interrogation-vignette',
          bountyTitle: rawBounty?.title ?? 'Open-Canon Bounty',
          title: row.title,
          status: row.status,
          videoProvider: row.video_provider,
          videoExternalId: row.video_external_id,
          aspectRatio: row.aspect_ratio,
          durationSeconds: row.duration_seconds,
          createdAt: row.created_at,
        };
      });
    }
  } catch (err) {
    console.error('[MakerHubPage] unexpected server fetch error:', err);
  }

  const videos: MakerHubVideoItem[] = [];
  const seriesList: MakerHubSeriesItem[] = [];

  let showBibleCount = 0;
  let uscoVerifiedCount = 0;
  let totalEndorsements = 0;

  for (const row of seriesRows) {
    const rawEpisodes = Array.isArray(row.episodes) ? row.episodes : [];
    const sortedEpisodes = [...rawEpisodes].sort((a, b) => {
      if (a.season_number !== b.season_number) {
        return a.season_number - b.season_number;
      }
      return a.episode_number - b.episode_number;
    });

    for (const ep of sortedEpisodes) {
      videos.push({
        id: ep.id,
        title: ep.title,
        seriesId: row.id,
        seriesSlug: row.slug,
        seriesTitle: row.title,
        seasonNumber: ep.season_number,
        episodeNumber: ep.episode_number,
        videoProvider: ep.video_provider,
        videoExternalId: ep.video_external_id,
        aspectRatio: ep.aspect_ratio,
        durationSeconds: ep.duration_seconds,
        thumbnailUrl: getEpisodeThumbnailUrl({
          thumbnail_url: ep.thumbnail_url,
          video_provider: ep.video_provider,
          video_external_id: ep.video_external_id,
        }),
        createdAt: ep.created_at,
      });
    }

    const rawBibles = Array.isArray(row.show_bibles) ? row.show_bibles : [];
    const hasShowBible = rawBibles.length > 0;
    if (hasShowBible) {
      showBibleCount += 1;
    }
    if (row.usco_human_authorship_verified) {
      uscoVerifiedCount += 1;
    }
    totalEndorsements +=
      (row.endorsement_consistency ?? 0) +
      (row.endorsement_lore ?? 0) +
      (row.endorsement_sound ?? 0);

    seriesList.push({
      id: row.id,
      slug: row.slug,
      title: row.title,
      logline: row.logline,
      formatType: row.format_type,
      primaryAspectRatio: row.primary_aspect_ratio,
      genreTags: Array.isArray(row.genre_tags) ? row.genre_tags : [],
      coverPosterUrl: row.cover_poster_url,
      episodeCount: sortedEpisodes.length,
      isPublished: row.is_published,
      uscoVerified: row.usco_human_authorship_verified,
      hasShowBible,
    });
  }

  videos.sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const acceptedCanonCount = bountySubmissions.filter(
    (entry) => entry.status === 'accepted_canon'
  ).length;

  const progression = computeGuildProgression({
    creator,
    seriesCount: seriesList.length,
    episodeCount: videos.length,
    showBibleCount,
    uscoVerifiedCount,
    totalEndorsements,
    bountySubmissionsCount: bountySubmissions.length,
    acceptedCanonCount,
    isCurator,
  });

  const snapshot: MakerHubSnapshot = {
    isConfigured,
    isAuthenticated: true,
    isCurator,
    criteriaEnforced,
    schema0004Applied,
    userEmail: user.email ?? null,
    creatorId: creator?.id ?? null,
    creatorHandle: creator?.handle ?? null,
    creatorDisplayName: creator?.display_name ?? null,
    creatorBio: creator?.bio ?? null,
    avatarUrl: creator?.avatar_url ?? null,
    xHandle: creator?.x_handle ?? null,
    youtubeChannelUrl: creator?.youtube_channel_url ?? null,
    profileClass: normalized.profile_class,
    makerLevel: normalized.maker_level,
    makerBadgeActive: normalized.maker_badge_active,
    makerCriteriaExempt: normalized.maker_criteria_exempt,
    studioBridgeEligible: normalized.studio_bridge_eligible,
    creatorTier: creator?.tier ?? null,
    videos,
    seriesList,
    bountySubmissions,
    toolkitItems: [],
    autoExtractedTools: [],
    progression,
  };

  return (
    <MakerPassportView
      snapshot={snapshot}
      openBounties={openBounties}
      isSignedIn={true}
      initialTab={initialTab}
    />
  );
}
