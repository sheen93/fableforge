import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CommercialPitchSheet } from '@/components/studio-bridge/CommercialPitchSheet';
import { getCurrentUserContext } from '@/lib/data/queries';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import { getCommercialPitchPacketByHandle } from '@/lib/studio-bridge/queries';

export const dynamic = 'force-dynamic';

interface PitchSheetPageProps {
  params: Promise<{ handle: string }>;
}

export async function generateMetadata({
  params,
}: PitchSheetPageProps): Promise<Metadata> {
  const { handle } = await params;
  const packet = await getCommercialPitchPacketByHandle(handle, null, false);

  if (!packet) {
    return {
      title: 'Commercial Pitch Sheet Not Found',
      description: 'This filmmaker pitch sheet is unavailable or not publicly listed on The Althing.',
    };
  }

  const origin = getCanonicalSiteOrigin();
  const canonicalUrl = `${origin}/creator/${encodeURIComponent(packet.handle)}/pitch`;
  const title = `${packet.displayName} (@${packet.handle}) — Commercial Pitch Sheet`;
  const description = `${packet.headline}. Clearance score ${packet.compliance.clearanceScore}/100 with ${packet.compliance.uscoVerifiedSeriesCount} USCO-verified series dossiers.`;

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
      siteName: 'FableForge',
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export default async function CreatorPitchSheetPage({
  params,
}: PitchSheetPageProps) {
  const { handle } = await params;
  const { user, creator, isCurator } = await getCurrentUserContext();
  const packet = await getCommercialPitchPacketByHandle(
    handle,
    user?.id ?? null,
    isCurator
  );

  if (!packet) {
    notFound();
  }

  const isOwner = Boolean(creator && creator.id === packet.creatorId);
  const isUnlistedOrIneligible =
    !packet.studioBridgeEligible ||
    Boolean(
      packet.rosterProfile &&
        (!packet.rosterProfile.is_listed ||
          packet.rosterProfile.availability_status === 'hidden')
    );
  const isOwnerOrCuratorPreview = Boolean(
    (isOwner || isCurator) && isUnlistedOrIneligible
  );

  return (
    <CommercialPitchSheet
      packet={packet}
      isOwnerOrCuratorPreview={isOwnerOrCuratorPreview}
      isCurator={isCurator}
    />
  );
}
