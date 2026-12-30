import { Suspense } from 'react';
import type { Metadata } from 'next';
import { AlertCircle, Film } from 'lucide-react';
import { getCurrentUserContext, getFeedData } from '@/lib/data/queries';
import { InstaFeedStream } from '@/components/feed/InstaFeedStream';
import { RetryRouteButton } from '@/components/shared/RetryRouteButton';

const AUTH_ERROR_PATTERN = /invalid api key|jwt|401|apikey|unauthorized/i;

export const metadata: Metadata = {
  title: {
    absolute: 'FableForge — Film Festival & Living Storyboards',
  },
  description:
    'Museum-grade serialized AI cinema, living storyboards, 35mm episode strips, and transparent Show Bible blueprints.',
  openGraph: {
    title: 'FableForge — Film Festival & Living Storyboards',
    description:
      'Discover serialized AI cinema, living storyboards, genre worlds, and human-guided Show Bible provenance.',
    type: 'website',
  },
};

interface HomePageProps {
  searchParams: Promise<{ genre?: string }>;
}

function getCanonicalSiteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (raw) {
    try {
      return new URL(raw).toString().replace(/\/+$/, '');
    } catch (err) {
      console.warn('[HomePage] Invalid NEXT_PUBLIC_SITE_URL, using fallback:', err);
    }
  }
  return 'https://fableforge.app';
}

function HomeFeedSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading FableForge home discovery stream">
      {/* Slim Sub-Tab Strip Skeleton */}
      <div className="sticky top-[57px] md:top-[64px] z-30 border-b border-[#E2DFD7] bg-[#F6F4EF]/95 px-4 md:px-0 py-2.5 backdrop-blur-md flex items-center gap-5 sm:gap-6">
        <div className="h-6 w-24 animate-pulse rounded-full bg-[#ECE9E1]" />
        <div className="h-6 w-16 animate-pulse rounded-full bg-[#ECE9E1]" />
        <div className="h-6 w-20 animate-pulse rounded-full bg-[#ECE9E1]" />
      </div>

      {/* ACTIVE BOARDS & SEQUENCES Skeleton Row */}
      <section className="space-y-2.5">
        <div className="px-4 md:px-0">
          <div className="h-3.5 w-48 animate-pulse rounded bg-[#ECE9E1]" />
        </div>
        <div className="flex items-stretch gap-2 px-4 md:px-0 overflow-hidden">
          <div className="w-[98px] sm:w-[112px] shrink-0 rounded-xl border border-dashed border-[#C9C5BD] bg-[#F1EFEA] p-2 flex flex-col items-center justify-center gap-2 min-h-[118px]">
            <div className="h-7 w-7 animate-pulse rounded-full bg-[#ECE9E1]" />
            <div className="h-3 w-14 animate-pulse rounded bg-[#ECE9E1]" />
          </div>
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="w-[106px] sm:w-[132px] shrink-0 rounded-xl border border-[#E2DFD7] bg-white p-1.5 flex flex-col gap-1.5 shadow-[0_1px_4px_rgba(25,24,23,0.04)]"
            >
              <div className="h-2.5 w-8 animate-pulse rounded bg-[#ECE9E1]" />
              <div className="aspect-[16/10] w-full animate-pulse rounded-md bg-[#ECE9E1]" />
              <div className="h-3 w-4/5 animate-pulse rounded bg-[#ECE9E1]" />
              <div className="h-2.5 w-3/5 animate-pulse rounded bg-[#ECE9E1]" />
            </div>
          ))}
        </div>
      </section>

      {/* LIVING STORYBOARD Folio + Blueprint Bar Skeleton */}
      <section className="px-4 md:px-0 space-y-2.5">
        <div className="h-3.5 w-52 animate-pulse rounded bg-[#ECE9E1]" />

        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-2.5 sm:p-3 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-2.5">
          {/* 16:10 Hero Skeleton */}
          <div className="relative aspect-[16/10] w-full animate-pulse rounded-xl bg-[#ECE9E1]" />

          {/* 4 Attached 35mm Chapter Cards Skeleton */}
          <div className="flex items-stretch gap-2 overflow-hidden">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="w-[114px] sm:w-[144px] shrink-0 rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] overflow-hidden flex flex-col"
              >
                <div className="h-4 bg-[#ECE9E1] border-b border-[#E2DFD7]" />
                <div className="p-1.5 flex flex-col gap-1.5 flex-1">
                  <div className="aspect-[16/9] w-full animate-pulse rounded bg-[#ECE9E1]" />
                  <div className="h-3 w-4/5 animate-pulse rounded bg-[#ECE9E1]" />
                  <div className="h-2.5 w-3/5 animate-pulse rounded bg-[#ECE9E1]" />
                </div>
                <div className="h-4 bg-[#ECE9E1] border-t border-[#E2DFD7]" />
              </div>
            ))}
          </div>
        </div>

        {/* Behind the Shot Blueprint Bar Skeleton */}
        <div className="rounded-xl border border-[#E2DFD7] bg-white px-3 py-2.5 shadow-[0_2px_10px_rgba(25,24,23,0.04)] flex items-center gap-2.5">
          <div className="h-9 w-9 shrink-0 animate-pulse rounded-md bg-[#ECE9E1]" />
          <div className="flex-1 space-y-1.5">
            <div className="h-3.5 w-40 animate-pulse rounded bg-[#ECE9E1]" />
            <div className="h-3 w-64 max-w-full animate-pulse rounded bg-[#ECE9E1]" />
          </div>
        </div>
      </section>

      {/* CURATED STORYBOARDS Matted Grid Skeleton */}
      <section className="px-4 md:px-0 space-y-3">
        <div className="h-3.5 w-40 animate-pulse rounded bg-[#ECE9E1]" />
        <div className="flex gap-2 overflow-hidden">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              className="h-11 w-24 shrink-0 animate-pulse rounded-full bg-[#ECE9E1]"
            />
          ))}
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div
              key={idx}
              className="rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 shadow-[0_4px_12px_rgba(25,24,23,0.05)]"
            >
              <div className="aspect-[16/10] w-full animate-pulse rounded-lg bg-[#ECE9E1]" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

async function HomeFeedContent({ initialGenre }: { initialGenre?: string }) {
  const { isConfigured, user } = await getCurrentUserContext();

  const siteUrl = getCanonicalSiteUrl();
  const websiteJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'FableForge',
    url: siteUrl,
    description:
      'Museum-grade serialized AI cinema, living storyboards, creator channels, and human-guided Show Bible provenance.',
    potentialAction: {
      '@type': 'SearchAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${siteUrl}/explore?q={search_term_string}`,
      },
      'query-input': 'required name=search_term_string',
    },
  };

  if (!isConfigured) {
    return (
      <div className="px-4 py-8 md:px-0 md:py-4">
        <div className="mx-auto max-w-2xl rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#A63A22]">
            <Film className="h-4 w-4" aria-hidden="true" />
            <span>Gallery Intermission</span>
          </div>
          <h1 className="font-serif text-2xl sm:text-[28px] font-medium tracking-tight text-[#191817]">
            The Screening Room Is Temporarily Offline
          </h1>
          <p className="text-sm text-[#6E6A63] leading-relaxed">
            Our curated storyboard archive is currently undergoing maintenance. Please return shortly to explore serialized AI cinema and Show Bible blueprints.
          </p>
        </div>
      </div>
    );
  }

  const { items, error } = await getFeedData(user?.id ?? null);

  if (error) {
    if (!AUTH_ERROR_PATTERN.test(error)) {
      console.warn('[HomePage] getFeedData failed:', error);
    }
    return (
      <div className="px-4 py-8 md:px-0 md:py-4">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#A63A22]">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <span>Stream Unavailable</span>
          </div>
          <h1 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#191817]">
            Unable to load cinema stream
          </h1>
          <p className="text-sm text-[#6E6A63] leading-relaxed">
            Our curated cinema catalog is refreshing right now. Please try again shortly.
          </p>
          <div className="pt-1">
            <RetryRouteButton label="Retry Feed" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(websiteJsonLd).replace(/</g, '\\u003c'),
        }}
      />
      <InstaFeedStream
        items={items}
        initialGenre={initialGenre}
        isAuthenticated={Boolean(user)}
      />
    </>
  );
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;

  return (
    <Suspense fallback={<HomeFeedSkeleton />}>
      <HomeFeedContent initialGenre={params.genre} />
    </Suspense>
  );
}
