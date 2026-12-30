'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clapperboard,
  Compass,
  Film,
  Plus,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { Episode, FeedSeriesItem } from '@/lib/types/database.types';
import {
  DISCOVERY_GENRES,
  GENRE_GROUPS,
  GENRE_METADATA,
  matchesGenreFilter,
  normalizeGenreParam,
} from '@/lib/constants/genres';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';
import { BehindTheShotBar, FeedVideoCard } from '@/components/feed/FeedVideoCard';
import { ShowBibleTabs } from '@/components/showbible/ShowBibleTabs';

export type BinderViewTab = 'storyboards' | 'worlds' | 'blueprints';

interface InstaFeedStreamProps {
  items: FeedSeriesItem[];
  initialGenre?: string;
  isAuthenticated: boolean;
}

interface ActiveBoardEntry {
  boardCode: string;
  seriesSlug: string;
  seriesTitle: string;
  seriesPosterUrl: string | null;
  episode: Episode;
}

const VIEW_TABS: Array<{ key: BinderViewTab; label: string }> = [
  { key: 'storyboards', label: 'Storyboards' },
  { key: 'worlds', label: 'Worlds' },
  { key: 'blueprints', label: 'Blueprints' },
];

const WELCOME_STORAGE_KEY = 'fableforge_welcome_dismissed_v1';
const WELCOME_EVENT_NAME = 'ff-welcome-change';

function subscribeWelcomeDismissed(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('storage', callback);
  window.addEventListener(WELCOME_EVENT_NAME, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(WELCOME_EVENT_NAME, callback);
  };
}

function getWelcomeDismissedSnapshot(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(WELCOME_STORAGE_KEY) === '1';
  } catch (err) {
    console.warn('[InstaFeedStream] unable to read welcome dismissal state:', err);
    return false;
  }
}

export function InstaFeedStream({
  items,
  initialGenre,
  isAuthenticated,
}: InstaFeedStreamProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<BinderViewTab>('storyboards');
  const [selectedGenre, setSelectedGenre] = useState<string>(() =>
    normalizeGenreParam(initialGenre)
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [activeSeriesId, setActiveSeriesId] = useState<string | null>(null);
  const [quickPeekItem, setQuickPeekItem] = useState<FeedSeriesItem | null>(null);

  const cardNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const welcomeDismissed = useSyncExternalStore(
    subscribeWelcomeDismissed,
    getWelcomeDismissedSnapshot,
    () => true
  );

  const handleDismissWelcome = () => {
    try {
      window.localStorage.setItem(WELCOME_STORAGE_KEY, '1');
    } catch (err) {
      console.warn('[InstaFeedStream] unable to persist welcome dismissal:', err);
    }
    window.dispatchEvent(new Event(WELCOME_EVENT_NAME));
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const searchFilteredItems = useMemo(() => {
    if (!normalizedQuery) return items;
    return items.filter((entry) => {
      const titleMatch = entry.series.title.toLowerCase().includes(normalizedQuery);
      const loglineMatch = entry.series.logline.toLowerCase().includes(normalizedQuery);
      const creatorMatch =
        entry.creator.display_name.toLowerCase().includes(normalizedQuery) ||
        entry.creator.handle.toLowerCase().includes(normalizedQuery);
      const genreMatch = (entry.series.genre_tags ?? []).some((tag) =>
        tag.toLowerCase().includes(normalizedQuery)
      );
      const episodeMatch = entry.episodes.some((ep) =>
        ep.title.toLowerCase().includes(normalizedQuery)
      );
      const toolMatch = (entry.showBible?.generation_stack ?? []).some((tool) =>
        tool.tool_name.toLowerCase().includes(normalizedQuery)
      );
      return (
        titleMatch ||
        loglineMatch ||
        creatorMatch ||
        genreMatch ||
        episodeMatch ||
        toolMatch
      );
    });
  }, [items, normalizedQuery]);

  const filteredItems = useMemo(
    () =>
      searchFilteredItems.filter((entry) =>
        matchesGenreFilter(entry.series.genre_tags ?? [], selectedGenre)
      ),
    [searchFilteredItems, selectedGenre]
  );

  const blueprintItems = useMemo(
    () => searchFilteredItems.filter((entry) => entry.showBible !== null),
    [searchFilteredItems]
  );

  const visibleGenreGroups = useMemo(() => {
    return GENRE_GROUPS.map((group) => {
      const genres = group.genres.filter((genre) => {
        if (!normalizedQuery) return true;
        const meta = GENRE_METADATA[genre];
        const hasMatchingSeries = searchFilteredItems.some((item) =>
          matchesGenreFilter(item.series.genre_tags ?? [], genre)
        );
        return (
          meta.name.toLowerCase().includes(normalizedQuery) ||
          meta.tagline.toLowerCase().includes(normalizedQuery) ||
          group.label.toLowerCase().includes(normalizedQuery) ||
          hasMatchingSeries
        );
      });
      return {
        ...group,
        genres,
      };
    }).filter((group) => group.genres.length > 0);
  }, [normalizedQuery, searchFilteredItems]);

  const activeBoards = useMemo<ActiveBoardEntry[]>(() => {
    const sourceItems = filteredItems.length > 0 ? filteredItems : items;
    const collected: ActiveBoardEntry[] = [];
    const maxTotal = 10;

    // Interleave rounds across series so multiple boards appear right away (#1.1, #2.1, #3.1...)
    for (let round = 0; round < 3 && collected.length < maxTotal; round += 1) {
      for (let seriesIdx = 0; seriesIdx < sourceItems.length; seriesIdx += 1) {
        if (collected.length >= maxTotal) break;
        const entry = sourceItems[seriesIdx];
        const episode = entry.episodes[round];
        if (!episode) continue;
        collected.push({
          boardCode: `${seriesIdx + 1}.${episode.episode_number}`,
          seriesSlug: entry.series.slug,
          seriesTitle: entry.series.title,
          seriesPosterUrl: entry.series.cover_poster_url,
          episode,
        });
      }
    }

    return collected;
  }, [filteredItems, items]);

  const registerCardRef = useCallback((seriesId: string, node: HTMLElement | null) => {
    if (node) {
      cardNodesRef.current.set(seriesId, node);
    } else {
      cardNodesRef.current.delete(seriesId);
    }
  }, []);

  // Automatically stop an active inline preview if it scrolls completely off-screen
  useEffect(() => {
    if (typeof window === 'undefined' || !activeSeriesId) return;
    const activeNode = cardNodesRef.current.get(activeSeriesId);
    if (!activeNode) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            setActiveSeriesId((prev) => (prev === activeSeriesId ? null : prev));
          }
        }
      },
      { threshold: 0.05 }
    );

    observer.observe(activeNode);
    return () => observer.disconnect();
  }, [activeSeriesId]);

  // Escape key dismissal for Show Bible Quick-Peek Sheet
  useEffect(() => {
    if (!quickPeekItem) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setQuickPeekItem(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [quickPeekItem]);

  // Focus inline search input when opened
  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  const handleSelectTab = (tab: BinderViewTab) => {
    setActiveTab(tab);
    setActiveSeriesId(null);
  };

  const handleSelectGenre = (genre: string) => {
    setSelectedGenre(genre);
    setActiveSeriesId(null);
    const targetUrl =
      genre === 'All' ? '/' : `/?genre=${encodeURIComponent(genre)}`;
    router.replace(targetUrl, { scroll: false });
  };

  const handleTogglePreview = (seriesId: string) => {
    setActiveSeriesId((prev) => (prev === seriesId ? null : seriesId));
  };

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    setActiveSeriesId(null);
  };

  const leadItem = filteredItems[0] ?? null;
  const curatedGridItems = leadItem ? filteredItems.slice(1) : filteredItems;
  const additionalItems = filteredItems.slice(1);

  return (
    <div className="space-y-2.5 md:space-y-6">
      {/* 1. Slim Non-Colliding Sub-Tab Strip */}
      <div className="sticky top-[50px] md:top-[64px] z-30 border-b border-[#E2DFD7] bg-[#F6F4EF]/95 px-4 md:px-0 backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Home discovery sections"
            className="flex min-w-0 items-center gap-4 sm:gap-5 overflow-x-auto no-scrollbar"
          >
            {VIEW_TABS.map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectTab(tab.key)}
                  className={`min-h-[44px] shrink-0 flex flex-col items-center justify-center gap-1 px-0.5 text-[12.5px] sm:text-[13px] md:text-sm whitespace-nowrap transition-colors ${
                    active
                      ? 'font-semibold text-[#191817]'
                      : 'font-medium text-[#6E6A63] hover:text-[#191817]'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    aria-hidden="true"
                    className={`h-1 w-1 rounded-full transition-colors ${
                      active ? 'bg-[#C84B31]' : 'bg-transparent'
                    }`}
                  />
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setSearchOpen((prev) => !prev)}
            aria-label="Toggle feed search"
            aria-expanded={searchOpen}
            className={`inline-flex min-h-[44px] min-w-[44px] -mr-2 md:mr-0 shrink-0 items-center justify-center rounded-full transition-colors ${
              searchOpen || normalizedQuery
                ? 'text-[#C84B31]'
                : 'text-[#6E6A63] hover:text-[#191817]'
            }`}
          >
            <Search className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden="true" />
          </button>
        </div>

        {searchOpen && (
          <div className="pb-2.5 pt-1">
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 h-4 w-4 text-[#6E6A63]"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setSearchOpen(false);
                  }
                }}
                placeholder="Search storyboards, creators, genres, tools..."
                aria-label="Search feed"
                className="min-h-[44px] w-full rounded-full border border-[#E2DFD7] bg-white pl-9 pr-12 text-base sm:text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none transition-colors"
              />
              <button
                type="button"
                onClick={() => {
                  if (searchQuery) {
                    handleSearchChange('');
                    searchInputRef.current?.focus();
                  } else {
                    setSearchOpen(false);
                  }
                }}
                aria-label={searchQuery ? 'Clear feed search' : 'Close feed search'}
                className="absolute right-0 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:text-[#191817] transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Dismissible 1-Line Guest Welcome Strip */}
      {!isAuthenticated && !welcomeDismissed && (
        <div className="px-4 md:px-0">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-white py-0.5 pl-3 pr-0.5 md:py-1 md:pl-3.5 md:pr-1 shadow-[0_2px_10px_rgba(25,24,23,0.04)]">
            <p className="flex min-w-0 items-center gap-2 text-xs text-[#191817] leading-snug">
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                aria-hidden="true"
              />
              <span className="truncate sm:whitespace-normal">
                Watch original AI cinema with behind-the-scenes prompts — or direct your own series in The Forge.
              </span>
            </p>
            <button
              type="button"
              onClick={handleDismissWelcome}
              aria-label="Dismiss welcome notice"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* TAB 1: STORYBOARDS */}
      {activeTab === 'storyboards' && (
        <div className="space-y-3 md:space-y-7 pt-0.5 md:pt-0">
          {/* 2. ACTIVE BOARDS & SEQUENCES Compact Horizontal Row */}
          <section aria-label="Active boards and sequences" className="space-y-1.5 md:space-y-2">
            <div className="px-4 md:px-0 flex items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                ACTIVE BOARDS &amp; SEQUENCES
              </p>
              {normalizedQuery && (
                <button
                  type="button"
                  onClick={() => handleSearchChange('')}
                  className="inline-flex min-h-[44px] items-center px-2 text-xs font-medium text-[#A63A22] hover:underline"
                >
                  Clear &ldquo;{searchQuery.trim()}&rdquo;
                </button>
              )}
            </div>

            <div className="flex items-stretch gap-2 px-4 md:px-0 overflow-x-auto no-scrollbar snap-x pb-1">
              {/* Leading + New Board Dashed Card */}
              <Link
                href="/forge"
                className="snap-start shrink-0 w-[92px] sm:w-[112px] min-h-[96px] md:min-h-[118px] bg-[#F1EFEA] border border-dashed border-[#C9C5BD] rounded-xl p-1.5 md:p-2 flex flex-col items-center justify-center gap-1.5 hover:bg-white hover:border-[#191817]/40 transition-colors"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#ECE9E1] border border-[#DCD9D0] text-[#191817]">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-[11px] leading-tight font-semibold text-[#191817] text-center">
                  + New Board
                </span>
              </Link>

              {/* Dynamic Episode Sequence Mini-Cards */}
              {activeBoards.map((board) => {
                const thumbUrl =
                  getEpisodeThumbnailUrl(board.episode) ?? board.seriesPosterUrl;
                const epLabel = `Ep ${String(board.episode.episode_number).padStart(2, '0')}`;
                return (
                  <Link
                    key={board.episode.id}
                    href={`/series/${board.seriesSlug}?ep=${board.episode.episode_number}`}
                    className="snap-start shrink-0 w-[100px] sm:w-[132px] bg-white border border-[#E2DFD7] rounded-xl p-1.5 shadow-[0_1px_4px_rgba(25,24,23,0.04)] hover:border-[#191817]/35 transition-colors flex flex-col gap-1 group"
                  >
                    <span className="text-[11px] font-medium leading-none text-[#6E6A63] tabular-nums">
                      #{board.boardCode}
                    </span>
                    <div className="w-full aspect-[16/9] rounded-md overflow-hidden bg-[#161514]">
                      <SafeImage
                        src={thumbUrl}
                        alt={board.episode.title}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                        fallback={
                          <div className="flex h-full w-full items-center justify-center bg-[#161514] text-[#FAF9F6]/45">
                            <Film className="h-4 w-4" aria-hidden="true" />
                          </div>
                        }
                      />
                    </div>
                    <div className="flex flex-col gap-0.5 flex-1">
                      <span className="text-[11px] leading-tight font-semibold text-[#191817] line-clamp-1">
                        {board.episode.title}
                      </span>
                      <span className="text-[11px] leading-tight text-[#6E6A63] tabular-nums">
                        {epLabel} · {board.episode.aspect_ratio}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>

          {/* 3. Lead LIVING STORYBOARD · SEQUENCE 01 */}
          {leadItem && (
            <section
              aria-label="Featured Living Storyboard"
              className="px-4 md:px-0 md:max-w-3xl lg:max-w-4xl md:mx-auto"
            >
              <FeedVideoCard
                item={leadItem}
                sequenceNumber={1}
                isLeadHero={true}
                isActivePreview={activeSeriesId === leadItem.series.id}
                isAuthenticated={isAuthenticated}
                registerCardRef={registerCardRef}
                onRequestPlay={handleTogglePreview}
                onOpenShowBible={(target) => setQuickPeekItem(target)}
              />
            </section>
          )}

          {/* 4. CURATED STORYBOARDS (Genre Chips + Matted Double-Bezel Grid) */}
          <section aria-label="Curated Storyboards" className="px-4 md:px-0 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                CURATED STORYBOARDS
              </h2>
              <span className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                {curatedGridItems.length}{' '}
                {curatedGridItems.length === 1 ? 'Storyboard' : 'Storyboards'}
              </span>
            </div>

            {/* Scrollable Soft-Linen Genre Filter Chips */}
            <div
              role="tablist"
              aria-label="Filter curated storyboards by genre"
              className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
            >
              {DISCOVERY_GENRES.map((genre) => {
                const active = selectedGenre === genre;
                const showDividerBefore = genre === 'Documentary';
                return (
                  <span key={genre} className="inline-flex shrink-0 items-center gap-2">
                    {showDividerBefore && (
                      <span
                        className="h-5 w-px shrink-0 bg-[#DCD9D0]"
                        aria-hidden="true"
                      />
                    )}
                    <button
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => handleSelectGenre(genre)}
                      className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full px-4 text-xs font-medium transition-colors ${
                        active
                          ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                          : 'bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                      }`}
                    >
                      {genre}
                    </button>
                  </span>
                );
              })}
            </div>

            {filteredItems.length === 0 ? (
              <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
                  <Film className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h1 className="font-serif text-xl font-medium text-[#191817]">
                    {normalizedQuery
                      ? `No storyboards matching "${searchQuery.trim()}"`
                      : `No storyboards in ${selectedGenre} yet`}
                  </h1>
                  <p className="mx-auto max-w-md text-xs sm:text-sm text-[#6E6A63] leading-relaxed">
                    Be the first auteur to publish a {selectedGenre === 'All' ? 'new' : selectedGenre}{' '}
                    series with a 35mm chapter strip, or reset filters to explore the entire gallery.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                  {normalizedQuery && (
                    <button
                      type="button"
                      onClick={() => handleSearchChange('')}
                      className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                    >
                      Clear Search
                    </button>
                  )}
                  {selectedGenre !== 'All' && (
                    <button
                      type="button"
                      onClick={() => handleSelectGenre('All')}
                      className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                    >
                      Show All Genres
                    </button>
                  )}
                  <Link
                    href="/forge"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    <Clapperboard className="h-4 w-4" aria-hidden="true" />
                    <span>Open Forge</span>
                  </Link>
                </div>
              </div>
            ) : curatedGridItems.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DCD9D0] bg-[#F1EFEA]/70 px-5 py-4 text-center text-xs text-[#57534E]">
                Showing the featured storyboard above. Choose another genre or{' '}
                <Link href="/forge" className="font-semibold text-[#191817] underline underline-offset-2">
                  publish a new series in The Forge
                </Link>
                .
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                {curatedGridItems.map((entry) => {
                  const posterUrl =
                    entry.series.cover_poster_url ??
                    (entry.leadEpisode ? getEpisodeThumbnailUrl(entry.leadEpisode) : null);
                  const primaryTag = entry.series.genre_tags[0] ?? 'Cinema';
                  const watchHref = `/series/${entry.series.slug}?ep=${
                    entry.leadEpisode?.episode_number ?? 1
                  }`;

                  return (
                    <Link
                      key={entry.series.id}
                      href={watchHref}
                      className="min-w-0 bg-[#ECEAE4] border border-[#DCD9D0] rounded-xl p-1 shadow-[0_4px_12px_rgba(25,24,23,0.05)] hover:shadow-[0_8px_20px_rgba(25,24,23,0.09)] hover:border-[#C9C5BD] transition-all group block"
                    >
                      <div className="relative aspect-[16/10] w-full rounded-lg overflow-hidden bg-[#161514]">
                        <SafeImage
                          src={posterUrl}
                          alt={entry.series.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center bg-[#161514] text-[#FAF9F6]/45">
                              <Film className="h-6 w-6" aria-hidden="true" />
                            </div>
                          }
                        />
                        <div
                          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161514]/90 via-[#161514]/20 to-transparent"
                          aria-hidden="true"
                        />

                        {entry.ratingSummary.average !== null && (
                          <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-[#191817]/90 border border-[#FAF9F6]/20 px-2 py-0.5 text-[11px] font-medium text-[#FAF9F6] tabular-nums">
                            <Star
                              className="h-2.5 w-2.5 fill-[#C84B31] text-[#C84B31]"
                              aria-hidden="true"
                            />
                            <span>{entry.ratingSummary.average.toFixed(1)}</span>
                          </span>
                        )}

                        <div className="absolute inset-x-2.5 bottom-2">
                          <h3 className="font-serif text-[15px] sm:text-[18px] font-medium text-[#FAF9F6] leading-tight">
                            {entry.series.title}
                          </h3>
                          <p className="text-[11px] text-[#FAF9F6]/85 mt-0.5 tabular-nums">
                            {primaryTag} · {entry.series.primary_aspect_ratio}
                          </p>
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* 5. Additional Living Storyboards */}
          {additionalItems.length > 0 && (
            <section
              aria-label="Additional Living Storyboards"
              className="px-4 md:px-0 space-y-4 pt-2"
            >
              <div className="flex items-center justify-between gap-2 border-t border-[#E2DFD7] pt-5">
                <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  MORE LIVING STORYBOARDS
                </span>
                <span className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                  {additionalItems.length} More
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
                {additionalItems.map((entry, idx) => (
                  <FeedVideoCard
                    key={entry.series.id}
                    item={entry}
                    sequenceNumber={idx + 2}
                    isActivePreview={activeSeriesId === entry.series.id}
                    isAuthenticated={isAuthenticated}
                    registerCardRef={registerCardRef}
                    onRequestPlay={handleTogglePreview}
                    onOpenShowBible={(target) => setQuickPeekItem(target)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: WORLDS */}
      {activeTab === 'worlds' && (
        <section aria-label="Genre Worlds and Anthologies" className="px-4 md:px-0 space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                GENRE WORLDS &amp; ANTHOLOGY ATLAS
              </p>
              <h1 className="font-serif text-2xl sm:text-[28px] font-medium tracking-tight text-[#191817]">
                Curated Cinema Worlds
              </h1>
            </div>
            <Link
              href="/explore"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              <span>Full Catalog</span>
            </Link>
          </div>

          {visibleGenreGroups.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
                <Compass className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  No genre worlds matching &ldquo;{searchQuery.trim()}&rdquo;
                </h2>
                <p className="mx-auto max-w-md text-xs sm:text-sm text-[#6E6A63] leading-relaxed">
                  Clear your search filter to browse all 21 genre anthologies or jump to the full
                  Explore directory.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => handleSearchChange('')}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                >
                  Clear Search
                </button>
                <Link
                  href="/explore"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  <Compass className="h-4 w-4" aria-hidden="true" />
                  <span>Explore Full Catalog</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-7">
              {visibleGenreGroups.map((group) => (
                <div key={group.id} className="space-y-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#E2DFD7] pb-2">
                    <div className="space-y-0.5">
                      <h2 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
                        {group.label}
                      </h2>
                      <p className="text-xs text-[#6E6A63]">{group.description}</p>
                    </div>
                    <span className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                      {group.genres.length}{' '}
                      {group.genres.length === 1 ? 'World' : 'Worlds'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
                    {group.genres.map((genre) => {
                      const meta = GENRE_METADATA[genre];
                      const matchingSeries = searchFilteredItems.filter((item) =>
                        matchesGenreFilter(item.series.genre_tags ?? [], genre)
                      );
                      const coverItem = matchingSeries[0] ?? null;
                      const coverUrl =
                        coverItem?.series.cover_poster_url ??
                        (coverItem?.leadEpisode
                          ? getEpisodeThumbnailUrl(coverItem.leadEpisode)
                          : null);

                      return (
                        <Link
                          key={meta.slug}
                          href={`/anthology/${meta.slug}`}
                          className="bg-[#ECEAE4] border border-[#DCD9D0] rounded-xl p-1 shadow-[0_4px_12px_rgba(25,24,23,0.05)] hover:shadow-[0_8px_20px_rgba(25,24,23,0.09)] hover:border-[#C9C5BD] transition-all group block"
                        >
                          <div className="relative aspect-[16/10] w-full rounded-lg overflow-hidden bg-[#161514]">
                            <SafeImage
                              src={coverUrl}
                              alt={`${meta.name} genre world`}
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                              fallback={
                                <div className="flex h-full w-full items-center justify-center bg-[#161514] text-[#FAF9F6]/25">
                                  <Compass className="h-7 w-7" aria-hidden="true" />
                                </div>
                              }
                            />
                            <div
                              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161514]/92 via-[#161514]/40 to-transparent"
                              aria-hidden="true"
                            />
                            <span className="absolute top-2 right-2 rounded-full bg-[#191817]/90 border border-[#FAF9F6]/20 px-2 py-0.5 text-[11px] font-medium text-[#FAF9F6] tabular-nums">
                              {matchingSeries.length} Series
                            </span>
                            <div className="absolute inset-x-2.5 bottom-2 space-y-0.5">
                              <h3 className="font-serif text-[16px] sm:text-[19px] font-medium text-[#FAF9F6] leading-tight">
                                {meta.name}
                              </h3>
                              <p className="text-[11px] leading-snug text-[#FAF9F6]/85 line-clamp-2">
                                {meta.tagline}
                              </p>
                            </div>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Anthology Series Showcase */}
          {searchFilteredItems.some((item) => item.series.format_type === 'anthology') && (
            <div className="space-y-3 pt-2">
              <h2 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                ANTHOLOGY COLLECTIONS
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {searchFilteredItems
                  .filter((item) => item.series.format_type === 'anthology')
                  .map((entry) => {
                    const posterUrl =
                      entry.series.cover_poster_url ??
                      (entry.leadEpisode ? getEpisodeThumbnailUrl(entry.leadEpisode) : null);
                    return (
                      <Link
                        key={entry.series.id}
                        href={`/series/${entry.series.slug}?ep=${
                          entry.leadEpisode?.episode_number ?? 1
                        }`}
                        className="rounded-2xl border border-[#E2DFD7] bg-white p-2.5 shadow-[0_4px_14px_rgba(25,24,23,0.05)] hover:border-[#C9C5BD] transition-colors flex flex-col gap-2.5 group"
                      >
                        <div className="relative aspect-[16/10] w-full rounded-xl overflow-hidden bg-[#161514]">
                          <SafeImage
                            src={posterUrl}
                            alt={entry.series.title}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            fallback={
                              <div className="flex h-full w-full items-center justify-center bg-[#161514] text-[#FAF9F6]/45">
                                <Film className="h-6 w-6" aria-hidden="true" />
                              </div>
                            }
                          />
                          <div
                            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161514]/85 via-transparent to-transparent"
                            aria-hidden="true"
                          />
                          <div className="absolute inset-x-3 bottom-2.5">
                            <h3 className="font-serif text-lg font-medium text-[#FAF9F6] leading-tight">
                              {entry.series.title}
                            </h3>
                          </div>
                        </div>
                        <div className="px-1 space-y-1">
                          <p className="text-xs text-[#6E6A63] line-clamp-2 leading-relaxed">
                            {entry.series.logline}
                          </p>
                          <p className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                            Directed by {entry.creator.display_name} · {entry.episodes.length}{' '}
                            {entry.episodes.length === 1 ? 'Short' : 'Shorts'}
                          </p>
                        </div>
                      </Link>
                    );
                  })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* TAB 3: BLUEPRINTS */}
      {activeTab === 'blueprints' && (
        <section aria-label="Show Bible Blueprints" className="px-4 md:px-0 space-y-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                SHOW BIBLE BLUEPRINTS &amp; PROVENANCE
              </p>
              <h1 className="font-serif text-2xl sm:text-[28px] font-medium tracking-tight text-[#191817]">
                Behind the Shot Archive
              </h1>
            </div>
            <span className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
              {blueprintItems.length}{' '}
              {blueprintItems.length === 1 ? 'Blueprint' : 'Blueprints'}
            </span>
          </div>

          {blueprintItems.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
                <BookOpen className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1.5">
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  {normalizedQuery
                    ? `No blueprints matching "${searchQuery.trim()}"`
                    : 'No Show Bible blueprints published yet'}
                </h2>
                <p className="mx-auto max-w-md text-xs sm:text-sm text-[#6E6A63] leading-relaxed">
                  Creators can attach generation stacks, character turnarounds, prompt ledgers,
                  and USCO authorship logs in Forge.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                {normalizedQuery && (
                  <button
                    type="button"
                    onClick={() => handleSearchChange('')}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                  >
                    Clear Search
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSelectTab('storyboards')}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                >
                  Browse Storyboards
                </button>
                <Link
                  href="/forge"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  <Clapperboard className="h-4 w-4" aria-hidden="true" />
                  <span>Open Forge</span>
                </Link>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 items-start">
              {blueprintItems.map((entry) => {
                const posterUrl =
                  entry.series.cover_poster_url ??
                  (entry.leadEpisode ? getEpisodeThumbnailUrl(entry.leadEpisode) : null);
                const stackCount = entry.showBible?.generation_stack.length ?? 0;
                const promptCount = entry.showBible?.prompt_ledger.length ?? 0;
                const sheetCount = entry.showBible?.character_sheets.length ?? 0;

                return (
                  <div key={entry.series.id} className="space-y-2.5">
                    <div className="bg-white rounded-2xl border border-[#E2DFD7] p-2.5 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-2.5">
                      <Link
                        href={`/series/${entry.series.slug}?tab=prompts`}
                        className="relative block aspect-[16/10] w-full rounded-xl overflow-hidden bg-[#161514] group"
                      >
                        <SafeImage
                          src={posterUrl}
                          alt={entry.series.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center bg-[#161514] text-[#FAF9F6]/45">
                              <BookOpen className="h-8 w-8" aria-hidden="true" />
                            </div>
                          }
                        />
                        <div
                          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161514]/90 via-[#161514]/25 to-transparent"
                          aria-hidden="true"
                        />
                        <div className="absolute inset-x-3 bottom-2.5 space-y-1">
                          <h2 className="font-serif text-xl sm:text-[23px] font-medium text-[#FAF9F6] leading-tight">
                            {entry.series.title}
                          </h2>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#FAF9F6]/90">
                            <span>
                              Directed by {entry.creator.display_name} ·{' '}
                              {entry.episodes.length}{' '}
                              {entry.episodes.length === 1 ? 'Chapter' : 'Chapters'}
                            </span>
                            {entry.series.usco_human_authorship_verified && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                <span>USCO Verified</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </Link>

                      <div className="flex flex-wrap items-center gap-1.5 px-0.5">
                        <span className="rounded-full bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-medium text-[#191817] tabular-nums">
                          {stackCount} {stackCount === 1 ? 'Tool' : 'Tools'}
                        </span>
                        <span className="rounded-full bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-medium text-[#191817] tabular-nums">
                          {promptCount} {promptCount === 1 ? 'Prompt' : 'Prompts'}
                        </span>
                        <span className="rounded-full bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-medium text-[#191817] tabular-nums">
                          {sheetCount} {sheetCount === 1 ? 'Turnaround' : 'Turnarounds'}
                        </span>
                      </div>
                    </div>

                    <BehindTheShotBar
                      item={entry}
                      onOpenShowBible={(target) => setQuickPeekItem(target)}
                    />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Warm Gallery Blueprint Quick-Peek Sheet */}
      {quickPeekItem && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Behind the Shot Blueprint for ${quickPeekItem.series.title}`}
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setQuickPeekItem(null);
            }
          }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#191817]/50 p-0 sm:p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_16px_48px_rgba(25,24,23,0.18)] space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-[#E2DFD7] pb-3">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#A63A22]">
                  Behind the Shot Blueprint
                </p>
                <h3 className="font-serif text-xl sm:text-2xl font-medium tracking-tight text-[#191817]">
                  {quickPeekItem.series.title}
                </h3>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6A63]">
                  <span>Directed by {quickPeekItem.creator.display_name}</span>
                  {quickPeekItem.series.usco_human_authorship_verified && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>USCO Provenance</span>
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setQuickPeekItem(null)}
                aria-label="Close Blueprint Quick-Peek sheet"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <X className="h-5 w-5" aria-hidden="true" />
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

            <div className="flex items-center justify-end gap-3 pt-1">
              <Link
                href={`/series/${quickPeekItem.series.slug}?tab=prompts`}
                onClick={() => setQuickPeekItem(null)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <span>Open Full Theater &amp; Prompts</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
