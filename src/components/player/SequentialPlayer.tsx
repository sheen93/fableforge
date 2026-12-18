'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Play, ShieldCheck, SkipForward } from 'lucide-react';
import type { Episode, PromptLedgerItem } from '@/lib/types/database.types';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';
import { parseTimestampToSeconds } from '@/components/showbible/ShowBibleTabs';
import { AspectRatioFrame } from './AspectRatioFrame';

export interface SeekRequest {
  seconds: number;
  nonce: number;
}

interface SequentialPlayerProps {
  episodes: Episode[];
  currentIndex: number;
  onSelectIndex: (index: number) => void;
  seekRequest: SeekRequest | null;
  promptLedger?: PromptLedgerItem[];
  onSeekPromptShot?: (seconds: number, shotIndex: number) => void;
  activeShotIndex?: number | null;
}

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  playVideo: () => void;
  destroy: () => void;
}

interface YTPlayerEvent {
  data: number;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement,
        options: {
          videoId: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: () => void;
            onStateChange?: (event: YTPlayerEvent) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        ENDED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const SPROCKET_INDICES = [0, 1, 2, 3, 4, 5, 6] as const;

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT && window.YT.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const previousCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previousCallback?.();
      resolve();
    };

    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }
  });

  return ytApiPromise;
}

export function SequentialPlayer({
  episodes,
  currentIndex,
  onSelectIndex,
  seekRequest,
  promptLedger = [],
  onSeekPromptShot,
  activeShotIndex,
}: SequentialPlayerProps) {
  const currentEpisode = episodes[currentIndex];
  const nextEpisode = currentIndex + 1 < episodes.length ? episodes[currentIndex + 1] : null;

  const mountNodeRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const onEndedCallbackRef = useRef<() => void>(() => {});

  const [localSeekRequest, setLocalSeekRequest] = useState<SeekRequest | null>(null);
  const [countdownState, setCountdownState] = useState<{
    episodeId: string;
    remaining: number;
  } | null>(null);

  const countdown =
    currentEpisode && countdownState?.episodeId === currentEpisode.id
      ? countdownState.remaining
      : null;

  const effectiveSeek = seekRequest ?? localSeekRequest;

  useEffect(() => {
    onEndedCallbackRef.current = () => {
      if (currentEpisode && nextEpisode) {
        setCountdownState({ episodeId: currentEpisode.id, remaining: 3 });
      }
    };
  }, [currentEpisode, nextEpisode]);

  useEffect(() => {
    if (countdown === null || !currentEpisode) return;

    const timer = window.setTimeout(() => {
      if (countdown <= 1) {
        setCountdownState(null);
        if (currentIndex + 1 < episodes.length) {
          onSelectIndex(currentIndex + 1);
        }
      } else {
        setCountdownState({ episodeId: currentEpisode.id, remaining: countdown - 1 });
      }
    }, 1000);

    return () => window.clearTimeout(timer);
  }, [countdown, currentEpisode, currentIndex, episodes.length, onSelectIndex]);

  useEffect(() => {
    if (!currentEpisode || currentEpisode.video_provider !== 'youtube') {
      ytPlayerRef.current?.destroy();
      ytPlayerRef.current = null;
      ytReadyRef.current = false;
      return;
    }

    let isCancelled = false;

    loadYouTubeIframeApi().then(() => {
      if (isCancelled || !mountNodeRef.current || !window.YT) return;

      if (ytPlayerRef.current && ytReadyRef.current) {
        ytPlayerRef.current.loadVideoById(currentEpisode.video_external_id);
        return;
      }

      ytPlayerRef.current = new window.YT.Player(mountNodeRef.current, {
        videoId: currentEpisode.video_external_id,
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
        },
        events: {
          onReady: () => {
            ytReadyRef.current = true;
          },
          onStateChange: (event: YTPlayerEvent) => {
            const endedCode = window.YT?.PlayerState?.ENDED ?? 0;
            if (event.data === endedCode) {
              onEndedCallbackRef.current();
            }
          },
        },
      });
    });

    return () => {
      isCancelled = true;
    };
  }, [currentEpisode]);

  useEffect(() => {
    return () => {
      ytPlayerRef.current?.destroy();
      ytPlayerRef.current = null;
      ytReadyRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!effectiveSeek) return;
    if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.seekTo(effectiveSeek.seconds, true);
      ytPlayerRef.current.playVideo();
    }
  }, [effectiveSeek]);

  const chapterMarkers = useMemo(() => {
    if (!currentEpisode || promptLedger.length === 0) return [];
    const parsed = promptLedger.map((shot, idx) => ({
      shot,
      idx,
      seconds: parseTimestampToSeconds(shot.shot_timestamp),
    }));
    const maxShotSeconds = Math.max(...parsed.map((item) => item.seconds), 0);
    const totalDuration = Math.max(
      currentEpisode.duration_seconds || 120,
      maxShotSeconds + 15,
      60
    );

    return parsed.map((item) => {
      const rawPct = (item.seconds / totalDuration) * 100;
      const pct = Math.min(96, Math.max(4, rawPct));
      return {
        ...item,
        pct,
      };
    });
  }, [currentEpisode, promptLedger]);

  if (!currentEpisode) {
    return (
      <div className="mx-4 md:mx-0 rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center text-sm text-[#6E6A63]">
        No episodes have been published to this series yet.
      </div>
    );
  }

  const activeMarkerPct =
    activeShotIndex !== null &&
    activeShotIndex !== undefined &&
    activeShotIndex >= 0 &&
    activeShotIndex < chapterMarkers.length
      ? chapterMarkers[activeShotIndex].pct
      : 0;

  const handleMarkerClick = (seconds: number, shotIndex: number) => {
    if (onSeekPromptShot) {
      onSeekPromptShot(seconds, shotIndex);
    } else {
      setLocalSeekRequest({ seconds, nonce: Date.now() });
    }
  };

  const chapterTrackFooter =
    chapterMarkers.length > 0 ? (
      <div className="bg-[#161514] px-3 sm:px-4 pt-2.5 pb-2 border-t border-[#FAF9F6]/10 space-y-1.5">
        <div
          className="relative h-5 flex items-center"
          role="group"
          aria-label="Prompt chapter timeline markers"
        >
          <div className="relative h-1 w-full rounded-full bg-[#FAF9F6]/20">
            <div
              className="h-full rounded-full bg-[#C84B31] transition-all duration-300"
              style={{ width: `${activeMarkerPct}%` }}
            />
          </div>

          {chapterMarkers.map((marker) => {
            const isSelected = activeShotIndex === marker.idx;
            return (
              <button
                key={`${marker.shot.shot_timestamp}-${marker.idx}`}
                type="button"
                onClick={() => handleMarkerClick(marker.seconds, marker.idx)}
                style={{ left: `${marker.pct}%` }}
                title={`Jump to ${marker.shot.shot_timestamp}`}
                aria-label={`Seek to shot at ${marker.shot.shot_timestamp}`}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 flex h-7 w-6 items-center justify-center focus:outline-none group"
              >
                <span
                  className={`block rounded-sm transition-all ${
                    isSelected
                      ? 'h-3.5 w-2 bg-[#C84B31] ring-2 ring-[#FAF9F6]/90'
                      : 'h-2.5 w-1.5 bg-[#C84B31]/90 group-hover:h-3.5 group-hover:bg-[#C84B31]'
                  }`}
                />
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#FAF9F6]/55 pr-1">
            Shots
          </span>
          {chapterMarkers.map((marker) => {
            const isSelected = activeShotIndex === marker.idx;
            return (
              <button
                key={`pill-${marker.shot.shot_timestamp}-${marker.idx}`}
                type="button"
                onClick={() => handleMarkerClick(marker.seconds, marker.idx)}
                className="inline-flex min-h-[44px] shrink-0 items-center px-0.5 focus:outline-none"
              >
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors ${
                    isSelected
                      ? 'bg-[#C84B31] text-[#FAF9F6] font-semibold'
                      : 'bg-[#FAF9F6]/12 text-[#FAF9F6]/85 hover:bg-[#FAF9F6]/20'
                  }`}
                >
                  {marker.shot.shot_timestamp}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    ) : undefined;

  return (
    <div className="space-y-4">
      <AspectRatioFrame ratio={currentEpisode.aspect_ratio} stageFooter={chapterTrackFooter}>
        {currentEpisode.video_provider === 'youtube' ? (
          <div className="w-full h-full [&>iframe]:w-full [&>iframe]:h-full">
            <div ref={mountNodeRef} className="w-full h-full" />
          </div>
        ) : currentEpisode.video_provider === 'bunny_stream' ? (
          <iframe
            src={`https://iframe.mediadelivery.net/embed/${currentEpisode.video_external_id}?autoplay=true&preload=true`}
            className="w-full h-full border-0"
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
            allowFullScreen
            title={currentEpisode.title}
          />
        ) : (
          <iframe
            src={`https://player.vimeo.com/video/${currentEpisode.video_external_id}`}
            className="w-full h-full border-0"
            allow="autoplay; fullscreen; picture-in-picture"
            allowFullScreen
            title={currentEpisode.title}
          />
        )}

        {countdown !== null && nextEpisode && (
          <div
            role="region"
            aria-live="polite"
            aria-label="Up Next Episode"
            className="absolute bottom-3 right-3 z-20 flex flex-wrap items-center gap-1.5 bg-[#FAF9F6]/92 backdrop-blur-md border border-[#E2DFD7] text-[#191817] rounded-full px-3.5 py-1.5 shadow-lg max-w-[calc(100%-24px)]"
          >
            <span className="text-xs font-medium tabular-nums pr-1">
              Up next: Ep {nextEpisode.episode_number} · {countdown}s
            </span>
            <button
              type="button"
              onClick={() => {
                setCountdownState(null);
                onSelectIndex(currentIndex + 1);
              }}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
            >
              <SkipForward className="h-3.5 w-3.5" />
              <span>Play Now</span>
            </button>
            <button
              type="button"
              onClick={() => setCountdownState(null)}
              className="inline-flex min-h-[44px] items-center rounded-full px-3 text-xs font-medium text-[#6E6A63] hover:text-[#191817] transition-colors"
            >
              Stay
            </button>
          </div>
        )}
      </AspectRatioFrame>

      {/* Now Playing Episode Strip */}
      <div className="px-4 md:px-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2DFD7] bg-white px-4 py-3.5 shadow-[0_2px_12px_rgba(25,24,23,0.04)]">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6A63]">
              <span className="font-medium tabular-nums">
                Season {currentEpisode.season_number} · Episode {currentEpisode.episode_number}
              </span>
              <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817] tabular-nums">
                {currentEpisode.aspect_ratio}
              </span>
              {currentEpisode.ai_disclosure_label && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#3B6E5C]">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Synthetic Media Disclosed
                </span>
              )}
            </div>
            <h2 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
              {currentEpisode.title}
            </h2>
            {currentEpisode.summary && (
              <p className="text-xs sm:text-sm text-[#6E6A63] leading-relaxed">
                {currentEpisode.summary}
              </p>
            )}
          </div>

          {nextEpisode && (
            <button
              type="button"
              onClick={() => {
                setCountdownState(null);
                onSelectIndex(currentIndex + 1);
              }}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <span>Next: Ep {nextEpisode.episode_number}</span>
              <SkipForward className="h-3.5 w-3.5 text-[#C84B31]" />
            </button>
          )}
        </div>

        {/* 35mm Horizontal Episode Filmstrip */}
        <section aria-label="Episode Filmstrip Selector" className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63] tabular-nums">
              35mm Episode Reel · {episodes.length}{' '}
              {episodes.length === 1 ? 'Installment' : 'Installments'}
            </span>
          </div>

          <nav
            aria-label="Series Episodes"
            className="flex items-stretch gap-3 overflow-x-auto no-scrollbar pb-1 snap-x"
          >
            {episodes.map((ep, idx) => {
              const isActive = idx === currentIndex;
              const thumbUrl = getEpisodeThumbnailUrl(ep);
              const epNumberFormatted = String(ep.episode_number).padStart(2, '0');
              const epMinutes = Math.max(1, Math.round(ep.duration_seconds / 60));

              return (
                <button
                  key={ep.id}
                  type="button"
                  onClick={() => {
                    setCountdownState(null);
                    onSelectIndex(idx);
                  }}
                  aria-current={isActive ? 'true' : undefined}
                  className={`group snap-start shrink-0 w-44 sm:w-48 flex flex-col rounded-xl bg-white border overflow-hidden text-left transition-all ${
                    isActive
                      ? 'border-[#C84B31] ring-2 ring-[#C84B31] shadow-[0_6px_20px_rgba(25,24,23,0.08)]'
                      : 'border-[#E2DFD7] hover:border-[#191817]/40'
                  }`}
                >
                  {/* 7-hole light-stone 35mm perforation header band */}
                  <div
                    className="h-3.5 w-full bg-[#ECE9E1] border-b border-[#E2DFD7] px-2.5 flex items-center justify-between"
                    aria-hidden="true"
                  >
                    {SPROCKET_INDICES.map((hole) => (
                      <span
                        key={hole}
                        className="w-[4px] h-[5px] rounded-[1.5px] bg-[#FAF9F6] border border-[#DCD9D0]"
                      />
                    ))}
                  </div>

                  {/* Cinema thumbnail frame */}
                  <div className="relative aspect-video w-full bg-[#161514] overflow-hidden">
                    <SafeImage
                      src={thumbUrl}
                      alt={`Episode ${ep.episode_number}: ${ep.title}`}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-[#161514] text-[#FAF9F6]/60">
                          <Film className="h-5 w-5" />
                        </div>
                      }
                    />
                    {isActive && (
                      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-[#FAF9F6]/92 px-2 py-0.5 text-[10px] font-semibold text-[#191817] shadow-sm">
                        <Play className="h-2.5 w-2.5 fill-[#C84B31] text-[#C84B31]" />
                        Playing
                      </span>
                    )}
                  </div>

                  {/* Metadata */}
                  <div className="p-2.5 space-y-0.5">
                    <p
                      className={`text-[11px] tabular-nums ${
                        isActive ? 'font-semibold text-[#191817]' : 'font-medium text-[#6E6A63]'
                      }`}
                    >
                      {epNumberFormatted} · {epMinutes}m · {ep.aspect_ratio}
                    </p>
                    <p className="text-xs font-medium text-[#191817] line-clamp-1">{ep.title}</p>
                  </div>
                </button>
              );
            })}
          </nav>
        </section>
      </div>
    </div>
  );
}
