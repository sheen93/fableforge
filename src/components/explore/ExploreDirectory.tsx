'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Search,
  Compass,
  Play,
  Star,
  Film,
  Users,
  ArrowRight,
  Clapperboard,
} from 'lucide-react';
import type {
  CreatorSummary,
  Episode,
  Series,
  SeriesRatingSummary,
} from '@/lib/types/database.types';
import {
  GENRE_METADATA,
  SELECTABLE_GENRES,
  matchesGenreFilter,
} from '@/lib/constants/genres';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';

interface ExploreSeriesEntry {
  series: Series;
  creator: CreatorSummary;
  episodesCount: number;
  leadEpisode: Episode | null;
  ratingSummary: SeriesRatingSummary;
}

interface ExploreDirectoryProps {
  initialQuery: string;
  seriesItems: ExploreSeriesEntry[];
  creators: Array<{ creator: CreatorSummary; seriesCount: number }>;
}

export function ExploreDirectory({
  initialQuery,
  seriesItems,
  creators,
}: ExploreDirectoryProps) {
  const [query, setQuery] = useState(initialQuery);

  const normalizedQuery = query.trim().toLowerCase();

  const filteredSeries = useMemo(() => {
    if (!normalizedQuery) return seriesItems;
    return seriesItems.filter(({ series, creator }) => {
      const haystack = [
        series.title,
        series.logline,
        creator.handle,
        creator.display_name,
        ...series.genre_tags,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [seriesItems, normalizedQuery]);

  const filteredCreators = useMemo(() => {
    if (!normalizedQuery) return creators;
    return creators.filter(({ creator }) => {
      const haystack = `${creator.handle} ${creator.display_name} ${creator.bio ?? ''}`.toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [creators, normalizedQuery]);

  return (
    <div className="space-y-8">
      {/* Search Header */}
      <section className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-5 sm:p-7 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#F59E0B]">
              <Compass className="h-4 w-4" />
              Explore Worlds & Auteurs
            </span>
            <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
              Browse Genres, Series & Creators
            </h1>
          </div>
          <Link
            href="/studio"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F] hover:bg-[#F59E0B]/90"
          >
            <Clapperboard className="h-4 w-4" />
            Publish a Series
          </Link>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by series title, genre tag, or @creator handle..."
            aria-label="Search series and creators"
            className="min-h-12 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] pl-11 pr-4 text-sm text-[#F8FAFC] placeholder:text-[#94A3B8]/60 focus:border-[#F59E0B] focus:outline-none"
          />
        </div>
      </section>

      {/* Genre World Cards */}
      {!normalizedQuery && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base sm:text-lg font-bold text-[#F8FAFC]">
              Genre Worlds & Anthologies
            </h2>
            <span className="text-xs text-[#94A3B8]">Tap a world to enter</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {SELECTABLE_GENRES.map((genre) => {
              const meta = GENRE_METADATA[genre];
              const count = seriesItems.filter((item) =>
                matchesGenreFilter(item.series.genre_tags ?? [], genre)
              ).length;

              return (
                <Link
                  key={genre}
                  href={`/anthology/${meta.slug}`}
                  className={`group flex flex-col justify-between rounded-2xl border border-[#1E2433] bg-gradient-to-br ${meta.accentGradient} p-4 hover:border-[#F59E0B]/60 transition`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-base font-bold text-[#F8FAFC] group-hover:text-[#F59E0B] transition">
                        {meta.name}
                      </h3>
                      <span className="rounded-full border border-[#1E2433] bg-[#090A0F]/70 px-2.5 py-0.5 text-[11px] font-medium text-[#F59E0B]">
                        {count} {count === 1 ? 'title' : 'titles'}
                      </span>
                    </div>
                    <p className="text-xs text-[#94A3B8] leading-relaxed">{meta.tagline}</p>
                  </div>
                  <div className="mt-4 flex items-center gap-1 text-xs font-semibold text-[#F59E0B]">
                    <span>Explore {meta.name}</span>
                    <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Matching Series */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base sm:text-lg font-bold text-[#F8FAFC]">
            {normalizedQuery
              ? `Matching Series (${filteredSeries.length})`
              : `All Published Series (${filteredSeries.length})`}
          </h2>
          {normalizedQuery && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="min-h-11 px-3 text-xs font-semibold text-[#F59E0B] hover:underline"
            >
              Clear Search
            </button>
          )}
        </div>

        {filteredSeries.length === 0 ? (
          <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-8 text-center space-y-3">
            <Film className="mx-auto h-8 w-8 text-[#F59E0B]" />
            <p className="text-sm font-semibold text-[#F8FAFC]">
              No series matched &ldquo;{query}&rdquo;
            </p>
            <p className="text-xs text-[#94A3B8]">
              Try searching a different genre or clear the search filter.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredSeries.map(({ series, creator, episodesCount, leadEpisode, ratingSummary }) => {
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
                          className="font-medium text-[#94A3B8] hover:text-[#F59E0B] truncate"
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

                      <Link href={`/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`}>
                        <h3 className="text-base font-bold text-[#F8FAFC] hover:text-[#F59E0B] line-clamp-1">
                          {series.title}
                        </h3>
                      </Link>
                      <p className="text-xs text-[#94A3B8] line-clamp-2">{series.logline}</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[#1E2433] px-4 py-3">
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
      </section>

      {/* Creators Directory */}
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[#F59E0B]" />
          <h2 className="text-base sm:text-lg font-bold text-[#F8FAFC]">
            Featured Channels ({filteredCreators.length})
          </h2>
        </div>

        {filteredCreators.length === 0 ? (
          <p className="text-xs text-[#94A3B8]">No creators matched your search.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredCreators.map(({ creator, seriesCount }) => {
              const initials = creator.display_name.slice(0, 2).toUpperCase();
              return (
                <Link
                  key={creator.id}
                  href={`/creator/${creator.handle}`}
                  className="flex items-center gap-3.5 rounded-2xl border border-[#1E2433] bg-[#12151E] p-4 hover:border-[#F59E0B]/50 transition"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#1E2433] bg-[#161B26] text-sm font-bold text-[#F59E0B]">
                    <SafeImage
                      src={creator.avatar_url}
                      alt={creator.display_name}
                      className="h-full w-full object-cover"
                      fallback={<span>{initials}</span>}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-bold text-[#F8FAFC]">
                      {creator.display_name}
                    </p>
                    <p className="truncate font-mono text-xs text-[#F59E0B]">
                      @{creator.handle}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#94A3B8]">
                      {seriesCount} published {seriesCount === 1 ? 'series' : 'series'}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
