import { notFound } from 'next/navigation';
import { getCreatorChannelData, getCurrentUserContext } from '@/lib/data/queries';
import { CreatorChannelView } from '@/components/creator/CreatorChannelView';

interface CreatorPageProps {
  params: Promise<{ handle: string }>;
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

  return (
    <CreatorChannelView
      data={channelData}
      isOwner={isOwner}
      isAuthenticated={Boolean(user)}
    />
  );
}
