import type { Metadata } from 'next';
import { StudioRosterDirectory } from '@/components/studio-bridge/StudioRosterDirectory';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import { getPublicStudioRosterSnapshot } from '@/lib/studio-bridge/queries';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  const origin = getCanonicalSiteOrigin();
  const canonicalUrl = `${origin}/roster`;
  const title = 'Verified AI Filmmaker Roster · Studio Bridge';
  const description =
    'Commission clearance-first AI cinema directors with cryptographic USCO authorship dossiers, EU AI Act Article 50 manifests, and DaVinci Resolve / .OTIO NLE stems.';

  return {
    title,
    description,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title,
      description,
      type: 'website',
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

export default async function StudioRosterPage() {
  const { cards, schema0009Applied } = await getPublicStudioRosterSnapshot();

  return (
    <StudioRosterDirectory
      initialCards={cards}
      schema0009Applied={schema0009Applied}
    />
  );
}
