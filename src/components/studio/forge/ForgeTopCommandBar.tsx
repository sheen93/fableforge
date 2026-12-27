'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import dynamic from 'next/dynamic';
import { Zap } from 'lucide-react';
import { OdinIrisIcon } from '@/components/studio/forge/odin/OdinIrisIcon';
import { formatSparkCredits } from '@/lib/forge/spark-credit-pricing';
import { useSparkWallet } from '@/lib/forge/use-spark-wallet';
import type {
  ForgeTopBarMode,
  ForgeTopCommandBarProps,
} from '@/lib/types/phase11-ultimate-forge-ui.types';

const SparkTopUpModal = dynamic(
  () =>
    import('@/components/maker/SparkTopUpModal').then(
      (mod) => mod.SparkTopUpModal
    ),
  { ssr: false }
);

const LEFT_MODES: ReadonlyArray<{ id: ForgeTopBarMode; label: string }> = [
  { id: 'projects', label: 'Projects' },
  { id: 'desk', label: 'Desk' },
];

const RIGHT_MODES: ReadonlyArray<{ id: ForgeTopBarMode; label: string }> = [
  { id: 'armory', label: 'Armory' },
  { id: 'bifrost', label: 'Bifrost' },
];

const ALL_BAR_MODES: ReadonlyArray<ForgeTopBarMode> = [
  'projects',
  'desk',
  'armory',
  'bifrost',
];

export function ForgeTopCommandBar({
  activeMode,
  onModeChange,
  onOpenOdin,
  odinContinuityScore = null,
  odinActiveRuneCount = 0,
  toolkitCount,
  armoryCount,
  projectCount,
  bifrostActiveCount = 0,
}: ForgeTopCommandBarProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [sparkModalOpen, setSparkModalOpen] = useState(false);
  const { wallet: sparkWallet } = useSparkWallet();
  const sparkBalance = sparkWallet?.availableCredits ?? 0;
  const resolvedArmoryCount =
    typeof armoryCount === 'number' ? armoryCount : toolkitCount;

  const hasScore =
    typeof odinContinuityScore === 'number' && Number.isFinite(odinContinuityScore);
  const roundedScore = hasScore ? Math.round(odinContinuityScore) : null;
  const odinStatusDotClass =
    hasScore && odinContinuityScore < 75 ? 'bg-[#C84B31]' : 'bg-[#3B6E5C]';
  const safeRuneCount =
    typeof odinActiveRuneCount === 'number' &&
    Number.isFinite(odinActiveRuneCount) &&
    odinActiveRuneCount > 0
      ? Math.round(odinActiveRuneCount)
      : 0;
  const odinAriaLabel =
    safeRuneCount > 0
      ? `Eye of Odin · AI Director (${safeRuneCount} active ${safeRuneCount === 1 ? 'Rune' : 'Runes'})`
      : 'Eye of Odin · AI Director';
  const odinTitleParts: string[] = [];
  if (roundedScore !== null) {
    odinTitleParts.push(`Continuity ${roundedScore}%`);
  }
  if (safeRuneCount > 0) {
    odinTitleParts.push(
      `${safeRuneCount} active ${safeRuneCount === 1 ? 'Rune' : 'Runes'}`
    );
  }
  const odinTitle =
    odinTitleParts.length > 0
      ? `Eye of Odin · AI Director (${odinTitleParts.join(' · ')})`
      : 'Eye of Odin · AI Director';

  const getTabTitle = (mode: ForgeTopBarMode): string => {
    if (mode === 'projects') {
      return typeof projectCount === 'number'
        ? `Projects (${projectCount})`
        : 'Projects & Playlists';
    }
    if (mode === 'desk') {
      return 'Active Desk';
    }
    if (mode === 'armory') {
      return typeof resolvedArmoryCount === 'number'
        ? `Armory · Presets & Craft Kit (${resolvedArmoryCount})`
        : 'Armory · Presets & Craft Kit';
    }
    return bifrostActiveCount > 0
      ? `The Bifrost · Engines & Keys (${bifrostActiveCount} active)`
      : 'The Bifrost · Engines & Keys';
  };

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    globalIndex: number
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (globalIndex + 1) % ALL_BAR_MODES.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (globalIndex - 1 + ALL_BAR_MODES.length) % ALL_BAR_MODES.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = ALL_BAR_MODES.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const target = ALL_BAR_MODES[nextIndex];
      onModeChange(target);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  const renderModePill = (
    option: { id: ForgeTopBarMode; label: string },
    globalIndex: number
  ) => {
    const isActive = activeMode === option.id;
    const isFirstWhenSpark = activeMode === 'spark' && option.id === 'projects';
    const showDesktopCount =
      option.id === 'projects' && typeof projectCount === 'number';
    const showBifrostDot = option.id === 'bifrost' && bifrostActiveCount > 0;

    return (
      <button
        key={option.id}
        ref={(el) => {
          tabRefs.current[globalIndex] = el;
        }}
        type="button"
        role="tab"
        aria-selected={isActive}
        tabIndex={isActive || isFirstWhenSpark ? 0 : -1}
        data-guide-anchor={
          option.id === 'armory'
            ? 'forge-armory'
            : option.id === 'bifrost'
              ? 'forge-bifrost'
              : undefined
        }
        title={getTabTitle(option.id)}
        onClick={() => onModeChange(option.id)}
        onKeyDown={(event) => handleTabKeyDown(event, globalIndex)}
        className={`inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full px-2 sm:px-3.5 text-[11.5px] sm:text-[13px] tracking-[-0.01em] sm:tracking-normal whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30 ${
          isActive
            ? 'bg-[#FFFFFF] font-semibold text-[#191817] shadow-xs'
            : 'font-medium text-[#6E6A63] hover:text-[#191817]'
        }`}
      >
        <span>{option.label}</span>
        {showDesktopCount ? (
          <span
            className={`hidden md:inline text-[11px] tabular-nums ${
              isActive ? 'text-[#6E6A63]' : 'text-[#6E6A63]/80'
            }`}
          >
            {projectCount}
          </span>
        ) : null}
        {showBifrostDot ? (
          <span
            aria-label={`${bifrostActiveCount} active`}
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#3B6E5C]"
          />
        ) : null}
      </button>
    );
  };

  return (
    <div
      aria-label="Forge command bar"
      className="sticky top-[50px] md:top-[64px] z-30 -mx-4 px-3 sm:-mx-5 sm:px-4 md:mx-0 md:px-0 py-1.5 md:py-2.5 bg-[#F6F4EF]/95 backdrop-blur-md border-b border-[#E2DFD7]/80"
    >
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1 sm:gap-3 min-w-0 max-w-full">
        {/* Left Capsule: Projects | Desk */}
        <div
          role="tablist"
          aria-label="Forge workspace views"
          className="justify-self-start inline-flex items-center rounded-full border border-[#E2DFD7]/80 bg-[#ECE9E1]/80 p-0.5 sm:p-1 min-w-0 max-w-full"
        >
          {LEFT_MODES.map((option, idx) => renderModePill(option, idx))}
        </div>

        {/* Center Medallion: Eye of Odin */}
        <button
          type="button"
          data-guide-anchor="forge-odin"
          onClick={onOpenOdin}
          aria-label={odinAriaLabel}
          title={odinTitle}
          className="justify-self-center relative inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[#191817] text-[#FAF9F6] shadow-sm hover:opacity-90 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[#F6F4EF]"
        >
          <OdinIrisIcon size={18} className="shrink-0 text-[#FAF9F6]" />
          {hasScore && (
            <span
              aria-hidden="true"
              className={`absolute top-1 right-1 h-[6px] w-[6px] rounded-full ${odinStatusDotClass}`}
            />
          )}
          {safeRuneCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute -bottom-1 -right-1 inline-flex min-w-[16px] h-[16px] items-center justify-center rounded-full bg-[#3B6E5C] px-1 text-[9px] font-bold leading-none tabular-nums text-[#FAF9F6] ring-2 ring-[#F6F4EF]"
            >
              {safeRuneCount > 99 ? '99+' : safeRuneCount}
            </span>
          )}
        </button>

        {/* Right Capsule: Armory | Bifrost + Desktop Spark Balance Chip */}
        <div className="justify-self-end flex items-center gap-2 min-w-0 max-w-full">
          <button
            type="button"
            onClick={() => setSparkModalOpen(true)}
            aria-label={`Spark Credits balance: ${formatSparkCredits(sparkBalance)}`}
            title="Bifrost Spark Credits · Claim free Spark or top up"
            className="hidden sm:inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-[12px] font-semibold tabular-nums text-[#191817] hover:bg-[#ECE9E1] transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
          >
            <Zap className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
            <span>{formatSparkCredits(sparkBalance)}</span>
          </button>

          <div
            role="tablist"
            aria-label="Forge craft kit and engines"
            className="inline-flex items-center rounded-full border border-[#E2DFD7]/80 bg-[#ECE9E1]/80 p-0.5 sm:p-1 min-w-0 max-w-full"
          >
            {RIGHT_MODES.map((option, idx) => renderModePill(option, idx + LEFT_MODES.length))}
          </div>
        </div>
      </div>

      {sparkModalOpen && (
        <SparkTopUpModal
          isOpen={sparkModalOpen}
          onClose={() => setSparkModalOpen(false)}
          onOpenByokVault={() => onModeChange('bifrost')}
        />
      )}
    </div>
  );
}
