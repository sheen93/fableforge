'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Link from 'next/link';
import { Film, Play, ShieldCheck, SkipForward } from 'lucide-react';
import type { Episode, PromptLedgerItem } from '@/lib/types/database.types';
import type { PlayerSeekCommand } from '@/lib/types/phase7-comfy-xray.types';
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
  seekCommand?: PlayerSeekCommand | null;
  onPlaybackTimeChange?: (seconds: number, isPlaying: boolean) => void;
  promptLedger?: PromptLedgerItem[];
  onSeekPromptShot?: (seconds: number, shotIndex: number) => void;
  activeShotIndex?: number | null;
  hideChapterTrack?: boolean;
  belowFrameSlot?: ReactNode;
}

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  playVideo: () => void;
  getCurrentTime?: () => number;
  getPlayerState?: () => number;
  getIframe?: () => HTMLIFrameElement | null;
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
        ENDED?: number;
        PLAYING?: number;
        PAUSED?: number;
        BUFFERING?: number;
        CUED?: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const SPROCKET_INDICES = [0, 1, 2, 3, 4, 5, 6] as const;

const YOUTUBE_ORIGINS = new Set<string>([
  'https://www.youtube.com',
  'https://www.youtube-nocookie.com',
]);
const VIMEO_ORIGIN = 'https://player.vimeo.com';

function parsePostMessagePayload(data: unknown): Record<string, unknown> | null {
  if (typeof data === 'object' && data !== null && !Array.isArray(data)) {
    return data as Record<string, unknown>;
  }
  if (typeof data === 'string') {
    const trimmed = data.trim();
    if (!trimmed.startsWith('{')) return null;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch (err) {
      console.warn('[SequentialPlayer] failed to parse iframe postMessage JSON:', err);
      return null;
    }
  }
  return null;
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
  seekCommand = null,
  onPlaybackTimeChange,
  promptLedger = [],
  onSeekPromptShot,
  activeShotIndex,
  hideChapterTrack = false,
  belowFrameSlot,
}: SequentialPlayerProps) {
  const currentEpisode = episodes[currentIndex];
  const nextEpisode = currentIndex + 1 < episodes.length ? episodes[currentIndex + 1] : null;

  const mountNodeRef = useRef<HTMLDivElement | null>(null);
  const vimeoIframeRef = useRef<HTMLIFrameElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const onEndedCallbackRef = useRef<() => void>(() => {});
  const onPlaybackTimeChangeRef = useRef(onPlaybackTimeChange);
  const currentEpisodeIdRef = useRef<string | null>(currentEpisode?.id ?? null);
  const currentProviderRef = useRef<Episode['video_provider'] | null>(
    currentEpisode?.video_provider ?? null
  );
  const lastTimeRef = useRef<number>(0);
  const isPlayingRef = useRef<boolean>(false);

  const [localSeekRequest, setLocalSeekRequest] = useState<SeekRequest | null>(null);
  const [countdownState, setCountdownState] = useState<{
    episodeId: string;
    remaining: number;
  } | null>(null);
  const [playingState, setPlayingState] = useState<{
    episodeId: string;
    isPlaying: boolean;
  } | null>(null);

  const countdown =
    currentEpisode && countdownState?.episodeId === currentEpisode.id
      ? countdownState.remaining
      : null;

  const isPlaying = Boolean(
    currentEpisode &&
      playingState?.episodeId === currentEpisode.id &&
      playingState.isPlaying
  );

  useEffect(() => {
    onPlaybackTimeChangeRef.current = onPlaybackTimeChange;
  }, [onPlaybackTimeChange]);

  useEffect(() => {
    currentEpisodeIdRef.current = currentEpisode?.id ?? null;
    currentProviderRef.current = currentEpisode?.video_provider ?? null;
    lastTimeRef.current = 0;
    isPlayingRef.current = false;
    onPlaybackTimeChangeRef.current?.(0, false);
  }, [currentEpisode?.id, currentEpisode?.video_provider]);

  const emitPlaybackTime = useCallback(
    (seconds: number, playing: boolean, episodeId: string) => {
      if (currentEpisodeIdRef.current !== episodeId) return;
      const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      lastTimeRef.current = safeSeconds;
      isPlayingRef.current = playing;
      setPlayingState((prev) =>
        prev && prev.episodeId === episodeId && prev.isPlaying === playing
          ? prev
          : { episodeId, isPlaying: playing }
      );
      onPlaybackTimeChangeRef.current?.(safeSeconds, playing);
    },
    []
  );

  const postToVimeo = useCallback((payload: Record<string, unknown>) => {
    const win = vimeoIframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(JSON.stringify(payload), VIMEO_ORIGIN);
    } catch (err) {
      console.warn('[SequentialPlayer] Vimeo postMessage failed:', err);
    }
  }, []);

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
          enablejsapi: 1,
        },
        events: {
          onReady: () => {
            ytReadyRef.current = true;
            const iframe =
              ytPlayerRef.current?.getIframe?.() ??
              mountNodeRef.current?.querySelector('iframe') ??
              null;
            if (iframe?.contentWindow) {
              const targetOrigin = iframe.src.includes('youtube-nocookie.com')
                ? 'https://www.youtube-nocookie.com'
                : 'https://www.youtube.com';
              try {
                iframe.contentWindow.postMessage(
                  JSON.stringify({
                    event: 'listening',
                    id: currentEpisode.video_external_id,
                  }),
                  targetOrigin
                );
              } catch (err) {
                console.warn('[SequentialPlayer] YouTube listening handshake failed:', err);
              }
            }
          },
          onStateChange: (event: YTPlayerEvent) => {
            const activeEpId = currentEpisodeIdRef.current;
            if (!activeEpId) return;

            const endedCode = window.YT?.PlayerState?.ENDED ?? 0;
            const playingCode = window.YT?.PlayerState?.PLAYING ?? 1;
            const pausedCode = window.YT?.PlayerState?.PAUSED ?? 2;
            const cuedCode = window.YT?.PlayerState?.CUED ?? 5;

            let currentSeconds = lastTimeRef.current;
            try {
              const rawTime = ytPlayerRef.current?.getCurrentTime?.();
              if (typeof rawTime === 'number' && Number.isFinite(rawTime)) {
                currentSeconds = rawTime;
              }
            } catch (err) {
              console.warn('[SequentialPlayer] YouTube getCurrentTime failed:', err);
            }

            if (event.data === playingCode) {
              emitPlaybackTime(currentSeconds, true, activeEpId);
            } else if (
              event.data === endedCode ||
              event.data === pausedCode ||
              event.data === cuedCode ||
              event.data === -1
            ) {
              emitPlaybackTime(currentSeconds, false, activeEpId);
              if (event.data === endedCode) {
                onEndedCallbackRef.current();
              }
            }
          },
        },
      });
    });

    return () => {
      isCancelled = true;
    };
  }, [currentEpisode, emitPlaybackTime]);

  useEffect(() => {
    return () => {
      ytPlayerRef.current?.destroy();
      ytPlayerRef.current = null;
      ytReadyRef.current = false;
    };
  }, []);

  // Origin-checked iframe postMessage listener (YouTube & Vimeo)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleWindowMessage = (event: MessageEvent) => {
      const episodeId = currentEpisodeIdRef.current;
      const provider = currentProviderRef.current;
      if (!episodeId || !provider) return;

      if (YOUTUBE_ORIGINS.has(event.origin)) {
        if (provider !== 'youtube') return;
        const payload = parsePostMessagePayload(event.data);
        if (!payload) return;

        const eventName = typeof payload.event === 'string' ? payload.event : null;
        if (eventName === 'infoDelivery' || eventName === 'initialDelivery') {
          const info =
            typeof payload.info === 'object' &&
            payload.info !== null &&
            !Array.isArray(payload.info)
              ? (payload.info as Record<string, unknown>)
              : null;
          if (!info) return;

          let nextPlaying = isPlayingRef.current;
          if (typeof info.playerState === 'number') {
            const playingCode = window.YT?.PlayerState?.PLAYING ?? 1;
            nextPlaying = info.playerState === playingCode;
          }

          const nextTime =
            typeof info.currentTime === 'number' && Number.isFinite(info.currentTime)
              ? info.currentTime
              : lastTimeRef.current;

          if (
            typeof info.currentTime === 'number' ||
            typeof info.playerState === 'number'
          ) {
            emitPlaybackTime(nextTime, nextPlaying, episodeId);
          }
        } else if (eventName === 'onStateChange' && typeof payload.info === 'number') {
          const playingCode = window.YT?.PlayerState?.PLAYING ?? 1;
          emitPlaybackTime(lastTimeRef.current, payload.info === playingCode, episodeId);
        }
        return;
      }

      if (event.origin === VIMEO_ORIGIN) {
        if (provider !== 'vimeo') return;
        const payload = parsePostMessagePayload(event.data);
        if (!payload) return;

        const eventName = typeof payload.event === 'string' ? payload.event : null;
        const methodName = typeof payload.method === 'string' ? payload.method : null;
        const dataObj =
          typeof payload.data === 'object' &&
          payload.data !== null &&
          !Array.isArray(payload.data)
            ? (payload.data as Record<string, unknown>)
            : null;

        if (eventName === 'ready') {
          postToVimeo({ method: 'addEventListener', value: 'timeupdate' });
          postToVimeo({ method: 'addEventListener', value: 'play' });
          postToVimeo({ method: 'addEventListener', value: 'pause' });
          return;
        }

        if (eventName === 'play') {
          const secs =
            typeof dataObj?.seconds === 'number' && Number.isFinite(dataObj.seconds)
              ? dataObj.seconds
              : lastTimeRef.current;
          emitPlaybackTime(secs, true, episodeId);
          return;
        }

        if (eventName === 'pause' || eventName === 'ended') {
          const secs =
            typeof dataObj?.seconds === 'number' && Number.isFinite(dataObj.seconds)
              ? dataObj.seconds
              : lastTimeRef.current;
          emitPlaybackTime(secs, false, episodeId);
          return;
        }

        if (eventName === 'timeupdate' || eventName === 'seeked') {
          if (
            typeof dataObj?.seconds === 'number' &&
            Number.isFinite(dataObj.seconds)
          ) {
            emitPlaybackTime(dataObj.seconds, isPlayingRef.current, episodeId);
          }
          return;
        }

        if (
          methodName === 'getCurrentTime' &&
          typeof payload.value === 'number' &&
          Number.isFinite(payload.value)
        ) {
          emitPlaybackTime(payload.value, isPlayingRef.current, episodeId);
        }
      }
    };

    window.addEventListener('message', handleWindowMessage);
    return () => {
      window.removeEventListener('message', handleWindowMessage);
    };
  }, [emitPlaybackTime, postToVimeo]);

  // Lightweight 350ms active-play polling ONLY while isPlaying === true
  useEffect(() => {
    if (!isPlaying || !currentEpisode) return;
    const episodeId = currentEpisode.id;
    const provider = currentEpisode.video_provider;

    const intervalId = window.setInterval(() => {
      if (provider === 'youtube') {
        const player = ytPlayerRef.current;
        if (!player || !ytReadyRef.current) return;
        try {
          const state = player.getPlayerState?.();
          const playingCode = window.YT?.PlayerState?.PLAYING ?? 1;
          const bufferingCode = window.YT?.PlayerState?.BUFFERING ?? 3;
          const stillPlaying =
            typeof state === 'number'
              ? state === playingCode || state === bufferingCode
              : true;
          const rawTime = player.getCurrentTime?.();
          const time =
            typeof rawTime === 'number' && Number.isFinite(rawTime)
              ? rawTime
              : lastTimeRef.current;
          emitPlaybackTime(time, stillPlaying, episodeId);
        } catch (err) {
          console.warn('[SequentialPlayer] YouTube active-play poll failed:', err);
        }
      } else if (provider === 'vimeo') {
        postToVimeo({ method: 'getCurrentTime' });
      }
    }, 350);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isPlaying, currentEpisode, emitPlaybackTime, postToVimeo]);

  const performSeek = useCallback(
    (seconds: number) => {
      const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      const provider = currentProviderRef.current;
      const episodeId = currentEpisodeIdRef.current;

      if (provider === 'youtube') {
        if (ytPlayerRef.current && ytReadyRef.current) {
          try {
            ytPlayerRef.current.seekTo(safeSeconds, true);
            ytPlayerRef.current.playVideo();
          } catch (err) {
            console.warn('[SequentialPlayer] YouTube seekTo failed:', err);
          }
        }
      } else if (provider === 'vimeo') {
        postToVimeo({ method: 'setCurrentTime', value: safeSeconds });
      }

      if (episodeId) {
        emitPlaybackTime(safeSeconds, isPlayingRef.current, episodeId);
      }
    },
    [emitPlaybackTime, postToVimeo]
  );

  const externalSeek = seekCommand ?? seekRequest;
  const lastHandledExternalSeekRef = useRef<SeekRequest | PlayerSeekCommand | null>(null);

  useEffect(() => {
    if (!externalSeek || externalSeek === lastHandledExternalSeekRef.current) return;
    lastHandledExternalSeekRef.current = externalSeek;
    performSeek(externalSeek.seconds);
  }, [externalSeek, performSeek]);

  useEffect(() => {
    if (!localSeekRequest) return;
    performSeek(localSeekRequest.seconds);
  }, [localSeekRequest, performSeek]);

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
      <div className="mx-4 md:mx-0 rounded-2xl border border-[#E2DFD7] bg-white p-8 sm:p-10 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
          <Film className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="font-serif text-lg font-medium text-[#191817]">
            No episodes published to this series yet
          </p>
          <p className="text-xs sm:text-sm text-[#6E6A63]">
            Check back soon for the premiere chapter or discover other films in the gallery.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <Link
            href="/explore"
            className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            Browse All Series
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
          >
            Back to Feed
          </Link>
        </div>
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
    !hideChapterTrack && chapterMarkers.length > 0 ? (
      <div className="bg-[#161514] px-3 sm:px-4 pt-2.5 pb-2 border-t border-[#FAF9F6]/10 space-y-2">
        <div aria-hidden="true" className="relative h-1.5 w-full rounded-full bg-[#FAF9F6]/20">
          <div
            className="h-full rounded-full bg-[#C84B31] transition-all duration-300"
            style={{ width: `${activeMarkerPct}%` }}
          />
          {chapterMarkers.map((marker) => (
            <span
              key={`dot-${marker.shot.shot_timestamp}-${marker.idx}`}
              style={{ left: `${marker.pct}%` }}
              className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-sm ${
                activeShotIndex === marker.idx
                  ? 'h-3 w-1.5 bg-[#C84B31] ring-1 ring-[#FAF9F6]'
                  : 'h-2 w-1 bg-[#C84B31]/80'
              }`}
            />
          ))}
        </div>

        <div
          role="group"
          aria-label="Prompt chapter timeline markers"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar"
        >
          <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#FAF9F6]/60 pr-1">
            Shots
          </span>
          {chapterMarkers.map((marker) => {
            const isSelected = activeShotIndex === marker.idx;
            return (
              <button
                key={`pill-${marker.shot.shot_timestamp}-${marker.idx}`}
                type="button"
                onClick={() => handleMarkerClick(marker.seconds, marker.idx)}
                aria-label={`Seek to shot at ${marker.shot.shot_timestamp}`}
                className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full px-3 text-[11px] font-medium tabular-nums transition-colors ${
                  isSelected
                    ? 'bg-[#FBF1EE] text-[#191817] border border-[#C84B31] font-semibold'
                    : 'bg-[#FAF9F6]/12 text-[#FAF9F6]/90 hover:bg-[#FAF9F6]/20'
                }`}
              >
                {marker.shot.shot_timestamp}
              </button>
            );
          })}
        </div>
      </div>
    ) : undefined;

  const vimeoSrc = currentEpisode.video_external_id.includes('?')
    ? `https://player.vimeo.com/video/${currentEpisode.video_external_id}&api=1`
    : `https://player.vimeo.com/video/${currentEpisode.video_external_id}?api=1`;

  return (
    <div className="space-y-4">
      <AspectRatioFrame ratio={currentEpisode.aspect_ratio} stageFooter={chapterTrackFooter}>
        {currentEpisode.video_provider === 'youtube' ? (
          <div className="w-full h-full [&>iframe]:w-full [&>iframe]:h-full">
            <div ref={mountNodeRef} className="w-full h-full" />
          </div>
        ) : currentEpisode.video_provider === 'bunny_stream' ? (
          <iframe
            key={currentEpisode.id}
            src={`https://iframe.mediadelivery.net/embed/${currentEpisode.video_external_id}?autoplay=true&preload=true`}
            className="w-full h-full border-0"
            allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture;"
            allowFullScreen
            title={currentEpisode.title}
          />
        ) : (
          <iframe
            key={currentEpisode.id}
            ref={vimeoIframeRef}
            src={vimeoSrc}
            onLoad={() => {
              postToVimeo({ method: 'addEventListener', value: 'timeupdate' });
              postToVimeo({ method: 'addEventListener', value: 'play' });
              postToVimeo({ method: 'addEventListener', value: 'pause' });
            }}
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

      {belowFrameSlot && <div className="px-4 md:px-0">{belowFrameSlot}</div>}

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
            <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#57534E] tabular-nums">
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
                      <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-full bg-[#FAF9F6]/92 px-2 py-0.5 text-[11px] font-semibold text-[#191817] shadow-sm">
                        <Play className="h-2.5 w-2.5 fill-[#C84B31] text-[#C84B31]" aria-hidden="true" />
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
