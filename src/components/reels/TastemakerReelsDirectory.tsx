'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Copy,
  Film,
  Info,
  Layers,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { ProfileClass } from '@/lib/constants/classes';
import { matchesGenreFilter } from '@/lib/constants/genres';
import type { TastemakerReelsDirectoryProps } from '@/lib/types/phase10-community-pilots-hooks.types';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';

type ClassFilter = 'all' | ProfileClass;

const CLASS_FILTER_OPTIONS: Array<{ value: ClassFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'collector', label: 'Collector' },
  { value: 'patron', label: 'Patron' },
  { value: 'maker', label: 'Maker' },
];

export function TastemakerReelsDirectory({
  initialReels,
  schema0010Applied,
  isCurator = false,
}: TastemakerReelsDirectoryProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [classFilter, setClassFilter] = useState<ClassFilter>('all');
  const [genreFilter, setGenreFilter] = useState<string>('All');

  const availableGenres = useMemo(() => {
    const genreSet = new Set<string>();
    for (const reel of initialReels) {
      for (const tag of reel.genreTags) {
        const clean = tag.trim();
        if (clean) genreSet.add(clean);
      }
    }
    return ['All', ...Array.from(genreSet).sort((a, b) => a.localeCompare(b))];
  }, [initialReels]);

  const filteredReels = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();

    return initialReels.filter((reel) => {
      if (classFilter !== 'all' && reel.ownerClass !== classFilter) {
        return false;
      }
      if (genreFilter !== 'All' && !matchesGenreFilter(reel.genreTags, genreFilter)) {
        return false;
      }
      if (normalized) {
        const haystack = [
          reel.name,
          reel.tagline,
          reel.ownerDisplayName,
          reel.ownerHandle ?? '',
          ...reel.genreTags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(normalized)) {
          return false;
        }
      }
      return true;
    });
  }, [initialReels, searchQuery, classFilter, genreFilter]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 || classFilter !== 'all' || genreFilter !== 'All';

  const resetFilters = () => {
    setSearchQuery('');
    setClassFilter('all');
    setGenreFilter('All');
  };

  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-4 md:px-0 md:pt-0 pb-8 space-y-6">
      {/* Editorial Hero Header */}
      <section className="rounded-3xl border border-[#DCD9D0] bg-white p-5 sm:p-8 shadow-[0_6px_28px_rgba(25,24,23,0.05)]">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl space-y-3 min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#A63A22]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Tastemaker Reels</span>
            </span>
            <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-medium tracking-[-0.02em] text-[#191817]">
              Curated Synthetic Cinema Collections
            </h1>
            <p className="text-sm sm:text-base leading-relaxed text-[#6E6A63]">
              Explore public screening reels assembled by Collectors, Patrons, and Makers. Clone
              any collection straight into your Personal Vault or publish your own shelf with
              tastemaker notes.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <Link
              href="/library"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <span>Curate Your Own Reel</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Migration 0010 Graceful Showcase Banner (Curators only) */}
      {isCurator && !schema0010Applied && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-[#DCD9D0] bg-[#ECE9E1] p-4 text-xs sm:text-sm text-[#191817]"
        >
          <Info className="h-5 w-5 shrink-0 text-[#C84B31] mt-0.5" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold text-[#191817]">
              Editorial Showcase Reels Active
            </p>
            <p className="text-[#57534E]">
              Showcase reels are displayed until Migration 0010 is applied to enable live
              community publishing and cross-device Vault cloning.
            </p>
          </div>
        </div>
      )}

      {/* Search & Filter Controls */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 space-y-4 shadow-[0_2px_12px_rgba(25,24,23,0.03)] min-w-0 overflow-hidden">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-center min-w-0">
          <label className="md:col-span-6 flex min-h-[44px] min-w-0 items-center gap-2.5 rounded-full bg-[#ECE9E1] px-4 text-[#191817] focus-within:ring-1 focus-within:ring-[#191817]">
            <Search className="h-4 w-4 shrink-0 text-[#57534E]" aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search reels, tastemakers, or genres..."
              aria-label="Search Tastemaker Reels"
              className="h-11 min-h-[44px] w-full min-w-0 bg-transparent text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[#57534E] hover:text-[#191817]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </label>

          <div
            role="group"
            aria-label="Filter by tastemaker class"
            className="md:col-span-6 flex flex-wrap items-center gap-2 md:justify-end"
          >
            {CLASS_FILTER_OPTIONS.map((option) => {
              const selected = classFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setClassFilter(option.value)}
                  className={`inline-flex min-h-[44px] min-w-[44px] justify-center items-center rounded-full px-4 text-xs font-medium transition-colors ${
                    selected
                      ? 'bg-[#191817] text-[#FAF9F6]'
                      : 'bg-[#F1EFEA] text-[#191817] hover:bg-[#ECE9E1]'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {availableGenres.length > 1 && (
          <div className="-mx-4 px-4 sm:mx-0 sm:px-0 flex flex-nowrap sm:flex-wrap items-center gap-2 overflow-x-auto no-scrollbar sm:overflow-visible border-t border-[#E2DFD7] pt-3.5">
            {availableGenres.map((genre) => {
              const active = genreFilter === genre;
              return (
                <button
                  key={genre}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setGenreFilter(genre)}
                  className={`inline-flex min-h-[44px] min-w-[44px] justify-center shrink-0 whitespace-nowrap items-center rounded-full border px-3.5 text-xs font-medium transition-colors ${
                    active
                      ? 'border-[#C84B31] bg-[#F9ECE8] text-[#A63A22]'
                      : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817]'
                  }`}
                >
                  {genre}
                </button>
              );
            })}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1 rounded-full px-3 text-xs font-medium text-[#A63A22] hover:bg-[#F9ECE8] transition-colors sm:ml-auto"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset filters</span>
              </button>
            )}
          </div>
        )}
      </section>

      {/* Results Count */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <p className="text-xs font-medium text-[#6E6A63] tabular-nums">
          {filteredReels.length}{' '}
          {filteredReels.length === 1 ? 'public reel' : 'public reels'}
        </p>
      </div>

      {/* Directory Grid */}
      {filteredReels.length === 0 ? (
        <div className="rounded-3xl border border-[#E2DFD7] bg-white p-8 sm:p-12 text-center shadow-[0_4px_20px_rgba(25,24,23,0.04)] space-y-4">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
            <Layers className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-1.5">
            <h2 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
              {initialReels.length === 0
                ? 'No public Tastemaker Reels yet'
                : 'No reels match your filters'}
            </h2>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-[#6E6A63]">
              {initialReels.length === 0
                ? 'Open your Personal Vault to publish the first curated screening reel for the community.'
                : 'Try adjusting your search query, tastemaker class, or genre filter.'}
            </p>
          </div>
          {hasActiveFilters ? (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              Reset Filters
            </button>
          ) : (
            <Link
              href="/library"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <span>Curate Your Own Reel</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
        </div>
      ) : (
        <section
          aria-label="Published Tastemaker Reels"
          className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 min-w-0"
        >
          {filteredReels.map((reel) => {
            const collageSlots = [0, 1, 2].map((index) => reel.posterUrls[index] ?? null);

            return (
              <article
                key={reel.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_4px_20px_rgba(25,24,23,0.05)] transition-shadow hover:shadow-[0_10px_30px_rgba(25,24,23,0.09)] min-w-0"
              >
                {/* 3-Poster Collage Strip */}
                <Link href={`/reels/${encodeURIComponent(reel.slug)}`} className="block p-3 pb-0">
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1.5 min-w-0">
                    {collageSlots.map((posterUrl, slotIndex) => (
                      <div
                        key={slotIndex}
                        className="relative aspect-[3/4] overflow-hidden rounded-lg bg-[#ECE9E1] border border-[#DCD9D0]/60"
                      >
                        <SafeImage
                          src={posterUrl}
                          alt={`${reel.name} poster ${slotIndex + 1}`}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          fallback={
                            <div className="flex h-full w-full flex-col items-center justify-center gap-1 bg-[#ECEAE4] text-[#57534E]">
                              <Film className="h-4 w-4 text-[#57534E]" aria-hidden="true" />
                              <span className="text-[10px] font-medium tabular-nums text-[#57534E]">
                                {String(slotIndex + 1).padStart(2, '0')}
                              </span>
                            </div>
                          }
                        />
                      </div>
                    ))}
                  </div>
                </Link>

                {/* Card Body */}
                <div className="flex flex-1 flex-col gap-3.5 p-4 sm:p-5 min-w-0">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex items-start justify-between gap-2 min-w-0">
                      <Link
                        href={`/reels/${encodeURIComponent(reel.slug)}`}
                        className="min-w-0 flex-1"
                      >
                        <h2 className="font-serif text-xl font-medium leading-snug text-[#191817] group-hover:text-[#A63A22] transition-colors line-clamp-2">
                          {reel.name}
                        </h2>
                      </Link>
                      {reel.source === 'fallback' && (
                        <span className="shrink-0 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#57534E]">
                          Showcase
                        </span>
                      )}
                    </div>
                    <p className="text-xs sm:text-sm leading-relaxed text-[#6E6A63] line-clamp-2">
                      {reel.tagline || 'Curated screening selection with Show Bible craft notes.'}
                    </p>
                  </div>

                  {/* Genre Tags */}
                  {reel.genreTags.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {reel.genreTags.slice(0, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-[#F1EFEA] px-2.5 py-1 text-[11px] font-medium text-[#57534E]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Owner Attribution & Metrics */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DFD7] pt-3 min-w-0">
                    <div className="flex items-center gap-2 min-w-0 flex-wrap">
                      <span className="truncate text-xs font-medium text-[#191817]">
                        {reel.ownerDisplayName}
                      </span>
                      <ClassBadgePill
                        profileClass={reel.ownerClass}
                        makerLevel={reel.ownerMakerLevel}
                        size="sm"
                        showLevelNumber={false}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 text-xs font-medium text-[#6E6A63] tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                      {reel.itemCount} {reel.itemCount === 1 ? 'series' : 'series'}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <Copy className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                      {reel.cloneCount} {reel.cloneCount === 1 ? 'clone' : 'clones'}
                    </span>
                  </div>

                  {/* Card CTA */}
                  <Link
                    href={`/reels/${encodeURIComponent(reel.slug)}`}
                    className="mt-auto inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    <span>Open Reel</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
