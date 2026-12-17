import type { Metadata } from 'next';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  BadgeCheck,
  Clapperboard,
  Film,
  Play,
  RefreshCw,
  Star,
} from 'lucide-react';
import { getExploreDirectoryData } from '@/lib/data/queries';
import {
  GENRE_METADATA,
  genreToThemeSlug,
  matchesGenreFilter,
  themeSlugToGenre,
  type DiscoveryGenre,
} from '@/lib/constants/genres';
import { buildAnthologyCollectionJsonLd, serializeJsonLd } from '@/lib/seo/json-ld';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';

interface AnthologyThemePageProps {
  params: Promise<{ theme: string }>;
}

function resolveAnthologyDetails(theme: string) {
  const genreTitle = themeSlugToGenre(theme);
  const genreMeta =
    GENRE_METADATA[genreTitle as Exclude<DiscoveryGenre, 'All'>] ?? null;
  const themeSlug = genreToThemeSlug(genreTitle);
  const description =
    genreMeta?.tagline ??
    `Curated synthetic cinema and multi-episode worlds tagged with ${genreTitle} on FableForge.`;
  return { genreTitle, genreMeta, themeSlug, description };
}

export async function generateMetadata({
  params,
}: AnthologyThemePageProps): Promise<Metadata> {
  const { theme } = await params;
  const { genreTitle, themeSlug, description } = resolveAnthologyDetails(theme);
  const origin = getCanonicalSiteOrigin();
  const canonicalUrl = `${origin}/anthology/${encodeURIComponent(themeSlug)}`;
  const title = `${genreTitle} Anthology & Series`;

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
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
    },
  };
}

export default async function AnthologyThemePage({ params }: AnthologyThemePageProps) {
  const { theme } = await params;
  const { genreTitle, genreMeta, themeSlug, description } = resolveAnthologyDetails(theme);

  const { seriesItems, error } = await getExploreDirectoryData();
  const matching = seriesItems.filter((item) =>
    matchesGenreFilter(item.series.genre_tags ?? [], genreTitle)
  );

  const anthologyJsonLd = buildAnthologyCollectionJsonLd({
    themeSlug,
    genreTitle,
    description,
    seriesList: matching.map((m) => m.series),
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(anthologyJsonLd),
        }}
      />
      <div className="px-4 pt-4 md:px-0 md:pt-0 space-y-6 pb-8">
      <header className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 space-y-3 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/explore"
            className="inline-flex min-h-[44px] items-center gap-1.5 text-xs font-medium text-[#6E6A63] hover:text-[#191817] transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            All Genre Worlds
          </Link>
          <Link
            href={`/?genre=${encodeURIComponent(genreTitle)}`}
            className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
          >
            Open in Storyboard Feed →
          </Link>
        </div>

        <div className="space-y-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="font-serif text-[28px] sm:text-4xl font-medium tracking-tight text-[#191817]">
              {genreTitle} Anthology &amp; Series
            </h1>
            <span className="font-mono text-[11px] text-[#6E6A63] tabular-nums">
              {matching.length} published {matching.length === 1 ? 'world' : 'worlds'}
            </span>
          </div>
          <p className="max-w-2xl text-xs sm:text-sm text-[#6E6A63] leading-relaxed">
            {genreMeta?.tagline ??
              `Curated synthetic cinema and multi-episode worlds tagged with ${genreTitle}.`}
          </p>
        </div>
      </header>

      {error ? (
        <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-6 space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
          <div className="flex items-center gap-2 text-[#C84B31]">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <h2 className="font-serif text-lg font-medium text-[#191817]">
              Unable to load {genreTitle} anthology
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-[#6E6A63]">{error}</p>
          <Link
            href={`/anthology/${encodeURIComponent(theme)}`}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <RefreshCw className="h-4 w-4" />
            Retry
          </Link>
        </div>
      ) : matching.length === 0 ? (
        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
            <Film className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              No {genreTitle} titles published yet
            </h2>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-[#6E6A63] leading-relaxed">
              Launch your own {genreTitle} series or anthology playlist from Creator Studio.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <Link
              href="/studio"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <Clapperboard className="h-4 w-4" />
              Create {genreTitle} Series
            </Link>
            <Link
              href="/explore"
              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
            >
              Browse All Worlds
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {matching.map(({ series, creator, episodesCount, leadEpisode, ratingSummary }) => {
            const thumb =
              series.cover_poster_url ||
              (leadEpisode ? getEpisodeThumbnailUrl(leadEpisode) : null);
            const watchHref = `/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`;

            return (
              <article
                key={series.id}
                className="flex flex-col rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 shadow-[0_4px_12px_rgba(25,24,23,0.05)] hover:border-[#191817]/30 transition-colors"
              >
                <Link
                  href={watchHref}
                  className="group relative block aspect-[16/10] w-full overflow-hidden rounded-lg bg-[#161514]"
                >
                  <SafeImage
                    src={thumb}
                    alt={series.title}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    fallback={
                      <div className="flex h-full w-full items-center justify-center bg-[#161514]">
                        <Film className="h-8 w-8 text-[#FAF9F6]/60" />
                      </div>
                    }
                  />
                  <span className="absolute bottom-2 left-2 rounded bg-[#161514]/80 px-2 py-0.5 font-mono text-[11px] text-[#FAF9F6] tabular-nums">
                    {series.primary_aspect_ratio} · {episodesCount}{' '}
                    {episodesCount === 1 ? 'Ep' : 'Eps'}
                  </span>
                </Link>

                <div className="mt-1 flex flex-1 flex-col justify-between gap-3 rounded-lg border border-[#E2DFD7]/80 bg-white p-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <Link
                        href={`/creator/${creator.handle}`}
                        className="inline-flex min-h-[28px] items-center gap-1 font-medium text-[#6E6A63] hover:text-[#191817] truncate transition-colors"
                      >
                        <span className="truncate">@{creator.handle}</span>
                        {(creator.is_claimed || series.usco_human_authorship_verified) && (
                          <BadgeCheck
                            className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                            aria-label="Verified provenance"
                          />
                        )}
                      </Link>
                      {ratingSummary.average !== null && (
                        <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-[#C84B31] tabular-nums shrink-0">
                          <Star className="h-3.5 w-3.5 fill-[#C84B31] text-[#C84B31]" />
                          {ratingSummary.average.toFixed(1)}
                        </span>
                      )}
                    </div>

                    <Link href={watchHref} className="block">
                      <h2 className="font-serif text-lg font-medium tracking-[-0.01em] text-[#191817] hover:text-[#C84B31] transition-colors line-clamp-1">
                        {series.title}
                      </h2>
                    </Link>
                    <p className="text-xs text-[#6E6A63] line-clamp-2 leading-relaxed">
                      {series.logline}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[#E2DFD7] pt-3">
                    <span className="truncate text-[11px] text-[#6E6A63]">
                      {series.genre_tags.slice(0, 2).join(' · ') || genreTitle}
                    </span>
                    <Link
                      href={watchHref}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                    >
                      <Play className="h-3.5 w-3.5 fill-current" />
                      Watch
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
      </div>
    </>
  );
}
