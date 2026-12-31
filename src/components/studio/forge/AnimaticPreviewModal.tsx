'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Camera,
  Film,
  Loader2,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { selectPrimaryTakeForShot } from '@/lib/forge/gemini-media-preview-cache';
import { isUnexpiredR2PresignedUrl } from '@/lib/forge/r2-vault-contract';
import {
  useForgeTakeMedia,
  useShotPosterUrl,
} from '@/lib/forge/use-forge-take-media';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  AnimaticPreviewModalProps,
  ForgeCameraMotion,
  ForgeShotCard,
  ForgeShotType,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

interface ShotTiming {
  shot: ForgeShotCard;
  index: number;
  durationSec: number;
  startSec: number;
  endSec: number;
}

const SHOT_TYPE_LABELS: Record<ForgeShotType, string> = {
  establishing: 'Establishing',
  wide: 'Wide',
  medium: 'Medium',
  two_shot: 'Two-Shot',
  medium_close_up: 'Medium Close-Up',
  close_up: 'Close-Up',
  extreme_close_up: 'Extreme Close-Up',
  insert: 'Insert',
  over_shoulder: 'Over-the-Shoulder',
  pov: 'POV',
};

const CAMERA_MOTION_LABELS: Record<ForgeCameraMotion, string> = {
  static: 'Static',
  slow_push_in: 'Slow Push In',
  pull_back: 'Pull Back',
  pan_left: 'Pan Left',
  pan_right: 'Pan Right',
  tracking_dolly: 'Tracking Dolly',
  handheld: 'Handheld',
  crane_up: 'Crane Up',
  whip_pan: 'Whip Pan',
};

const ASPECT_RATIO_METRICS: Record<
  AspectRatio,
  { cssRatio: string; numeric: number }
> = {
  '2.35:1': { cssRatio: '2.35 / 1', numeric: 2.35 },
  '16:9': { cssRatio: '16 / 9', numeric: 16 / 9 },
  '4:3': { cssRatio: '4 / 3', numeric: 4 / 3 },
  '9:16': { cssRatio: '9 / 16', numeric: 9 / 16 },
  '1:1': { cssRatio: '1 / 1', numeric: 1 },
};

function formatTimecodeMMSS(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function interpolateValue(start: number, end: number, progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  return start + (end - start) * p;
}

function getCameraMotionTransform(
  motion: ForgeCameraMotion,
  progress: number
): string {
  switch (motion) {
    case 'slow_push_in': {
      const s = interpolateValue(1.0, 1.09, progress);
      return `translate3d(0, 0, 0) scale(${s.toFixed(4)})`;
    }
    case 'pull_back': {
      const s = interpolateValue(1.1, 1.0, progress);
      return `translate3d(0, 0, 0) scale(${s.toFixed(4)})`;
    }
    case 'pan_left': {
      const tx = interpolateValue(2.5, -2.5, progress);
      return `translate3d(${tx.toFixed(3)}%, 0, 0) scale(1.08)`;
    }
    case 'pan_right': {
      const tx = interpolateValue(-2.5, 2.5, progress);
      return `translate3d(${tx.toFixed(3)}%, 0, 0) scale(1.08)`;
    }
    case 'tracking_dolly': {
      const tx = interpolateValue(-3.0, 3.0, progress);
      const s = interpolateValue(1.07, 1.1, progress);
      return `translate3d(${tx.toFixed(3)}%, 0, 0) scale(${s.toFixed(4)})`;
    }
    case 'crane_up': {
      const ty = interpolateValue(2.5, -2.5, progress);
      const s = interpolateValue(1.09, 1.04, progress);
      return `translate3d(0, ${ty.toFixed(3)}%, 0) scale(${s.toFixed(4)})`;
    }
    case 'whip_pan': {
      const tx = interpolateValue(-4.0, 4.0, progress);
      return `translate3d(${tx.toFixed(3)}%, 0, 0) scale(1.1)`;
    }
    case 'handheld': {
      const tx = interpolateValue(-0.6, 0.6, progress);
      const ty = interpolateValue(0.4, -0.4, progress);
      const s = interpolateValue(1.04, 1.055, progress);
      return `translate3d(${tx.toFixed(3)}%, ${ty.toFixed(3)}%, 0) scale(${s.toFixed(4)})`;
    }
    case 'static':
    default:
      return 'translate3d(0, 0, 0) scale(1)';
  }
}

export function AnimaticPreviewModal({
  isOpen,
  episodePlan,
  shotCards,
  worldAssets,
  takesByShotId,
  onClose,
}: AnimaticPreviewModalProps) {
  const orderedShots = useMemo(() => {
    const filtered = episodePlan
      ? shotCards.filter((s) => s.episode_plan_id === episodePlan.id)
      : shotCards;
    return filtered.slice().sort((a, b) => a.shot_number - b.shot_number);
  }, [episodePlan, shotCards]);

  const timings = useMemo<{
    list: ShotTiming[];
    totalDurationSec: number;
  }>(() => {
    const list: ShotTiming[] = [];
    let cursor = 0;
    for (let i = 0; i < orderedShots.length; i += 1) {
      const shot = orderedShots[i];
      const durationSec = Math.max(
        0.5,
        Number.isFinite(shot.duration_seconds) ? shot.duration_seconds : 3
      );
      list.push({
        shot,
        index: i,
        durationSec,
        startSec: cursor,
        endSec: cursor + durationSec,
      });
      cursor += durationSec;
    }
    return { list, totalDurationSec: cursor };
  }, [orderedShots]);

  const worldAssetsById = useMemo(() => {
    const map = new Map<string, ForgeWorldAsset>();
    for (const asset of worldAssets) {
      map.set(asset.id, asset);
    }
    return map;
  }, [worldAssets]);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [shotElapsedSec, setShotElapsedSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [motionArmed, setMotionArmed] = useState(false);
  const [failedFrameUrls, setFailedFrameUrls] = useState<Record<string, boolean>>({});
  const [failedVideoUrls, setFailedVideoUrls] = useState<Record<string, boolean>>({});
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  const currentIndexRef = useRef(0);
  const elapsedInShotRef = useRef(0);
  const transitionStartElapsedRef = useRef(0);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const wasOpenRef = useRef(false);
  const prevPlanIdRef = useRef<string | null>(episodePlan?.id ?? null);

  const safeIndex =
    timings.list.length > 0
      ? Math.min(currentIndex, timings.list.length - 1)
      : 0;
  const activeTiming = timings.list[safeIndex] ?? null;
  const nextTiming = timings.list[safeIndex + 1] ?? null;

  const activePrimaryTake = useMemo(
    () =>
      activeTiming
        ? selectPrimaryTakeForShot(takesByShotId?.[activeTiming.shot.id] ?? [])
        : null,
    [activeTiming, takesByShotId]
  );
  const nextPrimaryTake = useMemo(
    () =>
      nextTiming
        ? selectPrimaryTakeForShot(takesByShotId?.[nextTiming.shot.id] ?? [])
        : null,
    [nextTiming, takesByShotId]
  );

  const nextShotR2Url = useMemo(() => {
    const candidate = nextPrimaryTake?.r2PlaybackUrl;
    return typeof candidate === 'string' && isUnexpiredR2PresignedUrl(candidate)
      ? candidate.trim()
      : null;
  }, [nextPrimaryTake?.r2PlaybackUrl]);

  const activeMedia = useForgeTakeMedia({
    shotKey: activeTiming?.shot.id ?? null,
    take: activePrimaryTake,
    autoLoad: isOpen && Boolean(activePrimaryTake),
  });
  // Pre-warm the next shot so cuts play seamlessly
  useForgeTakeMedia({
    shotKey: nextTiming?.shot.id ?? null,
    take: nextPrimaryTake,
    autoLoad: isOpen && Boolean(nextPrimaryTake),
  });

  const activeFallbackFrameUrl = useMemo(() => {
    const first = activeTiming?.shot.first_frame_url?.trim() ?? '';
    if (isSafeExternalHttpUrl(first)) return first;
    const last = activeTiming?.shot.last_frame_url?.trim() ?? '';
    if (isSafeExternalHttpUrl(last)) return last;
    return null;
  }, [activeTiming?.shot.first_frame_url, activeTiming?.shot.last_frame_url]);

  const activePosterUrl = useShotPosterUrl(
    activeTiming?.shot.id ?? null,
    activeFallbackFrameUrl,
    activePrimaryTake?.id ?? null
  );

  // Sync live <video> playback & seek drift cleanly
  useEffect(() => {
    const video = videoRef.current;
    if (!isOpen || !video || !activeMedia.playableUrl) return;
    if (failedVideoUrls[activeMedia.playableUrl]) return;

    video.muted = isMuted;
    const targetSec = Math.max(0, shotElapsedSec);
    if (Number.isFinite(video.duration) && video.duration > 0) {
      const clampedTarget = Math.min(video.duration - 0.05, targetSec);
      if (clampedTarget >= 0 && Math.abs(video.currentTime - clampedTarget) > 0.35) {
        try {
          video.currentTime = clampedTarget;
        } catch (err) {
          console.warn('[AnimaticPreviewModal] Video seek warning:', err);
        }
      }
    }

    if (isPlaying) {
      void video.play().catch((err) => {
        if (!video.muted) {
          video.muted = true;
          setIsMuted(true);
          void video.play().catch((mutedErr) => {
            console.warn('[AnimaticPreviewModal] Muted autoplay fallback failed:', mutedErr);
          });
          return;
        }
        console.warn('[AnimaticPreviewModal] Video play interrupted:', err);
      });
    } else {
      video.pause();
    }
  }, [activeMedia.playableUrl, failedVideoUrls, isMuted, isOpen, isPlaying, shotElapsedSec]);

  // Reset playback state when modal opens or active episode plan changes
  useEffect(() => {
    const nextPlanId = episodePlan?.id ?? null;
    const justOpened = isOpen && !wasOpenRef.current;
    const planChanged = isOpen && prevPlanIdRef.current !== nextPlanId;

    wasOpenRef.current = isOpen;
    prevPlanIdRef.current = nextPlanId;

    if (!isOpen) return;

    if (justOpened || planChanged) {
      currentIndexRef.current = 0;
      elapsedInShotRef.current = 0;
      transitionStartElapsedRef.current = 0;
      const raf = window.requestAnimationFrame(() => {
        setCurrentIndex(0);
        setShotElapsedSec(0);
        setMotionArmed(false);
        setIsPlaying(orderedShots.length > 0);
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [isOpen, episodePlan?.id, orderedShots.length]);

  // Body scroll lock while screening modal is open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // Arm hardware-accelerated CSS transform transition on next frame when playing
  useEffect(() => {
    if (
      !isOpen ||
      !isPlaying ||
      motionArmed ||
      isScrubbing ||
      timings.list.length === 0
    ) {
      return;
    }
    const rafId = window.requestAnimationFrame(() => {
      setMotionArmed(true);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen, isPlaying, motionArmed, isScrubbing, timings.list.length, safeIndex]);

  // Real-time sequential requestAnimationFrame playback loop
  useEffect(() => {
    if (!isOpen || !isPlaying || timings.list.length === 0) return;

    let rafId = 0;
    let lastTimestamp = performance.now();

    const step = (now: number) => {
      const deltaSec = Math.min(0.25, Math.max(0, (now - lastTimestamp) / 1000));
      lastTimestamp = now;

      let idx = Math.min(currentIndexRef.current, timings.list.length - 1);
      let elapsed = elapsedInShotRef.current + deltaSec;
      let currentSlot = timings.list[idx];

      while (currentSlot && elapsed >= currentSlot.durationSec) {
        if (idx + 1 < timings.list.length) {
          elapsed -= currentSlot.durationSec;
          idx += 1;
          currentSlot = timings.list[idx];
        } else {
          elapsed = currentSlot.durationSec;
          currentIndexRef.current = idx;
          elapsedInShotRef.current = elapsed;
          transitionStartElapsedRef.current = elapsed;
          setCurrentIndex(idx);
          setShotElapsedSec(elapsed);
          setMotionArmed(false);
          setIsPlaying(false);
          return;
        }
      }

      const shotChanged = idx !== currentIndexRef.current;
      currentIndexRef.current = idx;
      elapsedInShotRef.current = elapsed;

      if (shotChanged) {
        transitionStartElapsedRef.current = elapsed;
        setCurrentIndex(idx);
        setMotionArmed(false);
      }
      setShotElapsedSec(elapsed);

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isOpen, isPlaying, timings.list]);

  const jumpToShot = useCallback(
    (targetIndex: number, keepPlaying?: boolean) => {
      if (timings.list.length === 0) return;
      const clampedIdx = Math.min(
        timings.list.length - 1,
        Math.max(0, targetIndex)
      );
      currentIndexRef.current = clampedIdx;
      elapsedInShotRef.current = 0;
      transitionStartElapsedRef.current = 0;
      setCurrentIndex(clampedIdx);
      setShotElapsedSec(0);
      setMotionArmed(false);
      if (typeof keepPlaying === 'boolean') {
        setIsPlaying(keepPlaying);
      }
    },
    [timings.list.length]
  );

  const handleTogglePlayPause = useCallback(() => {
    if (timings.list.length === 0) return;
    if (isPlaying) {
      setIsPlaying(false);
      setMotionArmed(false);
      return;
    }

    const lastIdx = timings.list.length - 1;
    const lastTiming = timings.list[lastIdx];
    const isAtVeryEnd =
      lastTiming &&
      currentIndexRef.current >= lastIdx &&
      elapsedInShotRef.current >= lastTiming.durationSec - 0.02;

    if (isAtVeryEnd) {
      jumpToShot(0, true);
      return;
    }

    transitionStartElapsedRef.current = elapsedInShotRef.current;
    setMotionArmed(false);
    setIsPlaying(true);
  }, [isPlaying, jumpToShot, timings.list]);

  const handleRestart = useCallback(() => {
    jumpToShot(0, true);
  }, [jumpToShot]);

  const seekByTimelineSeconds = useCallback(
    (rawSeconds: number) => {
      if (timings.list.length === 0) return;
      const clampedSec = Math.min(
        timings.totalDurationSec,
        Math.max(0, rawSeconds)
      );

      let targetSlot = timings.list[timings.list.length - 1];
      for (const slot of timings.list) {
        if (clampedSec <= slot.endSec) {
          targetSlot = slot;
          break;
        }
      }

      const localOffset = Math.min(
        targetSlot.durationSec,
        Math.max(0, clampedSec - targetSlot.startSec)
      );

      currentIndexRef.current = targetSlot.index;
      elapsedInShotRef.current = localOffset;
      transitionStartElapsedRef.current = localOffset;
      setCurrentIndex(targetSlot.index);
      setShotElapsedSec(localOffset);
      setMotionArmed(false);
    },
    [timings]
  );

  const scrubFromClientX = useCallback(
    (clientX: number) => {
      const track = timelineRef.current;
      if (!track || timings.totalDurationSec <= 0) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.min(
        1,
        Math.max(0, (clientX - rect.left) / rect.width)
      );
      seekByTimelineSeconds(ratio * timings.totalDurationSec);
    },
    [seekByTimelineSeconds, timings.totalDurationSec]
  );

  const handleTimelinePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScrubbing(true);
    scrubFromClientX(e.clientX);
  };

  const handleTimelinePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!isScrubbing) return;
    scrubFromClientX(e.clientX);
  };

  const handleTimelinePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isScrubbing) {
      scrubFromClientX(e.clientX);
      setIsScrubbing(false);
    }
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  // Keyboard shortcuts: Escape to close, Space to toggle play/pause, Left/Right arrows for Prev/Next shot
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName ?? '';
      const isInteractiveElement =
        tagName === 'INPUT' ||
        tagName === 'TEXTAREA' ||
        tagName === 'SELECT' ||
        tagName === 'BUTTON' ||
        tagName === 'A';

      if (e.code === 'Space' && !isInteractiveElement) {
        e.preventDefault();
        handleTogglePlayPause();
        return;
      }

      if (
        e.key === 'ArrowLeft' &&
        tagName !== 'INPUT' &&
        tagName !== 'TEXTAREA' &&
        tagName !== 'SELECT'
      ) {
        e.preventDefault();
        jumpToShot(Math.max(0, currentIndexRef.current - 1));
      } else if (
        e.key === 'ArrowRight' &&
        tagName !== 'INPUT' &&
        tagName !== 'TEXTAREA' &&
        tagName !== 'SELECT'
      ) {
        e.preventDefault();
        jumpToShot(
          Math.min(timings.list.length - 1, currentIndexRef.current + 1)
        );
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    onClose,
    handleTogglePlayPause,
    jumpToShot,
    timings.list.length,
  ]);

  if (!isOpen) {
    return null;
  }

  const episodeBadge = episodePlan
    ? `S${String(episodePlan.season_number).padStart(2, '0')}E${String(episodePlan.episode_number).padStart(2, '0')}`
    : 'EPISODE';
  const episodeHeading = episodePlan?.title || 'Animatic Screening Room';

  const activeShot = activeTiming?.shot ?? null;
  const activeDurationSec = activeTiming?.durationSec ?? 4;
  const totalElapsedSec = activeTiming
    ? activeTiming.startSec + Math.min(shotElapsedSec, activeDurationSec)
    : 0;
  const overallProgressPct =
    timings.totalDurationSec > 0
      ? Math.min(100, Math.max(0, (totalElapsedSec / timings.totalDurationSec) * 100))
      : 0;

  const activeRatioMetrics = activeShot
    ? ASPECT_RATIO_METRICS[activeShot.aspect_ratio] ?? ASPECT_RATIO_METRICS['16:9']
    : ASPECT_RATIO_METRICS['16:9'];

  const safeFrameUrl = activePosterUrl;
  const showFrameImage = Boolean(safeFrameUrl && !failedFrameUrls[safeFrameUrl]);
  const showLiveVideo = Boolean(
    activeMedia.playableUrl && !failedVideoUrls[activeMedia.playableUrl]
  );

  const activeCharacters = activeShot
    ? activeShot.character_asset_ids
        .map((id) => worldAssetsById.get(id))
        .filter((asset): asset is ForgeWorldAsset => Boolean(asset))
    : [];
  const activeLocation = activeShot?.location_asset_id
    ? worldAssetsById.get(activeShot.location_asset_id) ?? null
    : null;
  const activeLens = activeShot?.lens_asset_id
    ? worldAssetsById.get(activeShot.lens_asset_id) ?? null
    : null;

  const currentProgress =
    activeDurationSec > 0
      ? Math.min(1, Math.max(0, shotElapsedSec / activeDurationSec))
      : 0;
  const isAnimatingTransition = isPlaying && motionArmed;
  const remainingTransitionSec = Math.max(
    0.05,
    activeDurationSec - transitionStartElapsedRef.current
  );
  const motionTransform = activeShot
    ? getCameraMotionTransform(
        activeShot.camera_motion,
        isAnimatingTransition ? 1 : currentProgress
      )
    : 'translate3d(0, 0, 0) scale(1)';

  const speakerText = activeShot?.speaker_name.trim() ?? '';
  const dialogueText = activeShot?.dialogue_line.trim() ?? '';
  const sfxText = activeShot?.sfx_ambient_note.trim() ?? '';
  const hasOverlayText = Boolean(speakerText || dialogueText || sfxText);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="animatic-modal-title"
      className="fixed inset-0 z-50 flex flex-col bg-[#161514] text-[#FAF9F6]"
    >
      {/* Top Cinema Header Bar */}
      <header className="shrink-0 border-b border-[#FAF9F6]/10 px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-3">
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#C84B31]/40 bg-[#F9ECE8]/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#FAF9F6] tabular-nums">
            <Film className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{episodeBadge}</span>
          </span>
          <div className="min-w-0">
            <h2
              id="animatic-modal-title"
              className="truncate font-serif text-base sm:text-lg font-medium text-[#FAF9F6]"
            >
              {episodeHeading}
            </h2>
            {activeShot && (
              <p className="truncate text-[11px] font-medium tabular-nums text-[#FAF9F6]/65">
                Sh. {String(activeShot.shot_number).padStart(2, '0')} ·{' '}
                {SHOT_TYPE_LABELS[activeShot.shot_type]} ·{' '}
                {CAMERA_MOTION_LABELS[activeShot.camera_motion]} ·{' '}
                {activeShot.aspect_ratio} · {activeShot.target_model}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close Animatic Screening Room"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#FAF9F6]/20 bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#FAF9F6]/15 transition-colors"
        >
          <X className="h-4 w-4" aria-hidden="true" />
          <span className="hidden sm:inline">Close</span>
        </button>
      </header>

      {/* Center Screening Stage */}
      {!activeShot ? (
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
          <span className="flex h-14 w-14 items-center justify-center rounded-full border border-[#FAF9F6]/15 bg-[#191817] text-[#FAF9F6]/70">
            <Film className="h-6 w-6" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h3 className="font-serif text-xl font-medium text-[#FAF9F6]">
              No Shots Sequenced for {episodeBadge}
            </h3>
            <p className="max-w-md text-xs sm:text-sm text-[#FAF9F6]/70">
              Add at least one shot card in the Shot Sequencer Room to screen real-time pacing, camera movement, and dialogue subtitles.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[44px] items-center rounded-full bg-[#FAF9F6] px-5 text-xs font-semibold text-[#191817]"
          >
            Return to Shot Sequencer
          </button>
        </div>
      ) : (
        <>
          <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-3 p-3 sm:p-6 overflow-y-auto">
            {/* Dynamic Aspect-Ratio Cinema Frame */}
            <div
              style={{
                aspectRatio: activeRatioMetrics.cssRatio,
                width: `min(100%, calc(58vh * ${activeRatioMetrics.numeric}))`,
              }}
              className="relative max-w-full sm:max-w-5xl shrink-0 overflow-hidden rounded-xl border border-[#FAF9F6]/15 bg-[#161514] shadow-[0_24px_60px_rgba(0,0,0,0.45)]"
            >
              {/* Live Video Clip OR Hardware-Accelerated Motion Layer */}
              {showLiveVideo && activeMedia.playableUrl ? (
                <video
                  ref={videoRef}
                  key={activePrimaryTake?.id ?? activeShot.id}
                  src={activeMedia.playableUrl}
                  crossOrigin={
                    /^https?:\/\//i.test(activeMedia.playableUrl)
                      ? 'anonymous'
                      : undefined
                  }
                  playsInline
                  muted={isMuted}
                  poster={safeFrameUrl ?? undefined}
                  onError={() => {
                    const brokenUrl = activeMedia.playableUrl;
                    if (!brokenUrl) return;
                    setFailedVideoUrls((prev) => ({
                      ...prev,
                      [brokenUrl]: true,
                    }));
                  }}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div
                  key={`${activeShot.id}-${safeIndex}`}
                  style={{
                    transform: motionTransform,
                    transitionDuration: isAnimatingTransition
                      ? `${remainingTransitionSec.toFixed(3)}s`
                      : '0s',
                  }}
                  className="h-full w-full will-change-transform transition-transform ease-linear motion-reduce:transition-none motion-reduce:!transform-none"
                >
                  {showFrameImage && safeFrameUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={safeFrameUrl}
                      alt={`Sh. ${String(activeShot.shot_number).padStart(2, '0')} animatic frame`}
                      onError={() =>
                        setFailedFrameUrls((prev) => ({
                          ...prev,
                          [safeFrameUrl]: true,
                        }))
                      }
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    /* Warm Gallery Storyboard Slate when no keyframe image is attached */
                    <div className="h-full w-full bg-[#F6F4EF] text-[#191817] p-3 sm:p-6 pb-3 sm:pb-24 flex flex-col justify-between gap-1.5 overflow-y-auto">
                      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#E2DFD7] pb-1.5 sm:pb-2.5 shrink-0">
                        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                          <span className="inline-flex items-center rounded-full bg-[#191817] px-2.5 py-0.5 text-[10px] sm:text-[11px] font-semibold tabular-nums text-[#FAF9F6]">
                            Sh. {String(activeShot.shot_number).padStart(2, '0')}
                          </span>
                          <span className="text-[11px] sm:text-xs font-semibold text-[#191817]">
                            {SHOT_TYPE_LABELS[activeShot.shot_type]} ·{' '}
                            {CAMERA_MOTION_LABELS[activeShot.camera_motion]}
                          </span>
                        </div>
                        <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.06em] tabular-nums text-[#57534E]">
                          {activeShot.aspect_ratio} · {activeDurationSec}s
                        </span>
                      </div>

                      <div className="my-auto py-1 sm:py-2 space-y-1 sm:space-y-2">
                        {activeShot.scene_slugline.trim() && (
                          <p className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.08em] text-[#A63A22]">
                            {activeShot.scene_slugline}
                          </p>
                        )}
                        <p className="font-serif text-xs sm:text-lg md:text-xl font-medium leading-snug text-[#191817] line-clamp-3 sm:line-clamp-4">
                          {activeShot.visual_prompt.trim() ||
                            'Storyboard slate — add a visual prompt or keyframe URL to refine this beat.'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E2DFD7] pt-1.5 sm:pt-2.5 shrink-0">
                        {activeCharacters.length > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                            <Users className="h-3 w-3 text-[#3B6E5C]" aria-hidden="true" />
                            <span>
                              {activeCharacters.map((c) => c.name).join(', ')}
                              {activeShot.wardrobe_variant_label
                                ? ` (${activeShot.wardrobe_variant_label})`
                                : ''}
                            </span>
                          </span>
                        )}

                        {activeLocation && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                            <MapPin className="h-3 w-3" aria-hidden="true" />
                            <span>{activeLocation.name}</span>
                          </span>
                        )}

                        {activeLens && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                            <Camera className="h-3 w-3" aria-hidden="true" />
                            <span>{activeLens.name}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Top-Left Streaming Clip Status Badge */}
              {activeMedia.isLoading && (
                <div className="pointer-events-none absolute top-2.5 left-2.5 z-10 inline-flex items-center gap-1.5 rounded-full border border-[#FAF9F6]/20 bg-[#161514]/85 px-2.5 py-1 text-[10px] font-semibold text-[#FAF9F6]">
                  <Loader2 className="h-3 w-3 animate-spin text-[#C84B31]" aria-hidden="true" />
                  <span>Streaming clip…</span>
                </div>
              )}

              {/* Top-Right Aspect & Match-Cut Indicator */}
              <div className="pointer-events-none absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
                {activeShot.links_from_prev_end_frame && (
                  <span className="rounded-full bg-[#161514]/80 border border-[#FAF9F6]/20 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#FAF9F6]">
                    Match-Cut
                  </span>
                )}
                <span className="rounded-full bg-[#161514]/80 border border-[#FAF9F6]/20 px-2.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#FAF9F6]">
                  {activeShot.aspect_ratio}
                </span>
              </div>

              {/* Cinema Subtitle & SFX Cue Overlay (Desktop / Landscape inside frame) */}
              {hasOverlayText && (
                <div className="hidden sm:block pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-[#161514]/95 via-[#161514]/70 to-transparent px-6 pt-8 pb-4 text-center space-y-1.5">
                  {(speakerText || dialogueText) && (
                    <p className="text-sm md:text-base font-medium leading-snug text-[#FAF9F6] drop-shadow-sm">
                      {speakerText ? (
                        <span className="font-semibold uppercase tracking-[0.06em] text-[#FAF9F6]">
                          {speakerText}:{' '}
                        </span>
                      ) : null}
                      {dialogueText ? (
                        <span>&ldquo;{dialogueText}&rdquo;</span>
                      ) : null}
                    </p>
                  )}

                  {sfxText && (
                    <div className="flex justify-center">
                      <span className="inline-flex items-center rounded-full border border-[#FAF9F6]/20 bg-[#161514]/85 px-3 py-0.5 text-[11px] font-medium text-[#FAF9F6]/90">
                        SFX: {sfxText}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Mobile Portrait Caption Strip (keeps 2.35:1 slate unclipped on 390px screens) */}
            {hasOverlayText && (
              <div className="sm:hidden w-full max-w-full rounded-xl border border-[#FAF9F6]/15 bg-[#191817] px-3.5 py-2.5 text-center space-y-1.5">
                {(speakerText || dialogueText) && (
                  <p className="text-xs font-medium leading-snug text-[#FAF9F6]">
                    {speakerText ? (
                      <span className="font-semibold uppercase tracking-[0.06em] text-[#FAF9F6]">
                        {speakerText}:{' '}
                      </span>
                    ) : null}
                    {dialogueText ? (
                      <span>&ldquo;{dialogueText}&rdquo;</span>
                    ) : null}
                  </p>
                )}

                {sfxText && (
                  <div className="flex justify-center">
                    <span className="inline-flex items-center rounded-full border border-[#FAF9F6]/20 bg-[#161514] px-3 py-0.5 text-[11px] font-medium text-[#FAF9F6]/90">
                      SFX: {sfxText}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Scrubbable Chapter Timeline & Transport Controls */}
          <footer className="shrink-0 border-t border-[#FAF9F6]/10 bg-[#161514] px-4 sm:px-6 pt-2 pb-4 space-y-2.5">
            {/* Interactive Terracotta Progress Track with Chapter Ticks */}
            <div
              ref={timelineRef}
              role="slider"
              tabIndex={0}
              aria-label="Animatic playback timeline"
              aria-valuemin={0}
              aria-valuemax={Math.round(timings.totalDurationSec)}
              aria-valuenow={Math.round(totalElapsedSec)}
              onPointerDown={handleTimelinePointerDown}
              onPointerMove={handleTimelinePointerMove}
              onPointerUp={handleTimelinePointerUp}
              onPointerCancel={handleTimelinePointerUp}
              onKeyDown={(e) => {
                if (timings.totalDurationSec <= 0) return;
                const step = e.shiftKey ? 5 : 1;
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  seekByTimelineSeconds(totalElapsedSec - step);
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  seekByTimelineSeconds(totalElapsedSec + step);
                } else if (e.key === 'Home') {
                  e.preventDefault();
                  seekByTimelineSeconds(0);
                } else if (e.key === 'End') {
                  e.preventDefault();
                  seekByTimelineSeconds(timings.totalDurationSec);
                }
              }}
              className="relative flex min-h-[44px] w-full cursor-pointer touch-none items-center select-none"
            >
              <div className="relative h-1.5 w-full rounded-full bg-[#FAF9F6]/20">
                <div
                  className="h-full rounded-full bg-[#C84B31] transition-[width] duration-75"
                  style={{ width: `${overallProgressPct}%` }}
                />

                {/* Shot Boundary Chapter Ticks */}
                {timings.list.map((slot) => {
                  const pct =
                    timings.totalDurationSec > 0
                      ? (slot.startSec / timings.totalDurationSec) * 100
                      : 0;
                  const isCurrent = slot.index === safeIndex;
                  return (
                    <span
                      key={slot.shot.id}
                      style={{ left: `${pct}%` }}
                      aria-hidden="true"
                      className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 block rounded-sm transition-all ${
                        isCurrent
                          ? 'h-4 w-1.5 bg-[#C84B31] ring-2 ring-[#FAF9F6]'
                          : 'h-3 w-1 bg-[#FAF9F6]/80'
                      }`}
                    />
                  );
                })}
              </div>
            </div>

            {/* Clickable Shot Jump Pills (Sh. 01..N) */}
            <div
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar"
              role="group"
              aria-label="Jump to shot chapter"
            >
              {timings.list.map((slot) => {
                const isCurrent = slot.index === safeIndex;
                return (
                  <button
                    key={`jump-${slot.shot.id}`}
                    type="button"
                    onClick={() => jumpToShot(slot.index)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors ${
                      isCurrent
                        ? 'border-[#FAF9F6] bg-[#FAF9F6] text-[#191817]'
                        : 'border-[#FAF9F6]/15 bg-[#191817] text-[#FAF9F6]/80 hover:border-[#FAF9F6]/35 hover:text-[#FAF9F6]'
                    }`}
                  >
                    Sh. {String(slot.shot.shot_number).padStart(2, '0')}
                  </button>
                );
              })}
            </div>

            {/* Transport Controls & Live Timecode */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleRestart}
                  aria-label="Restart animatic"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#FAF9F6]/20 bg-[#191817] text-[#FAF9F6] hover:bg-[#FAF9F6]/15 transition-colors"
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  disabled={safeIndex === 0}
                  onClick={() => jumpToShot(safeIndex - 1)}
                  aria-label="Previous shot"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#FAF9F6]/20 bg-[#191817] text-[#FAF9F6] hover:bg-[#FAF9F6]/15 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <SkipBack className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={handleTogglePlayPause}
                  aria-label={isPlaying ? 'Pause animatic' : 'Play animatic'}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#FAF9F6] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  {isPlaying ? (
                    <>
                      <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                      <span>Pause</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                      <span>Play</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={safeIndex >= timings.list.length - 1}
                  onClick={() => jumpToShot(safeIndex + 1)}
                  aria-label="Next shot"
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#FAF9F6]/20 bg-[#191817] text-[#FAF9F6] hover:bg-[#FAF9F6]/15 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  aria-pressed={isMuted}
                  aria-label={isMuted ? 'Unmute clip audio' : 'Mute clip audio'}
                  onClick={() => setIsMuted((prev) => !prev)}
                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#FAF9F6]/20 bg-[#191817] text-[#FAF9F6] hover:bg-[#FAF9F6]/15 transition-colors"
                >
                  {isMuted ? (
                    <VolumeX className="h-4 w-4 text-[#FAF9F6]/70" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="flex items-center gap-3 text-xs font-medium tabular-nums text-[#FAF9F6]/85">
                <span>
                  {formatTimecodeMMSS(totalElapsedSec)} /{' '}
                  {formatTimecodeMMSS(timings.totalDurationSec)}
                </span>
                <span className="text-[#FAF9F6]/35" aria-hidden="true">
                  ·
                </span>
                <span>
                  Shot {String(safeIndex + 1).padStart(2, '0')} /{' '}
                  {String(timings.list.length).padStart(2, '0')}
                </span>
              </div>
            </div>
          </footer>
        </>
      )}

      {isOpen && nextShotR2Url ? (
        <video
          key={nextShotR2Url}
          src={nextShotR2Url}
          preload="auto"
          muted
          playsInline
          crossOrigin="anonymous"
          aria-hidden="true"
          className="hidden"
        />
      ) : null}
    </div>
  );
}
