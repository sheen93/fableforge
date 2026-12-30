import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import { getCreatorChannelData } from '@/lib/data/queries';
import { FALLBACK_STUDIO_ROSTER } from '@/lib/studio-bridge/roster-compiler';

interface CreatorHandleLayoutProps {
  children: ReactNode;
  params: Promise<{ handle: string }>;
}

export default async function CreatorHandleLayout({
  children,
  params,
}: CreatorHandleLayoutProps) {
  const { handle } = await params;
  const normalizedHandle = handle.trim().replace(/^@+/, '').toLowerCase();

  if (!normalizedHandle) {
    notFound();
  }

  const channelData = await getCreatorChannelData(normalizedHandle, null);
  const hasFallbackRosterEntry = FALLBACK_STUDIO_ROSTER.some(
    (card) => card.handle.toLowerCase() === normalizedHandle
  );

  if (!channelData && !hasFallbackRosterEntry) {
    notFound();
  }

  return <>{children}</>;
}
