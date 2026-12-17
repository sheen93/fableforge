import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCreatorChannelData, getCurrentUserContext } from '@/lib/data/queries';
import { buildCreatorProfileJsonLd, serializeJsonLd } from '@/lib/seo/json-ld';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import { CreatorChannelView } from '@/components/creator/CreatorChannelView';

interface CreatorPageProps {
  params: Promise<{ handle: string }>;
}

export async function generateMetadata({ params }: CreatorPageProps): Promise<Metadata> {
  const { handle } = await params;
  const channelData = await getCreatorChannelData(handle, null);

  if (!channelData) {
    return {
      title: 'Channel Not Found',
      description: 'This creator channel could not be found on FableForge.',
    };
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
  const channelData = await getCreatorChannelData(handle, user?.id ?? null);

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
