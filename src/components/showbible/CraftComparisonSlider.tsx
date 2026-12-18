'use client';

import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import {
  CheckCircle2,
  Clock,
  Film,
  ImageOff,
  MoveHorizontal,
  Sparkles,
} from 'lucide-react';
import type { CraftComparisonSliderProps } from '@/lib/types/phase8-finishing-nle.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

function clampPercentage(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function CraftComparisonSlider({
  comparison,
  initialPosition = 50,
  compact = false,
}: CraftComparisonSliderProps) {
  const [position, setPosition] = useState<number>(() =>
    clampPercentage(initialPosition)
  );
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [failedRawUrl, setFailedRawUrl] = useState<string | null>(null);
  const [failedCraftedUrl, setFailedCraftedUrl] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef<boolean>(false);

  const safeRawUrl = isSafeExternalHttpUrl(comparison.raw_gen_image_url)
    ? comparison.raw_gen_image_url.trim()
    : null;
  const safeCraftedUrl = isSafeExternalHttpUrl(comparison.crafted_final_image_url)
    ? comparison.crafted_final_image_url.trim()
    : null;

  const isRawUnavailable = !safeRawUrl || failedRawUrl === safeRawUrl;
  const isCraftedUnavailable =
    !safeCraftedUrl || failedCraftedUrl === safeCraftedUrl;

  const updatePositionFromClientX = (clientX: number) => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0) return;
    const nextPct = ((clientX - rect.left) / rect.width) * 100;
    setPosition(clampPercentage(nextPct));
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    isDraggingRef.current = true;
    setIsDragging(true);
    event.currentTarget.focus();
    updatePositionFromClientX(event.clientX);
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch (err) {
        console.warn('[CraftComparisonSlider] setPointerCapture skipped:', err);
      }
    }
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    updatePositionFromClientX(event.clientX);
  };

  const handlePointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);
    if (
      typeof event.currentTarget.hasPointerCapture === 'function' &&
      event.currentTarget.hasPointerCapture(event.pointerId)
    ) {
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch (err) {
        console.warn(
          '[CraftComparisonSlider] releasePointerCapture skipped:',
          err
        );
      }
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 15 : 5;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        event.preventDefault();
        setPosition((prev) => clampPercentage(prev - step));
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        event.preventDefault();
        setPosition((prev) => clampPercentage(prev + step));
        break;
      case 'Home':
        event.preventDefault();
        setPosition(0);
        break;
      case 'End':
        event.preventDefault();
        setPosition(100);
        break;
      default:
        break;
    }
  };

  const minutesLogged =
    typeof comparison.manual_minutes_logged === 'number' &&
    Number.isFinite(comparison.manual_minutes_logged) &&
    comparison.manual_minutes_logged >= 1
      ? Math.round(comparison.manual_minutes_logged)
      : 15;

  const episodeNum =
    typeof comparison.episode_number === 'number' &&
    Number.isFinite(comparison.episode_number) &&
    comparison.episode_number >= 1
      ? Math.round(comparison.episode_number)
      : 1;

  const shotNum =
    typeof comparison.shot_number === 'number' &&
    Number.isFinite(comparison.shot_number) &&
    comparison.shot_number >= 1
      ? Math.round(comparison.shot_number)
      : null;

  const craftCategories = Array.isArray(comparison.craft_categories)
    ? comparison.craft_categories.filter(
        (cat): cat is string => typeof cat === 'string' && cat.trim().length > 0
      )
    : [];

  const titleLabel = comparison.title.trim() || 'Raw Gen vs. Human Craft';
  const modelLabel =
    comparison.model_used.trim() || 'Multi-Model Pipeline';
  const deltaNote = comparison.human_delta_note.trim();

  return (
    <article className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_4px_24px_rgba(25,24,23,0.05)] overflow-hidden">
      {/* Warm Gallery 4px #ECEAE4 Double Bezel framing #161514 aspect-video stage */}
      <div className={compact ? 'p-2.5 pb-0' : 'p-3 sm:p-4 pb-0'}>
        <div className="rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-[4px]">
          <div
            ref={stageRef}
            role="slider"
            tabIndex={0}
            aria-label={`Before and after craft comparison slider for ${titleLabel}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={position}
            aria-valuetext={`${position}% Raw AI Base, ${100 - position}% Human Crafted Final`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            onKeyDown={handleKeyDown}
            className="relative aspect-video w-full overflow-hidden rounded-lg border border-[#191817]/20 bg-[#161514] select-none touch-none cursor-ew-resize focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] focus-visible:ring-offset-2 focus-visible:ring-offset-[#ECEAE4]"
          >
            {/* Base Layer (Right Side): Human Crafted Final */}
            <div className="pointer-events-none absolute inset-0 h-full w-full bg-[#161514]">
              {isCraftedUnavailable ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#161514] px-4 text-center text-[#FAF9F6]/75">
                  <ImageOff
                    className="h-5 w-5 text-[#6E6A63]"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium">
                    Human crafted final frame unavailable
                  </span>
                </div>
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={safeCraftedUrl}
                  alt={`${titleLabel} — Human Crafted Final`}
                  draggable={false}
                  onError={() => setFailedCraftedUrl(safeCraftedUrl)}
                  className="pointer-events-none h-full w-full object-cover select-none"
                />
              )}
            </div>

            {/* Overlay Layer (Left Side, clipped dynamically): Raw AI Base */}
            <div
              className="pointer-events-none absolute inset-0 h-full w-full bg-[#161514]"
              style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}
            >
              {isRawUnavailable ? (
                <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#161514] px-4 text-center text-[#FAF9F6]/75">
                  <ImageOff
                    className="h-5 w-5 text-[#6E6A63]"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-medium">
                    Raw AI base frame unavailable
                  </span>
                </div>
              ) : (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={safeRawUrl}
                  alt={`${titleLabel} — Raw AI Base`}
                  draggable={false}
                  onError={() => setFailedRawUrl(safeRawUrl)}
                  className="pointer-events-none h-full w-full object-cover select-none"
                />
              )}
            </div>

            {/* Corner Labels */}
            <span className="pointer-events-none absolute left-2.5 top-2.5 z-10 inline-flex max-w-[46%] items-center rounded-full border border-[#FAF9F6]/20 bg-[#191817]/85 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#FAF9F6] backdrop-blur-sm truncate">
              RAW AI BASE
            </span>

            <span className="pointer-events-none absolute right-2.5 top-2.5 z-10 inline-flex max-w-[48%] items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA]/95 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#3B6E5C] backdrop-blur-sm truncate">
              <CheckCircle2
                className="h-3 w-3 shrink-0 text-[#3B6E5C]"
                aria-hidden="true"
              />
              <span className="truncate">HUMAN CRAFTED FINAL</span>
            </span>

            {/* 2px Cinema Terracotta Divider + 44x44px Warm Charcoal Grab Handle */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 z-20 flex -translate-x-1/2 items-center justify-center"
              style={{ left: `${position}%` }}
            >
              <div className="h-full w-[2px] bg-[#C84B31] shadow-[0_0_10px_rgba(25,24,23,0.45)]" />
              <div
                className={`absolute flex h-[44px] w-[44px] items-center justify-center rounded-full border-2 border-[#FAF9F6] bg-[#191817] text-[#FAF9F6] shadow-[0_4px_16px_rgba(25,24,23,0.45)] touch-none transition-transform ${
                  isDragging ? 'scale-105' : 'scale-100'
                }`}
              >
                <MoveHorizontal className="h-4 w-4" aria-hidden="true" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Metadata & Human Authorship Delta Details */}
      <div className={compact ? 'p-3 space-y-2' : 'p-4 sm:p-5 space-y-2.5'}>
        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
          <h4
            className={`font-serif font-medium tracking-[-0.01em] text-[#191817] min-w-0 break-words ${
              compact ? 'text-sm' : 'text-base sm:text-lg'
            }`}
          >
            {titleLabel}
          </h4>

          <span className="inline-flex shrink-0 items-center rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
            {position}% Raw · {100 - position}% Craft
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{minutesLogged}m Human Craft</span>
          </span>

          <span className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817] tabular-nums">
            <Film
              className="h-3 w-3 shrink-0 text-[#C84B31]"
              aria-hidden="true"
            />
            <span>
              Ep {String(episodeNum).padStart(2, '0')}
              {shotNum !== null
                ? ` · Shot ${String(shotNum).padStart(2, '0')}`
                : ''}
            </span>
          </span>

          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
            {modelLabel}
          </span>
        </div>

        {craftCategories.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            {craftCategories.map((category) => (
              <span
                key={category}
                className="inline-flex items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]"
              >
                <Sparkles
                  className="h-2.5 w-2.5 shrink-0 text-[#C84B31]"
                  aria-hidden="true"
                />
                <span>{category}</span>
              </span>
            ))}
          </div>
        )}

        {deltaNote && (
          <p className="text-xs leading-relaxed text-[#6E6A63] break-words">
            {deltaNote}
          </p>
        )}
      </div>
    </article>
  );
}

export default CraftComparisonSlider;
