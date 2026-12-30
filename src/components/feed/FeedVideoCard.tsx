'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ChevronRight,
  Film,
  Play,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { FeedSeriesItem, ShowBible } from '@/lib/types/database.types';
import {
  formatDuration,
  getEpisodeThumbnailUrl,
  getPreviewEmbedUrl,
} from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';
import { BookmarkButton } from '@/components/social/BookmarkButton';
import { normalizeCreatorClassState } from '@/lib/constants/classes';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';

export interface FeedVideoCardProps {
  item: FeedSeriesItem;
  isActivePreview: boolean;
  isAuthenticated: boolean;
  sequenceNumber?: number;
  isLeadHero?: boolean;
  registerCardRef: (seriesId: string, node: HTMLElement | null) => void;
  onRequestPlay: (seriesId: string) => void;
  onOpenShowBible: (item: FeedSeriesItem) => void;
}

export function buildBlueprintSummary(showBible: ShowBible | null): string {
  if (!showBible) {
    return 'Production stack, character sheets & prompt ledger · Open Blueprint';
  }

  const stackNames = showBible.generation_stack
    .map((tool) => tool.tool_name.trim())
    .filter(Boolean)
    .slice(0, 2);

  const parts: string[] = [];

  if (stackNames.length > 0) {
    parts.push(stackNames.join(' + '));
  }

  const hours = showBible.human_authorship_log?.manual_inpainting_hours;
  if (typeof hours === 'number' && !Number.isNaN(hours) && hours > 0) {
    parts.push(`${hours}h Edit`);
  } else if (showBible.human_authorship_log?.nle_editor) {
    const editor = showBible.human_authorship_log.nle_editor.trim();
    if (editor && !stackNames.some((s) => s.toLowerCase() === editor.toLowerCase())) {
      parts.push(editor);
    }
  } else if (showBible.prompt_ledger.length > 0) {
    parts.push(
      `${showBible.prompt_ledger.length} ${showBible.prompt_ledger.length === 1 ? 'Prompt' : 'Prompts'}`
    );
  }

  if (parts.length === 0) {
    return 'Show Bible provenance & shot prompts · Open Blueprint';
  }

  parts.push('Open Blueprint');
  return parts.join(' · ');
}

function CharacterTurnaroundFallbackSvg() {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className="h-full w-full p-1"
    >
      {/* Front view wireframe */}
      <circle cx="12" cy="9" r="3" stroke="#6E6A63" strokeWidth="1.2" />
      <path
        d="M8.5 14.5C8.5 13.4 9.4 12.5 10.5 12.5H13.5C14.6 12.5 15.5 13.4 15.5 14.5V21H14V29.5H12.2V22H11.8V29.5H10V21H8.5V14.5Z"
        stroke="#6E6A63"
        strokeWidth="1.15"
        strokeLinejoin="round"
      />
      {/* Profile view wireframe */}
      <circle cx="25" cy="9" r="2.75" stroke="#6E6A63" strokeWidth="1.2" />
      <path
        d="M23 13C23 12.5 23.6 12.2 24.4 12.5L26.5 13.5V20.5H25.5V29.5H23.5V21H22.5V14.5L23 13Z"
        stroke="#6E6A63"
        strokeWidth="1.15"
        strokeLinejoin="round"
      />
      {/* Baseline guide */}
      <line x1="4" y1="31" x2="32" y2="31" stroke="#DCD9D0" strokeWidth="1" />
    </svg>
  );
}

interface BehindTheShotBarProps {
  item: FeedSeriesItem;
  onOpenShowBible: (item: FeedSeriesItem) => void;
}

export function BehindTheShotBar({ item, onOpenShowBible }: BehindTheShotBarProps) {
  const turnaroundImg = item.showBible?.character_sheets[0]?.turnaround_img ?? null;
  const summaryText = buildBlueprintSummary(item.showBible);

  return (
    <button
      type="button"
      onClick={() => onOpenShowBible(item)}
      aria-label={`Open Behind the Shot Blueprint for ${item.series.title}`}
      className="w-full min-h-[56px] text-left bg-white border border-[#E2DFD7] rounded-xl px-3 py-2.5 shadow-[0_2px_10px_rgba(25,24,23,0.04)] flex items-center gap-2.5 hover:border-[#DCD9D0] hover:bg-[#FAF9F6] transition-colors group"
    >
      <span className="w-9 h-9 rounded-md bg-[#ECE9E1] border border-[#E2DFD7] overflow-hidden shrink-0 flex items-center justify-center">
        <SafeImage
          src={turnaroundImg}
          alt={`${item.series.title} character turnaround`}
          className="h-full w-full object-cover"
          fallback={<CharacterTurnaroundFallbackSvg />}
        />
      </span>

      <span className="min-w-0 flex-1 flex flex-col gap-0.5">
        <span className="text-xs font-semibold text-[#191817] leading-tight">
          Behind the Shot Blueprint
        </span>
        <span className="text-[11px] leading-snug text-[#6E6A63] break-words tabular-nums">
          {summaryText}
        </span>
      </span>

      <ChevronRight
        className="h-4 w-4 text-[#6E6A63] shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#191817]"
        aria-hidden="true"
      />
    </button>
  );
}

function MicroTimelineTrack({ index }: { index: number }) {
  if (index % 2 === 0) {
    const playheadX = 24 + ((index * 23) % 64);
    return (
      <svg viewBox="0 0 120 16" preserveAspectRatio="none" className="h-4 w-full block">
        {[8, 18, 28, 38, 48, 58, 68, 78, 88, 98, 108].map((xPos, tIdx) => (
          <line
            key={xPos}
            x1={xPos}
            y1={tIdx % 2 === 0 ? 4 : 6}
            x2={xPos}
            y2={tIdx % 2 === 0 ? 12 : 10}
            stroke="#6E6A63"
            strokeOpacity="0.45"
            strokeWidth="1"
          />
        ))}
        <rect x={playheadX} y="2" width="2" height="12" rx="1" fill="#191817" />
        <circle cx={playheadX + 1} cy="2.5" r="1.5" fill="#C84B31" />
      </svg>
    );
  }

  const barHeights = [4, 7, 5, 10, 6, 8, 11, 5, 9, 4, 8, 10, 6, 7, 11, 5, 8, 6, 4];
  return (
    <svg viewBox="0 0 120 16" preserveAspectRatio="none" className="h-4 w-full block">
      {barHeights.map((height, wIdx) => {
        const xPos = 6 + wIdx * 6;
        const yPos = (16 - height) / 2;
        return (
          <rect
            key={xPos}
            x={xPos}
            y={yPos}
            width="1.5"
            height={height}
            rx="0.75"
            fill="#6E6A63"
            fillOpacity="0.55"
          />
        );
      })}
    </svg>
  );
}

export function FeedVideoCard({
  item,
  isActivePreview,
  isAuthenticated,
  sequenceNumber = 1,
  isLeadHero = false,
  registerCardRef,
  onRequestPlay,
  onOpenShowBible,
}: FeedVideoCardProps) {
  const { series, creator, episodes, leadEpisode, isBookmarked } = item;
  const [isMuted, setIsMuted] = useState(true);

  const heroThumbnailUrl = leadEpisode
    ? getEpisodeThumbnailUrl(leadEpisode) ?? series.cover_poster_url
    : series.cover_poster_url;

  const watchHref = `/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`;
  const seqLabel = String(sequenceNumber).padStart(2, '0');
  const chapterCount = episodes.length;
  const creatorClassState = normalizeCreatorClassState(creator);
  const showClassBadge =
    creatorClassState.profile_class === 'patron' ||
    creatorClassState.maker_badge_active === true;
  const TitleHeading = isLeadHero ? 'h1' : 'h2';

  return (
    <article
      ref={(node) => registerCardRef(series.id, node)}
      data-series-id={series.id}
      className="space-y-1.5 md:space-y-2.5"
    >
      {/* Living Storyboard Eyebrow Row */}
      <div className="flex items-center justify-between gap-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
          <span className="truncate text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63] tabular-nums">
            LIVING STORYBOARD · SEQUENCE {seqLabel}
          </span>
          {series.genre_tags[0] && (
            <span className="shrink-0 rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold uppercase tracking-[0.06em] text-[#191817]">
              {series.genre_tags[0]}
            </span>
          )}
        </div>

        <div className="shrink-0">
          <BookmarkButton
            seriesId={series.id}
            initialBookmarked={isBookmarked}
            isAuthenticated={isAuthenticated}
            variant="icon"
          />
        </div>
      </div>

      {/* Unified White Outer Folio Card */}
      <div className="bg-white rounded-2xl border border-[#E2DFD7] p-2 md:p-2.5 lg:p-3 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-2 md:space-y-2.5">
        {/* Top Hero Frame + Responsive Caption (stacked beneath still on < md, overlaid on md+) */}
        <div className="relative space-y-0">
          <div
            className={`relative w-full aspect-[16/10] rounded-xl bg-[#161514] overflow-hidden ${
              isLeadHero ? 'md:max-h-[460px]' : ''
            }`}
          >
            {isActivePreview && leadEpisode ? (
              <>
                <iframe
                  key={`${leadEpisode.id}-${isMuted ? 'muted' : 'unmuted'}`}
                  src={getPreviewEmbedUrl(
                    leadEpisode.video_provider,
                    leadEpisode.video_external_id,
                    isMuted
                  )}
                  title={`${series.title} — ${leadEpisode.title}`}
                  className="h-full w-full border-0"
                  allow="autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                />
                <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onRequestPlay(series.id)}
                    aria-label={`Close inline preview for ${series.title}`}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#FAF9F6]/25 bg-[#161514]/85 px-3 text-[11px] font-medium text-[#FAF9F6] backdrop-blur-md hover:bg-[#191817] transition-colors"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Close Preview</span>
                  </button>
                </div>
                <div className="absolute bottom-2.5 inset-x-2.5 z-10 flex items-center justify-between gap-2">
                  <Link
                    href={watchHref}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#FAF9F6]/25 bg-[#161514]/85 px-3.5 text-[11px] font-medium text-[#FAF9F6] backdrop-blur-md hover:bg-[#191817] transition-colors"
                  >
                    <span aria-hidden="true">▶</span>
                    <span>Open Theater</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => setIsMuted((prev) => !prev)}
                    aria-label={isMuted ? 'Unmute preview' : 'Mute preview'}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#FAF9F6]/25 bg-[#161514]/85 text-[#FAF9F6] backdrop-blur-md hover:bg-[#191817] transition-colors"
                  >
                    {isMuted ? (
                      <VolumeX className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </>
            ) : (
              <>
                <SafeImage
                  src={heroThumbnailUrl}
                  alt={series.title}
                  loading={sequenceNumber === 1 ? 'eager' : 'lazy'}
                  className="h-full w-full object-cover"
                  fallback={
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#161514] p-6 text-center">
                      <Film className="h-9 w-9 text-[#FAF9F6]/45" aria-hidden="true" />
                      <span className="font-serif text-base text-[#FAF9F6]/80">
                        {series.title}
                      </span>
                    </div>
                  }
                />

                <div
                  className="pointer-events-none hidden md:block absolute inset-0 bg-gradient-to-t from-[#161514]/90 via-[#161514]/25 to-transparent"
                  aria-hidden="true"
                />

                {leadEpisode && (
                  <button
                    type="button"
                    onClick={() => onRequestPlay(series.id)}
                    aria-label={`Play inline muted preview for ${series.title}`}
                    className="absolute top-2.5 right-2.5 z-10 inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#FAF9F6]/20 bg-[#191817] px-3 text-[11px] font-medium text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
                  >
                    <Play className="h-3 w-3 fill-current" aria-hidden="true" />
                    <span>Preview</span>
                  </button>
                )}
              </>
            )}
          </div>

          {!isActivePreview && (
            <div className="px-0.5 pt-2 pb-0.5 md:p-0 md:absolute md:inset-x-4 md:bottom-3.5 md:z-10 flex flex-col gap-1.5 md:flex-row md:flex-wrap md:items-end md:justify-between md:gap-2.5">
              <div className="min-w-0 flex-1 space-y-0.5 md:space-y-1">
                <Link href={watchHref} className="inline-flex min-h-[44px] items-center group/title">
                  <TitleHeading className="font-serif text-[22px] sm:text-[26px] font-medium tracking-[-0.015em] text-[#191817] md:text-[#FAF9F6] leading-tight group-hover/title:underline decoration-[#191817]/40 md:decoration-[#FAF9F6]/50 underline-offset-4">
                    {series.title}
                  </TitleHeading>
                </Link>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs leading-snug text-[#6E6A63] md:text-[#FAF9F6]/90">
                  <span>
                    Directed by{' '}
                    <Link
                      href={`/creator/${creator.handle}`}
                      className="inline-flex min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 items-center font-medium text-[#191817] md:text-[#FAF9F6] underline decoration-[#191817]/30 md:decoration-[#FAF9F6]/35 underline-offset-2 hover:decoration-[#191817] md:hover:decoration-[#FAF9F6]"
                    >
                      {creator.display_name}
                    </Link>{' '}
                    · {chapterCount} {chapterCount === 1 ? 'Chapter' : 'Chapters'}
                  </span>
                  {showClassBadge && (
                    <ClassBadgePill
                      creator={creator}
                      size="sm"
                      showLevelNumber={false}
                    />
                  )}
                  {series.usco_human_authorship_verified && (
                    <span
                      title="USCO Human-Guided Provenance Verified"
                      className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[11px] font-semibold text-[#3B6E5C]"
                    >
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                      <span>USCO</span>
                    </span>
                  )}
                </div>
              </div>

              <Link
                href={watchHref}
                className="shrink-0 inline-flex min-h-[44px] w-full md:w-auto items-center justify-center gap-1.5 rounded-full bg-[#191817] md:bg-[#161514]/85 md:border md:border-[#FAF9F6]/20 px-4 py-1.5 text-[11px] font-semibold leading-none text-[#FAF9F6] tabular-nums shadow-sm hover:opacity-90 md:hover:bg-[#191817] transition-all whitespace-nowrap"
              >
                <span aria-hidden="true">▶</span>
                <span>
                  Play Sequence
                  {leadEpisode ? ` · ${formatDuration(leadEpisode.duration_seconds)}` : ''}
                </span>
              </Link>
            </div>
          )}
        </div>

        {/* Attached 35mm Chapter Strip Inside the Same White Folio Card */}
        {episodes.length > 0 ? (
          <div
            aria-label={`${series.title} 35mm chapter strip`}
            className="flex items-stretch gap-2 overflow-x-auto no-scrollbar snap-x"
          >
            {episodes.map((ep, epIdx) => {
              const epThumb = getEpisodeThumbnailUrl(ep) ?? series.cover_poster_url;
              const epCode = String(ep.episode_number).padStart(2, '0');
              return (
                <Link
                  key={ep.id}
                  href={`/series/${series.slug}?ep=${ep.episode_number}`}
                  className="snap-start shrink-0 w-[114px] sm:w-[144px] rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] overflow-hidden flex flex-col hover:border-[#191817]/40 transition-colors group"
                >
                  {/* Top 7-Sprocket 35mm Perforation Band */}
                  <div
                    className="bg-[#ECE9E1] border-b border-[#E2DFD7] px-1.5 py-1 flex items-center justify-between"
                    aria-hidden="true"
                  >
                    {Array.from({ length: 7 }).map((_, holeIdx) => (
                      <span
                        key={holeIdx}
                        className="w-[4px] h-[5px] rounded-[1px] bg-[#F6F4EF] border border-[#DCD9D0]"
                      />
                    ))}
                  </div>

                  {/* Episode Thumbnail + Metadata */}
                  <div className="p-1.5 flex flex-col gap-1 flex-1">
                    <div className="w-full aspect-[16/9] rounded-md overflow-hidden bg-[#161514]">
                      <SafeImage
                        src={epThumb}
                        alt={`${epCode} ${ep.title}`}
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        fallback={
                          <div className="flex h-full w-full items-center justify-center bg-[#161514] text-[#FAF9F6]/45">
                            <Film className="h-4 w-4" aria-hidden="true" />
                          </div>
                        }
                      />
                    </div>
                    <div className="flex flex-col gap-0.5 flex-1">
                      <span className="text-[11px] leading-tight font-semibold text-[#191817] line-clamp-2">
                        {epCode} {ep.title}
                      </span>
                      <span className="mt-auto text-[11px] leading-tight text-[#6E6A63] tabular-nums">
                        {ep.aspect_ratio} · {formatDuration(ep.duration_seconds)}
                      </span>
                    </div>
                  </div>

                  {/* Bottom 16px Micro-Timeline Ruler / Waveform SVG Track */}
                  <div
                    className="h-4 bg-[#ECE9E1] border-t border-[#E2DFD7] flex items-center overflow-hidden"
                    aria-hidden="true"
                  >
                    <MicroTimelineTrack index={epIdx} />
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-dashed border-[#DCD9D0] bg-[#F6F4EF] px-4 py-3 flex items-center justify-between gap-3">
            <span className="text-xs text-[#6E6A63]">
              No episodes published to this sequence strip yet.
            </span>
            <Link
              href={watchHref}
              className="inline-flex min-h-[44px] items-center text-[11px] font-medium text-[#191817] underline underline-offset-4"
            >
              Inspect Series
            </Link>
          </div>
        )}
      </div>

      {/* Behind the Shot Blueprint Bar (Directly Under Folio Card) */}
      <BehindTheShotBar item={item} onOpenShowBible={onOpenShowBible} />
    </article>
  );
}
