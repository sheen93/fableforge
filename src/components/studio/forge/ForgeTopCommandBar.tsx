'use client';

import { useRef, type KeyboardEvent } from 'react';
import { Zap } from 'lucide-react';
import { OdinIrisIcon } from '@/components/studio/forge/odin/OdinIrisIcon';
import type {
  ForgeTopCommandBarProps,
  ForgeTopMode,
} from '@/lib/types/phase11-ultimate-forge-ui.types';

const MODE_OPTIONS: ReadonlyArray<{ id: ForgeTopMode; label: string }> = [
  { id: 'desk', label: 'Desk' },
  { id: 'projects', label: 'Projects' },
  { id: 'toolkit', label: 'Toolkit' },
];

export function ForgeTopCommandBar({
  activeMode,
  onModeChange,
  sparkOpen,
  onToggleSpark,
  onOpenOdin,
  odinContinuityScore = null,
  toolkitCount,
  projectCount,
}: ForgeTopCommandBarProps) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const hasScore =
    typeof odinContinuityScore === 'number' && Number.isFinite(odinContinuityScore);
  const roundedScore = hasScore ? Math.round(odinContinuityScore) : null;
  const scoreDotClass =
    hasScore && odinContinuityScore >= 75 ? 'bg-[#3B6E5C]' : 'bg-[#C84B31]';

  const getTabTitle = (mode: ForgeTopMode): string => {
    if (mode === 'projects' && typeof projectCount === 'number') {
      return `Projects (${projectCount})`;
    }
    if (mode === 'toolkit' && typeof toolkitCount === 'number') {
      return `Toolkit (${toolkitCount})`;
    }
    if (mode === 'desk') return 'Active Desk';
    return mode === 'projects' ? 'Projects' : 'Toolkit';
  };

  const getTabCount = (mode: ForgeTopMode): number | null => {
    if (mode === 'projects' && typeof projectCount === 'number') {
      return projectCount;
    }
    if (mode === 'toolkit' && typeof toolkitCount === 'number') {
      return toolkitCount;
    }
    return null;
  };

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number
  ) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % MODE_OPTIONS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + MODE_OPTIONS.length) % MODE_OPTIONS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = MODE_OPTIONS.length - 1;
    }

    if (nextIndex !== null) {
      event.preventDefault();
      const target = MODE_OPTIONS[nextIndex];
      onModeChange(target.id);
      tabRefs.current[nextIndex]?.focus();
    }
  };

  return (
    <div
      aria-label="Forge command bar"
      className="sticky top-[56px] md:top-16 z-30 -mx-4 px-3 sm:-mx-5 sm:px-4 md:mx-0 md:px-0 py-2 bg-[#F6F4EF]/95 backdrop-blur-md border-b border-[#E2DFD7]/80"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 min-w-0 max-w-full">
        <div
          role="tablist"
          aria-label="Forge workspace modes"
          className="bg-[#ECE9E1] p-[3px] rounded-full border border-[#E2DFD7]/80 inline-flex items-center min-w-0 max-w-full"
        >
          {MODE_OPTIONS.map((option, index) => {
            const isActive = activeMode === option.id;
            const desktopCount = getTabCount(option.id);
            const titleText = getTabTitle(option.id);

            return (
              <button
                key={option.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                title={titleText}
                onClick={() => onModeChange(option.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={`min-h-[36px] px-2.5 sm:px-3.5 text-[12px] sm:text-xs tracking-[-0.01em] sm:tracking-normal font-medium rounded-full transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30 ${
                  isActive
                    ? 'bg-[#FFFFFF] text-[#191817] shadow-xs'
                    : 'text-[#6E6A63] hover:text-[#191817]'
                }`}
              >
                <span>{option.label}</span>
                {desktopCount !== null ? (
                  <span
                    className={`hidden sm:inline ml-1.5 tabular-nums text-[11px] ${
                      isActive ? 'text-[#6E6A63]' : 'text-[#6E6A63]/80'
                    }`}
                  >
                    {desktopCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Quick Spark and Eye of Odin tools"
          className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] p-[3px] shadow-[0_1px_4px_rgba(25,24,23,0.05)] shrink-0"
        >
          <button
            type="button"
            onClick={onToggleSpark}
            aria-pressed={sparkOpen}
            aria-label={sparkOpen ? 'Close Quick Spark Lab' : 'Open Quick Spark Lab'}
            title="Quick Spark Lab"
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-full px-2.5 sm:px-3 text-[12px] sm:text-xs font-semibold whitespace-nowrap transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]/40 ${
              sparkOpen
                ? 'bg-[#FBF1EE] text-[#C84B31] shadow-[inset_0_0_0_1px_rgba(200,75,49,0.28)]'
                : 'text-[#191817] hover:bg-[#F6F4EF]'
            }`}
          >
            <Zap
              className="h-3.5 w-3.5 shrink-0 text-[#C84B31]"
              aria-hidden="true"
            />
            <span>Spark</span>
          </button>

          {!sparkOpen ? (
            <span
              aria-hidden="true"
              className="mx-0.5 h-4 w-px bg-[#E2DFD7]"
            />
          ) : null}

          <button
            type="button"
            onClick={onOpenOdin}
            aria-label={
              roundedScore !== null
                ? `Open Eye of Odin (Continuity score ${roundedScore})`
                : 'Open Eye of Odin'
            }
            title={
              roundedScore !== null
                ? `Eye of Odin · Continuity ${roundedScore}%`
                : 'Eye of Odin'
            }
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[#191817] px-2.5 sm:px-3.5 text-[12px] sm:text-xs font-semibold text-[#FAF9F6] shadow-xs hover:opacity-90 transition-opacity whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/40 focus-visible:ring-offset-1 focus-visible:ring-offset-[#FFFFFF]"
          >
            <OdinIrisIcon size={14} className="shrink-0 text-[#FAF9F6]" />
            <span>Odin</span>
            {hasScore ? (
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${scoreDotClass}`}
              />
            ) : null}
          </button>
        </div>
      </div>
    </div>
  );
}
