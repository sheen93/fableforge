'use client';

import { useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  ArrowUpRight,
  Clock,
  Film,
  Fingerprint,
  Layers,
  RotateCcw,
  Scale,
  Search,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';
import {
  AVAILABILITY_LABELS,
  TURNAROUND_LABELS,
  formatUsdAmount,
} from '@/lib/studio-bridge/roster-compiler';
import type {
  RosterTurnaroundWindow,
  StudioBriefModalProps,
  StudioRosterCardViewModel,
  StudioRosterDirectoryProps,
} from '@/lib/types/phase9-studio-bridge.types';

const StudioBriefModal = dynamic(
  () => import('./StudioBriefModal').then((m) => m.StudioBriefModal),
  { ssr: false }
);

const SPECIALTY_FILTERS = [
  'All',
  'Spec Ad & Commercial',
  'Documentary',
  'Architecture & Design',
  'Science & Tech',
  'Educational & Explainer',
  'Drama',
  'Sci-Fi',
  'Music Video',
] as const;

const TOOL_FILTERS = [
  'Kling',
  'Higgsfield',
  'Veo / Flow',
  'Runway',
  'Luma',
  'ComfyUI',
  'ElevenLabs',
] as const;

const MAX_BUDGET_OPTIONS: Array<{ label: string; value: string }> = [
  { label: 'Any Starting Budget', value: '' },
  { label: 'Up to $2,500', value: '2500' },
  { label: 'Up to $5,000', value: '5000' },
  { label: 'Up to $10,000', value: '10000' },
  { label: 'Up to $15,000', value: '15000' },
  { label: 'Up to $25,000', value: '25000' },
];

const TURNAROUND_OPTIONS = Object.entries(TURNAROUND_LABELS) as Array<
  [RosterTurnaroundWindow, string]
>;

function matchesToolFilter(cardTools: string[], selectedTool: string): boolean {
  const target = selectedTool.trim().toLowerCase();
  const tokens = target
    .split(/[/,&]+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 3);

  return cardTools.some((rawTool) => {
    const candidate = rawTool.trim().toLowerCase();
    if (candidate === target || candidate.includes(target)) return true;
    return tokens.some((token) => candidate.includes(token));
  });
}

function getCreatorInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'FF';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function StudioRosterDirectory({
  initialCards,
  schema0009Applied,
  isCurator = false,
}: StudioRosterDirectoryProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSpecialty, setSelectedSpecialty] = useState<string>('All');
  const [selectedTools, setSelectedTools] = useState<string[]>([]);
  const [selectedTurnaround, setSelectedTurnaround] = useState<string>('');
  const [maxBudget, setMaxBudget] = useState<string>('');
  const [availableOnly, setAvailableOnly] = useState(false);
  const [moreFiltersOpen, setMoreFiltersOpen] = useState(false);

  const [briefModalOpen, setBriefModalOpen] = useState(false);
  const [targetCreator, setTargetCreator] =
    useState<StudioBriefModalProps['targetCreator']>(null);

  const toggleTool = (tool: string) => {
    setSelectedTools((prev) =>
      prev.includes(tool) ? prev.filter((item) => item !== tool) : [...prev, tool]
    );
  };

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedSpecialty('All');
    setSelectedTools([]);
    setSelectedTurnaround('');
    setMaxBudget('');
    setAvailableOnly(false);
  };

  const openOpenGuildBrief = () => {
    setTargetCreator(null);
    setBriefModalOpen(true);
  };

  const openDirectBrief = (card: StudioRosterCardViewModel) => {
    setTargetCreator({
      id: card.creatorId,
      handle: card.handle,
      displayName: card.displayName,
      headline: card.headline,
    });
    setBriefModalOpen(true);
  };

  const filteredCards = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const maxBudgetNum = maxBudget ? Number(maxBudget) : null;

    return initialCards.filter((card) => {
      if (availableOnly && card.availabilityStatus !== 'open_for_briefs') {
        return false;
      }

      if (selectedTurnaround && card.turnaroundWindow !== selectedTurnaround) {
        return false;
      }

      if (
        maxBudgetNum !== null &&
        Number.isFinite(maxBudgetNum) &&
        card.projectMinBudgetUsd > maxBudgetNum
      ) {
        return false;
      }

      if (selectedSpecialty !== 'All') {
        const target = selectedSpecialty.toLowerCase();
        const hasSpecialty = card.commercialSpecialties.some((spec) => {
          const normalized = spec.toLowerCase();
          return normalized === target || normalized.includes(target);
        });
        if (!hasSpecialty) return false;
      }

      if (selectedTools.length > 0) {
        const matchesAllTools = selectedTools.every((tool) =>
          matchesToolFilter(card.verifiedToolStack, tool)
        );
        if (!matchesAllTools) return false;
      }

      if (query) {
        const haystack = [
          card.displayName,
          card.handle,
          card.headline,
          card.flagshipSeriesTitle ?? '',
          card.locationTimezone,
          ...card.commercialSpecialties,
          ...card.verifiedToolStack,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  }, [
    initialCards,
    searchQuery,
    selectedSpecialty,
    selectedTools,
    selectedTurnaround,
    maxBudget,
    availableOnly,
  ]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    selectedSpecialty !== 'All' ||
    selectedTools.length > 0 ||
    selectedTurnaround !== '' ||
    maxBudget !== '' ||
    availableOnly;

  const secondaryFilterCount =
    (selectedTurnaround !== '' ? 1 : 0) +
    (maxBudget !== '' ? 1 : 0) +
    (availableOnly ? 1 : 0);

  return (
    <div className="mx-auto w-full max-w-7xl px-4 py-4 sm:px-6 sm:py-6 lg:px-8 space-y-4 sm:space-y-6 pb-20 md:pb-12">
      {/* Editorial Hero */}
      <section className="rounded-3xl border border-[#DCD9D0] bg-white p-4 sm:p-8 shadow-[0_6px_28px_rgba(25,24,23,0.05)] space-y-3 sm:space-y-6">
        <div className="flex flex-col gap-3 sm:gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-3xl space-y-1.5 sm:space-y-3">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#A63A22]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>The Althing · Hiring Assembly</span>
            </div>

            <h1 className="font-serif text-2xl font-medium tracking-[-0.025em] text-[#191817] leading-tight text-balance sm:text-5xl">
              The Althing · Hire Verified AI Directors
            </h1>

            <p className="text-xs leading-relaxed text-[#6E6A63] sm:text-base">
              For studios, agencies, and private patrons — hire verified AI directors
              with published Show Bibles, authorship dossiers, and edit-ready DaVinci
              Resolve / .OTIO deliverables.
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={openOpenGuildBrief}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] sm:w-auto"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Post Open Project Brief</span>
            </button>
          </div>
        </div>

        {/* 3-Pillar Trust Strip (compact icon+label bar on < md, full cards on md+) */}
        <div className="grid grid-cols-3 gap-2 border-t border-[#E2DFD7] pt-3 md:gap-3 md:pt-5">
          <div className="flex min-w-0 flex-col items-center gap-1.5 rounded-2xl border border-[#E2DFD7] bg-[#FAF9F6] p-2 text-center md:flex-row md:items-start md:gap-3 md:p-3.5 md:text-left">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA] text-[#3B6E5C] md:h-9 md:w-9">
              <Fingerprint className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-semibold leading-tight text-[#191817] md:text-xs">
                <span className="md:hidden">USCO Proofs</span>
                <span className="hidden md:inline">Cryptographic USCO Authorship</span>
              </p>
              <p className="hidden text-[11px] leading-relaxed text-[#6E6A63] md:block">
                SHA-256 fingerprints linking prompts, human edits, and Show Bible records.
              </p>
            </div>
          </div>

          <div className="flex min-w-0 flex-col items-center gap-1.5 rounded-2xl border border-[#E2DFD7] bg-[#FAF9F6] p-2 text-center md:flex-row md:items-start md:gap-3 md:p-3.5 md:text-left">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA] text-[#3B6E5C] md:h-9 md:w-9">
              <Scale className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-semibold leading-tight text-[#191817] md:text-xs">
                <span className="md:hidden">EU Art. 50</span>
                <span className="hidden md:inline">EU AI Act Art. 50 Ready</span>
              </p>
              <p className="hidden text-[11px] leading-relaxed text-[#6E6A63] md:block">
                Model provenance manifests and synthetic media disclosures packaged per project.
              </p>
            </div>
          </div>

          <div className="flex min-w-0 flex-col items-center gap-1.5 rounded-2xl border border-[#E2DFD7] bg-[#FAF9F6] p-2 text-center md:flex-row md:items-start md:gap-3 md:p-3.5 md:text-left">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#C84B31]/25 bg-[#F9ECE8] text-[#C84B31] md:h-9 md:w-9">
              <Layers className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 space-y-0.5">
              <p className="text-[11px] font-semibold leading-tight text-[#191817] md:text-xs">
                <span className="md:hidden">NLE Stems</span>
                <span className="hidden md:inline">DaVinci / .OTIO NLE Stems</span>
              </p>
              <p className="hidden text-[11px] leading-relaxed text-[#6E6A63] md:block">
                Agency-friendly finishing timelines, clean plates, and separated audio beds.
              </p>
            </div>
          </div>
        </div>
      </section>

      {!schema0009Applied && isCurator && (
        <div className="flex items-start gap-3 rounded-2xl border border-[#DCD9D0] bg-[#ECE9E1] px-4 py-3 text-xs leading-relaxed text-[#191817]">
          <ShieldCheck
            className="mt-0.5 h-4 w-4 shrink-0 text-[#3B6E5C]"
            aria-hidden="true"
          />
          <p className="min-w-0">
            <span className="font-semibold">Live Showcase Synthesis:</span>{' '}
            These roster cards are synthesized live from verified FableForge creators
            and Show Bibles. Custom director rate cards, headline overrides, and
            live brief routing activate automatically when migration{' '}
            <span className="font-semibold">0009</span> is applied.
          </p>
        </div>
      )}

      {/* Filter Bar */}
      <section
        aria-label="Filter director roster"
        className="rounded-2xl border border-[#E2DFD7] bg-white p-3 sm:p-5 shadow-[0_2px_16px_rgba(25,24,23,0.04)] space-y-2.5 sm:space-y-4"
      >
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-12 md:gap-3">
          {/* Search + Mobile More Filters Toggle */}
          <div className="flex min-w-0 items-center gap-2 md:col-span-5">
            <div className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search director, film, tool, or timezone…"
                aria-label="Search filmmaker roster"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] pl-10 pr-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              aria-expanded={moreFiltersOpen}
              onClick={() => setMoreFiltersOpen((prev) => !prev)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors md:hidden focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] ${
                moreFiltersOpen || secondaryFilterCount > 0
                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                  : 'border-[#DCD9D0] bg-[#F1EFEA] text-[#191817] hover:bg-[#ECE9E1]'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>More Filters</span>
              {secondaryFilterCount > 0 && (
                <span className="rounded-full bg-[#FAF9F6]/20 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums">
                  {secondaryFilterCount}
                </span>
              )}
            </button>
          </div>

          {/* Secondary Filters: collapsible on < md, always inline on md+ */}
          <div
            className={
              moreFiltersOpen
                ? 'grid grid-cols-1 gap-2.5 sm:grid-cols-3 md:contents'
                : 'hidden md:contents'
            }
          >
            {/* Turnaround */}
            <div className="min-w-0 md:col-span-3">
              <select
                value={selectedTurnaround}
                onChange={(event) => setSelectedTurnaround(event.target.value)}
                aria-label="Filter by turnaround window"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base md:text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                <option value="">All Turnarounds</option>
                {TURNAROUND_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            {/* Max Starting Budget */}
            <div className="min-w-0 md:col-span-2">
              <select
                value={maxBudget}
                onChange={(event) => setMaxBudget(event.target.value)}
                aria-label="Filter by maximum starting budget"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base md:text-xs font-medium text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                {MAX_BUDGET_OPTIONS.map((option) => (
                  <option key={option.label} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Available Now Toggle */}
            <div className="min-w-0 md:col-span-2">
              <button
                type="button"
                aria-pressed={availableOnly}
                onClick={() => setAvailableOnly((prev) => !prev)}
                className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] ${
                  availableOnly
                    ? 'border-[#3B6E5C] bg-[#3B6E5C] text-[#FAF9F6]'
                    : 'border-[#DCD9D0] bg-[#F1EFEA] text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    availableOnly ? 'bg-[#E6EFEA]' : 'bg-[#3B6E5C]'
                  }`}
                  aria-hidden="true"
                />
                <span>Available Now</span>
              </button>
            </div>
          </div>
        </div>

        {/* Specialty Chips */}
        <div className="space-y-1.5 md:space-y-2">
          <span className="sr-only text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6E6A63] md:not-sr-only md:block">
            Specialty
          </span>
          <div className="flex flex-nowrap gap-2 overflow-x-auto no-scrollbar md:flex-wrap md:overflow-visible">
            {SPECIALTY_FILTERS.map((specialty) => {
              const active = selectedSpecialty === specialty;
              return (
                <button
                  key={specialty}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedSpecialty(specialty)}
                  className={`inline-flex min-h-[44px] min-w-[44px] justify-center shrink-0 items-center whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] ${
                    active
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#F1EFEA] text-[#191817] hover:bg-[#ECE9E1]'
                  }`}
                >
                  {specialty}
                </button>
              );
            })}
          </div>
        </div>

        {/* Tool Stack Pills */}
        <div className="flex flex-col gap-2 border-t border-[#E2DFD7] pt-2.5 md:gap-3 md:pt-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 space-y-1.5 md:space-y-2">
            <span className="sr-only text-[10px] font-semibold uppercase tracking-[0.1em] text-[#6E6A63] md:not-sr-only md:block">
              Verified Tool Stack
            </span>
            <div className="flex flex-nowrap gap-2 overflow-x-auto no-scrollbar md:flex-wrap md:overflow-visible">
              {TOOL_FILTERS.map((tool) => {
                const active = selectedTools.includes(tool);
                return (
                  <button
                    key={tool}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleTool(tool)}
                    className={`inline-flex min-h-[44px] min-w-[44px] justify-center shrink-0 items-center whitespace-nowrap rounded-full border px-3.5 text-xs transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31] ${
                      active
                        ? 'border-[#C84B31]/50 bg-[#F9ECE8] font-semibold text-[#A63A22]'
                        : 'border-[#E2DFD7] bg-[#FAF9F6] font-medium text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    {tool}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-3 md:self-start lg:self-end">
            <span className="text-xs font-medium text-[#6E6A63] tabular-nums">
              {filteredCards.length} of {initialCards.length}{' '}
              {initialCards.length === 1 ? 'director' : 'directors'}
            </span>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Cards Grid or Empty State */}
      {filteredCards.length === 0 ? (
        <section className="rounded-3xl border border-[#DCD9D0] bg-white px-6 py-12 text-center space-y-4 shadow-[0_4px_20px_rgba(25,24,23,0.04)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] text-[#6E6A63]">
            <Film className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h2 className="font-serif text-2xl font-medium text-[#191817]">
              No matching directors found
            </h2>
            <p className="text-sm text-[#6E6A63]">
              Try widening your budget ceiling, clearing a tool filter, or posting
              to the Open Althing to match with available Lv. 4–5 directors.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Filters</span>
            </button>
            <button
              type="button"
              onClick={openOpenGuildBrief}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Post Open Project Brief</span>
            </button>
          </div>
        </section>
      ) : (
        <section
          aria-label="Verified director roster cards"
          className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3"
        >
          {filteredCards.map((card) => {
            const availMeta = AVAILABILITY_LABELS[card.availabilityStatus];
            const pitchHref = `/creator/${encodeURIComponent(card.handle)}/pitch`;
            const displayedTools = card.verifiedToolStack.slice(0, 5);
            const overflowToolCount = Math.max(
              0,
              card.verifiedToolStack.length - displayedTools.length
            );

            return (
              <article
                key={card.creatorId}
                className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_4px_24px_rgba(25,24,23,0.05)] transition-shadow hover:shadow-[0_10px_32px_rgba(25,24,23,0.08)]"
              >
                {/* Matted poster preview with cinema frame */}
                <Link
                  href={pitchHref}
                  className="block p-3 pb-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]"
                >
                  <div className="rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-[4px]">
                    <div className="relative aspect-[16/9] w-full overflow-hidden rounded-lg border border-[#191817]/20 bg-[#161514]">
                      <SafeImage
                        src={card.flagshipPosterUrl}
                        alt={
                          card.flagshipSeriesTitle
                            ? `${card.flagshipSeriesTitle} flagship frame by ${card.displayName}`
                            : `${card.displayName} showcase frame`
                        }
                        className="h-full w-full object-cover transition-transform duration-500 hover:scale-[1.02]"
                        fallback={
                          <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#161514] px-4 text-center">
                            <Film
                              className="h-5 w-5 text-[#FAF9F6]/45"
                              aria-hidden="true"
                            />
                            <span className="font-serif text-sm font-medium text-[#FAF9F6]/90 line-clamp-1">
                              {card.flagshipSeriesTitle ?? `${card.displayName} Reel`}
                            </span>
                            <span className="text-[10px] uppercase tracking-[0.12em] text-[#FAF9F6]/55">
                              Flagship Pitch Screening
                            </span>
                          </div>
                        }
                      />

                      <span className="absolute left-2.5 top-2.5 rounded-full border border-[#FAF9F6]/20 bg-[#191817]/90 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#FAF9F6] tabular-nums backdrop-blur-sm">
                        {card.flagshipAspectRatio}
                      </span>

                      {card.flagshipSeriesTitle && (
                        <span className="absolute bottom-2.5 left-2.5 max-w-[calc(100%-20px)] truncate rounded-full border border-[#FAF9F6]/15 bg-[#191817]/90 px-2.5 py-0.5 text-[10px] font-medium text-[#FAF9F6] backdrop-blur-sm">
                          {card.flagshipSeriesTitle}
                        </span>
                      )}
                    </div>
                  </div>
                </Link>

                {/* Card Body */}
                <div className="flex min-w-0 flex-1 flex-col gap-4 p-4 sm:p-5">
                  {/* Director Identity */}
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="h-12 w-12 shrink-0 overflow-hidden rounded-full border border-[#DCD9D0] bg-[#ECE9E1]">
                      <SafeImage
                        src={card.avatarUrl}
                        alt={card.displayName}
                        className="h-full w-full object-cover"
                        fallback={
                          <div className="flex h-full w-full items-center justify-center bg-[#ECE9E1] text-xs font-semibold text-[#191817]">
                            {getCreatorInitials(card.displayName)}
                          </div>
                        }
                      />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <h2 className="truncate font-serif text-lg font-medium text-[#191817]">
                            {card.displayName}
                          </h2>
                          <p className="truncate text-xs font-medium text-[#6E6A63]">
                            @{card.handle}
                          </p>
                        </div>

                        <span
                          className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${availMeta.badgeClass}`}
                        >
                          {availMeta.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        <ClassBadgePill
                          profileClass={card.profileClass}
                          makerLevel={card.makerLevel}
                          makerBadgeActive={card.makerBadgeActive}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Headline */}
                  <p className="min-w-0 text-sm leading-relaxed text-[#191817] line-clamp-2 break-words">
                    {card.headline}
                  </p>

                  {/* Pricing & Turnaround */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold text-[#191817] tabular-nums">
                    <span>From {formatUsdAmount(card.projectMinBudgetUsd)}</span>
                    <span className="text-[#DCD9D0]" aria-hidden="true">
                      ·
                    </span>
                    <span className="inline-flex items-center gap-1 font-medium text-[#6E6A63]">
                      <Clock className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                      {TURNAROUND_LABELS[card.turnaroundWindow]}
                    </span>
                    {card.dayRateMinUsd !== null && (
                      <>
                        <span className="text-[#DCD9D0]" aria-hidden="true">
                          ·
                        </span>
                        <span className="font-medium text-[#6E6A63]">
                          {formatUsdAmount(card.dayRateMinUsd)}/day
                        </span>
                      </>
                    )}
                  </div>

                  {/* Verified Tool Stack */}
                  <div className="flex flex-wrap gap-1.5 min-w-0">
                    {displayedTools.map((tool) => (
                      <span
                        key={tool}
                        className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]"
                      >
                        {tool}
                      </span>
                    ))}
                    {overflowToolCount > 0 && (
                      <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] px-2 py-0.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
                        +{overflowToolCount}
                      </span>
                    )}
                  </div>

                  {/* Compliance Proof Counter Strip */}
                  <dl className="grid grid-cols-2 gap-2 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3 text-[11px] sm:grid-cols-4">
                    <div className="min-w-0">
                      <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        USCO
                      </dt>
                      <dd className="font-semibold text-[#191817] tabular-nums">
                        {card.compliance.uscoVerifiedSeriesCount}{' '}
                        {card.compliance.uscoVerifiedSeriesCount === 1
                          ? 'Dossier'
                          : 'Dossiers'}
                      </dd>
                    </div>

                    <div className="min-w-0">
                      <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        Craft Proofs
                      </dt>
                      <dd className="font-semibold text-[#191817] tabular-nums">
                        {card.compliance.craftComparisonCount}
                      </dd>
                    </div>

                    <div className="min-w-0">
                      <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        Craft Hrs
                      </dt>
                      <dd className="font-semibold text-[#191817] tabular-nums">
                        {card.compliance.totalLoggedCraftHours}h
                      </dd>
                    </div>

                    <div className="min-w-0">
                      <dt className="truncate text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        Clearance
                      </dt>
                      <dd
                        className={`font-semibold tabular-nums ${
                          card.compliance.clearanceScore >= 70
                            ? 'text-[#3B6E5C]'
                            : 'text-[#A63A22]'
                        }`}
                      >
                        {card.compliance.clearanceScore}/100
                      </dd>
                    </div>
                  </dl>

                  {/* Actions */}
                  <div className="mt-auto flex flex-col gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => openDirectBrief(card)}
                      className="inline-flex min-h-[44px] w-full min-w-0 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#191817]/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]"
                    >
                      <Send className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Commission Director · Oathring</span>
                    </button>

                    <Link
                      href={pitchHref}
                      className="inline-flex min-h-[44px] w-full min-w-0 items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#C84B31]"
                    >
                      <span className="truncate">View 1-Page Pitch Sheet</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      <StudioBriefModal
        open={briefModalOpen}
        onClose={() => setBriefModalOpen(false)}
        isCurator={isCurator}
        targetCreator={targetCreator}
      />
    </div>
  );
}

export default StudioRosterDirectory;
