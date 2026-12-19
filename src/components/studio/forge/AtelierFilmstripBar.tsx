'use client';

import { useState } from 'react';
import { ArrowLeftRight, Plus, Star } from 'lucide-react';
import type { ForgeShotType } from '@/lib/types/phase5-episodic-forge.types';
import type { AtelierFilmstripBarProps } from '@/lib/types/phase11-ultimate-forge-ui.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const SPROCKET_SLOTS = Array.from({ length: 40 }, (_, idx) => idx);

const SHOT_TYPE_LABELS: Record<ForgeShotType, string> = {
  establishing: 'Establishing',
  wide: 'Wide',
  medium: 'Medium',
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
      className="relative overflow-hidden rounded-2xl border border-[#2A2826] bg-[#161514] px-3 py-2.5 shadow-[0_8px_24px_rgba(25,24,23,0.14)]"
    >
      {/* Top 35mm Sprocket Perforation Row */}
      <div
        className="flex items-center gap-3 overflow-hidden pb-1.5"
        aria-hidden="true"
      >
        {SPROCKET_SLOTS.map((slot) => (
          <span
            key={`top-${slot}`}
            className="h-2 w-3.5 shrink-0 rounded-[2px] bg-[#32302D]"
          />
        ))}
      </div>

      {/* Scrollable Shot Rail */}
      <div className="flex items-center gap-1.5 overflow-x-auto py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {shots.map((shot, index) => {
          const isSelected = shot.id === selectedShotId;
          const shotCode = formatShotCode(shot.shot_number, index);
          const framingLabel = SHOT_TYPE_LABELS[shot.shot_type] ?? shot.shot_type;
          const engineLabel = shot.target_model?.trim() || 'Kling';
          const thumbCandidate = shot.first_frame_url?.trim() ?? '';
          const showThumb =
            Boolean(thumbCandidate) &&
            isSafeExternalHttpUrl(thumbCandidate) &&
            !failedThumbUrls[thumbCandidate];
          const isLocked = shot.render_status === 'locked';
          const hasWinningTake = Boolean(
            takesByShotId?.[shot.id]?.some((take) => take.is_winning_take)
          );
          const showStar = isLocked || hasWinningTake;
          const isMatchCutLinked = index > 0 && shot.links_from_prev_end_frame;

          return (
            <div key={shot.id} className="flex shrink-0 items-center gap-1.5">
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
                  className={`flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31] ${
                    isMatchCutLinked
                      ? 'bg-[#C84B31] text-white shadow-[0_0_0_2px_rgba(200,75,49,0.28)] hover:opacity-90'
                      : 'border border-[#3A3733] bg-[#2A2826] text-[#9A948C] hover:bg-[#383531] hover:text-[#FAF9F6]'
                  }`}
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                onClick={() => onSelectShot(shot.id)}
                aria-pressed={isSelected}
                aria-label={`${shotCode}, ${framingLabel}, ${formatShortDuration(shot.duration_seconds)}, ${engineLabel}${isLocked ? ', locked' : hasWinningTake ? ', winning take' : ''}`}
                className={`relative flex h-[72px] min-w-[118px] max-w-[140px] shrink-0 flex-col justify-between overflow-hidden rounded-xl p-2.5 text-left transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31] ${
                  isSelected
                    ? 'border-[1.5px] border-[#C84B31] bg-[#221F1D] shadow-[0_0_0_1px_rgba(200,75,49,0.25)]'
                    : 'border border-[#302D2A] bg-[#1C1A18] hover:border-[#4A4641]'
                }`}
              >
                {showThumb && (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={thumbCandidate}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      onError={() => handleThumbError(thumbCandidate)}
                      className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-25"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#161514]/85 via-[#161514]/50 to-[#161514]/65"
                    />
                  </>
                )}

                <div className="relative z-10 flex min-w-0 items-center justify-between gap-1.5">
                  <div className="flex min-w-0 items-baseline gap-1.5">
                    <span className="text-[11px] font-semibold leading-none tabular-nums text-[#FAF9F6]">
                      {shotCode}
                    </span>
                    <span className="text-[10px] leading-none tabular-nums text-[#A8A29A]">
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

                <span className="relative z-10 min-w-0 truncate text-[11px] font-medium leading-tight text-[#ECE8E0]">
                  {framingLabel}
                </span>

                <div className="relative z-10 flex min-w-0 items-center justify-between gap-1">
                  <span className="min-w-0 truncate text-[10px] leading-none text-[#A8A29A]">
                    {engineLabel}
                  </span>
                  {isSelected && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                    />
                  )}
                </div>
              </button>
            </div>
          );
        })}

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
          className="flex h-[72px] min-w-[68px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#4A4641] bg-[#1C1A18]/60 px-2 text-[#FAF9F6] transition-colors hover:border-[#C84B31] hover:bg-[#221F1D] disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-[#4A4641] disabled:hover:bg-[#1C1A18]/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31]"
        >
          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="text-[10px] font-semibold leading-none tracking-[0.02em] text-[#D8D3CA]">
            Add
          </span>
        </button>

        {shots.length === 0 && (
          <p className="min-w-0 px-3 text-xs text-[#A8A29A]">
            Add Shot 01 to begin the 35mm reel.
          </p>
        )}
      </div>

      {/* Bottom 35mm Sprocket Perforation Row */}
      <div
        className="flex items-center gap-3 overflow-hidden pt-1.5"
        aria-hidden="true"
      >
        {SPROCKET_SLOTS.map((slot) => (
          <span
            key={`bot-${slot}`}
            className="h-2 w-3.5 shrink-0 rounded-[2px] bg-[#32302D]"
          />
        ))}
      </div>
    </div>
  );
}
