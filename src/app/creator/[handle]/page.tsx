import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCreatorChannelData, getCurrentUserContext } from '@/lib/data/queries';
import { buildCreatorProfileJsonLd, serializeJsonLd } from '@/lib/seo/json-ld';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import {
  FALLBACK_NEON_AUTEUR_PITCH_PACKET,
  FALLBACK_STUDIO_ROSTER,
} from '@/lib/studio-bridge/roster-compiler';
import type {
  Creator,
  CreatorChannelData,
  Series,
  ShowBible,
} from '@/lib/types/database.types';
import { CreatorChannelView } from '@/components/creator/CreatorChannelView';

interface CreatorPageProps {
  params: Promise<{ handle: string }>;
}

function toToolSlug(toolName: string): string {
  return toolName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function buildFallbackNeonAuteurChannelData(handle: string): CreatorChannelData | null {
  const normalized = handle.trim().replace(/^@+/, '').toLowerCase();
  if (normalized !== 'neon_auteur') {
    return null;
  }

  const rosterCard = FALLBACK_STUDIO_ROSTER.find(
    (card) => card.handle.toLowerCase() === normalized
  );
  if (!rosterCard) {
    return null;
  }

  const packet = FALLBACK_NEON_AUTEUR_PITCH_PACKET;
  const fallbackCreatedAt = '2026-01-15T00:00:00.000Z';

  const creator: Creator = {
    id: packet.creatorId,
    auth_user_id: null,
    handle: rosterCard.handle,
    display_name: rosterCard.displayName,
    bio: packet.bio,
    avatar_url: rosterCard.avatarUrl,
    x_handle: packet.xHandle,
    reddit_handle: null,
    youtube_channel_url: packet.youtubeChannelUrl,
    tier: rosterCard.tier,
    custom_domain: null,
    tip_jar_url: null,
    affiliate_overrides: {},
    is_claimed: true,
    created_at: fallbackCreatedAt,
    profile_class: rosterCard.profileClass,
    maker_level: rosterCard.makerLevel,
    maker_badge_active: rosterCard.makerBadgeActive,
    studio_bridge_eligible: rosterCard.studioBridgeEligible,
  };

  const flagship = packet.flagshipSeries;
  const generationStack = rosterCard.verifiedToolStack.map((toolName) => ({
    category: 'Production Tool',
    tool_slug: toToolSlug(toolName),
    tool_name: toolName,
  }));

  const seriesList: CreatorChannelData['seriesList'] = [];
  const blueprints: CreatorChannelData['blueprints'] = [];
  const aggregatedTools: CreatorChannelData['aggregatedTools'] = [];

  if (flagship) {
    const series: Series = {
      id: flagship.seriesId,
      creator_id: creator.id,
      slug: flagship.slug,
      title: flagship.title,
      logline: flagship.logline,
      synopsis: null,
      format_type: flagship.formatType,
      genre_tags: flagship.genreTags,
      primary_aspect_ratio: flagship.primaryAspectRatio,
      cover_poster_url: flagship.coverPosterUrl,
      hero_banner_url: null,
      usco_human_authorship_verified: flagship.uscoVerified,
      total_views: 0,
      endorsement_consistency: 0,
      endorsement_lore: 0,
      endorsement_sound: 0,
      is_featured: true,
      is_published: true,
      created_at: fallbackCreatedAt,
    };

    const showBible: ShowBible = {
      id: '00000000-0000-0000-0000-000000000903',
      series_id: series.id,
      episode_id: null,
      generation_stack: generationStack,
      character_sheets: [],
      world_lore_markdown: packet.pitchBioMarkdown,
      timeline_rules_markdown: null,
      prompt_ledger: [],
      human_authorship_log: {
        manual_inpainting_hours: packet.compliance.totalLoggedCraftHours,
      },
      updated_at: fallbackCreatedAt,
    };

    seriesList.push({
      series,
      episodes: [],
      ratingSummary: { average: null, count: 0, userRating: null },
      showBible,
    });

    blueprints.push({
      series,
      showBible,
      leadEpisode: null,
    });

    for (const tool of generationStack) {
      aggregatedTools.push({
        tool_slug: tool.tool_slug,
        tool_name: tool.tool_name,
        category: tool.category,
        seriesSlug: series.slug,
        seriesTitle: series.title,
      });
    }
  }

  return {
    creator,
    bannerImageUrl: null,
    seriesList,
    allEpisodes: [],
    blueprints,
    aggregatedTools,
    uscoVerifiedCount: packet.compliance.uscoVerifiedSeriesCount,
    isFollowing: false,
    followerCount: null,
    migration0002Missing: false,
  };
}

export async function generateMetadata({ params }: CreatorPageProps): Promise<Metadata> {
  const { handle } = await params;
  const channelData =
    (await getCreatorChannelData(handle, null)) ??
    buildFallbackNeonAuteurChannelData(handle);

  if (!channelData) {
    notFound();
  }

  const { creator, seriesList, allEpisodes } = channelData;
  const origin = getCanonicalSiteOrigin();
  const canonicalUrl = `${origin}/creator/${encodeURIComponent(creator.handle)}`;
  const title = `${creator.display_name} (@${creator.handle})`;
  const description =
    creator.bio?.trim() ||
    `Watch ${seriesList.length} ${seriesList.length === 1 ? 'playlist' : 'playlists'} and ${allEpisodes.length} ${allEpisodes.length === 1 ? 'episode' : 'episodes'} directed by ${creator.display_name} on FableForge.`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      type: 'profile',
      url: canonicalUrl,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export default async function CreatorPage({ params }: CreatorPageProps) {
  const { handle } = await params;
  const { user } = await getCurrentUserContext();
  const channelData =
    (await getCreatorChannelData(handle, user?.id ?? null)) ??
    buildFallbackNeonAuteurChannelData(handle);

  if (!channelData) {
    notFound();
  }

  const isOwner = Boolean(
    user && channelData.creator.auth_user_id && channelData.creator.auth_user_id === user.id
  );

  const creatorJsonLd = buildCreatorProfileJsonLd({
    creator: channelData.creator,
    publishedSeries: channelData.seriesList.map((entry) => entry.series),
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(creatorJsonLd),
        }}
      />
      <CreatorChannelView
        data={channelData}
        isOwner={isOwner}
        isAuthenticated={Boolean(user)}
      />
    </>
  );
}
