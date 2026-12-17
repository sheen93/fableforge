import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { getCurrentUserContext, getFeedData } from '@/lib/data/queries';
import { InstaFeedStream } from '@/components/feed/InstaFeedStream';

interface HomePageProps {
  searchParams: Promise<{ genre?: string }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const { isConfigured, user } = await getCurrentUserContext();

  if (!isConfigured) {
    return (
      <div className="mx-auto max-w-2xl rounded-2xl border border-[#F59E0B]/40 bg-[#12151E] p-8 space-y-3">
        <h1 className="text-xl font-bold text-[#F8FAFC]">Connect Your Supabase Project</h1>
        <p className="text-sm text-[#94A3B8] leading-relaxed">
          Configure <code className="text-[#F59E0B]">NEXT_PUBLIC_SUPABASE_URL</code> and{' '}
          <code className="text-[#F59E0B]">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in{' '}
          <code className="text-[#F8FAFC]">.env.local</code>, run the migrations in{' '}
          <code className="text-[#F8FAFC]">supabase/migrations/</code>, and restart the server.
        </p>
      </div>
    );
  }

  const { items, error } = await getFeedData(user?.id ?? null);

  if (error) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-500/30 bg-[#12151E] p-6 space-y-4">
        <h1 className="text-base font-bold text-red-200">Unable to load cinema stream</h1>
        <p className="text-xs sm:text-sm text-[#94A3B8]">{error}</p>
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F]"
        >
          <RefreshCw className="h-4 w-4" />
          Retry Feed
        </Link>
      </div>
    );
  }

  return (
    <InstaFeedStream
      items={items}
      initialGenre={params.genre}
      isAuthenticated={Boolean(user)}
    />
  );
}
