import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { getExploreDirectoryData } from '@/lib/data/queries';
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
  const params = await searchParams;
  const { seriesItems, creators, error } = await getExploreDirectoryData();

  if (error) {
    return (
      <div className="px-4 pt-4 md:px-0 md:pt-0">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#C84B31]/30 bg-white p-6 space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
          <div className="flex items-center gap-2 text-[#C84B31]">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <h1 className="font-serif text-xl font-medium text-[#191817]">
              Unable to load Explore hub
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-[#6E6A63] leading-relaxed">{error}</p>
          <Link
            href="/explore"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <RefreshCw className="h-4 w-4" />
            Retry Explore
          </Link>
        </div>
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
