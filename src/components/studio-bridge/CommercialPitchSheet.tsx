'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FileCheck2,
  Film,
  Fingerprint,
  Layers,
  MapPin,
  Printer,
  Scale,
  Send,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SequentialPlayer } from '@/components/player/SequentialPlayer';
import { CraftComparisonSlider } from '@/components/showbible/CraftComparisonSlider';
import { SafeImage } from '@/components/ui/SafeImage';
import {
  AVAILABILITY_LABELS,
  TURNAROUND_LABELS,
  formatUsdAmount,
} from '@/lib/studio-bridge/roster-compiler';
import type { CommercialPitchSheetProps } from '@/lib/types/phase9-studio-bridge.types';
import { formatDuration, isSafeExternalHttpUrl } from '@/lib/video/providers';

const StudioBriefModal = dynamic(
  () => import('./StudioBriefModal').then((m) => m.StudioBriefModal),
  { ssr: false }
);

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'FF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function CommercialPitchSheet({
  packet,
  isOwnerOrCuratorPreview = false,
  isCurator = false,
}: CommercialPitchSheetProps) {
  const [briefModalOpen, setBriefModalOpen] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, []);

  const handleCopyPitchUrl = async () => {
    try {
      const shareUrl = `${window.location.origin}/creator/${encodeURIComponent(
        packet.handle
      )}/pitch`;
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedUrl(false);
        copyTimerRef.current = null;
      }, 2400);
    } catch (err) {
      console.warn('[CommercialPitchSheet] Failed to copy pitch URL:', err);
      setCopiedUrl(false);
    }
  };

  const availMeta = AVAILABILITY_LABELS[packet.availabilityStatus];
  const displayedComparisons = packet.craftComparisons.slice(0, 2);
  const clearanceScore = Math.min(
    100,
    Math.max(0, Math.round(packet.compliance.clearanceScore))
  );
  const clearanceStrong = clearanceScore >= 70;
  const safeYoutubeUrl = isSafeExternalHttpUrl(packet.youtubeChannelUrl)
    ? packet.youtubeChannelUrl!.trim()
    : null;
  const bioParagraphs = packet.pitchBioMarkdown
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const safeHandleSlug = encodeURIComponent(packet.handle);

  return (
    <div className="mx-auto w-full max-w-6xl px-3.5 py-3 sm:px-6 sm:py-6 lg:px-8 space-y-3 sm:space-y-6 pb-20 md:pb-12 print:max-w-none print:bg-white print:p-0 print:shadow-none print:space-y-5">
      {/* Top Action & Back Bar (hidden on print) */}
      <div className="print:hidden flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap items-center justify-between gap-2 sm:gap-3">
        <Link
          href="/roster"
          className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-3.5 sm:px-4 text-xs font-semibold text-[#191817] shadow-[0_2px_10px_rgba(25,24,23,0.04)] transition-colors hover:bg-[#ECE9E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] whitespace-nowrap"
        >
          <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="sm:hidden">Althing</span>
          <span className="hidden sm:inline">Back to The Althing</span>
        </Link>

        <div className="flex flex-nowrap shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleCopyPitchUrl}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 sm:gap-2 rounded-full border border-[#DCD9D0] bg-white px-3.5 sm:px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] whitespace-nowrap"
          >
            {copiedUrl ? (
              <>
                <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sm:hidden">Copy URL</span>
                <span className="hidden sm:inline">Copy Pitch URL</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 sm:gap-2 rounded-full border border-[#DCD9D0] bg-white px-3.5 sm:px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="sm:hidden">PDF</span>
            <span className="hidden sm:inline">Print / Save Agency PDF</span>
          </button>
        </div>
      </div>

      {/* Owner / Curator Preview Banner (hidden on print) */}
      {isOwnerOrCuratorPreview && (
        <div className="print:hidden flex items-start gap-3 rounded-2xl border border-[#C84B31]/30 bg-[#F9ECE8] px-4 py-3 text-xs leading-relaxed text-[#191817]">
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
          <p className="min-w-0">
            <span className="font-semibold text-[#A63A22]">
              Owner / Curator Preview:
            </span>{' '}
            This commercial pitch sheet is currently hidden from The Althing
            or awaiting hiring eligibility. Update visibility from Maker Hub
            when ready for studios, agencies, and private patrons.
          </p>
        </div>
      )}

      {/* Main Agency Sheet */}
      <article className="space-y-3 sm:space-y-6 print:space-y-5">
        {/* Masthead */}
        <header className="rounded-2xl sm:rounded-3xl border border-[#DCD9D0] bg-white p-3.5 sm:p-8 shadow-[0_6px_28px_rgba(25,24,23,0.05)] space-y-3 sm:space-y-6 print:rounded-none print:border-0 print:border-b-2 print:border-[#191817] print:p-0 print:pb-5 print:shadow-none">
          <div className="hidden md:flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
            <span>FableForge Althing · 1-Page Commercial Pitch Sheet</span>
            <span className="hidden print:inline tabular-nums">
              /creator/{packet.handle}/pitch
            </span>
            {!packet.schema0009Applied && (
              <span className="print:hidden rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[10px] font-semibold normal-case tracking-normal text-[#57534E]">
                Synthesized from live verified Show Bibles
              </span>
            )}
          </div>

          <div className="flex flex-col gap-3 sm:gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 flex-row items-center gap-3 sm:gap-4 sm:items-start">
              <div className="h-12 w-12 sm:h-20 sm:w-20 shrink-0 overflow-hidden rounded-xl sm:rounded-2xl border border-[#DCD9D0] bg-[#ECE9E1]">
                <SafeImage
                  src={packet.avatarUrl}
                  alt={packet.displayName}
                  loading="eager"
                  className="h-full w-full object-cover"
                  fallback={
                    <div className="flex h-full w-full items-center justify-center bg-[#ECE9E1] font-serif text-base sm:text-xl font-medium text-[#191817]">
                      {getInitials(packet.displayName)}
                    </div>
                  }
                />
              </div>

              <div className="min-w-0 space-y-0.5 sm:space-y-2">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <h1 className="font-serif text-xl sm:text-4xl font-medium tracking-[-0.025em] text-[#191817] leading-tight break-words">
                    {packet.displayName}
                  </h1>
                  <span className="text-xs sm:text-sm font-medium text-[#6E6A63]">
                    @{packet.handle}
                  </span>
                </div>

                <div className="hidden md:flex flex-wrap items-center gap-2">
                  <ClassBadgePill
                    profileClass={packet.profileClass}
                    makerLevel={packet.makerLevel}
                    makerBadgeActive={packet.makerBadgeActive}
                    size="md"
                  />

                  <span
                    className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${availMeta.badgeClass}`}
                  >
                    {availMeta.label}
                  </span>

                  <span className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3 py-1 text-xs font-medium text-[#191817]">
                    <Clock className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                    <span>{TURNAROUND_LABELS[packet.turnaroundWindow]}</span>
                  </span>
                </div>

                <p className="max-w-2xl text-xs sm:text-base leading-snug sm:leading-relaxed text-[#191817] line-clamp-1 md:line-clamp-none break-words">
                  {packet.headline}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 flex-row gap-2 sm:gap-3 lg:flex-col lg:items-end print:hidden">
              <button
                type="button"
                onClick={() => setBriefModalOpen(true)}
                className="inline-flex min-h-[44px] flex-1 sm:flex-none items-center justify-center gap-1.5 sm:gap-2 rounded-full bg-[#191817] px-4 sm:px-6 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] whitespace-nowrap"
              >
                <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">Commission Director</span>
                <span className="hidden sm:inline">Commission Director · Oathring</span>
              </button>

              <Link
                href={`/creator/${safeHandleSlug}`}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 sm:px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] whitespace-nowrap"
              >
                <span className="sm:hidden">Channel</span>
                <span className="hidden sm:inline">View Full Channel</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>

          {/* Commercial Rate & Location Strip (md+; collapsed below reel on < md) */}
          <dl className="hidden md:grid grid-cols-1 gap-3 border-t border-[#E2DFD7] pt-5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Project Minimum
              </dt>
              <dd className="mt-1 text-base font-semibold text-[#191817] tabular-nums">
                From {formatUsdAmount(packet.projectMinBudgetUsd)}
              </dd>
            </div>

            <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Day Rate Band
              </dt>
              <dd className="mt-1 text-base font-semibold text-[#191817] tabular-nums">
                {packet.dayRateMinUsd !== null
                  ? `From ${formatUsdAmount(packet.dayRateMinUsd)}/day`
                  : 'Custom Quote'}
              </dd>
            </div>

            <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Typical Turnaround
              </dt>
              <dd className="mt-1 text-sm font-semibold text-[#191817]">
                {TURNAROUND_LABELS[packet.turnaroundWindow]}
              </dd>
            </div>

            <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Location &amp; Timezone
              </dt>
              <dd className="mt-1 flex items-center gap-1.5 text-sm font-semibold text-[#191817] break-words">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <span className="min-w-0">{packet.locationTimezone}</span>
              </dd>
            </div>
          </dl>
        </header>

        {/* Flagship Reel Section (#161514 Espresso Stage Frame) */}
        <section
          aria-label="Flagship director reel"
          className="rounded-2xl sm:rounded-3xl border border-[#DCD9D0] bg-white p-3.5 sm:p-6 shadow-[0_6px_28px_rgba(25,24,23,0.05)] space-y-3 sm:space-y-4 print:break-inside-avoid print:rounded-xl print:p-4 print:shadow-none"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="min-w-0 space-y-0.5">
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#A63A22]">
                Flagship Screening Reel
              </span>
              <h2 className="font-serif text-lg font-medium text-[#191817] sm:text-2xl break-words">
                {packet.flagshipSeries?.title ?? `${packet.displayName} — Director Reel`}
              </h2>
            </div>

            {packet.flagshipSeries && (
              <Link
                href={`/series/${encodeURIComponent(packet.flagshipSeries.slug)}`}
                className="print:hidden hidden sm:inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]"
              >
                <span>Open Full Interactive Theater &amp; Live X-Ray</span>
                <ArrowRight className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              </Link>
            )}
          </div>

          {packet.reelEpisode ? (
            <>
              <div className="print:hidden rounded-2xl border border-[#DCD9D0] bg-[#ECEAE4] p-[4px]">
                <div className="rounded-xl border border-[#191817]/20 bg-[#161514] p-2 sm:p-3">
                  <SequentialPlayer
                    episodes={[packet.reelEpisode]}
                    currentIndex={0}
                    onSelectIndex={() => {}}
                    seekRequest={null}
                  />
                </div>
              </div>

              {/* Clean print replacement for embedded player */}
              <div className="hidden print:flex items-center justify-between gap-4 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] p-4">
                <div className="space-y-1">
                  <p className="font-serif text-base font-medium text-[#191817]">
                    {packet.reelEpisode.title}
                  </p>
                  <p className="text-xs text-[#6E6A63] tabular-nums">
                    Aspect Ratio {packet.reelAspectRatio}
                    {packet.reelDurationSeconds
                      ? ` · Runtime ${formatDuration(packet.reelDurationSeconds)}`
                      : ''}
                  </p>
                </div>
                {packet.flagshipSeries && (
                  <span className="text-xs font-medium text-[#191817]">
                    /series/{packet.flagshipSeries.slug}
                  </span>
                )}
              </div>
            </>
          ) : (
            <div className="rounded-2xl border border-[#DCD9D0] bg-[#ECEAE4] p-[4px]">
              <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-[#191817]/20 bg-[#161514] sm:aspect-[21/9]">
                <SafeImage
                  src={packet.flagshipSeries?.coverPosterUrl ?? null}
                  alt={packet.flagshipSeries?.title ?? 'Flagship showcase frame'}
                  className="h-full w-full object-cover opacity-80"
                  fallback={
                    <div className="flex h-full w-full flex-col items-center justify-center gap-3 px-6 text-center">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[#FAF9F6]/20 bg-[#FAF9F6]/10 text-[#FAF9F6]">
                        <Film className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <div className="max-w-lg space-y-1.5">
                        <p className="font-serif text-xl font-medium text-[#FAF9F6] sm:text-2xl">
                          {packet.flagshipSeries?.title ??
                            `${packet.displayName} Showcase`}
                        </p>
                        {packet.flagshipSeries?.logline && (
                          <p className="text-xs leading-relaxed text-[#FAF9F6]/75 sm:text-sm">
                            {packet.flagshipSeries.logline}
                          </p>
                        )}
                      </div>
                    </div>
                  }
                />

                <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-between gap-2 bg-gradient-to-t from-[#161514]/95 via-[#161514]/55 to-transparent p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-[#FAF9F6]/25 bg-[#161514]/85 px-2.5 py-1 text-[11px] font-semibold text-[#FAF9F6] tabular-nums">
                      Aspect {packet.reelAspectRatio}
                    </span>
                    {packet.reelDurationSeconds !== null && (
                      <span className="rounded-full border border-[#FAF9F6]/20 bg-[#161514]/85 px-2.5 py-1 text-[11px] font-medium text-[#FAF9F6]/85 tabular-nums">
                        {formatDuration(packet.reelDurationSeconds)}
                      </span>
                    )}
                  </div>
                  {packet.flagshipSeries?.uscoVerified && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/40 bg-[#E6EFEA]/95 px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      USCO Dossier Verified
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}

          {packet.flagshipSeries && (
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#6E6A63]">
              <p className="min-w-0 max-w-3xl leading-relaxed break-words">
                {packet.flagshipSeries.logline}
              </p>
              <Link
                href={`/series/${encodeURIComponent(packet.flagshipSeries.slug)}`}
                className="print:hidden inline-flex min-h-[44px] items-center gap-1 px-2 text-xs font-semibold text-[#A63A22] hover:underline"
              >
                <span>Inspect Full Series</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>
          )}
        </section>

        {/* Mobile collapsed Rates, Availability & Clearance Preamble */}
        <details className="print:hidden md:hidden group rounded-2xl border border-[#DCD9D0] bg-white px-4 py-1 shadow-[0_2px_12px_rgba(25,24,23,0.04)]">
          <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-3 text-xs font-semibold text-[#191817]">
            <span>Rates, Availability &amp; Clearance Summary</span>
            <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
              {clearanceScore}/100
            </span>
          </summary>
          <div className="space-y-3 border-t border-[#E2DFD7] pb-4 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <ClassBadgePill
                profileClass={packet.profileClass}
                makerLevel={packet.makerLevel}
                makerBadgeActive={packet.makerBadgeActive}
                size="md"
              />
              <span
                className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${availMeta.badgeClass}`}
              >
                {availMeta.label}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3 py-1 text-xs font-medium text-[#191817]">
                <Clock className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>{TURNAROUND_LABELS[packet.turnaroundWindow]}</span>
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-2.5">
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Project Minimum
                </dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#191817] tabular-nums">
                  From {formatUsdAmount(packet.projectMinBudgetUsd)}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Day Rate Band
                </dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#191817] tabular-nums">
                  {packet.dayRateMinUsd !== null
                    ? `From ${formatUsdAmount(packet.dayRateMinUsd)}/day`
                    : 'Custom Quote'}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Turnaround
                </dt>
                <dd className="mt-0.5 text-xs font-semibold text-[#191817]">
                  {TURNAROUND_LABELS[packet.turnaroundWindow]}
                </dd>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-2.5">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Location
                </dt>
                <dd className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-[#191817] break-words">
                  <MapPin className="h-3 w-3 shrink-0 text-[#C84B31]" aria-hidden="true" />
                  <span className="min-w-0">{packet.locationTimezone}</span>
                </dd>
              </div>
            </dl>
          </div>
        </details>

        {/* Visual Human-Craft Verification */}
        {displayedComparisons.length > 0 && (
          <section
            aria-label="Visual human-craft verification"
            className="rounded-3xl border border-[#DCD9D0] bg-white p-5 sm:p-6 shadow-[0_6px_28px_rgba(25,24,23,0.05)] space-y-4 print:break-inside-avoid print:rounded-xl print:p-4 print:shadow-none"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal
                  className="h-4 w-4 text-[#C84B31]"
                  aria-hidden="true"
                />
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  Visual Human-Craft Verification
                </h2>
              </div>
              <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                Raw AI Base vs. Human Crafted Final
              </span>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {displayedComparisons.map((comparison) => (
                <CraftComparisonSlider
                  key={comparison.id}
                  comparison={comparison}
                  compact
                />
              ))}
            </div>
          </section>
        )}

        {/* Two-Column Agency Ledger */}
        <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Left Column: Director Profile & Production Spec */}
          <div className="flex min-w-0 flex-col gap-5 rounded-3xl border border-[#DCD9D0] bg-white p-5 sm:p-6 shadow-[0_4px_24px_rgba(25,24,23,0.05)] print:rounded-xl print:p-4 print:shadow-none print:break-inside-avoid">
            <div className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
                Director Bio &amp; Commercial Approach
              </h2>
              <div className="space-y-2.5 text-sm leading-relaxed text-[#191817]">
                {bioParagraphs.map((paragraph, idx) => (
                  <p key={idx} className="break-words">
                    {paragraph}
                  </p>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 border-t border-[#E2DFD7] pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
                Commercial Specialties
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {packet.commercialSpecialties.map((specialty) => (
                  <span
                    key={specialty}
                    className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 py-1 text-xs font-medium text-[#191817]"
                  >
                    {specialty}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-2.5 border-t border-[#E2DFD7] pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
                Verified AI &amp; NLE Tool Stack
              </h3>
              <div className="flex flex-wrap gap-1.5">
                {packet.verifiedToolStack.map((tool) => (
                  <span
                    key={tool}
                    className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-xs font-medium text-[#191817]"
                  >
                    {tool}
                  </span>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 border-t border-[#E2DFD7] pt-4 sm:grid-cols-2">
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 space-y-2">
                <span className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Deliverable Aspect Ratios
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {packet.deliverableFormats.map((ratio) => (
                    <span
                      key={ratio}
                      className="rounded-md border border-[#DCD9D0] bg-white px-2.5 py-0.5 text-xs font-semibold text-[#191817] tabular-nums"
                    >
                      {ratio}
                    </span>
                  ))}
                </div>
              </div>

              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 space-y-1.5">
                <span className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  <Layers className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  <span>.OTIO / Resolve XML Stems</span>
                </span>
                <p
                  className={`text-xs font-semibold ${
                    packet.compliance.offersNleStems
                      ? 'text-[#3B6E5C]'
                      : 'text-[#6E6A63]'
                  }`}
                >
                  {packet.compliance.offersNleStems
                    ? 'Included / Available on Request'
                    : 'Flat Master Delivery Only'}
                </p>
              </div>
            </div>

            {packet.notableCredits.length > 0 && (
              <div className="space-y-2 border-t border-[#E2DFD7] pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
                  Notable Credits
                </h3>
                <ul className="space-y-1.5 text-sm text-[#191817]">
                  {packet.notableCredits.map((credit) => (
                    <li key={credit} className="flex items-start gap-2">
                      <CheckCircle2
                        className="mt-1 h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                        aria-hidden="true"
                      />
                      <span className="min-w-0 break-words">{credit}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {(packet.xHandle || safeYoutubeUrl) && (
              <div className="print:hidden mt-auto flex flex-wrap gap-2 border-t border-[#E2DFD7] pt-4">
                {packet.xHandle && (
                  <a
                    href={`https://x.com/${encodeURIComponent(
                      packet.xHandle.replace(/^@+/, '')
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1]"
                  >
                    <span>@{packet.xHandle.replace(/^@+/, '')} on X</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}

                {safeYoutubeUrl && (
                  <a
                    href={safeYoutubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1]"
                  >
                    <span>YouTube Channel</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Right Column: USCO & EU AI Act Article 50 Clearance Summary */}
          <div className="flex min-w-0 flex-col gap-5 rounded-3xl border border-[#DCD9D0] bg-white p-5 sm:p-6 shadow-[0_4px_24px_rgba(25,24,23,0.05)] print:rounded-xl print:p-4 print:shadow-none print:break-inside-avoid">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#3B6E5C]">
                    <Scale className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clearance &amp; Legal Readiness</span>
                  </span>
                  <h2 className="font-serif text-xl font-medium text-[#191817]">
                    USCO &amp; EU AI Act Article 50 Summary
                  </h2>
                </div>

                <span
                  className={`inline-flex shrink-0 items-center rounded-full border px-3 py-1 text-xs font-semibold tabular-nums ${
                    clearanceStrong
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                  }`}
                >
                  {clearanceScore} / 100
                </span>
              </div>

              {/* Progress bar */}
              <div className="space-y-1.5">
                <div
                  role="progressbar"
                  aria-label="Clearance readiness score"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={clearanceScore}
                  className="h-2.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]"
                >
                  <div
                    className={`h-full rounded-full transition-all ${
                      clearanceStrong ? 'bg-[#3B6E5C]' : 'bg-[#C84B31]'
                    }`}
                    style={{ width: `${clearanceScore}%` }}
                  />
                </div>
                <p className="text-[11px] text-[#6E6A63]">
                  Composite score aggregating verified Show Bibles, logged human
                  authorship hours, visual craft proofs, and compliance attestations.
                </p>
              </div>
            </div>

            {/* Counter Cards */}
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  USCO Series
                </dt>
                <dd className="mt-1 text-lg font-semibold text-[#191817] tabular-nums">
                  {packet.compliance.uscoVerifiedSeriesCount}
                </dd>
              </div>

              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  Show Bibles
                </dt>
                <dd className="mt-1 text-lg font-semibold text-[#191817] tabular-nums">
                  {packet.compliance.showBibleCount}
                </dd>
              </div>

              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  Craft Hours
                </dt>
                <dd className="mt-1 text-lg font-semibold text-[#191817] tabular-nums">
                  {packet.compliance.totalLoggedCraftHours}h
                </dd>
              </div>
            </dl>

            {/* Attestation Seals */}
            <ul className="space-y-2 border-t border-[#E2DFD7] pt-4 text-xs">
              <li className="flex items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <span className="flex min-w-0 items-center gap-2 font-medium text-[#191817]">
                  <Fingerprint
                    className="h-4 w-4 shrink-0 text-[#3B6E5C]"
                    aria-hidden="true"
                  />
                  <span className="min-w-0">Clean IP &amp; Likeness Attestation</span>
                </span>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    packet.compliance.likenessIpCleanAttested
                      ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'bg-[#ECE9E1] text-[#57534E]'
                  }`}
                >
                  {packet.compliance.likenessIpCleanAttested ? 'Attested' : 'Pending'}
                </span>
              </li>

              <li className="flex items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <span className="flex min-w-0 items-center gap-2 font-medium text-[#191817]">
                  <FileCheck2
                    className="h-4 w-4 shrink-0 text-[#3B6E5C]"
                    aria-hidden="true"
                  />
                  <span className="min-w-0">EU AI Act Art. 50 Manifest</span>
                </span>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    packet.compliance.euArt50Ready
                      ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'bg-[#ECE9E1] text-[#57534E]'
                  }`}
                >
                  {packet.compliance.euArt50Ready ? 'Ready' : 'On Request'}
                </span>
              </li>

              <li className="flex items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <span className="flex min-w-0 items-center gap-2 font-medium text-[#191817]">
                  <Layers
                    className="h-4 w-4 shrink-0 text-[#C84B31]"
                    aria-hidden="true"
                  />
                  <span className="min-w-0">DaVinci / .OTIO NLE Stem Handoff</span>
                </span>
                <span
                  className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    packet.compliance.offersNleStems
                      ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'bg-[#ECE9E1] text-[#57534E]'
                  }`}
                >
                  {packet.compliance.offersNleStems ? 'Offered' : 'Master Only'}
                </span>
              </li>
            </ul>

            {/* Printable Provenance Dossiers */}
            <div className="space-y-3 border-t border-[#E2DFD7] pt-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
                  Printable Provenance Dossiers ({packet.seriesDossiers.length})
                </h3>
              </div>

              {packet.seriesDossiers.length === 0 ? (
                <p className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 text-xs text-[#6E6A63]">
                  No published series dossiers linked to this director profile yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {packet.seriesDossiers.map((dossier) => {
                    const certHref = `/series/${encodeURIComponent(
                      dossier.slug
                    )}/certificate`;
                    return (
                      <div
                        key={dossier.seriesId}
                        className="flex flex-col gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-serif text-base font-medium text-[#191817] break-words">
                              {dossier.title}
                            </span>
                            {dossier.uscoVerified && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                                <ShieldCheck
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                USCO
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                            {dossier.formatType} · {dossier.primaryAspectRatio} ·{' '}
                            {dossier.episodeCount}{' '}
                            {dossier.episodeCount === 1 ? 'Ep' : 'Eps'}
                            {dossier.hasShowBible ? ' · Show Bible Linked' : ''}
                          </p>
                        </div>

                        <Link
                          href={certHref}
                          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]"
                        >
                          <FileCheck2 className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                          <span>USCO Dossier</span>
                        </Link>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Bottom CTA Strip (hidden on print) */}
        <footer className="print:hidden flex flex-col gap-4 rounded-3xl border border-[#DCD9D0] bg-[#ECE9E1] p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="min-w-0 space-y-1">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              Ready to commission {packet.displayName} via Oathring?
            </h2>
            <p className="text-xs leading-relaxed text-[#57534E]">
              Send your scope, deliverables, and clearance checklist directly for
              curator triage and fast dispatch — for studios, agencies, and private patrons.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setBriefModalOpen(true)}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]"
          >
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Commission Director · Oathring</span>
          </button>
        </footer>
      </article>

      <StudioBriefModal
        open={briefModalOpen}
        onClose={() => setBriefModalOpen(false)}
        isCurator={isCurator}
        targetCreator={{
          id: packet.creatorId,
          handle: packet.handle,
          displayName: packet.displayName,
          headline: packet.headline,
        }}
      />
    </div>
  );
}

export default CommercialPitchSheet;
