import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertCircle, Database, RefreshCw } from 'lucide-react';
import { getCurrentUserContext, getFeedData } from '@/lib/data/queries';
import { InstaFeedStream } from '@/components/feed/InstaFeedStream';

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

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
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
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#C84B31]">
            <Database className="h-4 w-4" aria-hidden="true" />
            <span>Supabase Configuration Required</span>
          </div>
          <h1 className="font-serif text-2xl sm:text-[28px] font-medium tracking-tight text-[#191817]">
            Connect Your Supabase Project
          </h1>
          <p className="text-sm text-[#6E6A63] leading-relaxed">
            Configure{' '}
            <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-xs text-[#191817]">
              NEXT_PUBLIC_SUPABASE_URL
            </code>{' '}
            and{' '}
            <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-xs text-[#191817]">
              NEXT_PUBLIC_SUPABASE_ANON_KEY
            </code>{' '}
            in{' '}
            <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-xs text-[#191817]">
              .env.local
            </code>
            , apply the migrations in{' '}
            <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-xs text-[#191817]">
              supabase/migrations/
            </code>
            , and restart the server.
          </p>
        </div>
      </div>
    );
  }

  const { items, error } = await getFeedData(user?.id ?? null);

  if (error) {
    return (
      <div className="px-4 py-8 md:px-0 md:py-4">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#C84B31]">
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
            <span>Stream Unavailable</span>
          </div>
          <h1 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#191817]">
            Unable to load cinema stream
          </h1>
          <p className="text-sm text-[#6E6A63] leading-relaxed">{error}</p>
          <div className="pt-1">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry Feed
            </Link>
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
        initialGenre={params.genre}
        isAuthenticated={Boolean(user)}
      />
    </>
  );
}
