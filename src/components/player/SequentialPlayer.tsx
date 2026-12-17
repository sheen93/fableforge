'use client';

import { useEffect, useRef, useState } from 'react';
import { Play, SkipForward, X, Film, ShieldCheck } from 'lucide-react';
import type { Episode } from '@/lib/types/database.types';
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
}: SequentialPlayerProps) {
  const currentEpisode = episodes[currentIndex];
  const nextEpisode = currentIndex + 1 < episodes.length ? episodes[currentIndex + 1] : null;

  const mountNodeRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const onEndedCallbackRef = useRef<() => void>(() => {});

  const [countdownState, setCountdownState] = useState<{
    episodeId: string;
    remaining: number;
  } | null>(null);

  const countdown =
    currentEpisode && countdownState?.episodeId === currentEpisode.id
      ? countdownState.remaining
      : null;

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
    if (!seekRequest) return;
    if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.seekTo(seekRequest.seconds, true);
      ytPlayerRef.current.playVideo();
    }
  }, [seekRequest]);

  if (!currentEpisode) {
    return (
      <div className="rounded-xl border border-[#1E2433] bg-[#12151E] p-10 text-center text-[#94A3B8]">
        No episodes have been published to this series yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <AspectRatioFrame ratio={currentEpisode.aspect_ratio}>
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
            role="dialog"
            aria-live="polite"
            aria-label="Up Next Episode"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#090A0F]/95 backdrop-blur-md p-6 text-center"
          >
            <span className="text-xs font-semibold uppercase tracking-widest text-[#F59E0B]">
              Up Next in {countdown}s • Frame {nextEpisode.aspect_ratio}
            </span>
            <h3 className="mt-2 text-xl sm:text-2xl font-bold text-[#F8FAFC]">
              Ep {nextEpisode.episode_number}: {nextEpisode.title}
            </h3>
            {nextEpisode.summary && (
              <p className="mt-2 max-w-md text-sm text-[#94A3B8] line-clamp-2">
                {nextEpisode.summary}
              </p>
            )}
            <div className="mt-6 flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setCountdownState(null);
                  onSelectIndex(currentIndex + 1);
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#F59E0B] px-5 py-2.5 text-sm font-semibold text-[#090A0F] hover:bg-[#F59E0B]/90 focus:outline-none focus:ring-2 focus:ring-[#F59E0B]"
              >
                <SkipForward className="h-4 w-4" />
                Play Now
              </button>
              <button
                type="button"
                onClick={() => setCountdownState(null)}
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#1E2433] bg-[#12151E] px-4 py-2.5 text-sm font-medium text-[#F8FAFC] hover:border-[#94A3B8]/40 focus:outline-none focus:ring-2 focus:ring-[#94A3B8]"
              >
                <X className="h-4 w-4" />
                Cancel
              </button>
            </div>
          </div>
        )}
      </AspectRatioFrame>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#1E2433] bg-[#12151E] px-4 py-3">
        <div>
          <div className="flex items-center gap-2 text-xs text-[#94A3B8]">
            <span>
              Season {currentEpisode.season_number} • Episode {currentEpisode.episode_number}
            </span>
            <span className="rounded bg-[#090A0F] px-2 py-0.5 font-mono text-[#F59E0B] border border-[#1E2433]">
              {currentEpisode.aspect_ratio}
            </span>
            {currentEpisode.ai_disclosure_label && (
              <span className="inline-flex items-center gap-1 rounded bg-[#10B981]/10 px-2 py-0.5 text-[#10B981]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Synthetic Media Disclosed
              </span>
            )}
          </div>
          <h2 className="mt-1 text-lg font-semibold text-[#F8FAFC]">{currentEpisode.title}</h2>
        </div>

        {nextEpisode && (
          <button
            type="button"
            onClick={() => {
              setCountdownState(null);
              onSelectIndex(currentIndex + 1);
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#1E2433] bg-[#090A0F] px-3.5 py-2 text-xs font-medium text-[#F8FAFC] hover:border-[#F59E0B]/60 transition"
          >
            Next: Ep {nextEpisode.episode_number}
            <SkipForward className="h-3.5 w-3.5 text-[#F59E0B]" />
          </button>
        )}
      </div>

      <nav aria-label="Series Episodes" className="flex gap-3 overflow-x-auto pb-2">
        {episodes.map((ep, idx) => {
          const isActive = idx === currentIndex;
          return (
            <button
              key={ep.id}
              type="button"
              onClick={() => {
                setCountdownState(null);
                onSelectIndex(idx);
              }}
              className={`group flex min-w-[230px] max-w-[260px] flex-col justify-between rounded-xl border p-3.5 text-left transition ${
                isActive
                  ? 'border-[#F59E0B] bg-[#12151E] shadow-md'
                  : 'border-[#1E2433] bg-[#12151E]/60 hover:border-[#94A3B8]/40'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className={isActive ? 'font-semibold text-[#F59E0B]' : 'text-[#94A3B8]'}>
                  EP {ep.episode_number}
                </span>
                <span className="font-mono text-[11px] text-[#94A3B8]">{ep.aspect_ratio}</span>
              </div>
              <p className="mt-1.5 text-sm font-medium text-[#F8FAFC] line-clamp-1">
                {ep.title}
              </p>
              <div className="mt-2 flex items-center gap-1.5 text-xs text-[#94A3B8]">
                {isActive ? (
                  <>
                    <Play className="h-3 w-3 fill-[#F59E0B] text-[#F59E0B]" />
                    <span className="text-[#F59E0B]">Playing</span>
                  </>
                ) : (
                  <>
                    <Film className="h-3 w-3" />
                    <span>{Math.max(1, Math.round(ep.duration_seconds / 60))} min</span>
                  </>
                )}
              </div>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
