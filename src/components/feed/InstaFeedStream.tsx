'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Clapperboard, Film, Sparkles, X, ArrowRight } from 'lucide-react';
import type { FeedSeriesItem } from '@/lib/types/database.types';
import {
  DISCOVERY_GENRES,
  matchesGenreFilter,
  normalizeGenreParam,
} from '@/lib/constants/genres';
import { FeedVideoCard } from '@/components/feed/FeedVideoCard';
import { ShowBibleTabs } from '@/components/showbible/ShowBibleTabs';

interface InstaFeedStreamProps {
  items: FeedSeriesItem[];
  initialGenre?: string;
  isAuthenticated: boolean;
}

export function InstaFeedStream({
  items,
  initialGenre,
  isAuthenticated,
}: InstaFeedStreamProps) {
  const router = useRouter();
  const [selectedGenre, setSelectedGenre] = useState<string>(() =>
    normalizeGenreParam(initialGenre)
  );
  const [activeSeriesId, setActiveSeriesId] = useState<string | null>(null);
  const [quickPeekItem, setQuickPeekItem] = useState<FeedSeriesItem | null>(null);

  const cardNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const visibilityRatiosRef = useRef<Map<string, number>>(new Map());
  const debounceTimerRef = useRef<number | null>(null);

  const filteredItems = useMemo(
    () =>
      items.filter((entry) =>
        matchesGenreFilter(entry.series.genre_tags ?? [], selectedGenre)
      ),
    [items, selectedGenre]
  );

  const registerCardRef = useCallback((seriesId: string, node: HTMLElement | null) => {
    if (node) {
      cardNodesRef.current.set(seriesId, node);
    } else {
      cardNodesRef.current.delete(seriesId);
      visibilityRatiosRef.current.delete(seriesId);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || filteredItems.length === 0) {
      setActiveSeriesId(null);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const target = entry.target as HTMLElement;
          const id = target.dataset.seriesId;
          if (!id) continue;
          if (entry.isIntersecting) {
            visibilityRatiosRef.current.set(id, entry.intersectionRatio);
          } else {
            visibilityRatiosRef.current.delete(id);
          }
        }

        if (debounceTimerRef.current !== null) {
          window.clearTimeout(debounceTimerRef.current);
        }

        debounceTimerRef.current = window.setTimeout(() => {
          let bestId: string | null = null;
          let bestRatio = 0;

          for (const [id, ratio] of visibilityRatiosRef.current.entries()) {
            if (ratio >= 0.55 && ratio > bestRatio) {
              bestRatio = ratio;
              bestId = id;
            }
          }

          if (bestId) {
            setActiveSeriesId(bestId);
          }
        }, 250);
      },
      {
        rootMargin: '-12% 0px -12% 0px',
        threshold: [0.35, 0.55, 0.75, 0.9],
      }
    );

    for (const item of filteredItems) {
      const node = cardNodesRef.current.get(item.series.id);
      if (node) {
        observer.observe(node);
      }
    }

    return () => {
      observer.disconnect();
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, [filteredItems]);

  const handleSelectGenre = (genre: string) => {
    setSelectedGenre(genre);
    setActiveSeriesId(null);
    visibilityRatiosRef.current.clear();
    const targetUrl =
      genre === 'All' ? '/' : `/?genre=${encodeURIComponent(genre)}`;
    router.replace(targetUrl, { scroll: false });
  };

  return (
    <div className="space-y-5">
      {/* Sticky Horizontal Genre Rail */}
      <div className="sticky top-14 md:top-16 z-30 -mx-3 sm:-mx-6 border-b border-[#1E2433] bg-[#090A0F]/92 px-3 sm:px-6 py-2.5 backdrop-blur-md">
        <div
          role="tablist"
          aria-label="Filter cinema discovery stream by genre"
          className="no-scrollbar flex items-center gap-2 overflow-x-auto"
        >
          {DISCOVERY_GENRES.map((genre) => {
            const active = selectedGenre === genre;
            return (
              <button
                key={genre}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleSelectGenre(genre)}
                className={`min-h-11 shrink-0 rounded-full px-4 text-xs font-semibold transition ${
                  active
                    ? 'bg-[#F59E0B] text-[#090A0F] shadow-md'
                    : 'border border-[#1E2433] bg-[#12151E] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#F59E0B]/40'
                }`}
              >
                {genre}
              </button>
            );
          })}
        </div>
      </div>

      {/* Discovery Stream */}
      <div className="mx-auto max-w-xl space-y-6">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#F59E0B]" />
            <h1 className="text-sm font-bold uppercase tracking-wider text-[#F8FAFC]">
              {selectedGenre === 'All' ? 'Synthetic Cinema Stream' : `${selectedGenre} Stream`}
            </h1>
          </div>
          <span className="text-xs text-[#94A3B8]">
            {filteredItems.length} {filteredItems.length === 1 ? 'series' : 'series'}
          </span>
        </div>

        {filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-8 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F59E0B]/15 text-[#F59E0B]">
              <Film className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-bold text-[#F8FAFC]">
                No titles in {selectedGenre} yet
              </h2>
              <p className="text-xs sm:text-sm text-[#94A3B8]">
                Be the first auteur to publish a {selectedGenre} series or anthology playlist, or
                reset filters to explore the entire catalog.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {selectedGenre !== 'All' && (
                <button
                  type="button"
                  onClick={() => handleSelectGenre('All')}
                  className="inline-flex min-h-11 items-center rounded-xl border border-[#1E2433] bg-[#161B26] px-4 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]/50"
                >
                  Show All Genres
                </button>
              )}
              <Link
                href="/studio"
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F]"
              >
                <Clapperboard className="h-4 w-4" />
                Open Creator Studio
              </Link>
            </div>
          </div>
        ) : (
          filteredItems.map((entry) => (
            <FeedVideoCard
              key={entry.series.id}
              item={entry}
              isActivePreview={activeSeriesId === entry.series.id}
              isAuthenticated={isAuthenticated}
              registerCardRef={registerCardRef}
              onRequestPlay={(id) => setActiveSeriesId(id)}
              onOpenShowBible={(target) => setQuickPeekItem(target)}
            />
          ))
        )}
      </div>

      {/* Show Bible Quick-Peek Sheet */}
      {quickPeekItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Show Bible for ${quickPeekItem.series.title}`}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#090A0F]/80 p-0 sm:p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-[#1E2433] bg-[#12151E] p-4 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#F59E0B]">
                  Show Bible Quick-Peek
                </p>
                <h3 className="text-lg font-bold text-[#F8FAFC]">
                  {quickPeekItem.series.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setQuickPeekItem(null)}
                aria-label="Close Show Bible sheet"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[#1E2433] bg-[#161B26] text-[#94A3B8] hover:text-[#F8FAFC]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <ShowBibleTabs
              showBible={quickPeekItem.showBible}
              seriesSlug={quickPeekItem.series.slug}
              creatorHandle={quickPeekItem.creator.handle}
              uscoVerified={quickPeekItem.series.usco_human_authorship_verified}
              onSeekToTimestamp={() => {
                const slug = quickPeekItem.series.slug;
                const epNum = quickPeekItem.leadEpisode?.episode_number ?? 1;
                setQuickPeekItem(null);
                router.push(`/series/${slug}?ep=${epNum}`);
              }}
            />

            <div className="flex justify-end">
              <Link
                href={`/series/${quickPeekItem.series.slug}?ep=${quickPeekItem.leadEpisode?.episode_number ?? 1}`}
                onClick={() => setQuickPeekItem(null)}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-5 text-xs font-bold text-[#090A0F]"
              >
                Open Full Theater
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
