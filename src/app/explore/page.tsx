import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertCircle, RefreshCw } from 'lucide-react';
import {
  getCachedOpenCanonBounties,
  getExploreDirectoryData,
} from '@/lib/data/queries';
import { ExploreDirectory } from '@/components/explore/ExploreDirectory';

export const metadata: Metadata = {
  title: 'Explore Worlds & Auteurs',
  description:
    'Browse synthetic cinema genres, curated storyboards, AI tool stacks, and director channels on FableForge.',
};

interface ExplorePageProps {
  searchParams: Promise<{ q?: string }>;
}

export default async function ExplorePage({ searchParams }: ExplorePageProps) {
  const [params, { seriesItems, creators, error }, { bounties, schema0004Applied }] =
    await Promise.all([
      searchParams,
      getExploreDirectoryData(),
      getCachedOpenCanonBounties(),
    ]);

  const openBounties = bounties.filter((bounty) => bounty.status === 'open');

  return (
    <div className="space-y-4">
      {error && (
        <div className="px-4 pt-4 md:px-0 md:pt-0">
          <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-5 flex flex-wrap items-center justify-between gap-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[#C84B31]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <h2 className="font-serif text-lg font-medium text-[#191817]">
                  Live series feed unavailable — browse curated categories below
                </h2>
              </div>
              <p className="text-xs text-[#6E6A63] leading-relaxed">{error}</p>
            </div>
            <Link
              href="/explore"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <RefreshCw className="h-4 w-4" />
              Retry Explore
            </Link>
          </div>
        </div>
      )}

      <ExploreDirectory
        initialQuery={params.q ?? ''}
        seriesItems={seriesItems}
        creators={creators}
        openBounties={openBounties}
        schema0004Applied={schema0004Applied}
      />
    </div>
  );
}
