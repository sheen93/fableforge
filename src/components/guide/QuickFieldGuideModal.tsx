'use client';

import {
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Search, X } from 'lucide-react';
import {
  FIELD_GUIDE_BIFROST_RAILS,
  FIELD_GUIDE_CARDS,
  FIELD_GUIDE_COST_TIERS,
  FIELD_GUIDE_DESTINATIONS,
  FIELD_GUIDE_FIVE_ROOMS,
  FIELD_GUIDE_GUARDRAILS,
  FIELD_GUIDE_LOOKUP_ITEMS,
  GUIDE_OPEN_EVENT,
  GUIDE_ORIGIN_HISTORY_KEY,
  GUIDE_RESTORE_EVENT,
  consumeGuideReturnSnapshot,
  peekGuideReturnSnapshot,
  saveGuideReturnSnapshot,
  type GuideBifrostRail,
  type GuideCardNumber,
  type GuideCueId,
  type GuideDestination,
  type GuideReturnSnapshot,
  type GuideTabId,
} from '@/lib/guide/field-guide-schema';

interface NordicTileEntry {
  readonly id: Extract<
    GuideCueId,
    'odin' | 'armory' | 'bifrost' | 'bounties' | 'althing' | 'vault'
  >;
  readonly pin: string;
  readonly isPrimaryAccent?: boolean;
}

const NORDIC_TILE_ENTRIES: readonly NordicTileEntry[] = [
  { id: 'odin', pin: '①', isPrimaryAccent: true },
  { id: 'armory', pin: '②' },
  { id: 'bifrost', pin: '③' },
  { id: 'bounties', pin: '④' },
  { id: 'althing', pin: '⑤' },
  { id: 'vault', pin: '⑥' },
] as const;

const RAIL_ACCENT_STYLES: Readonly<
  Record<
    GuideBifrostRail['accent'],
    { border: string; badge: string; dot: string }
  >
> = {
  terracotta: {
    border: 'border-l-[3px] border-l-[#C84B31]',
    badge: 'bg-[#F9ECE8] text-[#191817] border border-[#C84B31]/30',
    dot: 'bg-[#C84B31]',
  },
  sage: {
    border: 'border-l-[3px] border-l-[#3B6E5C]',
    badge: 'bg-[#E6EFEA] text-[#3B6E5C] border border-[#3B6E5C]/25',
    dot: 'bg-[#3B6E5C]',
  },
  ink: {
    border: 'border-l-[3px] border-l-[#191817]',
    badge: 'bg-[#ECE9E1] text-[#191817] border border-[#E2DFD7]',
    dot: 'bg-[#191817]',
  },
};

interface LauncherButtonProps {
  readonly dest: GuideDestination;
  readonly onLaunch: (dest: GuideDestination) => void;
  readonly variant?: 'light' | 'dark';
}

function LauncherButton({
  dest,
  onLaunch,
  variant = 'light',
}: LauncherButtonProps) {
  const innerClass =
    variant === 'dark'
      ? 'inline-flex h-8 items-center justify-center rounded-full border border-[#FAF9F6]/35 bg-[#FFFFFF]/10 px-3 text-[12px] font-medium whitespace-nowrap text-[#FAF9F6] transition-colors group-hover:bg-[#FAF9F6] group-hover:text-[#191817]'
      : 'inline-flex h-8 items-center justify-center rounded-full bg-[#191817] px-3 text-[12px] font-medium whitespace-nowrap text-[#FAF9F6] transition-colors group-hover:bg-[#C84B31]';

  return (
    <button
      type="button"
      data-guide-launcher={dest.id}
      onClick={() => onLaunch(dest)}
      className="group inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31]"
    >
      <span className={innerClass}>{dest.buttonLabel}</span>
    </button>
  );
}

function QuickFieldGuideModalInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [isOpen, setIsOpen] = useState(false);
  const [tab, setTab] = useState<GuideTabId>('cards');
  const [activeCard, setActiveCard] = useState<GuideCardNumber>(1);
  const [query, setQuery] = useState('');
  const [restoredCardNum, setRestoredCardNum] =
    useState<GuideCardNumber | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Partial<Record<GuideCardNumber, HTMLElement | null>>>(
    {}
  );
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const pendingRestoreRef = useRef<GuideReturnSnapshot | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const rafIdsRef = useRef<number[]>([]);

  const clearToastTimer = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
  }, []);

  const cancelPendingRafs = useCallback(() => {
    if (rafIdsRef.current.length === 0) {
      return;
    }
    for (const id of rafIdsRef.current) {
      window.cancelAnimationFrame(id);
    }
    rafIdsRef.current = [];
  }, []);

  const showRestoredToast = useCallback(
    (cardNum: GuideCardNumber) => {
      clearToastTimer();
      setRestoredCardNum(cardNum);
      toastTimerRef.current = window.setTimeout(() => {
        setRestoredCardNum(null);
        toastTimerRef.current = null;
      }, 2600);
    },
    [clearToastTimer]
  );

  const openModal = useCallback(() => {
    clearToastTimer();
    setRestoredCardNum(null);
    pendingRestoreRef.current = null;
    cancelPendingRafs();
    setIsOpen(true);
  }, [cancelPendingRafs, clearToastTimer]);

  const closeModal = useCallback(() => {
    clearToastTimer();
    setRestoredCardNum(null);
    pendingRestoreRef.current = null;
    cancelPendingRafs();
    setIsOpen(false);
  }, [cancelPendingRafs, clearToastTimer]);

  const attemptRestoreFromSnapshot = useCallback(
    (force: boolean) => {
      if (typeof window === 'undefined') {
        return;
      }
      const snap = peekGuideReturnSnapshot();
      if (!snap) {
        return;
      }
      const currentParams = new URLSearchParams(window.location.search);
      if (currentParams.has('cue')) {
        return;
      }
      const historyState = window.history.state;
      const hasOriginFlag =
        historyState !== null &&
        typeof historyState === 'object' &&
        (historyState as Record<string, unknown>)[GUIDE_ORIGIN_HISTORY_KEY] ===
          true;

      if (!force && !hasOriginFlag && !snap.restoreRequested) {
        return;
      }

      const consumed = consumeGuideReturnSnapshot();
      if (!consumed) {
        return;
      }

      pendingRestoreRef.current = consumed;
      setTab(consumed.tab);
      setActiveCard(consumed.cardNum);
      setQuery(consumed.query);
      setIsOpen(true);
      showRestoredToast(consumed.cardNum);
    },
    [showRestoredToast]
  );

  useEffect(() => {
    return () => {
      clearToastTimer();
      cancelPendingRafs();
    };
  }, [cancelPendingRafs, clearToastTimer]);

  useEffect(() => {
    const handleOpenEvent = () => {
      openModal();
    };
    const handlePopState = () => {
      attemptRestoreFromSnapshot(false);
    };
    const handleRestoreEvent = () => {
      attemptRestoreFromSnapshot(true);
    };

    window.addEventListener(GUIDE_OPEN_EVENT, handleOpenEvent);
    window.addEventListener('popstate', handlePopState);
    window.addEventListener(GUIDE_RESTORE_EVENT, handleRestoreEvent);

    return () => {
      window.removeEventListener(GUIDE_OPEN_EVENT, handleOpenEvent);
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener(GUIDE_RESTORE_EVENT, handleRestoreEvent);
    };
  }, [attemptRestoreFromSnapshot, openModal]);

  useEffect(() => {
    attemptRestoreFromSnapshot(false);
  }, [attemptRestoreFromSnapshot, pathname, searchParams]);

  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeModal();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [closeModal, isOpen]);

  useLayoutEffect(() => {
    if (!isOpen || !pendingRestoreRef.current) {
      return;
    }
    const target = pendingRestoreRef.current;
    if (tab !== target.tab) {
      return;
    }
    const el = scrollContainerRef.current;
    if (!el) {
      return;
    }

    cancelPendingRafs();
    const applyScroll = () => {
      const container = scrollContainerRef.current;
      if (!container) {
        return;
      }
      container.style.scrollBehavior = 'auto';
      container.scrollTop = target.scrollTop;
    };

    applyScroll();
    const raf1 = window.requestAnimationFrame(() => {
      applyScroll();
      const raf2 = window.requestAnimationFrame(() => {
        applyScroll();
        pendingRestoreRef.current = null;
        rafIdsRef.current = [];
      });
      rafIdsRef.current = [raf2];
    });
    rafIdsRef.current = [raf1];

    return () => {
      cancelPendingRafs();
    };
  }, [cancelPendingRafs, isOpen, tab]);

  const handleLaunchDestination = useCallback(
    (dest: GuideDestination) => {
      const scrollTop = Math.round(scrollContainerRef.current?.scrollTop ?? 0);
      saveGuideReturnSnapshot({
        open: true,
        tab,
        cardNum: dest.cardNum,
        scrollTop,
        query,
        sourceRoute: `${window.location.pathname}${window.location.search}`,
        ts: Date.now(),
      });

      const currentState =
        window.history.state !== null &&
        typeof window.history.state === 'object'
          ? (window.history.state as Record<string, unknown>)
          : {};
      window.history.replaceState(
        { ...currentState, [GUIDE_ORIGIN_HISTORY_KEY]: true },
        '',
        window.location.href
      );

      clearToastTimer();
      setRestoredCardNum(null);
      pendingRestoreRef.current = null;
      cancelPendingRafs();
      setIsOpen(false);
      router.push(dest.href);
    },
    [cancelPendingRafs, clearToastTimer, query, router, tab]
  );

  const handleTabChange = useCallback((nextTab: GuideTabId) => {
    setTab(nextTab);
    if (!pendingRestoreRef.current && scrollContainerRef.current) {
      scrollContainerRef.current.style.scrollBehavior = 'auto';
      scrollContainerRef.current.scrollTop = 0;
    }
    if (nextTab === 'lookup') {
      const focusRaf = window.requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
      rafIdsRef.current.push(focusRaf);
    }
  }, []);

  const handleJumpToCard = useCallback((cardNum: GuideCardNumber) => {
    setActiveCard(cardNum);
    const container = scrollContainerRef.current;
    const cardEl = cardRefs.current[cardNum];
    if (!container || !cardEl) {
      return;
    }
    const containerRect = container.getBoundingClientRect();
    const cardRect = cardEl.getBoundingClientRect();
    const targetTop = Math.max(
      0,
      container.scrollTop + (cardRect.top - containerRect.top) - 12
    );
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, []);

  const handleScroll = useCallback(() => {
    if (pendingRestoreRef.current || tab !== 'cards') {
      return;
    }
    const container = scrollContainerRef.current;
    if (!container) {
      return;
    }
    const markerTop = container.getBoundingClientRect().top + 96;
    let closestCard: GuideCardNumber = 1;
    let closestDistance = Number.POSITIVE_INFINITY;

    for (const meta of FIELD_GUIDE_CARDS) {
      const el = cardRefs.current[meta.cardNum];
      if (!el) {
        continue;
      }
      const distance = Math.abs(el.getBoundingClientRect().top - markerTop);
      if (distance < closestDistance) {
        closestDistance = distance;
        closestCard = meta.cardNum;
      }
    }

    setActiveCard((prev) => (prev === closestCard ? prev : closestCard));
  }, [tab]);

  const filteredLookupItems = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      return FIELD_GUIDE_LOOKUP_ITEMS;
    }
    return FIELD_GUIDE_LOOKUP_ITEMS.filter((item) => {
      const cardTag = `card 0${item.cardNum}`;
      const haystack = [
        item.id,
        item.title,
        item.badge,
        item.summary,
        item.buttonLabel,
        cardTag,
        ...item.keywords,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalized);
    });
  }, [query]);

  if (!isOpen) {
    return null;
  }

  const cardOne = FIELD_GUIDE_CARDS[0];
  const cardTwo = FIELD_GUIDE_CARDS[1];
  const cardThree = FIELD_GUIDE_CARDS[2];
  const cardFour = FIELD_GUIDE_CARDS[3];

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-[#191817]/45 backdrop-blur-[2px] md:items-center md:p-6"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          closeModal();
        }
      }}
    >
      <div
        data-field-guide-modal="true"
        role="dialog"
        aria-modal="true"
        aria-label="FableForge Quick Field Guide"
        className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-[26px] border-t border-[#E2DFD7] bg-[#F6F4EF] shadow-[0_-12px_40px_rgba(25,24,23,0.18)] md:max-h-[88vh] md:max-w-5xl md:rounded-2xl md:border md:border-[#E2DFD7] md:shadow-[0_24px_64px_rgba(25,24,23,0.22)]"
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2 mb-1 h-1 w-10 shrink-0 rounded-full bg-[#DCD9D0] md:hidden"
        />

        <header className="shrink-0 space-y-2 border-b border-[#E2DFD7] bg-[#F6F4EF] px-4 pt-2 pb-2 md:px-6 md:pt-4 md:pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-serif text-[20px] leading-tight font-semibold tracking-[-0.015em] text-[#191817] md:text-[24px]">
                Quick Field Guide
              </h2>
              <p className="mt-0.5 hidden text-[12px] text-[#5F5B54] sm:block">
                Nordic names, Bifrost rails, and direct launchers
              </p>
            </div>

            <button
              type="button"
              onClick={closeModal}
              aria-label="Close Quick Field Guide"
              className="group inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31]"
            >
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] transition-colors group-hover:bg-[#ECE9E1]">
                <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </span>
            </button>
          </div>

          <div className="flex min-w-0 flex-wrap items-center justify-between gap-1.5 sm:flex-nowrap sm:gap-2">
            <div
              role="tablist"
              aria-label="Quick Field Guide Views"
              className="relative inline-flex shrink-0 items-center"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-1/2 h-9 -translate-y-1/2 rounded-full border border-[#E2DFD7] bg-[#ECE9E1]"
              />
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'cards'}
                onClick={() => handleTabChange('cards')}
                className="relative z-10 inline-flex min-h-[44px] items-center justify-center px-0.5 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#C84B31]"
              >
                <span
                  className={
                    tab === 'cards'
                      ? 'inline-flex h-8 items-center justify-center rounded-full bg-[#191817] px-2.5 text-[12px] font-medium whitespace-nowrap text-[#FAF9F6] transition-colors sm:px-3'
                      : 'inline-flex h-8 items-center justify-center rounded-full px-2.5 text-[12px] font-medium whitespace-nowrap text-[#5F5B54] transition-colors hover:text-[#191817] sm:px-3'
                  }
                >
                  4-Card Guide
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'lookup'}
                onClick={() => handleTabChange('lookup')}
                className="relative z-10 inline-flex min-h-[44px] items-center justify-center px-0.5 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#C84B31]"
              >
                <span
                  className={
                    tab === 'lookup'
                      ? 'inline-flex h-8 items-center justify-center rounded-full bg-[#191817] px-2.5 text-[12px] font-medium whitespace-nowrap text-[#FAF9F6] transition-colors sm:px-3'
                      : 'inline-flex h-8 items-center justify-center rounded-full px-2.5 text-[12px] font-medium whitespace-nowrap text-[#5F5B54] transition-colors hover:text-[#191817] sm:px-3'
                  }
                >
                  Instant Lookup
                </span>
              </button>
            </div>

            {tab === 'cards' ? (
              <nav
                aria-label="Quick jump to guide cards"
                className="no-scrollbar flex min-w-0 shrink items-center gap-0.5 overflow-x-auto pr-0.5"
              >
                {FIELD_GUIDE_CARDS.map((card, idx) => {
                  const isActive = activeCard === card.cardNum;
                  return (
                    <div key={card.cardNum} className="flex shrink-0 items-center">
                      {idx > 0 ? (
                        <span
                          aria-hidden="true"
                          className="hidden px-0.5 text-[10px] text-[#6E6A63]/60 sm:inline"
                        >
                          ·
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => handleJumpToCard(card.cardNum)}
                        aria-label={`Jump to Card ${card.jumpLabel}`}
                        aria-current={isActive ? 'true' : undefined}
                        className="group inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center px-0.5 focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#C84B31]"
                      >
                        <span
                          className={
                            isActive
                              ? 'inline-flex h-7 min-w-[36px] items-center justify-center rounded-full border border-[#191817] bg-[#191817] px-2.5 text-[11px] font-semibold tabular-nums text-[#FAF9F6] transition-colors'
                              : 'inline-flex h-7 min-w-[36px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 text-[11px] font-semibold tabular-nums text-[#5F5B54] transition-colors group-hover:bg-[#ECE9E1] group-hover:text-[#191817]'
                          }
                        >
                          {card.jumpLabel}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </nav>
            ) : null}
          </div>
        </header>

        {restoredCardNum !== null ? (
          <div
            role="status"
            aria-live="polite"
            className="flex shrink-0 items-center justify-center px-4 pt-2 md:px-6"
          >
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-3 py-1 text-[11px] font-medium tabular-nums text-[#3B6E5C]">
              Restored Card 0{restoredCardNum} · exact scroll position
            </span>
          </div>
        ) : null}

        <div
          ref={scrollContainerRef}
          data-guide-scroll-container="true"
          onScroll={handleScroll}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3.5 pb-[calc(1rem+env(safe-area-inset-bottom))] md:px-6 md:py-5 md:pb-6"
        >
          {tab === 'cards' ? (
            <div className="grid grid-cols-1 gap-3.5 md:gap-4 lg:grid-cols-2">
              <article
                ref={(el) => {
                  cardRefs.current[1] = el;
                }}
                data-guide-card="1"
                className="flex min-w-0 flex-col gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_6px_24px_rgba(25,24,23,0.04)]"
              >
                <div className="space-y-0.5">
                  <p className="text-[11px] font-semibold tracking-[0.06em] uppercase tabular-nums text-[#A63A22]">
                    {cardOne.eyebrow}
                  </p>
                  <h3 className="font-serif text-[19px] leading-snug font-semibold tracking-[-0.015em] text-[#191817] md:text-[20px]">
                    {cardOne.title}
                  </h3>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex items-start gap-2 rounded-xl border border-[#C84B31]/25 bg-[#F9ECE8] px-3 py-2 text-[12px] leading-snug font-medium text-[#191817]">
                    <span
                      aria-hidden="true"
                      className="shrink-0 font-semibold text-[#A63A22]"
                    >
                      ✕
                    </span>
                    <span>One giant prompt → face &amp; room drift</span>
                  </div>
                  <div className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA] px-3 py-2 text-[12px] leading-snug font-medium text-[#191817]">
                    <span
                      aria-hidden="true"
                      className="shrink-0 font-semibold text-[#3B6E5C]"
                    >
                      ✓
                    </span>
                    <span>Chained 4–10s shots → locked cast</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2.5 rounded-xl bg-[#161514] px-3.5 py-2.5 text-[#FAF9F6]">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-semibold text-[#FAF9F6]">
                        {FIELD_GUIDE_DESTINATIONS.theater.title}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-[#FAF9F6]/20 bg-[#FFFFFF]/10 px-2 py-0.5 text-[10px] font-medium text-[#FAF9F6]">
                        {FIELD_GUIDE_DESTINATIONS.theater.badge}
                      </span>
                    </div>
                    <p className="text-[11px] leading-snug text-[#DCD9D0]">
                      Screen episodes with synced shot framing, cast, and tools
                    </p>
                  </div>
                  <LauncherButton
                    dest={FIELD_GUIDE_DESTINATIONS.theater}
                    variant="dark"
                    onLaunch={handleLaunchDestination}
                  />
                </div>

                <div className="space-y-2.5 rounded-xl border border-[#E2DFD7] bg-[#F3F0E8] p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-semibold text-[#191817]">
                        {FIELD_GUIDE_DESTINATIONS.forge.title}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-medium text-[#5F5B54]">
                        {FIELD_GUIDE_DESTINATIONS.forge.badge}
                      </span>
                    </div>
                    <LauncherButton
                      dest={FIELD_GUIDE_DESTINATIONS.forge}
                      onLaunch={handleLaunchDestination}
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-1.5 min-[320px]:grid-cols-2 min-[420px]:grid-cols-3 sm:grid-cols-5 sm:gap-2.5">
                    {FIELD_GUIDE_FIVE_ROOMS.map((room, index) => (
                      <div
                        key={room.stepNumber}
                        className="relative rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-1.5 py-1.5 text-center"
                      >
                        <p className="text-[11px] font-semibold whitespace-nowrap tabular-nums text-[#191817]">
                          {room.stepNumber} {room.name}
                        </p>
                        <p className="text-[10px] whitespace-nowrap text-[#6E6A63]">
                          {room.role}
                        </p>
                        {index < FIELD_GUIDE_FIVE_ROOMS.length - 1 ? (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 -right-[10px] z-10 hidden -translate-y-1/2 text-[10px] font-semibold text-[#A63A22] sm:inline"
                          >
                            →
                          </span>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="mt-auto flex items-center justify-between gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#F3F0E8] px-3.5 py-2.5">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[13px] font-semibold text-[#191817]">
                        {FIELD_GUIDE_DESTINATIONS.bible.title}
                      </span>
                      <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-medium text-[#3B6E5C]">
                        {FIELD_GUIDE_DESTINATIONS.bible.badge}
                      </span>
                    </div>
                    <p className="text-[11px] leading-snug text-[#5F5B54]">
                      Public 5-module prompt ledger and authorship dossier
                    </p>
                  </div>
                  <LauncherButton
                    dest={FIELD_GUIDE_DESTINATIONS.bible}
                    onLaunch={handleLaunchDestination}
                  />
                </div>
              </article>

              <article
                ref={(el) => {
                  cardRefs.current[2] = el;
                }}
                data-guide-card="2"
                className="flex min-w-0 flex-col gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_6px_24px_rgba(25,24,23,0.04)]"
              >
                <div className="space-y-0.5">
                  <p className="text-[11px] font-semibold tracking-[0.06em] uppercase tabular-nums text-[#A63A22]">
                    {cardTwo.eyebrow}
                  </p>
                  <h3 className="font-serif text-[19px] leading-snug font-semibold tracking-[-0.015em] text-[#191817] md:text-[20px]">
                    {cardTwo.title}
                  </h3>
                </div>

                <div className="space-y-1.5 rounded-xl border border-[#E2DFD7] bg-[#F3F0E8] p-2.5 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold tracking-[0.05em] uppercase text-[#57534E]">
                      Top Bar
                    </span>
                    <span className="rounded-md border border-[#E2DFD7] bg-[#FFFFFF] px-1.5 py-0.5 font-medium text-[#191817]">
                      ④ Bounties
                    </span>
                    <span className="rounded-md border border-[#E2DFD7] bg-[#FFFFFF] px-1.5 py-0.5 font-medium text-[#191817]">
                      ⑤ Althing
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold tracking-[0.05em] uppercase text-[#57534E]">
                      Forge Bar
                    </span>
                    <span className="rounded-md border border-[#C84B31]/30 bg-[#F9ECE8] px-1.5 py-0.5 font-medium text-[#191817]">
                      ① 👁 Odin
                    </span>
                    <span className="rounded-md border border-[#E2DFD7] bg-[#FFFFFF] px-1.5 py-0.5 font-medium text-[#191817]">
                      ② Armory
                    </span>
                    <span className="rounded-md border border-[#E2DFD7] bg-[#FFFFFF] px-1.5 py-0.5 font-medium text-[#191817]">
                      ③ Bifrost
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-semibold tracking-[0.05em] uppercase text-[#57534E]">
                      Vault Pair
                    </span>
                    <span className="rounded-md border border-[#E2DFD7] bg-[#FFFFFF] px-1.5 py-0.5 font-medium text-[#191817]">
                      ⑥ World Vault vs Bottom Vault
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {NORDIC_TILE_ENTRIES.map((entry) => {
                    const dest = FIELD_GUIDE_DESTINATIONS[entry.id];
                    return (
                      <div
                        key={entry.id}
                        className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={
                                entry.isPrimaryAccent
                                  ? 'text-[13px] font-semibold text-[#A63A22]'
                                  : 'text-[13px] font-semibold text-[#191817]'
                              }
                            >
                              {entry.pin}
                            </span>
                            <span className="text-[13px] leading-tight font-semibold text-[#191817]">
                              {dest.title}
                            </span>
                            <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-medium text-[#5F5B54]">
                              {dest.badge}
                            </span>
                          </div>
                          <p className="text-[11px] leading-snug text-[#5F5B54]">
                            {dest.summary}
                          </p>
                        </div>
                        <div className="flex justify-end">
                          <LauncherButton
                            dest={dest}
                            onLaunch={handleLaunchDestination}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>

              <article
                ref={(el) => {
                  cardRefs.current[3] = el;
                }}
                data-guide-card="3"
                className="flex min-w-0 flex-col gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_6px_24px_rgba(25,24,23,0.04)]"
              >
                <div className="space-y-0.5">
                  <p className="text-[11px] font-semibold tracking-[0.06em] uppercase tabular-nums text-[#A63A22]">
                    {cardThree.eyebrow}
                  </p>
                  <h3 className="font-serif text-[19px] leading-snug font-semibold tracking-[-0.015em] text-[#191817] md:text-[20px]">
                    {cardThree.title}
                  </h3>
                </div>

                <div className="flex flex-col gap-2.5">
                  {FIELD_GUIDE_BIFROST_RAILS.map((rail) => {
                    const accentStyle = RAIL_ACCENT_STYLES[rail.accent];
                    const dest = FIELD_GUIDE_DESTINATIONS[rail.launcherId];
                    return (
                      <div
                        key={rail.id}
                        data-guide-rail={rail.id}
                        className={`flex flex-col justify-between gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-3 sm:flex-row sm:items-center ${accentStyle.border}`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className="text-[13px] leading-none"
                            >
                              {rail.iconSymbol}
                            </span>
                            <span className="text-[13px] font-semibold text-[#191817]">
                              {rail.title}
                            </span>
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${accentStyle.badge}`}
                            >
                              <span
                                aria-hidden="true"
                                className={`h-1.5 w-1.5 rounded-full ${accentStyle.dot}`}
                              />
                              {rail.badge}
                            </span>
                          </div>
                          <p className="text-[11px] leading-snug text-[#5F5B54]">
                            {rail.description}
                          </p>
                        </div>
                        <div className="flex shrink-0 justify-end">
                          <LauncherButton
                            dest={dest}
                            onLaunch={handleLaunchDestination}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-auto space-y-2 rounded-xl bg-[#161514] p-3 text-[#FAF9F6]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold tracking-[0.06em] uppercase text-[#DCD9D0]">
                      Draft-First Cost Reference
                    </span>
                    <span className="text-[10px] font-medium text-[#DCD9D0]/80">
                      Est. Spark &amp; USD
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 min-[340px]:grid-cols-3">
                    {FIELD_GUIDE_COST_TIERS.map((tier) => (
                      <div
                        key={tier.resolution}
                        className="rounded-lg border border-[#FAF9F6]/12 bg-[#FFFFFF]/6 px-1.5 py-2 text-center sm:px-2.5"
                      >
                        <p className="text-[11px] font-semibold whitespace-nowrap text-[#FAF9F6]">
                          {tier.resolution} {tier.tierLabel}
                        </p>
                        <p className="mt-0.5 text-[11px] font-medium whitespace-nowrap tabular-nums text-[#DCD9D0]">
                          {tier.sparkCost} {tier.usdEstimate}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </article>

              <article
                ref={(el) => {
                  cardRefs.current[4] = el;
                }}
                data-guide-card="4"
                className="flex min-w-0 flex-col gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_6px_24px_rgba(25,24,23,0.04)]"
              >
                <div className="space-y-0.5">
                  <p className="text-[11px] font-semibold tracking-[0.06em] uppercase tabular-nums text-[#A63A22]">
                    {cardFour.eyebrow}
                  </p>
                  <h3 className="font-serif text-[19px] leading-snug font-semibold tracking-[-0.015em] text-[#191817] md:text-[20px]">
                    {cardFour.title}
                  </h3>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {FIELD_GUIDE_GUARDRAILS.map((tile) => {
                    const dest = FIELD_GUIDE_DESTINATIONS[tile.launcherId];
                    return (
                      <div
                        key={tile.id}
                        className="flex min-w-0 flex-col justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[13px] leading-tight font-semibold text-[#191817]">
                              {tile.title}
                            </span>
                            <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-medium text-[#5F5B54]">
                              {tile.badge}
                            </span>
                          </div>
                          <p className="text-[11px] leading-snug text-[#5F5B54]">
                            {tile.description}
                          </p>
                        </div>
                        <div className="flex justify-end">
                          <LauncherButton
                            dest={dest}
                            onLaunch={handleLaunchDestination}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-auto rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-2.5 text-center text-[11px] font-medium tabular-nums text-[#191817]">
                  Lv.1 Clean → Lv.2 .otio → Lv.4 Local GPU → Lv.5 Canon
                </div>
              </article>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-3.5 h-4 w-4 text-[#6E6A63]"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search Odin, Bifrost, .mp4, fal.ai, Althing…"
                  aria-label="Search Quick Field Guide"
                  className="min-h-[44px] w-full rounded-full border border-[#E2DFD7] bg-[#FFFFFF] pr-12 pl-10 text-base sm:text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none [&::-webkit-search-cancel-button]:hidden"
                />
                {query.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search query"
                    className="group absolute top-1/2 right-0 inline-flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#C84B31]"
                  >
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817] transition-colors group-hover:bg-[#E2DFD7]">
                      <X
                        className="h-3.5 w-3.5"
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </span>
                  </button>
                ) : null}
              </div>

              <p className="text-[12px] font-medium tabular-nums text-[#5F5B54]">
                Showing {filteredLookupItems.length} of{' '}
                {FIELD_GUIDE_LOOKUP_ITEMS.length} guide launchers
              </p>

              {filteredLookupItems.length > 0 ? (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                  {filteredLookupItems.map((item) => (
                    <article
                      key={item.id}
                      className="flex min-w-0 flex-col justify-between gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 shadow-[0_2px_12px_rgba(25,24,23,0.03)]"
                    >
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#5F5B54]">
                            Card 0{item.cardNum}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F3F0E8] px-2 py-0.5 text-[10px] font-medium text-[#191817]">
                            {item.badge}
                          </span>
                        </div>
                        <h3 className="font-serif text-[17px] leading-snug font-semibold text-[#191817]">
                          {item.title}
                        </h3>
                        <p className="text-[12px] leading-relaxed text-[#5F5B54]">
                          {item.summary}
                        </p>
                      </div>
                      <div className="flex justify-end">
                        <LauncherButton
                          dest={item}
                          onLaunch={handleLaunchDestination}
                        />
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="space-y-3 rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] px-5 py-8 text-center">
                  <p className="font-serif text-[18px] font-semibold text-[#191817]">
                    No matching guide items found
                  </p>
                  <p className="text-[12px] text-[#5F5B54]">
                    Try terms like Odin, Bifrost, .mp4, fal.ai, or Althing
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="group inline-flex min-h-[44px] items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31]"
                  >
                    <span className="inline-flex h-8 items-center justify-center rounded-full bg-[#191817] px-4 text-[12px] font-medium text-[#FAF9F6] transition-colors group-hover:bg-[#C84B31]">
                      Reset Search
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function QuickFieldGuideModal() {
  return (
    <Suspense fallback={null}>
      <QuickFieldGuideModalInner />
    </Suspense>
  );
}

export default QuickFieldGuideModal;
