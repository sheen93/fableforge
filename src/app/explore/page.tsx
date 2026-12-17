import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { getExploreDirectoryData } from '@/lib/data/queries';
import { ExploreDirectory } from '@/components/explore/ExploreDirectory';

interface ExplorePageProps {
  searchParams: Promise<{ q?: string }>;
}

export default async function ExplorePage({ searchParams }: ExplorePageProps) {
  const params = await searchParams;
  const { seriesItems, creators, error } = await getExploreDirectoryData();

  if (error) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-red-500/30 bg-[#12151E] p-6 space-y-4">
        <h1 className="text-base font-bold text-red-200">Unable to load Explore hub</h1>
        <p className="text-xs sm:text-sm text-[#94A3B8]">{error}</p>
        <Link
          href="/explore"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F]"
        >
          <RefreshCw className="h-4 w-4" />
          Retry Explore
        </Link>
      </div>
    );
  }

  return (
    <ExploreDirectory
      initialQuery={params.q ?? ''}
      seriesItems={seriesItems}
      creators={creators}
    />
  );
}
