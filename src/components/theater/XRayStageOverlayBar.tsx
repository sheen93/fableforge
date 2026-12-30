'use client';

import { useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clapperboard,
  FileSearch,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import type { XRayStageOverlayBarProps } from '@/lib/types/phase7-comfy-xray.types';
import { formatTimecode } from '@/lib/xray/timeline-cue-engine';

function formatCueTokenLabel(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return '';
  return cleaned
    .split(/[_-]+|\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
    .replace(/\bClose Up\b/g, 'Close-Up')
    .replace(/\bPush In\b/g, 'Push-In')
    .replace(/\bPull Out\b/g, 'Pull-Out');
}

function resolveAffiliateToolSlug(toolSlug: string): string | null {
  const normalized = toolSlug.trim().toLowerCase();
  if (!normalized) return null;
  if (normalized in AFFILIATE_TOOLS) return normalized;
  const hyphenated = normalized.replace(/_/g, '-');
  if (hyphenated in AFFILIATE_TOOLS) return hyphenated;
  return null;
}

export function XRayStageOverlayBar({
  seriesId,
  seriesSlug,
  creatorHandle,
  episodeTitle,
  episodeNumber,
  timeline,
  playbackSeconds,
  isPlaying,
  activeCue,
  onSeekToSeconds,
  onInspectShotInBible,
}: XRayStageOverlayBarProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const cues = timeline.cues;
  const activeCueIndex = activeCue
    ? cues.findIndex((cue) => cue.id === activeCue.id)
    : -1;
  const prevCue = activeCueIndex > 0 ? cues[activeCueIndex - 1] : null;
  const nextCue =
    activeCueIndex >= 0 && activeCueIndex < cues.length - 1
      ? cues[activeCueIndex + 1]
      : activeCueIndex === -1 && cues.length > 0
        ? cues[0]
        : null;
  const lastCueEnd = cues.length > 0 ? cues[cues.length - 1].end_seconds : 0;
  const safeTotalDuration = Math.max(timeline.totalDurationSeconds, lastCueEnd, 1);
  const clampedPlayback = Math.min(Math.max(0, playbackSeconds), safeTotalDuration);
  const playheadPct = Math.min(100, Math.max(0, (clampedPlayback / safeTotalDuration) * 100));

  const shotNumberPadded = activeCue
    ? String(activeCue.shot_number).padStart(2, '0')
    : '--';
  const shotTypeLabel = activeCue ? formatCueTokenLabel(activeCue.shot_type) : '';
  const cameraMotionLabel = activeCue ? formatCueTokenLabel(activeCue.camera_motion) : '';

  const shotSlateParts = [
    `Shot ${shotNumberPadded}`,
    shotTypeLabel || null,
    cameraMotionLabel || null,
  ].filter((part): part is string => Boolean(part));

  const affiliateToolSlug = activeCue
    ? resolveAffiliateToolSlug(activeCue.tool_slug)
    : null;
  const affiliateModelLabel = activeCue
    ? activeCue.model_label.trim() ||
      (affiliateToolSlug ? AFFILIATE_TOOLS[affiliateToolSlug]?.name : '') ||
      activeCue.tool_slug
    : '';
  const affiliateHref =
    activeCue && affiliateToolSlug
      ? `/api/out?tool=${encodeURIComponent(affiliateToolSlug)}&series=${encodeURIComponent(seriesSlug || seriesId)}&creator=${encodeURIComponent(creatorHandle)}&ref=xray_live`
      : null;

  const humanCraftNote = activeCue?.human_craft_note?.trim() ?? '';
  const characterNames = activeCue?.character_names ?? [];

  return (
    <section
      aria-label="Live Shot X-Ray Stage Bar"
      data-series-id={seriesId}
      className="rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_4px_20px_rgba(25,24,23,0.05)] overflow-hidden"
    >
      {/* Top Telemetry & Action Bar (Always Visible for Lean-Back Toggle) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[#FAF9F6] px-3.5 sm:px-4 py-2.5 border-b border-[#E2DFD7]/80">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            aria-expanded={isExpanded}
            aria-label={isExpanded ? 'Collapse X-Ray shot overlay' : 'Expand X-Ray shot overlay'}
            className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full px-3.5 text-xs font-semibold transition-colors ${
              isExpanded
                ? 'bg-[#191817] text-[#FAF9F6] hover:bg-[#191817]/90'
                : 'border border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                isPlaying
                  ? 'bg-[#C84B31] animate-pulse'
                  : isExpanded
                    ? 'bg-[#C84B31]'
                    : 'bg-[#6E6A63]'
              }`}
              aria-hidden="true"
            />
            <span>X-Ray</span>
            {isExpanded ? (
              <ChevronUp className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
            )}
          </button>

          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] border border-[#DCD9D0] px-3 py-1.5 text-xs font-semibold text-[#191817] tabular-nums">
            <span>{formatTimecode(clampedPlayback)}</span>
            <span className="text-[#57534E] font-normal">
              / {formatTimecode(safeTotalDuration)}
            </span>
          </div>

          {activeCue ? (
            <div className="min-w-0 flex items-center gap-1.5 text-xs font-medium text-[#191817] tabular-nums">
              <Clapperboard
                className="h-3.5 w-3.5 shrink-0 text-[#C84B31]"
                aria-hidden="true"
              />
              <span className="truncate">{shotSlateParts.join(' · ')}</span>
            </div>
          ) : (
            <span className="text-xs text-[#6E6A63] tabular-nums">
              Ep {String(episodeNumber).padStart(2, '0')} · {episodeTitle}
            </span>
          )}
        </div>

        {activeCue && (
          <div className="flex flex-wrap items-center gap-2">
            {affiliateHref ? (
              <a
                href={affiliateHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <span>Made with {affiliateModelLabel}</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              </a>
            ) : (
              <span className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3.5 text-xs font-semibold text-[#191817]">
                Made with {affiliateModelLabel}
              </span>
            )}

            <button
              type="button"
              onClick={() => onInspectShotInBible(activeCue)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/35 bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <FileSearch className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              <span>Inspect Prompt</span>
            </button>
          </div>
        )}
      </div>

      {/* Collapsible Proportional Scrubber & Shot Metadata */}
      {isExpanded && (
        <div className="px-3.5 sm:px-4 py-3 space-y-2.5 bg-white">
          {cues.length === 0 ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 text-xs text-[#6E6A63]">
              No timed shot cues logged yet for Episode {episodeNumber}. Add timestamps in Forge or
              Show Bible to enable shot-by-shot X-Ray scrubbing.
            </div>
          ) : (
            <>
              {/* Interactive Shot Scrubber Rail (>= 44px horizontally scrollable buttons + prev/next) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#6E6A63] tabular-nums">
                  <span>
                    Ep {String(episodeNumber).padStart(2, '0')} · {episodeTitle}
                  </span>
                  <span>
                    {cues.length} {cues.length === 1 ? 'Shot Cue' : 'Shot Cues'}
                  </span>
                </div>

                {/* Visual proportional progress bar */}
                <div
                  aria-hidden="true"
                  className="relative h-2.5 w-full rounded-full bg-[#ECE9E1] border border-[#DCD9D0] overflow-hidden"
                >
                  {cues.map((cue) => {
                    const leftPct = Math.min(
                      100,
                      Math.max(0, (cue.start_seconds / safeTotalDuration) * 100)
                    );
                    const rawWidthPct =
                      ((cue.end_seconds - cue.start_seconds) / safeTotalDuration) * 100;
                    const widthPct = Math.min(
                      100 - leftPct,
                      Math.max(1.25, rawWidthPct)
                    );
                    const isActive = activeCue?.id === cue.id;
                    const isPassed = clampedPlayback >= cue.end_seconds;

                    return (
                      <div
                        key={`track-${cue.id}`}
                        style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                        className={`absolute inset-y-0 border-r border-white/95 last:border-r-0 transition-colors duration-150 ${
                          isActive
                            ? 'bg-[#C84B31]'
                            : isPassed
                              ? 'bg-[#C84B31]/35'
                              : 'bg-[#ECE9E1]'
                        }`}
                      />
                    );
                  })}

                  <div
                    style={{ left: `${playheadPct}%` }}
                    className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-[#191817] z-10"
                  />
                </div>

                {/* Horizontally scrollable 44x44 cue segment buttons + prev/next shot */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!prevCue}
                    onClick={() => prevCue && onSeekToSeconds(prevCue.start_seconds)}
                    aria-label="Previous shot cue"
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-40 transition-colors"
                  >
                    <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <div
                    role="group"
                    aria-label="Episode X-Ray shot scrubber timeline"
                    className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5"
                  >
                    {cues.map((cue) => {
                      const isActive = activeCue?.id === cue.id;
                      const startFormatted = formatTimecode(cue.start_seconds);
                      const segmentLabel = `Seek to Shot ${String(cue.shot_number).padStart(2, '0')} (${startFormatted})${cue.scene_slugline ? `: ${cue.scene_slugline}` : ''}`;

                      return (
                        <button
                          key={`btn-${cue.id}`}
                          type="button"
                          onClick={() => onSeekToSeconds(cue.start_seconds)}
                          title={segmentLabel}
                          aria-label={segmentLabel}
                          aria-current={isActive ? 'step' : undefined}
                          className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-full border px-3 text-[11px] font-semibold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] ${
                            isActive
                              ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                              : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                          }`}
                        >
                          {isActive && (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-[#C84B31]"
                              aria-hidden="true"
                            />
                          )}
                          <span>S{String(cue.shot_number).padStart(2, '0')}</span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    disabled={!nextCue}
                    onClick={() => nextCue && onSeekToSeconds(nextCue.start_seconds)}
                    aria-label="Next shot cue"
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-40 transition-colors"
                  >
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Active Cue Character Chips, Human Craft Provenance & Prompt Peek */}
              {activeCue && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {activeCue.scene_slugline && (
                      <span className="text-xs font-serif font-medium text-[#191817] pr-1">
                        {activeCue.scene_slugline}
                      </span>
                    )}

                    {characterNames.length > 0 && (
                      <div
                        aria-label="Characters in frame"
                        className="flex flex-wrap items-center gap-1.5"
                      >
                        <Users
                          className="h-3.5 w-3.5 text-[#6E6A63] shrink-0"
                          aria-hidden="true"
                        />
                        {characterNames.map((name) => (
                          <span
                            key={name}
                            className="inline-flex items-center rounded-full bg-[#ECE9E1] border border-[#DCD9D0] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]"
                          >
                            {name}
                          </span>
                        ))}
                      </div>
                    )}

                    {activeCue.seed_lock && (
                      <span className="inline-flex items-center rounded-full bg-[#F1EFEA] border border-[#E2DFD7] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
                        Seed {activeCue.seed_lock}
                      </span>
                    )}
                  </div>

                  {humanCraftNote && (
                    <span
                      title={humanCraftNote}
                      className="inline-flex items-start gap-1.5 rounded-xl bg-[#E6EFEA] border border-[#3B6E5C]/25 px-3 py-1.5 text-[11px] font-medium text-[#3B6E5C] max-w-full"
                    >
                      <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="break-words leading-snug">
                        {humanCraftNote}
                      </span>
                    </span>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
