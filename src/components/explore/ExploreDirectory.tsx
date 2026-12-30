'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  BadgeCheck,
  Bookmark,
  Briefcase,
  Clapperboard,
  Compass,
  Film,
  Lock,
  Play,
  Search,
  ShieldCheck,
  Sparkles,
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
import type { CanonBountyWithHost } from '@/lib/types/phase4-bounties-maker.types';
import type { PublicTastemakerReelCard } from '@/lib/types/phase10-community-pilots-hooks.types';
import {
  GENRE_GROUPS,
  GENRE_METADATA,
  SELECTABLE_GENRES,
  matchesGenreFilter,
  type GenreGroupId,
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
  openBounties?: CanonBountyWithHost[];
  schema0004Applied?: boolean;
  tastemakerReels?: PublicTastemakerReelCard[];
  schema0010Applied?: boolean;
}

export function ExploreDirectory({
  initialQuery,
  seriesItems,
  creators,
  openBounties = [],
  schema0004Applied = true,
  tastemakerReels = [],
  schema0010Applied = true,
}: ExploreDirectoryProps) {
  const [query, setQuery] = useState(initialQuery);
  const [selectedGroup, setSelectedGroup] = useState<'all' | GenreGroupId>('all');
  const normalizedQuery = query.trim().toLowerCase();

  const activeBounties = useMemo(
    () => openBounties.filter((bounty) => bounty.status === 'open'),
    [openBounties]
  );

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

  const selectedGroupGenres = useMemo(() => {
    if (selectedGroup === 'all') return null;
    return GENRE_GROUPS.find((g) => g.id === selectedGroup)?.genres ?? null;
  }, [selectedGroup]);

  const filteredSeries = useMemo(() => {
    return seriesItems.filter(({ series, creator, toolNames }) => {
      if (selectedGroupGenres) {
        const matchesGroup = selectedGroupGenres.some((g) =>
          matchesGenreFilter(series.genre_tags ?? [], g)
        );
        if (!matchesGroup) return false;
      }
      if (!normalizedQuery) return true;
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
  }, [seriesItems, selectedGroupGenres, normalizedQuery]);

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

  const visibleGenreGroups = useMemo(() => {
    return GENRE_GROUPS.filter(
      (group) => selectedGroup === 'all' || selectedGroup === group.id
    )
      .map((group) => {
        const genres = group.genres.filter((genre) => {
          if (!normalizedQuery) return true;
          const meta = GENRE_METADATA[genre];
          return (
            meta.name.toLowerCase().includes(normalizedQuery) ||
            meta.tagline.toLowerCase().includes(normalizedQuery) ||
            group.label.toLowerCase().includes(normalizedQuery)
          );
        });
        return {
          ...group,
          genres,
        };
      })
      .filter((group) => group.genres.length > 0);
  }, [selectedGroup, normalizedQuery]);

  const hasActiveFilters = normalizedQuery.length > 0 || selectedGroup !== 'all';

  return (
    <div className="px-3 pt-2 md:px-0 md:pt-0 space-y-2.5 md:space-y-8 pb-8">
      {/* Editorial Search Header */}
      <section className="md:rounded-2xl md:border md:border-[#E2DFD7] md:bg-white md:p-6 md:shadow-[0_4px_16px_rgba(25,24,23,0.06)] space-y-1.5 md:space-y-5">
        <h1 className="sr-only md:hidden">Explore Series, Genres &amp; Creators</h1>

        <div className="hidden md:flex md:flex-wrap md:items-center md:justify-between md:gap-4">
          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              <Compass className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              Explore Worlds &amp; Auteurs
            </span>
            <h1 className="font-serif text-[28px] sm:text-4xl font-medium tracking-tight text-[#191817]">
              Browse Genres, Series &amp; Creators
            </h1>
          </div>

          <Link
            href="/forge"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <Clapperboard className="h-4 w-4" aria-hidden="true" />
            Open Forge
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search series, @creators, tools…"
              aria-label="Search series, creators, genres, and AI tools"
              className="h-11 min-h-[44px] md:h-12 md:min-h-[48px] w-full rounded-full border border-[#DCD9D0] bg-[#ECE9E1] pl-11 pr-4 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none transition-colors"
            />
          </div>
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E] hover:bg-[#E2DFD7] hover:text-[#191817] transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Filter by category group"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-nowrap -mx-1 px-1 md:flex-wrap md:mx-0 md:px-0 md:gap-2"
        >
          <button
            type="button"
            aria-pressed={selectedGroup === 'all'}
            onClick={() => setSelectedGroup('all')}
            className="group shrink-0 min-h-[44px] inline-flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
          >
            <span
              className={`inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium whitespace-nowrap tabular-nums transition-colors ${
                selectedGroup === 'all'
                  ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'bg-[#ECE9E1] text-[#191817] group-hover:bg-[#E2DFD7]'
              }`}
            >
              All Categories ({SELECTABLE_GENRES.length})
            </span>
          </button>
          {GENRE_GROUPS.map((group) => {
            const active = selectedGroup === group.id;
            return (
              <button
                key={group.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedGroup(active ? 'all' : group.id)}
                className="group shrink-0 min-h-[44px] inline-flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
              >
                <span
                  className={`inline-flex h-8 items-center rounded-full px-3 text-[12.5px] font-medium whitespace-nowrap tabular-nums transition-colors ${
                    active
                      ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                      : 'bg-[#ECE9E1] text-[#191817] group-hover:bg-[#E2DFD7]'
                  }`}
                >
                  {group.label} ({group.genres.length})
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Published Series / Matching Series (Matted Double-Bezel Cards) */}
      <section className="space-y-2 md:space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-serif text-[18px] leading-snug md:text-2xl font-medium tracking-tight text-[#191817] tabular-nums">
            {hasActiveFilters
              ? `Matching Series (${filteredSeries.length})`
              : `Published Series & Channels (${filteredSeries.length})`}
          </h2>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSelectedGroup('all');
              }}
              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              Clear Search
            </button>
          )}
        </div>

        {filteredSeries.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
              <Film className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <p className="font-serif text-lg font-medium text-[#191817]">
                {normalizedQuery
                  ? `No series matched "${query}"`
                  : selectedGroup !== 'all'
                    ? 'No series published in this category group yet'
                    : 'No published series yet'}
              </p>
              <p className="text-xs sm:text-sm text-[#6E6A63]">
                {hasActiveFilters
                  ? 'Try another title, genre tag, creator handle, or reset category filters.'
                  : 'Publish your first synthetic cinema storyboard from Forge.'}
              </p>
            </div>
            {hasActiveFilters ? (
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {normalizedQuery && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                  >
                    Clear Search
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setSelectedGroup('all');
                  }}
                  className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  Browse All Series
                </button>
              </div>
            ) : (
              <Link
                href="/forge"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <Clapperboard className="h-4 w-4" aria-hidden="true" />
                Open Forge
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
                    className="min-w-0 flex flex-col rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 shadow-[0_4px_12px_rgba(25,24,23,0.05)] hover:border-[#191817]/30 transition-colors"
                  >
                    <Link
                      href={watchHref}
                      className="group relative block aspect-[16/10] w-full overflow-hidden rounded-lg bg-[#191817] text-[#FAF9F6]"
                    >
                      <SafeImage
                        src={thumb}
                        alt={series.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                        fallback={
                          <div className="flex h-full w-full items-center justify-center bg-[#191817]">
                            <Film className="h-8 w-8 text-[#FAF9F6]/60" aria-hidden="true" />
                          </div>
                        }
                      />
                      <span className="absolute bottom-2 left-2 rounded bg-[#191817]/90 px-2 py-0.5 text-[11px] font-medium text-[#FAF9F6] tabular-nums">
                        {series.primary_aspect_ratio} · {episodesCount}{' '}
                        {episodesCount === 1 ? 'Ep' : 'Eps'}
                      </span>
                    </Link>

                    <div className="mt-1 flex flex-1 flex-col justify-between gap-3 rounded-lg border border-[#E2DFD7]/80 bg-white p-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <Link
                            href={`/creator/${creator.handle}`}
                            className="inline-flex min-h-[44px] items-center gap-1 font-medium text-[#6E6A63] hover:text-[#191817] truncate transition-colors"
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
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#A63A22] tabular-nums shrink-0">
                              <Star className="h-3.5 w-3.5 fill-[#C84B31] text-[#C84B31]" aria-hidden="true" />
                              {ratingSummary.average.toFixed(1)}
                            </span>
                          )}
                        </div>

                        <Link
                          href={watchHref}
                          className="inline-flex max-w-full min-h-[44px] items-center"
                        >
                          <h3 className="font-serif text-lg font-medium tracking-[-0.01em] text-[#191817] hover:text-[#A63A22] transition-colors line-clamp-1">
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
                            <p className="truncate text-[11px] font-medium text-[#6E6A63]">
                              {toolNames.slice(0, 2).join(' · ')}
                            </p>
                          )}
                        </div>
                        <Link
                          href={watchHref}
                          className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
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
          <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#191817] tabular-nums">
            {hasActiveFilters
              ? `Matching Creators (${filteredCreators.length})`
              : `Featured Channels (${filteredCreators.length})`}
          </h2>
        </div>

        {filteredCreators.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 text-center space-y-3 text-xs sm:text-sm text-[#6E6A63]">
            <p>No creators matched your search.</p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              {normalizedQuery && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                >
                  Clear Search
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSelectedGroup('all');
                }}
                className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                Browse All Series
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredCreators.map(({ creator, seriesCount }) => {
              const initials = creator.display_name.slice(0, 2).toUpperCase();
              return (
                <Link
                  key={creator.id}
                  href={`/creator/${creator.handle}`}
                  className="min-w-0 group flex min-h-[76px] items-center gap-3.5 rounded-2xl border border-[#E2DFD7] bg-white p-4 shadow-[0_4px_12px_rgba(25,24,23,0.04)] hover:border-[#DCD9D0] transition-colors"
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
                      <p className="truncate font-serif text-base font-medium text-[#191817] group-hover:text-[#A63A22] transition-colors">
                        {creator.display_name}
                      </p>
                      {creator.is_claimed && (
                        <BadgeCheck
                          className="h-4 w-4 shrink-0 text-[#3B6E5C]"
                          aria-label="Verified channel"
                        />
                      )}
                    </div>
                    <p className="truncate text-xs text-[#6E6A63]">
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

      {/* Open-Canon Apprentice Bounties Showcase Strip (Hidden during active filtering) */}
      {!hasActiveFilters && activeBounties.length > 0 && (
        <section
          aria-label="Open-Canon Apprentice Bounties"
          className="space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  Apprentice Fast-Track
                </span>
                {(!schema0004Applied ||
                  activeBounties.some((bounty) => bounty.isFallbackShowcase)) && (
                  <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                    Showcase Preview
                  </span>
                )}
              </div>
              <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#191817]">
                Open-Canon Apprentice Bounties
              </h2>
            </div>

            <Link
              href="/bounties"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] hover:bg-[#ECE9E1]/50 transition-colors"
            >
              <span>View All Bounties</span>
              <ArrowRight className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
            </Link>
          </div>

          <div className="-mx-3 px-3 md:mx-0 md:px-0 flex items-stretch gap-4 overflow-x-auto no-scrollbar pb-1 snap-x snap-mandatory">
            {activeBounties.map((bounty) => {
              const seedCount = bounty.locked_character_seeds.length;
              return (
                <Link
                  key={bounty.id}
                  href={`/bounties/${bounty.slug}`}
                  className="group snap-start flex w-[300px] sm:w-[360px] shrink-0 flex-col rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 shadow-[0_4px_12px_rgba(25,24,23,0.05)] hover:border-[#191817]/35 transition-colors"
                >
                  <div className="flex h-full flex-col justify-between gap-3.5 rounded-lg border border-[#E2DFD7]/80 bg-white p-4">
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817] tabular-nums">
                          {bounty.required_aspect_ratio}
                        </span>
                        <span className="rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22] tabular-nums">
                          +{bounty.xp_reward} XP
                        </span>
                        {bounty.grants_artisan_badge && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                            <Award className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>Artisan Badge</span>
                          </span>
                        )}
                      </div>

                      <div className="space-y-1">
                        <h3 className="font-serif text-lg font-medium leading-snug tracking-[-0.01em] text-[#191817] group-hover:text-[#A63A22] transition-colors line-clamp-2">
                          {bounty.title}
                        </h3>
                        <p className="text-xs text-[#6E6A63] line-clamp-2 leading-relaxed">
                          {bounty.prompt_brief}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2.5 border-t border-[#E2DFD7] pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6A63]">
                        <span className="inline-flex items-center gap-1 font-medium text-[#191817] tabular-nums">
                          <Lock className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
                          {seedCount} {seedCount === 1 ? 'locked seed' : 'locked seeds'}
                        </span>
                        <span className="tabular-nums">
                          {bounty.genre_tag} · ~{bounty.target_duration_seconds}s
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex min-w-0 items-center gap-1 text-xs font-medium text-[#6E6A63]">
                          <span className="truncate">@{bounty.hostCreator.handle}</span>
                          {bounty.hostCreator.is_claimed && (
                            <BadgeCheck
                              className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                              aria-label="Verified host"
                            />
                          )}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#191817] group-hover:text-[#A63A22] transition-colors">
                          <span>Enter Brief</span>
                          <ArrowRight
                            className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                            aria-hidden="true"
                          />
                        </span>
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* The Althing — Commission Clearance-Verified AI Directors (Hidden during active filtering) */}
      {!hasActiveFilters && (
        <section aria-label="The Althing Director Roster">
          <div className="rounded-2xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 shadow-[0_4px_16px_rgba(25,24,23,0.05)]">
            <div className="flex flex-col gap-4 rounded-xl border border-[#E2DFD7]/90 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Clearance-Verified</span>
                  </span>
                  <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                    Hiring Roster · Althing
                  </span>
                </div>
                <h2 className="font-serif text-lg sm:text-xl font-medium tracking-tight text-[#191817]">
                  Commission Director · Oathring &amp; The Althing
                </h2>
                <p className="max-w-2xl text-xs leading-relaxed text-[#6E6A63]">
                  Studios, agencies, and private patrons can hire vetted Makers through Oathring commissions — delivering SHA-256 Show Bibles, EU AI Act Art. 50 manifests, and .OTIO edit stems.
                </p>
              </div>

              <Link
                href="/roster"
                className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] shadow-[0_2px_8px_rgba(25,24,23,0.12)] hover:opacity-90 transition-opacity sm:w-auto"
              >
                <Briefcase className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Explore Hiring Roster</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Collector Tastemaker Reels Strip (Hidden during active filtering) */}
      {!hasActiveFilters && tastemakerReels.length > 0 && (
        <section
          aria-label="Collector Tastemaker Reels"
          className="space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  <Bookmark className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  Curated by Collectors
                </span>
                {(!schema0010Applied ||
                  tastemakerReels.some((reel) => reel.source === 'fallback')) && (
                  <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                    Showcase Preview
                  </span>
                )}
              </div>
              <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#191817]">
                Collector Tastemaker Reels
              </h2>
            </div>

            <Link
              href="/reels"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] hover:bg-[#ECE9E1]/50 transition-colors"
            >
              <span>Browse All Reels</span>
              <ArrowRight className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
            </Link>
          </div>

          <div className="-mx-3 px-3 md:mx-0 md:px-0 flex items-stretch gap-4 overflow-x-auto no-scrollbar pb-1 snap-x snap-mandatory">
            {tastemakerReels.map((reel) => (
              <Link
                key={reel.id}
                href={`/reels/${reel.slug}`}
                className="group snap-start flex w-[300px] sm:w-[350px] shrink-0 flex-col rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 shadow-[0_4px_12px_rgba(25,24,23,0.05)] hover:border-[#191817]/35 transition-colors"
              >
                <div className="flex h-full flex-col justify-between gap-3.5 rounded-lg border border-[#E2DFD7]/80 bg-white p-4 min-w-0">
                  <div className="space-y-2.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817] tabular-nums">
                        {reel.itemCount} {reel.itemCount === 1 ? 'title' : 'titles'}
                      </span>
                      <span className="rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
                        {reel.cloneCount} {reel.cloneCount === 1 ? 'clone' : 'clones'}
                      </span>
                      {reel.ownerClass === 'maker' && (
                        <span className="rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#3B6E5C]">
                          Maker Reel
                        </span>
                      )}
                    </div>

                    <div className="space-y-1 min-w-0">
                      <h3 className="font-serif text-lg font-medium leading-snug tracking-[-0.01em] text-[#191817] group-hover:text-[#A63A22] transition-colors line-clamp-2">
                        {reel.name}
                      </h3>
                      <p className="text-xs text-[#6E6A63] line-clamp-2 leading-relaxed">
                        {reel.tagline}
                      </p>
                    </div>

                    {reel.genreTags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {reel.genreTags.slice(0, 3).map((tag) => (
                          <span
                            key={tag}
                            className="rounded-full bg-[#F1EFEA] px-2 py-0.5 text-[11px] font-medium text-[#57534E]"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[#E2DFD7] pt-3 min-w-0">
                    <span className="min-w-0 truncate text-xs font-medium text-[#6E6A63]">
                      {reel.ownerHandle ? `@${reel.ownerHandle}` : reel.ownerDisplayName}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#191817] group-hover:text-[#A63A22] transition-colors">
                      <span>Open Reel</span>
                      <ArrowRight
                        className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5"
                        aria-hidden="true"
                      />
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Genre Worlds & Anthologies (Hidden during active filtering; placed below real films on default view) */}
      {!hasActiveFilters && visibleGenreGroups.length > 0 && (
        <section className="space-y-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#191817]">
              Browse Genre Worlds
            </h2>
            <span className="text-xs text-[#6E6A63] tabular-nums">
              {visibleGenreGroups.reduce((sum, g) => sum + g.genres.length, 0)} curated worlds
            </span>
          </div>

          <div className="space-y-7">
            {visibleGenreGroups.map((group) => (
              <div key={group.id} className="space-y-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E2DFD7] pb-2">
                  <div className="space-y-0.5">
                    <h3 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
                      {group.label}
                    </h3>
                    <p className="text-xs text-[#6E6A63]">{group.description}</p>
                  </div>
                  <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817] tabular-nums">
                    {group.genres.length}{' '}
                    {group.genres.length === 1 ? 'category' : 'categories'}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {group.genres.map((genre) => {
                    const meta = GENRE_METADATA[genre];
                    const count = seriesItems.filter((item) =>
                      matchesGenreFilter(item.series.genre_tags ?? [], genre)
                    ).length;

                    return (
                      <Link
                        key={genre}
                        href={`/anthology/${meta.slug}`}
                        className="min-w-0 group rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 shadow-[0_4px_12px_rgba(25,24,23,0.05)] hover:border-[#191817]/30 transition-colors"
                      >
                        <div
                          className={`flex h-full flex-col justify-between gap-4 rounded-lg border border-[#E2DFD7]/80 bg-gradient-to-br ${meta.accentGradient} p-4`}
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-2">
                              <h4 className="font-serif text-xl font-medium tracking-tight text-[#191817] group-hover:text-[#A63A22] transition-colors">
                                {meta.name}
                              </h4>
                              <span className="shrink-0 rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817] tabular-nums">
                                {count} {count === 1 ? 'title' : 'titles'}
                              </span>
                            </div>
                            <p className="text-xs text-[#57534E] leading-relaxed">{meta.tagline}</p>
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
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
