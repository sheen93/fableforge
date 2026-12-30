'use client';

import { useState } from 'react';
import { ArrowLeftRight, Plus, Star } from 'lucide-react';
import { selectPrimaryTakeForShot } from '@/lib/forge/gemini-media-preview-cache';
import { useShotPosterUrl } from '@/lib/forge/use-forge-take-media';
import type {
  ForgeShotCard,
  ForgeShotType,
} from '@/lib/types/phase5-episodic-forge.types';
import type { ForgeShotTake } from '@/lib/types/phase6-odin-bridge.types';
import type { AtelierFilmstripBarProps } from '@/lib/types/phase11-ultimate-forge-ui.types';

const SPROCKET_SLOTS = Array.from({ length: 40 }, (_, idx) => idx);

const SHOT_TYPE_LABELS: Record<ForgeShotType, string> = {
  establishing: 'Establishing',
  wide: 'Wide',
  medium: 'Medium',
  two_shot: 'Two-Shot',
  medium_close_up: 'Medium CU',
  close_up: 'Close-Up',
  extreme_close_up: 'Extreme CU',
  insert: 'Insert',
  over_shoulder: 'Over-Shoulder',
  pov: 'POV',
};

function formatShotCode(shotNumber: number, fallbackIndex: number): string {
  const num = Number.isFinite(shotNumber) && shotNumber > 0 ? shotNumber : fallbackIndex + 1;
  return `S${String(num).padStart(2, '0')}`;
}

function formatShortDuration(durationSeconds: number): string {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return '0.0s';
  }
  return `${durationSeconds.toFixed(1)}s`;
}

interface AtelierFilmstripTileProps {
  shot: ForgeShotCard;
  index: number;
  isSelected: boolean;
  takesForShot: ForgeShotTake[];
  failedThumbUrls: Record<string, boolean>;
  onThumbError: (url: string) => void;
  onSelectShot: (shotId: string) => void;
  onToggleMatchCut: (shotIndex: number) => void;
}

function AtelierFilmstripTile({
  shot,
  index,
  isSelected,
  takesForShot,
  failedThumbUrls,
  onThumbError,
  onSelectShot,
  onToggleMatchCut,
}: AtelierFilmstripTileProps) {
  const shotCode = formatShotCode(shot.shot_number, index);
  const framingLabel = SHOT_TYPE_LABELS[shot.shot_type] ?? shot.shot_type;
  const engineLabel = shot.target_model?.trim() || 'Kling';
  const primaryTake = selectPrimaryTakeForShot(takesForShot);
  const thumbUrl = useShotPosterUrl(
    shot.id,
    shot.first_frame_url,
    primaryTake?.id ?? null,
    primaryTake?.dialect_payload?.posterDataUrl ?? null
  );
  const showThumb = Boolean(thumbUrl && !failedThumbUrls[thumbUrl]);
  const isLocked = shot.render_status === 'locked';
  const hasWinningTake = takesForShot.some((take) => take.is_winning_take);
  const hasSucceededTake = Boolean(primaryTake);
  const showStar = isLocked || hasWinningTake;
  const isMatchCutLinked = index > 0 && shot.links_from_prev_end_frame;

  const statusDotClass = showStar
    ? 'bg-[#3B6E5C]'
    : hasSucceededTake
      ? 'bg-[#C84B31]'
      : 'bg-[#6E6A63]/60';
  const statusDotLabel = showStar
    ? 'Locked winner'
    : hasSucceededTake
      ? 'Rendered take ready'
      : 'Planned';

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {index > 0 && (
        <button
          type="button"
          onClick={() => onToggleMatchCut(index)}
          aria-pressed={isMatchCutLinked}
          aria-label={
            isMatchCutLinked
              ? `Unlink match-cut before ${shotCode}`
              : `Link match-cut before ${shotCode}`
          }
          title={
            isMatchCutLinked
              ? `Match-cut linked from previous shot end frame into ${shotCode}`
              : `Link previous shot end frame into ${shotCode}`
          }
          className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31] ${
            isMatchCutLinked
              ? 'border border-[#C84B31]/40 bg-[#FBF1EE] text-[#A63A22] shadow-[0_0_0_2px_rgba(200,75,49,0.2)] hover:bg-[#F4DFD8]'
              : 'border border-[#3A3733] bg-[#2A2826] text-[#D8D3CA] hover:bg-[#383531] hover:text-[#FAF9F6]'
          }`}
        >
          <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}

      <button
        type="button"
        onClick={() => onSelectShot(shot.id)}
        aria-pressed={isSelected}
        aria-label={`${shotCode}, ${framingLabel}, ${formatShortDuration(shot.duration_seconds)}, ${engineLabel}${isLocked ? ', locked' : hasWinningTake ? ', winning take' : hasSucceededTake ? ', draft ready' : ''}`}
        className={`relative flex h-[60px] sm:h-[72px] min-w-[116px] max-w-[140px] shrink-0 flex-col justify-between overflow-hidden rounded-xl p-1.5 sm:p-2.5 text-left text-[#FAF9F6] transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31] ${
          isSelected
            ? 'border-[1.5px] border-[#C84B31] bg-[#221F1D] shadow-[0_0_0_1px_rgba(200,75,49,0.25)]'
            : 'border border-[#302D2A] bg-[#1C1A18] hover:border-[#4A4641]'
        }`}
      >
        {showThumb && thumbUrl && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={thumbUrl}
              alt=""
              aria-hidden="true"
              loading="lazy"
              onError={() => onThumbError(thumbUrl)}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-90"
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161514]/90 via-[#161514]/35 to-[#161514]/20"
            />
          </>
        )}

        <div className="relative z-10 flex min-w-0 items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span className="whitespace-nowrap text-[11px] font-semibold leading-none tabular-nums text-[#FAF9F6]">
              {shotCode}
            </span>
            <span className="whitespace-nowrap text-[10px] leading-none tabular-nums text-[#FAF9F6]/80">
              {formatShortDuration(shot.duration_seconds)}
            </span>
          </div>
          {showStar && (
            <Star
              aria-hidden="true"
              className={`h-3 w-3 shrink-0 fill-current ${
                isLocked ? 'text-[#7DB8A0]' : 'text-[#C84B31]'
              }`}
            />
          )}
        </div>

        <span className="relative z-10 min-w-0 truncate whitespace-nowrap text-[11px] font-medium leading-tight text-[#ECE8E0]">
          {framingLabel}
        </span>

        <div className="relative z-10 flex min-w-0 items-center justify-between gap-1">
          <span className="min-w-0 truncate whitespace-nowrap text-[10px] leading-none text-[#FAF9F6]/75">
            {engineLabel}
          </span>
          <span
            aria-label={statusDotLabel}
            title={statusDotLabel}
            className={`h-2 w-2 shrink-0 rounded-full ring-1 ring-[#161514]/60 ${statusDotClass}`}
          />
        </div>
      </button>
    </div>
  );
}

export function AtelierFilmstripBar({
  shots,
  selectedShotId,
  takesByShotId,
  maxShots,
  onSelectShot,
  onToggleMatchCut,
  onAddShot,
}: AtelierFilmstripBarProps) {
  const [failedThumbUrls, setFailedThumbUrls] = useState<Record<string, boolean>>({});
  const isAddDisabled = maxShots != null && shots.length >= maxShots;

  const handleThumbError = (url: string) => {
    setFailedThumbUrls((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
  };

  return (
    <div
      role="region"
      aria-label="35mm Shot Filmstrip"
      className="relative overflow-hidden rounded-2xl border border-[#2A2826] bg-[#161514] px-2.5 py-1.5 sm:px-3 sm:py-2 text-[#FAF9F6] shadow-[0_8px_24px_rgba(25,24,23,0.14)]"
    >
      {/* Top 35mm Sprocket Perforation Row */}
      <div
        className="flex items-center gap-3 overflow-hidden pb-1 sm:pb-1.5"
        aria-hidden="true"
      >
        {SPROCKET_SLOTS.map((slot) => (
          <span
            key={`top-${slot}`}
            className="h-1.5 w-3 sm:h-2 sm:w-3.5 shrink-0 rounded-[2px] bg-[#32302D]"
          />
        ))}
      </div>

      {/* Scrollable Shot Rail */}
      <div className="flex items-center gap-1.5 overflow-x-auto py-0.5 sm:py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {shots.map((shot, index) => (
          <AtelierFilmstripTile
            key={shot.id}
            shot={shot}
            index={index}
            isSelected={shot.id === selectedShotId}
            takesForShot={takesByShotId?.[shot.id] ?? []}
            failedThumbUrls={failedThumbUrls}
            onThumbError={handleThumbError}
            onSelectShot={onSelectShot}
            onToggleMatchCut={onToggleMatchCut}
          />
        ))}

        <button
          type="button"
          disabled={isAddDisabled}
          onClick={onAddShot}
          aria-label={
            isAddDisabled
              ? `Shot limit of ${maxShots} reached`
              : 'Add new shot to filmstrip'
          }
          title={
            isAddDisabled
              ? `Guided Mode limit reached (${maxShots} shots)`
              : 'Add a new shot'
          }
          className="flex h-[60px] sm:h-[72px] min-w-[64px] sm:min-w-[68px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#4A4641] bg-[#1C1A18]/60 px-2 text-[#FAF9F6] transition-colors hover:border-[#C84B31] hover:bg-[#221F1D] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#4A4641] disabled:hover:bg-[#1C1A18]/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31]"
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="whitespace-nowrap text-[10px] font-semibold leading-none tracking-[0.02em] text-[#D8D3CA]">
            Add
          </span>
        </button>

        {shots.length === 0 && (
          <p className="min-w-0 px-3 text-xs text-[#D8D3CA]">
            Add Shot 01 to begin the 35mm reel.
          </p>
        )}
      </div>

      {/* Bottom 35mm Sprocket Perforation Row */}
      <div
        className="flex items-center gap-3 overflow-hidden pt-1 sm:pt-1.5"
        aria-hidden="true"
      >
        {SPROCKET_SLOTS.map((slot) => (
          <span
            key={`bot-${slot}`}
            className="h-1.5 w-3 sm:h-2 sm:w-3.5 shrink-0 rounded-[2px] bg-[#32302D]"
          />
        ))}
      </div>
    </div>
  );
}
