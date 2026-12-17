'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  Clapperboard,
  Compass,
  Film,
  Play,
  Search,
  Star,
  Users,
  X,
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

export interface ExploreSeriesEntry {
  series: Series;
  creator: CreatorSummary;
  episodesCount: number;
  leadEpisode: Episode | null;
  ratingSummary: SeriesRatingSummary;
  toolNames?: string[];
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

  const toolsByCreatorId = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const item of seriesItems) {
      if (!item.toolNames || item.toolNames.length === 0) continue;
      const existing = map.get(item.creator.id) ?? [];
      for (const tool of item.toolNames) {
        if (!existing.includes(tool)) {
          existing.push(tool);
        }
      }
      map.set(item.creator.id, existing);
    }
    return map;
  }, [seriesItems]);

  const filteredSeries = useMemo(() => {
    if (!normalizedQuery) return seriesItems;
    return seriesItems.filter(({ series, creator, toolNames }) => {
      const haystack = [
        series.title,
        series.logline,
        creator.handle,
        creator.display_name,
        ...(series.genre_tags ?? []),
        ...(toolNames ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [seriesItems, normalizedQuery]);

  const filteredCreators = useMemo(() => {
    if (!normalizedQuery) return creators;
    return creators.filter(({ creator }) => {
      const creatorTools = toolsByCreatorId.get(creator.id) ?? [];
      const haystack = [
        creator.handle,
        creator.display_name,
        creator.bio ?? '',
        ...creatorTools,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [creators, normalizedQuery, toolsByCreatorId]);

  return (
    <div className="px-4 pt-4 md:px-0 md:pt-0 space-y-8 pb-8">
      {/* Editorial Search Header */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 space-y-5 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-[#6E6A63]">
              <Compass className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              Explore Worlds &amp; Auteurs
            </span>
            <h1 className="font-serif text-[28px] sm:text-4xl font-medium tracking-tight text-[#191817]">
              Browse Genres, Series &amp; Creators
            </h1>
          </div>

          <Link
            href="/studio"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <Clapperboard className="h-4 w-4" aria-hidden="true" />
            Publish a Series
          </Link>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search series, loglines, @creator handles, genres, or AI tools..."
            aria-label="Search series, creators, genres, and AI tools"
            className="min-h-[48px] w-full rounded-full border border-[#DCD9D0] bg-[#ECE9E1] pl-11 pr-12 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none transition-colors"
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:text-[#191817] transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </section>

      {/* Genre Worlds & Anthologies (Matted Double-Bezel Cards) */}
      {!normalizedQuery && (
        <section className="space-y-3.5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#191817]">
              Genre Worlds &amp; Anthologies
            </h2>
            <span className="text-xs text-[#6E6A63]">Enter a curated world</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {SELECTABLE_GENRES.map((genre) => {
              const meta = GENRE_METADATA[genre];
              const count = seriesItems.filter((item) =>
                matchesGenreFilter(item.series.genre_tags ?? [], genre)
              ).length;

              return (
                <Link
                  key={genre}
                  href={`/anthology/${meta.slug}`}
                  className="group rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 shadow-[0_4px_12px_rgba(25,24,23,0.05)] hover:border-[#191817]/30 transition-colors"
                >
                  <div
                    className={`flex h-full flex-col justify-between gap-4 rounded-lg border border-[#E2DFD7]/80 bg-gradient-to-br ${meta.accentGradient} p-4`}
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-serif text-xl font-medium tracking-tight text-[#191817] group-hover:text-[#C84B31] transition-colors">
                          {meta.name}
                        </h3>
                        <span className="shrink-0 rounded-full bg-[#ECE9E1] px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#191817] tabular-nums">
                          {count} {count === 1 ? 'title' : 'titles'}
                        </span>
                      </div>
                      <p className="text-xs text-[#6E6A63] leading-relaxed">{meta.tagline}</p>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#191817]">
                      <span>Explore {meta.name}</span>
                      <ArrowRight
                        className="h-3.5 w-3.5 text-[#C84B31] transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Matching Series (Matted Double-Bezel Cards) */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#191817]">
            {normalizedQuery
              ? `Matching Series (${filteredSeries.length})`
              : `All Published Series (${filteredSeries.length})`}
          </h2>
          {normalizedQuery && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              Clear Search
            </button>
          )}
        </div>

        {filteredSeries.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
              <Film className="h-5 w-5" />
            </div>
            <div className="space-y-1">
              <p className="font-serif text-lg font-medium text-[#191817]">
                {normalizedQuery
                  ? `No series matched "${query}"`
                  : 'No published series yet'}
              </p>
              <p className="text-xs sm:text-sm text-[#6E6A63]">
                {normalizedQuery
                  ? 'Try another title, genre tag, creator handle, or AI tool name.'
                  : 'Publish your first synthetic cinema storyboard from Creator Studio.'}
              </p>
            </div>
            {normalizedQuery ? (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                Reset Search
              </button>
            ) : (
              <Link
                href="/studio"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <Clapperboard className="h-4 w-4" />
                Open Creator Studio
              </Link>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredSeries.map(
              ({ series, creator, episodesCount, leadEpisode, ratingSummary, toolNames }) => {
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
                          <h3 className="font-serif text-lg font-medium tracking-[-0.01em] text-[#191817] hover:text-[#C84B31] transition-colors line-clamp-1">
                            {series.title}
                          </h3>
                        </Link>
                        <p className="text-xs text-[#6E6A63] line-clamp-2 leading-relaxed">
                          {series.logline}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-[#E2DFD7] pt-3">
                        <div className="min-w-0">
                          <p className="truncate text-[11px] text-[#6E6A63]">
                            {series.genre_tags.slice(0, 2).join(' · ') || 'Synthetic Cinema'}
                          </p>
                          {toolNames && toolNames.length > 0 && (
                            <p className="truncate font-mono text-[10px] text-[#6E6A63]/90">
                              {toolNames.slice(0, 2).join(' · ')}
                            </p>
                          )}
                        </div>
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
              }
            )}
          </div>
        )}
      </section>

      {/* Creators Directory (Clean Warm White Directory Cards) */}
      <section className="space-y-3.5">
        <div className="flex items-center gap-2">
          <Users className="h-5 w-5 text-[#191817]" strokeWidth={1.75} aria-hidden="true" />
          <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#191817]">
            Featured Channels ({filteredCreators.length})
          </h2>
        </div>

        {filteredCreators.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 text-center text-xs sm:text-sm text-[#6E6A63]">
            No creators matched your search.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredCreators.map(({ creator, seriesCount }) => {
              const initials = creator.display_name.slice(0, 2).toUpperCase();
              return (
                <Link
                  key={creator.id}
                  href={`/creator/${creator.handle}`}
                  className="group flex min-h-[76px] items-center gap-3.5 rounded-2xl border border-[#E2DFD7] bg-white p-4 shadow-[0_4px_12px_rgba(25,24,23,0.04)] hover:border-[#DCD9D0] transition-colors"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] font-serif text-base font-medium text-[#191817]">
                    <SafeImage
                      src={creator.avatar_url}
                      alt={creator.display_name}
                      className="h-full w-full object-cover"
                      fallback={<span>{initials}</span>}
                    />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <p className="truncate font-serif text-base font-medium text-[#191817] group-hover:text-[#C84B31] transition-colors">
                        {creator.display_name}
                      </p>
                      {creator.is_claimed && (
                        <BadgeCheck
                          className="h-4 w-4 shrink-0 text-[#3B6E5C]"
                          aria-label="Verified channel"
                        />
                      )}
                    </div>
                    <p className="truncate font-mono text-xs text-[#6E6A63]">
                      @{creator.handle}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#6E6A63] tabular-nums">
                      {seriesCount} published {seriesCount === 1 ? 'playlist' : 'playlists'}
                    </p>
                  </div>
                  <ArrowRight
                    className="h-4 w-4 shrink-0 text-[#6E6A63] transition-transform group-hover:translate-x-0.5 group-hover:text-[#191817]"
                    aria-hidden="true"
                  />
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
