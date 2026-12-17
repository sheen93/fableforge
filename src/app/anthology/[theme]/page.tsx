import Link from 'next/link';
import { ArrowLeft, Clapperboard, Film, Play, Star } from 'lucide-react';
import { getExploreDirectoryData } from '@/lib/data/queries';
import {
  GENRE_METADATA,
  matchesGenreFilter,
  themeSlugToGenre,
  type DiscoveryGenre,
} from '@/lib/constants/genres';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';

interface AnthologyThemePageProps {
  params: Promise<{ theme: string }>;
}

export default async function AnthologyThemePage({ params }: AnthologyThemePageProps) {
  const { theme } = await params;
  const genreTitle = themeSlugToGenre(theme);
  const genreMeta =
    GENRE_METADATA[genreTitle as Exclude<DiscoveryGenre, 'All'>] ?? null;

  const { seriesItems, error } = await getExploreDirectoryData();
  const matching = seriesItems.filter((item) =>
    matchesGenreFilter(item.series.genre_tags ?? [], genreTitle)
  );

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-5 sm:p-7 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/explore"
            className="inline-flex min-h-11 items-center gap-1.5 text-xs font-medium text-[#94A3B8] hover:text-[#F8FAFC]"
          >
            <ArrowLeft className="h-4 w-4" />
            All Genre Worlds
          </Link>
          <Link
            href={`/?genre=${encodeURIComponent(genreTitle)}`}
            className="inline-flex min-h-11 items-center rounded-xl border border-[#1E2433] bg-[#161B26] px-3.5 text-xs font-semibold text-[#F59E0B] hover:border-[#F59E0B]/50"
          >
            Open in Vertical Feed →
          </Link>
        </div>

        <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
          {genreTitle} Anthology & Series
        </h1>
        <p className="text-xs sm:text-sm text-[#94A3B8]">
          {genreMeta?.tagline ??
            `Curated synthetic cinema and multi-episode worlds tagged with ${genreTitle}.`}
        </p>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-500/30 bg-[#12151E] p-6 text-sm text-red-200">
          {error}
        </div>
      ) : matching.length === 0 ? (
        <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-10 text-center space-y-4">
          <Film className="mx-auto h-8 w-8 text-[#F59E0B]" />
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#F8FAFC]">
              No {genreTitle} titles published yet
            </h2>
            <p className="text-xs sm:text-sm text-[#94A3B8]">
              Launch your own {genreTitle} series or anthology playlist from Creator Studio.
            </p>
          </div>
          <Link
            href="/studio"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-5 text-xs font-bold text-[#090A0F]"
          >
            <Clapperboard className="h-4 w-4" />
            Create {genreTitle} Series
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {matching.map(({ series, creator, episodesCount, leadEpisode, ratingSummary }) => {
            const thumb =
              series.cover_poster_url ||
              (leadEpisode ? getEpisodeThumbnailUrl(leadEpisode) : null);

            return (
              <div
                key={series.id}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#1E2433] bg-[#12151E] hover:border-[#F59E0B]/50 transition"
              >
                <div>
                  <Link
                    href={`/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`}
                    className="relative block aspect-video w-full bg-[#090A0F]"
                  >
                    <SafeImage
                      src={thumb}
                      alt={series.title}
                      className="h-full w-full object-cover"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-[#161B26]">
                          <Film className="h-8 w-8 text-[#F59E0B]/70" />
                        </div>
                      }
                    />
                    <span className="absolute bottom-2 left-2 rounded bg-[#090A0F]/85 px-2 py-0.5 font-mono text-[11px] text-[#F59E0B]">
                      {series.primary_aspect_ratio} • {episodesCount}{' '}
                      {episodesCount === 1 ? 'Ep' : 'Eps'}
                    </span>
                  </Link>

                  <div className="p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <Link
                        href={`/creator/${creator.handle}`}
                        className="font-medium text-[#94A3B8] hover:text-[#F59E0B]"
                      >
                        @{creator.handle}
                      </Link>
                      {ratingSummary.average !== null && (
                        <span className="inline-flex items-center gap-1 font-semibold text-[#F59E0B]">
                          <Star className="h-3.5 w-3.5 fill-[#F59E0B]" />
                          {ratingSummary.average.toFixed(1)}
                        </span>
                      )}
                    </div>

                    <h2 className="text-base font-bold text-[#F8FAFC] line-clamp-1">
                      {series.title}
                    </h2>
                    <p className="text-xs text-[#94A3B8] line-clamp-2">{series.logline}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-[#1E2433] px-4 py-3">
                  <span className="truncate text-[11px] text-[#94A3B8]">
                    {series.genre_tags.slice(0, 2).join(' • ')}
                  </span>
                  <Link
                    href={`/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#F59E0B] px-3.5 text-xs font-bold text-[#090A0F]"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Watch
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
