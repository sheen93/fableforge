'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import Link from 'next/link';
import {
  Film,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Star,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  StoryboardPilotFrame,
  StoryboardPilotStageProps,
} from '@/lib/types/phase10-community-pilots-hooks.types';
import { ROOM_TONE_PRESETS } from '@/lib/forge/finishing-look-engine';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import { formatTimecode } from '@/lib/xray/timeline-cue-engine';

interface FrameTiming {
  frame: StoryboardPilotFrame;
  index: number;
  startSec: number;
  endSec: number;
  durationSec: number;
}

interface RoomToneAudioHandles {
  ctx: AudioContext;
  source: AudioBufferSourceNode;
  lfo: OscillatorNode | null;
  masterGain: GainNode;
}

const ASPECT_RATIO_CLASS_MAP: Record<AspectRatio, string> = {
  '2.35:1': 'w-full aspect-[235/100]',
  '16:9': 'w-full aspect-video',
  '4:3': 'w-full max-w-4xl mx-auto aspect-[4/3]',
  '9:16': 'h-[68vh] max-h-[700px] max-w-full mx-auto aspect-[9/16]',
  '1:1': 'w-full max-w-[min(64vh,640px)] mx-auto aspect-square',
};

function formatCameraMotionLabel(raw: string): string {
  const cleaned = raw.trim().toLowerCase();
  if (!cleaned) return 'Static Frame';
  return cleaned
    .split(/[_-]+|\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function getCameraMotionKeyframes(motionRaw: string): {
  from: string;
  to: string;
} {
  const motion = motionRaw.trim().toLowerCase();
  if (motion.includes('push') || motion.includes('zoom_in')) {
    return {
      from: 'translate3d(0, 0, 0) scale(1.0)',
      to: 'translate3d(0, 0, 0) scale(1.08)',
    };
  }
  if (motion.includes('pull')) {
    return {
      from: 'translate3d(0, 0, 0) scale(1.09)',
      to: 'translate3d(0, 0, 0) scale(1.0)',
    };
  }
  if (motion.includes('pan_left')) {
    return {
      from: 'translate3d(2.4%, 0, 0) scale(1.07)',
      to: 'translate3d(-2.4%, 0, 0) scale(1.07)',
    };
  }
  if (motion.includes('pan_right') || motion.includes('whip')) {
    return {
      from: 'translate3d(-2.4%, 0, 0) scale(1.07)',
      to: 'translate3d(2.4%, 0, 0) scale(1.07)',
    };
  }
  if (motion.includes('dolly') || motion.includes('track')) {
    return {
      from: 'translate3d(-2.8%, 0, 0) scale(1.05)',
      to: 'translate3d(2.8%, 0, 0) scale(1.09)',
    };
  }
  if (motion.includes('crane')) {
    return {
      from: 'translate3d(0, 2.2%, 0) scale(1.08)',
      to: 'translate3d(0, -2.2%, 0) scale(1.03)',
    };
  }
  if (motion.includes('drift') || motion.includes('handheld') || motion.includes('pan')) {
    return {
      from: 'translate3d(-1.4%, 0.8%, 0) scale(1.04)',
      to: 'translate3d(1.4%, -0.8%, 0) scale(1.06)',
    };
  }
  return {
    from: 'translate3d(0, 0, 0) scale(1)',
    to: 'translate3d(0, 0, 0) scale(1)',
  };
}

function getRoomTonePreset(presetSlug: string | undefined) {
  const normalized = (presetSlug ?? 'cinema_room_air').trim().toLowerCase();
  const matched = ROOM_TONE_PRESETS.find((preset) => preset.slug === normalized);
  if (matched && matched.slug !== 'none') return matched;
  return ROOM_TONE_PRESETS[0];
}

export function StoryboardPilotStage({
  episodeId,
  seriesSlug,
  episodeTitle,
  episodeNumber,
  frames,
  roomTonePreset,
  initialGreenlightCount,
  initialViewerGreenlit,
  isAuthenticated,
  seekCommand,
  onPlaybackTimeChange,
  onCompleteEpisode,
  onGreenlightChange,
  belowFrameSlot,
}: StoryboardPilotStageProps) {
  const orderedFrames = useMemo(() => {
    return [...frames].sort((a, b) => a.shotNumber - b.shotNumber);
  }, [frames]);

  const timings = useMemo<{ list: FrameTiming[]; totalDurationSec: number }>(() => {
    const list: FrameTiming[] = [];
    let cursor = 0;
    for (let i = 0; i < orderedFrames.length; i += 1) {
      const frame = orderedFrames[i];
      const rawDuration =
        typeof frame.durationSeconds === 'number' && Number.isFinite(frame.durationSeconds)
          ? frame.durationSeconds
          : 5;
      const durationSec = Math.max(1.5, Math.min(60, rawDuration));
      list.push({
        frame,
        index: i,
        startSec: cursor,
        endSec: cursor + durationSec,
        durationSec,
      });
      cursor += durationSec;
    }
    return { list, totalDurationSec: Math.max(cursor, 0.5) };
  }, [orderedFrames]);

  const [elapsedSec, setElapsedSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [hasEnded, setHasEnded] = useState(false);
  const [motionArmed, setMotionArmed] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [roomToneEnabled, setRoomToneEnabled] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [isScrubbing, setIsScrubbing] = useState(false);

  const [greenlightCount, setGreenlightCount] = useState(initialGreenlightCount);
  const [viewerGreenlit, setViewerGreenlit] = useState(initialViewerGreenlit);
  const [greenlightBusy, setGreenlightBusy] = useState(false);
  const [greenlightNotice, setGreenlightNotice] = useState<{
    tone: 'neutral' | 'auth' | 'error';
    text: string;
  } | null>(null);

  const audioHandlesRef = useRef<RoomToneAudioHandles | null>(null);
  const elapsedRef = useRef(0);
  const isPlayingRef = useRef(false);
  const completedEmittedRef = useRef(false);
  const lastSeekNonceRef = useRef<number | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const onPlaybackTimeChangeRef = useRef(onPlaybackTimeChange);
  const onCompleteEpisodeRef = useRef(onCompleteEpisode);

  useEffect(() => {
    onPlaybackTimeChangeRef.current = onPlaybackTimeChange;
  }, [onPlaybackTimeChange]);

  useEffect(() => {
    onCompleteEpisodeRef.current = onCompleteEpisode;
  }, [onCompleteEpisode]);

  useEffect(() => {
    setGreenlightCount(initialGreenlightCount);
    setViewerGreenlit(initialViewerGreenlit);
    setGreenlightNotice(null);
  }, [episodeId, initialGreenlightCount, initialViewerGreenlit]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPrefersReducedMotion(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const stopRoomToneAudio = useCallback(() => {
    const handles = audioHandlesRef.current;
    audioHandlesRef.current = null;
    if (!handles) return;
    try {
      handles.source.stop();
    } catch (err) {
      console.warn('[StoryboardPilotStage] room-tone source already stopped:', err);
    }
    try {
      handles.lfo?.stop();
    } catch (err) {
      console.warn('[StoryboardPilotStage] room-tone LFO already stopped:', err);
    }
    try {
      handles.source.disconnect();
      handles.lfo?.disconnect();
      handles.masterGain.disconnect();
    } catch (err) {
      console.warn('[StoryboardPilotStage] room-tone disconnect warning:', err);
    }
    void handles.ctx.close().catch((err: unknown) => {
      console.warn('[StoryboardPilotStage] AudioContext close warning:', err);
    });
  }, []);

  const startRoomToneAudio = useCallback(() => {
    if (typeof window === 'undefined') return false;
    stopRoomToneAudio();

    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      const preset = getRoomTonePreset(roomTonePreset);
      const ctx = new AudioCtx();
      const bufferLength = Math.floor(ctx.sampleRate * 3);
      const buffer = ctx.createBuffer(1, bufferLength, ctx.sampleRate);
      const data = buffer.getChannelData(0);

      let lastOut = 0;
      for (let i = 0; i < bufferLength; i += 1) {
        const white = Math.random() * 2 - 1;
        // Soft brownian/pinkish noise bed for warm cinema room tone
        lastOut = (lastOut + 0.03 * white) / 1.03;
        data[i] = Math.max(-1, Math.min(1, lastOut * 2.8));
      }

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;

      const filter = ctx.createBiquadFilter();
      filter.type = preset.filterType;
      filter.frequency.value = preset.frequencyHz;
      filter.Q.value = preset.qFactor;

      const masterGain = ctx.createGain();
      const baseGain = Math.max(0.03, Math.min(0.14, preset.gainLevel));
      masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      masterGain.gain.exponentialRampToValueAtTime(baseGain, ctx.currentTime + 0.35);

      let lfo: OscillatorNode | null = null;
      if (preset.modulationHz > 0) {
        lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.type = 'sine';
        lfo.frequency.value = preset.modulationHz;
        lfoGain.gain.value = baseGain * 0.22;
        lfo.connect(lfoGain);
        lfoGain.connect(masterGain.gain);
        lfo.start();
      }

      source.connect(filter);
      filter.connect(masterGain);
      masterGain.connect(ctx.destination);
      source.start();

      audioHandlesRef.current = { ctx, source, lfo, masterGain };
      return true;
    } catch (err) {
      console.warn('[StoryboardPilotStage] failed to start WebAudio room tone:', err);
      stopRoomToneAudio();
      return false;
    }
  }, [roomTonePreset, stopRoomToneAudio]);

  // Clean up audio on unmount
  useEffect(() => {
    return () => {
      stopRoomToneAudio();
    };
  }, [stopRoomToneAudio]);

  // Pause audio whenever playback stops
  useEffect(() => {
    isPlayingRef.current = isPlaying;
    if (!isPlaying) {
      stopRoomToneAudio();
    } else if (roomToneEnabled && !audioHandlesRef.current) {
      const started = startRoomToneAudio();
      if (!started) {
        setRoomToneEnabled(false);
      }
    }
  }, [isPlaying, roomToneEnabled, startRoomToneAudio, stopRoomToneAudio]);

  // Reset timeline on episode change
  useEffect(() => {
    elapsedRef.current = 0;
    completedEmittedRef.current = false;
    setElapsedSec(0);
    setIsPlaying(false);
    setHasEnded(false);
    setMotionArmed(false);
    stopRoomToneAudio();
    onPlaybackTimeChangeRef.current?.(0, false);
  }, [episodeId, stopRoomToneAudio]);

  const activeTiming = useMemo<FrameTiming | null>(() => {
    if (timings.list.length === 0) return null;
    for (let i = 0; i < timings.list.length; i += 1) {
      const item = timings.list[i];
      if (elapsedSec < item.endSec) return item;
    }
    return timings.list[timings.list.length - 1];
  }, [timings.list, elapsedSec]);

  const activeIndex = activeTiming?.index ?? 0;

  // Arm camera motion transition when entering a new shot during playback
  useEffect(() => {
    setMotionArmed(false);
    if (!isPlaying || prefersReducedMotion || isScrubbing) return;
    const raf = window.requestAnimationFrame(() => {
      setMotionArmed(true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activeIndex, isPlaying, prefersReducedMotion, isScrubbing]);

  const seekToSeconds = useCallback(
    (targetSeconds: number, preservePlaying?: boolean) => {
      const clamped = Math.max(
        0,
        Math.min(timings.totalDurationSec, Number.isFinite(targetSeconds) ? targetSeconds : 0)
      );
      elapsedRef.current = clamped;
      setElapsedSec(clamped);
      if (clamped < timings.totalDurationSec) {
        setHasEnded(false);
        completedEmittedRef.current = false;
      }
      const nextPlaying =
        preservePlaying !== undefined ? preservePlaying : isPlayingRef.current;
      onPlaybackTimeChangeRef.current?.(clamped, nextPlaying);
    },
    [timings.totalDurationSec]
  );

  // Honor external seekCommand from X-Ray bar, Show Bible, or Lore Q&A timestamps
  useEffect(() => {
    if (!seekCommand) return;
    if (lastSeekNonceRef.current === seekCommand.nonce) return;
    lastSeekNonceRef.current = seekCommand.nonce;
    seekToSeconds(seekCommand.seconds);
  }, [seekCommand, seekToSeconds]);

  // Frame-accurate playback clock via requestAnimationFrame
  useEffect(() => {
    if (!isPlaying || isScrubbing || timings.list.length === 0) return;

    let rafId = 0;
    let prevTs = performance.now();
    let lastEmitTs = 0;

    const tick = (now: number) => {
      const deltaSec = Math.max(0, Math.min(0.25, (now - prevTs) / 1000));
      prevTs = now;

      const nextElapsed = Math.min(
        timings.totalDurationSec,
        elapsedRef.current + deltaSec
      );
      elapsedRef.current = nextElapsed;
      setElapsedSec(nextElapsed);

      if (nextElapsed >= timings.totalDurationSec) {
        setIsPlaying(false);
        setHasEnded(true);
        stopRoomToneAudio();
        onPlaybackTimeChangeRef.current?.(timings.totalDurationSec, false);
        if (!completedEmittedRef.current) {
          completedEmittedRef.current = true;
          onCompleteEpisodeRef.current?.();
        }
        return;
      }

      if (now - lastEmitTs >= 180) {
        lastEmitTs = now;
        onPlaybackTimeChangeRef.current?.(nextElapsed, true);
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPlaying, isScrubbing, timings.list.length, timings.totalDurationSec, stopRoomToneAudio]);

  const handleTogglePlay = () => {
    if (timings.list.length === 0) return;
    if (hasEnded || elapsedRef.current >= timings.totalDurationSec) {
      elapsedRef.current = 0;
      completedEmittedRef.current = false;
      setElapsedSec(0);
      setHasEnded(false);
      setIsPlaying(true);
      onPlaybackTimeChangeRef.current?.(0, true);
      return;
    }
    const nextPlaying = !isPlaying;
    setIsPlaying(nextPlaying);
    onPlaybackTimeChangeRef.current?.(elapsedRef.current, nextPlaying);
  };

  const handlePrevShot = () => {
    if (timings.list.length === 0) return;
    const prevIdx = Math.max(0, activeIndex - 1);
    seekToSeconds(timings.list[prevIdx].startSec);
  };

  const handleNextShot = () => {
    if (timings.list.length === 0) return;
    const nextIdx = Math.min(timings.list.length - 1, activeIndex + 1);
    seekToSeconds(timings.list[nextIdx].startSec);
  };

  const handleToggleRoomTone = () => {
    if (roomToneEnabled) {
      setRoomToneEnabled(false);
      stopRoomToneAudio();
      return;
    }
    // Instantiate AudioContext strictly inside user click gesture
    const started = startRoomToneAudio();
    if (started) {
      setRoomToneEnabled(true);
    }
  };

  const computeScrubSeconds = (clientX: number): number => {
    const bar = progressBarRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    return ratio * timings.totalDurationSec;
  };

  const handleScrubPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (timings.list.length === 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsScrubbing(true);
    seekToSeconds(computeScrubSeconds(event.clientX));
  };

  const handleScrubPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    seekToSeconds(computeScrubSeconds(event.clientX));
  };

  const handleScrubPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    setIsScrubbing(false);
  };

  const handleScrubKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      seekToSeconds(elapsedRef.current + 2);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      seekToSeconds(elapsedRef.current - 2);
    } else if (event.key === ' ') {
      event.preventDefault();
      handleTogglePlay();
    }
  };

  const handleToggleGreenlight = async () => {
    if (greenlightBusy) return;
    if (!isAuthenticated) {
      setGreenlightNotice({
        tone: 'auth',
        text: 'Sign in to vote to greenlight the full render.',
      });
      return;
    }

    const prevCount = greenlightCount;
    const prevGreenlit = viewerGreenlit;
    const optimisticGreenlit = !prevGreenlit;
    const optimisticCount = Math.max(0, prevCount + (optimisticGreenlit ? 1 : -1));

    setGreenlightBusy(true);
    setGreenlightNotice(null);
    setViewerGreenlit(optimisticGreenlit);
    setGreenlightCount(optimisticCount);
    onGreenlightChange?.(optimisticCount, optimisticGreenlit);

    try {
      const res = await fetch(
        `/api/series/${encodeURIComponent(seriesSlug)}/community`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'toggle_pilot_greenlight',
            episodeId,
          }),
        }
      );

      if (res.status === 401) {
        setViewerGreenlit(prevGreenlit);
        setGreenlightCount(prevCount);
        onGreenlightChange?.(prevCount, prevGreenlit);
        setGreenlightNotice({
          tone: 'auth',
          text: 'Sign in to vote to greenlight the full render.',
        });
        return;
      }

      const payload: unknown = await res.json().catch(() => null);
      const rec =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : null;

      if (!res.ok) {
        setViewerGreenlit(prevGreenlit);
        setGreenlightCount(prevCount);
        onGreenlightChange?.(prevCount, prevGreenlit);
        setGreenlightNotice({
          tone: 'error',
          text:
            typeof rec?.error === 'string' && rec.error.trim()
              ? rec.error
              : 'Could not update greenlight vote right now.',
        });
        return;
      }

      if (rec?.migration0010Required === true) {
        setGreenlightNotice({
          tone: 'neutral',
          text: 'Saved locally for preview.',
        });
        return;
      }

      const serverGreenlit =
        typeof rec?.greenlit === 'boolean'
          ? rec.greenlit
          : typeof rec?.viewerGreenlit === 'boolean'
            ? rec.viewerGreenlit
            : optimisticGreenlit;
      const serverCount =
        typeof rec?.pilotGreenlightCount === 'number'
          ? rec.pilotGreenlightCount
          : typeof rec?.greenlightCount === 'number'
            ? rec.greenlightCount
            : typeof rec?.count === 'number'
              ? rec.count
              : optimisticCount;

      setViewerGreenlit(serverGreenlit);
      setGreenlightCount(Math.max(0, serverCount));
      onGreenlightChange?.(Math.max(0, serverCount), serverGreenlit);
    } catch (err) {
      console.warn('[StoryboardPilotStage] greenlight toggle error:', err);
      setViewerGreenlit(prevGreenlit);
      setGreenlightCount(prevCount);
      onGreenlightChange?.(prevCount, prevGreenlit);
      setGreenlightNotice({
        tone: 'error',
        text: 'Network error while updating greenlight vote.',
      });
    } finally {
      setGreenlightBusy(false);
    }
  };

  const currentFrame = activeTiming?.frame ?? orderedFrames[0] ?? null;
  const safeImageUrl =
    currentFrame &&
    isSafeExternalHttpUrl(currentFrame.imageUrl) &&
    !failedImages[currentFrame.imageUrl!]
      ? currentFrame.imageUrl!.trim()
      : null;

  const aspectRatio: AspectRatio = currentFrame?.aspectRatio ?? '16:9';
  const motionKeyframes = getCameraMotionKeyframes(currentFrame?.cameraMotion ?? 'static');
  const motionLabel = formatCameraMotionLabel(currentFrame?.cameraMotion ?? 'static');
  const transitionDurationSec = activeTiming
    ? Math.max(1.5, activeTiming.durationSec)
    : 5;
  const progressPct =
    timings.totalDurationSec > 0
      ? Math.min(100, Math.max(0, (elapsedSec / timings.totalDurationSec) * 100))
      : 0;
  const roomToneLabel = getRoomTonePreset(roomTonePreset).label;

  return (
    <div className="space-y-0">
      {/* Active Espresso Cinema Viewport (#161514 stage ONLY) */}
      <div className="relative w-full bg-[#161514] md:rounded-2xl overflow-hidden md:p-2.5 shadow-[0_12px_36px_rgba(25,24,23,0.14)]">
        {/* Pilot Header Bar inside Espresso bezel */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[#FAF9F6]/90">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#C84B31]/50 bg-[#FAF9F6]/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#FAF9F6]">
              <Film className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
              <span>Storyboard Pilot</span>
            </span>
            <span className="truncate text-xs font-medium text-[#FAF9F6]/85 tabular-nums">
              Ep {String(episodeNumber).padStart(2, '0')} · {episodeTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleGreenlight}
              disabled={greenlightBusy}
              aria-pressed={viewerGreenlit}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold tabular-nums transition-colors duration-150 ${
                viewerGreenlit
                  ? 'border-[#C84B31] bg-[#FBF1EE] text-[#191817]'
                  : 'border-[#FAF9F6]/25 bg-[#FAF9F6]/10 text-[#FAF9F6] hover:bg-[#FAF9F6]/20'
              } disabled:opacity-60`}
            >
              <Star
                className={`h-3.5 w-3.5 ${viewerGreenlit ? 'fill-[#C84B31] text-[#C84B31]' : ''}`}
                aria-hidden="true"
              />
              <span>
                {viewerGreenlit ? 'Greenlit' : 'Greenlight Full Render'} · {greenlightCount}
              </span>
            </button>
          </div>
        </div>

        {greenlightNotice && (
          <div className="px-3 pb-2">
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                greenlightNotice.tone === 'error'
                  ? 'border-[#C84B31]/50 bg-[#C84B31]/15 text-[#FAF9F6]'
                  : 'border-[#FAF9F6]/20 bg-[#FAF9F6]/10 text-[#FAF9F6]/90'
              }`}
            >
              <span className="min-w-0">{greenlightNotice.text}</span>
              {greenlightNotice.tone === 'auth' && (
                <Link
                  href={`/login?next=${encodeURIComponent(`/series/${seriesSlug}`)}`}
                  className="inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-[#FAF9F6] px-3 text-xs font-semibold text-[#191817]"
                >
                  Sign In
                </Link>
              )}
            </div>
          </div>
        )}

        {/* Frame Viewport */}
        <div
          className={`relative overflow-hidden bg-[#161514] md:rounded-xl border border-[#FAF9F6]/10 ${ASPECT_RATIO_CLASS_MAP[aspectRatio]}`}
        >
          {currentFrame ? (
            <>
              <div
                key={`frame-${episodeId}-${activeIndex}`}
                className="absolute inset-0 will-change-transform"
                style={{
                  transform:
                    prefersReducedMotion || !isPlaying
                      ? motionKeyframes.from
                      : motionArmed
                        ? motionKeyframes.to
                        : motionKeyframes.from,
                  transition:
                    prefersReducedMotion || !isPlaying || !motionArmed
                      ? 'none'
                      : `transform ${transitionDurationSec}s linear`,
                }}
              >
                {safeImageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={safeImageUrl}
                    alt={
                      currentFrame.sceneSlugline ||
                      `Shot ${String(currentFrame.shotNumber).padStart(2, '0')}`
                    }
                    className="h-full w-full object-cover"
                    onError={() => {
                      setFailedImages((prev) => ({
                        ...prev,
                        [safeImageUrl]: true,
                      }));
                    }}
                  />
                ) : (
                  /* Stylized Espresso Cinema Slate fallback */
                  <div className="relative flex h-full w-full flex-col justify-between bg-[#161514] p-5 sm:p-8 text-[#FAF9F6]">
                    {/* Corner viewfinder guides */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-4 left-4 h-5 w-5 border-t border-l border-[#FAF9F6]/25"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-4 right-4 h-5 w-5 border-t border-r border-[#FAF9F6]/25"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-4 left-4 h-5 w-5 border-b border-l border-[#FAF9F6]/25"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-4 right-4 h-5 w-5 border-b border-r border-[#FAF9F6]/25"
                    />

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#FAF9F6]/65">
                      <span className="tabular-nums">
                        Shot {String(currentFrame.shotNumber).padStart(2, '0')}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="rounded-full border border-[#FAF9F6]/20 px-2.5 py-0.5 tabular-nums">
                          {currentFrame.aspectRatio}
                        </span>
                        <span className="rounded-full border border-[#C84B31]/40 bg-[#C84B31]/20 px-2.5 py-0.5 text-[#FAF9F6]">
                          {motionLabel}
                        </span>
                      </div>
                    </div>

                    <div className="mx-auto max-w-2xl text-center space-y-2 py-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C84B31]">
                        Scene Slugline
                      </p>
                      <p className="font-serif text-lg sm:text-2xl md:text-3xl font-medium tracking-[-0.015em] text-[#FAF9F6] text-balance">
                        {currentFrame.sceneSlugline ||
                          `Shot ${String(currentFrame.shotNumber).padStart(2, '0')}`}
                      </p>
                      {currentFrame.sfxNote && (
                        <p className="text-xs text-[#FAF9F6]/60 italic">
                          Sound cue: {currentFrame.sfxNote}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[#FAF9F6]/50 tabular-nums">
                      <span>Animatic Pre-Viz Slate</span>
                      <span>{currentFrame.durationSeconds.toFixed(1)}s hold</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Subtle top metadata badges over image frames */}
              {safeImageUrl && (
                <div className="pointer-events-none absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#161514]/80 px-3 py-1 text-[11px] font-semibold text-[#FAF9F6] backdrop-blur-sm tabular-nums">
                    <span>Shot {String(currentFrame.shotNumber).padStart(2, '0')}</span>
                    {currentFrame.sceneSlugline && (
                      <>
                        <span className="text-[#FAF9F6]/45">·</span>
                        <span className="max-w-[200px] truncate font-normal text-[#FAF9F6]/85">
                          {currentFrame.sceneSlugline}
                        </span>
                      </>
                    )}
                  </span>

                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#161514]/80 px-2.5 py-1 text-[11px] font-medium text-[#FAF9F6]/90 backdrop-blur-sm tabular-nums">
                    <span>{currentFrame.aspectRatio}</span>
                    <span className="text-[#FAF9F6]/40">·</span>
                    <span>{motionLabel}</span>
                  </span>
                </div>
              )}

              {/* Warm cinema vignette + dialogue subtitle overlay */}
              {currentFrame.dialogueLine.trim().length > 0 && (
                <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#161514]/92 via-[#161514]/60 to-transparent px-5 pt-10 pb-5 text-center">
                  {currentFrame.speakerName.trim().length > 0 && (
                    <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C84B31]">
                      {currentFrame.speakerName}
                    </p>
                  )}
                  <p className="mx-auto max-w-2xl font-serif text-base sm:text-lg md:text-xl leading-snug text-[#FAF9F6] text-balance">
                    &ldquo;{currentFrame.dialogueLine}&rdquo;
                  </p>
                </div>
              )}

              {/* Click-to-play overlay when paused at frame 0 or ended */}
              {!isPlaying && !isScrubbing && (
                <button
                  type="button"
                  onClick={handleTogglePlay}
                  aria-label={hasEnded ? 'Replay storyboard pilot' : 'Play storyboard pilot'}
                  className="absolute inset-0 flex items-center justify-center bg-[#161514]/25 transition-colors hover:bg-[#161514]/35 focus-visible:outline-2 focus-visible:outline-[#C84B31]"
                >
                  <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#FAF9F6]/30 bg-[#191817]/90 text-[#FAF9F6] shadow-[0_8px_24px_rgba(0,0,0,0.4)]">
                    {hasEnded ? (
                      <RotateCcw className="h-6 w-6" aria-hidden="true" />
                    ) : (
                      <Play className="h-6 w-6 translate-x-0.5" aria-hidden="true" />
                    )}
                  </span>
                </button>
              )}
            </>
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-6 text-center text-[#FAF9F6]/70">
              <Film className="h-7 w-7 text-[#C84B31]" aria-hidden="true" />
              <p className="font-serif text-lg text-[#FAF9F6]">
                No storyboard frames uploaded yet.
              </p>
            </div>
          )}
        </div>

        {/* Espresso Transport Controls Bar */}
        <div className="px-3 pt-3 pb-2 space-y-2.5 text-[#FAF9F6]">
          {/* Scrubbable Timeline with terracotta shot boundary ticks */}
          <div
            ref={progressBarRef}
            role="slider"
            tabIndex={0}
            aria-label="Storyboard pilot timeline"
            aria-valuemin={0}
            aria-valuemax={Math.round(timings.totalDurationSec)}
            aria-valuenow={Math.round(elapsedSec)}
            aria-valuetext={`${formatTimecode(elapsedSec)} of ${formatTimecode(timings.totalDurationSec)}`}
            onPointerDown={handleScrubPointerDown}
            onPointerMove={handleScrubPointerMove}
            onPointerUp={handleScrubPointerUp}
            onKeyDown={handleScrubKeyDown}
            className="relative flex min-h-[44px] cursor-pointer items-center select-none touch-none focus-visible:outline-2 focus-visible:outline-[#C84B31] rounded"
          >
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-[#FAF9F6]/20">
              <div
                className="h-full rounded-full bg-[#C84B31]"
                style={{ width: `${progressPct}%` }}
              />
              {timings.list.slice(1).map((item) => {
                const tickPct = (item.startSec / timings.totalDurationSec) * 100;
                return (
                  <span
                    key={`tick-${item.frame.shotNumber}-${item.index}`}
                    aria-hidden="true"
                    className="absolute top-0 bottom-0 w-0.5 bg-[#C84B31]"
                    style={{ left: `${tickPct}%` }}
                  />
                );
              })}
            </div>
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#FAF9F6] bg-[#C84B31] shadow"
              style={{ left: `${progressPct}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handlePrevShot}
                disabled={activeIndex <= 0}
                aria-label="Previous shot"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#FAF9F6]/85 hover:bg-[#FAF9F6]/10 disabled:opacity-35 transition-colors"
              >
                <SkipBack className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'Pause pilot' : 'Play pilot'}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-[#FAF9F6] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                ) : hasEnded ? (
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4 translate-x-0.5" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={handleNextShot}
                disabled={activeIndex >= timings.list.length - 1}
                aria-label="Next shot"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#FAF9F6]/85 hover:bg-[#FAF9F6]/10 disabled:opacity-35 transition-colors"
              >
                <SkipForward className="h-4 w-4" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={handleToggleRoomTone}
                aria-pressed={roomToneEnabled}
                title={`Ambient bed: ${roomToneLabel}`}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                  roomToneEnabled
                    ? 'border-[#C84B31] bg-[#C84B31]/20 text-[#FAF9F6]'
                    : 'border-[#FAF9F6]/20 bg-transparent text-[#FAF9F6]/80 hover:bg-[#FAF9F6]/10'
                }`}
              >
                {roomToneEnabled ? (
                  <Volume2 className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">
                  {roomToneEnabled ? 'Room Tone On' : 'Room Tone'}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-3 text-xs font-medium text-[#FAF9F6]/85 tabular-nums">
              <span>
                Shot {String(activeIndex + 1).padStart(2, '0')} /{' '}
                {String(timings.list.length).padStart(2, '0')}
              </span>
              <span className="text-[#FAF9F6]/35">|</span>
              <span>
                {formatTimecode(elapsedSec)} / {formatTimecode(timings.totalDurationSec)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Phase 7 X-Ray Bar slot directly beneath frame */}
      {belowFrameSlot}
    </div>
  );
}
