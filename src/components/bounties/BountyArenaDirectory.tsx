'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Clock,
  Database,
  Film,
  Layers,
  Lock,
  LogIn,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  DISCOVERY_GENRES,
  SELECTABLE_GENRES,
  matchesGenreFilter,
} from '@/lib/constants/genres';
import type { SeriesAspectRatio, SeriesFormat } from '@/lib/types/database.types';
import type {
  BountyCreatePayload,
  CanonBountyWithHost,
  CanonCharacterSeedLock,
} from '@/lib/types/phase4-bounties-maker.types';
import { formatDuration, slugifyTitle } from '@/lib/video/providers';
import {
  clearBountyWorldKitHandoff,
  readBountyWorldKitHandoff,
} from '@/lib/storage/forge-draft-storage';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';

export interface BountyHostSeriesOption {
  id: string;
  slug: string;
  title: string;
  format_type: SeriesFormat;
  primary_aspect_ratio: SeriesAspectRatio;
  cover_poster_url: string | null;
}

type BountyStatusFilter = 'all' | 'open' | 'judging' | 'canonized';

interface BountyArenaDirectoryProps {
  initialBounties: CanonBountyWithHost[];
  schema0004Applied: boolean;
  isAuthenticated: boolean;
  isCurator?: boolean;
  makerLevel?: number | null;
  canHostCanonBounties: boolean;
  hostSeriesOptions: BountyHostSeriesOption[];
  initialHostSeriesSlug?: string;
  initialStatusFilter?: BountyStatusFilter;
  initialGenreFilter?: string;
  initialAspectRatioFilter?: string;
}

const ASPECT_RATIO_FILTERS = ['All', '16:9', '2.35:1', '4:3', '9:16', '1:1'] as const;
const LAUNCH_ASPECT_RATIOS: SeriesAspectRatio[] = [
  '2.35:1',
  '16:9',
  '4:3',
  '9:16',
  '1:1',
  'mixed',
];

const STATUS_FILTER_OPTIONS: Array<{ id: BountyStatusFilter; label: string }> = [
  { id: 'all', label: 'All Trials' },
  { id: 'open', label: 'Open' },
  { id: 'judging', label: 'Judging' },
  { id: 'canonized', label: 'Canonized' },
];

export function BountyArenaDirectory({
  initialBounties,
  schema0004Applied,
  isAuthenticated,
  isCurator = false,
  makerLevel = null,
  canHostCanonBounties,
  hostSeriesOptions,
  initialHostSeriesSlug = '',
  initialStatusFilter = 'all',
  initialGenreFilter = 'All',
  initialAspectRatioFilter = 'All',
}: BountyArenaDirectoryProps) {
  const router = useRouter();

  const [bounties, setBounties] = useState<CanonBountyWithHost[]>(initialBounties);
  const [statusFilter, setStatusFilter] = useState<BountyStatusFilter>(initialStatusFilter);
  const [genreFilter, setGenreFilter] = useState<string>(initialGenreFilter || 'All');
  const [aspectFilter, setAspectFilter] = useState<string>(initialAspectRatioFilter || 'All');
  const [searchQuery, setSearchQuery] = useState('');
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);

  // Launch Bounty Modal state
  const prefilledSeries = useMemo(() => {
    if (!initialHostSeriesSlug) return null;
    const target = initialHostSeriesSlug.trim().toLowerCase();
    return hostSeriesOptions.find((item) => item.slug.toLowerCase() === target) ?? null;
  }, [hostSeriesOptions, initialHostSeriesSlug]);

  const [launchOpen, setLaunchOpen] = useState<boolean>(
    Boolean(canHostCanonBounties && prefilledSeries)
  );
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [selectedSeriesId, setSelectedSeriesId] = useState<string>(prefilledSeries?.id ?? '');
  const [genreTag, setGenreTag] = useState<string>(SELECTABLE_GENRES[0] ?? 'Cyberpunk');
  const [requiredRatio, setRequiredRatio] = useState<SeriesAspectRatio>(
    prefilledSeries?.primary_aspect_ratio ?? '2.35:1'
  );
  const [targetDuration, setTargetDuration] = useState<string>('60');
  const [xpReward, setXpReward] = useState<string>('120');
  const [grantsArtisanBadge, setGrantsArtisanBadge] = useState<boolean>(true);
  const [promptBrief, setPromptBrief] = useState('');
  const [worldRulesMarkdown, setWorldRulesMarkdown] = useState('');
  const [characterSeeds, setCharacterSeeds] = useState<CanonCharacterSeedLock[]>([
    { name: '', seed: '', sref_code: '', style_notes: '' },
  ]);

  const [launching, setLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const [launchSuccessSlug, setLaunchSuccessSlug] = useState<string | null>(null);
  const [handoffSeriesOption, setHandoffSeriesOption] =
    useState<BountyHostSeriesOption | null>(null);

  useEffect(() => {
    setBounties(initialBounties);
  }, [initialBounties]);

  useEffect(() => {
    if (typeof window === 'undefined' || !canHostCanonBounties) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('fromForge') !== '1') return;

    const handoff = readBountyWorldKitHandoff();
    if (!handoff) return;

    const matchedOption =
      hostSeriesOptions.find((item) => item.id === handoff.seriesId) ??
      hostSeriesOptions.find(
        (item) => item.slug.toLowerCase() === handoff.seriesSlug.toLowerCase()
      ) ??
      null;

    if (!matchedOption && handoff.seriesId && handoff.seriesTitle) {
      setHandoffSeriesOption({
        id: handoff.seriesId,
        slug: handoff.seriesSlug,
        title: handoff.seriesTitle,
        format_type: 'serialized',
        primary_aspect_ratio: handoff.requiredAspectRatio,
        cover_poster_url: null,
      });
    }

    const suggestedTitle = `${handoff.seriesTitle} — Open Canon Scene`;
    setSelectedSeriesId(matchedOption?.id ?? handoff.seriesId);
    setRequiredRatio(handoff.requiredAspectRatio);
    setWorldRulesMarkdown(handoff.worldRulesMarkdown);
    setPromptBrief(handoff.promptBriefSuggestion);
    if (handoff.lockedCharacterSeeds.length > 0) {
      setCharacterSeeds(handoff.lockedCharacterSeeds);
    }
    setTitle(suggestedTitle);
    setSlug(slugifyTitle(suggestedTitle));
    setSlugTouched(false);
    setLaunchError(null);
    setLaunchOpen(true);
    clearBountyWorldKitHandoff();
  }, [canHostCanonBounties, hostSeriesOptions]);

  useEffect(() => {
    if (!launchOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !launching) {
        setLaunchOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [launchOpen, launching]);

  const handleTitleChange = (nextTitle: string) => {
    setTitle(nextTitle);
    if (!slugTouched) {
      setSlug(nextTitle.trim().length >= 3 ? slugifyTitle(nextTitle) : '');
    }
  };

  const handleAddSeedRow = () => {
    if (characterSeeds.length >= 10) return;
    setCharacterSeeds((prev) => [
      ...prev,
      { name: '', seed: '', sref_code: '', style_notes: '' },
    ]);
  };

  const handleRemoveSeedRow = (index: number) => {
    setCharacterSeeds((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleUpdateSeedRow = (
    index: number,
    field: keyof CanonCharacterSeedLock,
    value: string
  ) => {
    setCharacterSeeds((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, [field]: value } : row))
    );
  };

  const handleLaunchSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLaunchError(null);
    setLaunchSuccessSlug(null);

    const trimmedTitle = title.trim();
    const cleanSlug = (slug.trim() || slugifyTitle(trimmedTitle)).toLowerCase();
    const durationNum = Number.parseInt(targetDuration, 10);
    const xpNum = Number.parseInt(xpReward, 10);

    if (trimmedTitle.length < 4) {
      setLaunchError('Enter a bounty title of at least 4 characters.');
      return;
    }
    if (!/^[a-z0-9-]{3,90}$/.test(cleanSlug)) {
      setLaunchError(
        'Slug must be 3–90 lowercase letters, numbers, or hyphens (e.g. sector-9-vignette).'
      );
      return;
    }
    if (promptBrief.trim().length < 12) {
      setLaunchError('Prompt brief must be at least 12 characters so Apprentices know what to direct.');
      return;
    }
    if (!Number.isFinite(durationNum) || durationNum < 10 || durationNum > 600) {
      setLaunchError('Target duration must be between 10 and 600 seconds.');
      return;
    }
    if (!Number.isFinite(xpNum) || xpNum < 25 || xpNum > 1000) {
      setLaunchError('Guild XP reward must be between 25 and 1,000.');
      return;
    }

    const cleanedSeeds: CanonCharacterSeedLock[] = characterSeeds
      .filter((item) => item.name.trim().length > 0)
      .map((item) => ({
        name: item.name.trim(),
        seed: item.seed.trim() || 'open',
        ...(item.sref_code?.trim() ? { sref_code: item.sref_code.trim() } : {}),
        ...(item.style_notes?.trim() ? { style_notes: item.style_notes.trim() } : {}),
      }));

    const payload: BountyCreatePayload = {
      title: trimmedTitle,
      slug: cleanSlug,
      series_id: selectedSeriesId || null,
      prompt_brief: promptBrief.trim(),
      world_rules_markdown: worldRulesMarkdown.trim(),
      locked_character_seeds: cleanedSeeds,
      required_aspect_ratio: requiredRatio,
      genre_tag: genreTag,
      target_duration_seconds: durationNum,
      xp_reward: xpNum,
      grants_artisan_badge: grantsArtisanBadge,
    };

    setLaunching(true);
    try {
      const response = await fetch('/api/bounties', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as {
        error?: string;
        bounty?: { slug?: string };
      };

      if (!response.ok) {
        setLaunchError(data.error ?? 'Unable to publish Open-Canon Bounty.');
        return;
      }

      const createdSlug = data.bounty?.slug ?? cleanSlug;
      setLaunchSuccessSlug(createdSlug);
      setLaunchOpen(false);
      setTitle('');
      setSlug('');
      setSlugTouched(false);
      setPromptBrief('');
      setWorldRulesMarkdown('');
      setCharacterSeeds([{ name: '', seed: '', sref_code: '', style_notes: '' }]);
      router.refresh();
    } catch (err) {
      console.error('[BountyArenaDirectory] launch error:', err);
      setLaunchError('Network error while publishing bounty. Please try again.');
    } finally {
      setLaunching(false);
    }
  };

  const statusCounts = useMemo(() => {
    let open = 0;
    let judging = 0;
    let canonized = 0;
    for (const b of bounties) {
      if (b.status === 'open') open += 1;
      if (b.status === 'judging') judging += 1;
      if (b.status === 'closed' || b.acceptedCount > 0) canonized += 1;
    }
    return {
      all: bounties.length,
      open,
      judging,
      canonized,
    };
  }, [bounties]);

  const filteredBounties = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bounties.filter((bounty) => {
      if (statusFilter === 'open' && bounty.status !== 'open') return false;
      if (statusFilter === 'judging' && bounty.status !== 'judging') return false;
      if (
        statusFilter === 'canonized' &&
        bounty.status !== 'closed' &&
        bounty.acceptedCount === 0
      ) {
        return false;
      }

      if (genreFilter !== 'All' && !matchesGenreFilter([bounty.genre_tag], genreFilter)) {
        return false;
      }

      if (aspectFilter !== 'All' && bounty.required_aspect_ratio !== aspectFilter) {
        return false;
      }

      if (q) {
        const haystack = [
          bounty.title,
          bounty.prompt_brief,
          bounty.genre_tag,
          bounty.hostCreator.display_name,
          bounty.hostCreator.handle,
          bounty.parentSeries?.title ?? '',
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [bounties, statusFilter, genreFilter, aspectFilter, searchQuery]);

  const hasActiveFilters =
    statusFilter !== 'all' ||
    genreFilter !== 'All' ||
    aspectFilter !== 'All' ||
    searchQuery.trim().length > 0;

  const resetFilters = () => {
    setStatusFilter('all');
    setGenreFilter('All');
    setAspectFilter('All');
    setSearchQuery('');
  };

  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6">
      {/* Editorial Hero Folio */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6">
          <div className="max-w-3xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#C84B31]" aria-hidden="true" />
              <span>Open-Canon Arena · Apprentice Trials</span>
            </div>

            <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[#191817]">
              Open-Canon Bounties &amp; Apprentice Trials
            </h1>

            <p className="text-sm sm:text-base leading-relaxed text-[#6E6A63]">
              <strong className="font-semibold text-[#191817]">Lv. 1 Apprentices</strong> and{' '}
              <strong className="font-semibold text-[#191817]">Lv. 2–3 Makers</strong> can submit
              30–90 second side scenes inside locked{' '}
              <strong className="font-semibold text-[#191817]">Lv. 4 Auteur</strong> and{' '}
              <strong className="font-semibold text-[#191817]">Lv. 5 Master</strong> universes.
              Honor the host&apos;s locked character seeds, framing ratio, and lore rules to earn
              official anthology canon credits and graduate to{' '}
              <strong className="font-semibold text-[#3B6E5C]">
                Lv. 2 Artisan (Maker Badge)
              </strong>
              .
            </p>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2.5">
              {canHostCanonBounties ? (
                <button
                  type="button"
                  onClick={() => {
                    setLaunchError(null);
                    setLaunchOpen(true);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity shadow-sm"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Launch Open-Canon Bounty</span>
                </button>
              ) : !isAuthenticated ? (
                <Link
                  href="/login?next=/bounties"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Sign in to Compete</span>
                </Link>
              ) : (
                <Link
                  href="/maker"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  <Award className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                  <span>View Maker Passport</span>
                </Link>
              )}

              <Link
                href="/forge"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]/70 transition-colors"
              >
                <Clapperboard className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
                <span>Open Forge</span>
              </Link>
            </div>

            {isAuthenticated && !canHostCanonBounties && (
              <Link
                href="/maker?tab=guild"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-[11px] font-medium text-[#6E6A63] hover:text-[#191817] hover:bg-[#ECE9E1] transition-colors tabular-nums"
              >
                <Lock className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <span>
                  {makerLevel !== null && makerLevel >= 1
                    ? `Lv. ${makerLevel} · Host unlocks at Lv. 4 Auteur (700 XP + 2 USCO dossiers)`
                    : 'Host unlocks at Lv. 4 Auteur (700 XP + 2 USCO dossiers)'}
                </span>
              </Link>
            )}
          </div>
        </div>

        {/* Collapsible 3-Step Progression Accordion (closed by default to save mobile height) */}
        <div className="border-t border-[#E2DFD7]/80 pt-3">
          <button
            type="button"
            onClick={() => setHowItWorksOpen((prev) => !prev)}
            aria-expanded={howItWorksOpen}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <span>How Trials Work</span>
            {howItWorksOpen ? (
              <ChevronUp className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
            )}
          </button>

          {howItWorksOpen && (
            <div className="grid gap-3 md:grid-cols-3 pt-3">
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#191817]">
                  <Lock className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  <span>1. Copy Locked World Kit</span>
                </div>
                <p className="text-xs leading-relaxed text-[#6E6A63]">
                  Use the host&apos;s locked character seeds, --sref style anchors, and framing ratio.
                </p>
              </div>

              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#191817]">
                  <Film className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  <span>2. Direct 30–90s Scene</span>
                </div>
                <p className="text-xs leading-relaxed text-[#6E6A63]">
                  Publish on YouTube or Vimeo and link your external embed URL — zero raw uploads.
                </p>
              </div>

              <div className="min-w-0 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/55 p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#3B6E5C]">
                  <Award className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>3. Graduate to Lv. 2 Artisan</span>
                </div>
                <p className="text-xs leading-relaxed text-[#3B6E5C]/90">
                  Accepted scenes join official series canon and unlock your badged Advanced Forge seal.
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Pre-0004 Schema Notice (Curator only) */}
      {!schema0004Applied && isCurator && (
        <div
          role="status"
          className="rounded-2xl border border-[#C84B31]/30 bg-[#FCF9F6] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <Database className="h-4 w-4 text-[#C84B31] mt-0.5 shrink-0" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-[#191817]">
                Showcase Trial Mode — Migration 0004 Pending
              </p>
              <p className="text-xs text-[#6E6A63] leading-relaxed">
                Displaying curated showcase bounties. Apply{' '}
                <span className="font-semibold text-[#191817]">
                  supabase/migrations/0004_maker_hub_and_canon_bounties.sql
                </span>{' '}
                in Supabase SQL Editor to enable live bounty launches and Apprentice submissions.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Non-eligible host notice when ?hostSeries= was requested */}
      {initialHostSeriesSlug && !canHostCanonBounties && (
        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-[#6E6A63]">
            <AlertCircle className="h-4 w-4 text-[#C84B31] shrink-0" aria-hidden="true" />
            <span>
              Launching an Open-Canon Bounty for{' '}
              <strong className="text-[#191817]">{initialHostSeriesSlug}</strong> requires Maker Lv.
              4 (Auteur) with an active Maker Badge, or Curator privileges.
            </span>
          </div>
          <Link
            href="/maker"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6]"
          >
            <span>Check Progression</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* Launch Success Toast */}
      {launchSuccessSlug && (
        <div className="rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs font-medium text-[#191817]">
            <CheckCircle2 className="h-4 w-4 text-[#3B6E5C] shrink-0" aria-hidden="true" />
            <span>Your Open-Canon Bounty is live in the Arena.</span>
          </div>
          <Link
            href={`/bounties/${launchSuccessSlug}`}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6]"
          >
            <span>Open Bounty Workspace</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      )}

      {/* Filter Bar */}
      <section
        aria-label="Filter Open-Canon Bounties"
        className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_12px_rgba(25,24,23,0.04)] space-y-4"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Status Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const isActive = statusFilter === opt.id;
              const count = statusCounts[opt.id];
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStatusFilter(opt.id)}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-[#191817] text-[#FAF9F6]'
                      : 'bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                  }`}
                >
                  <span>{opt.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
                      isActive ? 'bg-[#FAF9F6]/15 text-[#FAF9F6]' : 'bg-white text-[#6E6A63]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search + Full Genre Dropdown */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative min-w-[220px]">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search trials, universes, @hosts..."
                aria-label="Search Open-Canon Bounties"
                className="min-h-[44px] w-full rounded-full border border-[#E2DFD7] bg-[#F6F4EF] pl-10 pr-4 text-base sm:text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by genre"
              value={genreFilter}
              onChange={(e) => setGenreFilter(e.target.value)}
              className="min-h-[44px] rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-base sm:text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
            >
              <option value="All">All Genres ({DISCOVERY_GENRES.length - 1})</option>
              {SELECTABLE_GENRES.map((genre) => (
                <option key={genre} value={genre}>
                  {genre}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Aspect Ratio Filter Strip (single clean Genre dropdown above avoids duplicate Genre controls) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-2 border-t border-[#E2DFD7]/80">
          <span className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63] pr-1">
            Frame
          </span>
          {ASPECT_RATIO_FILTERS.map((ratio) => {
            const isSelected = aspectFilter === ratio;
            return (
              <button
                key={ratio}
                type="button"
                onClick={() => setAspectFilter(ratio)}
                className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3.5 text-xs font-medium tabular-nums transition-colors ${
                  isSelected
                    ? 'border border-[#C84B31] bg-[#F9ECE8] text-[#191817] font-semibold'
                    : 'border border-[#E2DFD7] bg-white text-[#6E6A63] hover:text-[#191817] hover:bg-[#ECE9E1]/60'
                }`}
              >
                {ratio}
              </button>
            );
          })}
        </div>
      </section>

      {/* Bounty Grid */}
      {filteredBounties.length === 0 ? (
        <section className="rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.04)]">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#6E6A63]">
            <Sparkles className="h-5 w-5 text-[#C84B31]" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              No Open-Canon Bounties match these filters
            </h2>
            <p className="text-xs text-[#6E6A63] leading-relaxed">
              Reset your status, genre, or aspect-ratio filters to browse all open Apprentice
              trials.
            </p>
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Filters</span>
            </button>
          )}
        </section>
      ) : (
        <section
          aria-label="Open-Canon Bounties List"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5"
        >
          {filteredBounties.map((bounty) => {
            const hostInitials = (
              bounty.hostCreator.display_name ||
              bounty.hostCreator.handle ||
              'FF'
            )
              .slice(0, 2)
              .toUpperCase();

            const statusBadge =
              bounty.status === 'open'
                ? {
                    label: 'Open for Scenes',
                    classes: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
                  }
                : bounty.status === 'judging'
                  ? {
                      label: 'Judging Entries',
                      classes: 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]',
                    }
                  : {
                      label: 'Canonized',
                      classes: 'border-[#191817] bg-[#191817] text-[#FAF9F6]',
                    };

            return (
              <article
                key={bounty.id}
                className="min-w-0 rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1 shadow-[0_6px_24px_rgba(25,24,23,0.06)] transition-transform duration-150 hover:-translate-y-0.5 flex flex-col"
              >
                <div className="flex flex-1 flex-col justify-between gap-4 rounded-lg bg-white p-5">
                  <div className="space-y-3.5">
                    {/* Status + Genre Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge.classes}`}
                        >
                          {bounty.status === 'open' && (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 rounded-full bg-[#3B6E5C]"
                            />
                          )}
                          <span>{statusBadge.label}</span>
                        </span>

                        {bounty.acceptedCount > 0 && bounty.status !== 'closed' && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                            {bounty.acceptedCount} Canonized
                          </span>
                        )}
                      </div>

                      <span className="rounded-full bg-[#F1EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
                        {bounty.genre_tag}
                      </span>
                    </div>

                    {/* Parent Series Ribbon */}
                    {bounty.parentSeries && (
                      <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E6A63]">
                        <Layers className="h-3.5 w-3.5 text-[#C84B31] shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          Universe:{' '}
                          <span className="font-semibold text-[#191817]">
                            {bounty.parentSeries.title}
                          </span>
                        </span>
                      </div>
                    )}

                    {/* Title & Brief */}
                    <div className="space-y-1.5">
                      <h2 className="font-serif text-xl font-medium tracking-[-0.01em] text-[#191817] leading-snug">
                        <Link
                          href={`/bounties/${bounty.slug}`}
                          className="hover:text-[#C84B31] transition-colors"
                        >
                          {bounty.title}
                        </Link>
                      </h2>
                      <p className="line-clamp-3 text-xs sm:text-[13px] leading-relaxed text-[#6E6A63]">
                        {bounty.prompt_brief}
                      </p>
                    </div>

                    {/* Host & ClassBadgePill */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/70 px-3 py-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#ECE9E1] text-[11px] font-semibold text-[#191817]">
                          <SafeImage
                            src={bounty.hostCreator.avatar_url}
                            alt={bounty.hostCreator.display_name}
                            className="h-full w-full object-cover"
                            fallback={<span>{hostInitials}</span>}
                          />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#191817]">
                            {bounty.hostCreator.display_name}
                          </p>
                          <p className="truncate text-[11px] text-[#6E6A63]">
                            @{bounty.hostCreator.handle}
                          </p>
                        </div>
                      </div>
                      <ClassBadgePill creator={bounty.hostCreator} size="sm" />
                    </div>
                  </div>

                  {/* Specs, Reward Seals & Primary CTA */}
                  <div className="space-y-3 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-semibold text-[#191817] tabular-nums">
                        <Sparkles className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
                        <span>+{bounty.xp_reward} XP</span>
                      </span>

                      {bounty.grants_artisan_badge && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                          <Award className="h-3 w-3" aria-hidden="true" />
                          <span>Grants Lv. 2 Artisan Badge</span>
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6A63] tabular-nums border-t border-[#E2DFD7]/80 pt-2.5">
                      <span className="inline-flex items-center gap-1">
                        <Film className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{bounty.required_aspect_ratio}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{formatDuration(bounty.target_duration_seconds)}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {bounty.locked_character_seeds.length}{' '}
                          {bounty.locked_character_seeds.length === 1 ? 'Seed' : 'Seeds'}
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {bounty.submissionCount}{' '}
                          {bounty.submissionCount === 1 ? 'Entry' : 'Entries'}
                        </span>
                      </span>
                    </div>

                    <Link
                      href={`/bounties/${bounty.slug}`}
                      className="inline-flex min-h-[44px] w-full items-center justify-between rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                    >
                      <span>
                        {bounty.status === 'open'
                          ? 'Inspect Canon Brief & Submit'
                          : 'Open Screening Room'}
                      </span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Launch Open-Canon Bounty Modal */}
      {launchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#191817]/50 backdrop-blur-sm p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-labelledby="launch-bounty-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !launching) {
              setLaunchOpen(false);
            }
          }}
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 shadow-[0_16px_48px_rgba(25,24,23,0.18)] space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#E2DFD7] pb-4">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C84B31]">
                  Host New Apprentice Trial
                </p>
                <h2
                  id="launch-bounty-title"
                  className="font-serif text-2xl font-medium tracking-[-0.01em] text-[#191817]"
                >
                  Launch Open-Canon Bounty
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setLaunchOpen(false)}
                disabled={launching}
                aria-label="Close bounty modal"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {!schema0004Applied && isCurator && (
              <div className="rounded-xl border border-[#C84B31]/30 bg-[#FCF9F6] p-3.5 text-xs text-[#6E6A63] leading-relaxed">
                <strong className="font-semibold text-[#191817]">
                  Migration 0004 notice:
                </strong>{' '}
                Apply <span className="font-semibold">0004_maker_hub_and_canon_bounties.sql</span>{' '}
                in Supabase SQL Editor before publishing new bounties to Postgres.
              </div>
            )}

            <form onSubmit={handleLaunchSubmit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5 sm:col-span-2">
                  <label
                    htmlFor="bounty-title"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Bounty Title
                  </label>
                  <input
                    id="bounty-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => handleTitleChange(e.target.value)}
                    placeholder="e.g. Sector 9: Lost Tape Vignette"
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bounty-slug"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    URL Slug
                  </label>
                  <input
                    id="bounty-slug"
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'));
                    }}
                    placeholder="sector-9-lost-tape"
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bounty-series"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Parent Universe (Optional)
                  </label>
                  <select
                    id="bounty-series"
                    value={selectedSeriesId}
                    onChange={(e) => setSelectedSeriesId(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                  >
                    <option value="">Standalone Canon Trial</option>
                    {handoffSeriesOption &&
                      !hostSeriesOptions.some((s) => s.id === handoffSeriesOption.id) && (
                        <option value={handoffSeriesOption.id}>
                          {handoffSeriesOption.title} ({handoffSeriesOption.primary_aspect_ratio})
                        </option>
                      )}
                    {hostSeriesOptions.map((series) => (
                      <option key={series.id} value={series.id}>
                        {series.title} ({series.primary_aspect_ratio})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bounty-genre"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Genre Tag
                  </label>
                  <select
                    id="bounty-genre"
                    value={genreTag}
                    onChange={(e) => setGenreTag(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                  >
                    {SELECTABLE_GENRES.map((genre) => (
                      <option key={genre} value={genre}>
                        {genre}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bounty-ratio"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Required Aspect Ratio
                  </label>
                  <select
                    id="bounty-ratio"
                    value={requiredRatio}
                    onChange={(e) => setRequiredRatio(e.target.value as SeriesAspectRatio)}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                  >
                    {LAUNCH_ASPECT_RATIOS.map((ratio) => (
                      <option key={ratio} value={ratio}>
                        {ratio}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bounty-duration"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Target Runtime (seconds, 10–600)
                  </label>
                  <input
                    id="bounty-duration"
                    type="number"
                    min={10}
                    max={600}
                    required
                    value={targetDuration}
                    onChange={(e) => setTargetDuration(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="bounty-xp"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Guild XP Reward (25–1000)
                  </label>
                  <input
                    id="bounty-xp"
                    type="number"
                    min={25}
                    max={1000}
                    required
                    value={xpReward}
                    onChange={(e) => setXpReward(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <label className="flex min-h-[44px] items-center gap-2.5 rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA]/50 px-3.5 py-2 text-xs font-medium text-[#191817] cursor-pointer">
                <input
                  type="checkbox"
                  checked={grantsArtisanBadge}
                  onChange={(e) => setGrantsArtisanBadge(e.target.checked)}
                  className="h-4 w-4 accent-[#3B6E5C]"
                />
                <span>
                  Promote accepted Apprentice scenes to{' '}
                  <strong className="text-[#3B6E5C]">Lv. 2 Artisan (Maker Badge)</strong>
                </span>
              </label>

              <div className="space-y-1.5">
                <label
                  htmlFor="bounty-brief"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Narrative Prompt Brief
                </label>
                <textarea
                  id="bounty-brief"
                  rows={3}
                  required
                  value={promptBrief}
                  onChange={(e) => setPromptBrief(e.target.value)}
                  placeholder="Describe the cold-open scene, location, character interaction, and dramatic beat Apprentices should direct..."
                  className="w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="bounty-rules"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Locked World &amp; Cinematography Rules
                </label>
                <textarea
                  id="bounty-rules"
                  rows={3}
                  value={worldRulesMarkdown}
                  onChange={(e) => setWorldRulesMarkdown(e.target.value)}
                  placeholder="- Preserve tungsten rain lighting&#10;- Zero modern HUD graphics inside analog frames"
                  className="w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Locked Character Seeds */}
              <div className="space-y-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/70 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#191817]">
                    Locked Character Seeds &amp; --sref Anchors
                  </span>
                  <button
                    type="button"
                    onClick={handleAddSeedRow}
                    disabled={characterSeeds.length >= 10}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-white px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add Seed</span>
                  </button>
                </div>

                <div className="space-y-3">
                  {characterSeeds.map((seedRow, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#E2DFD7] bg-white p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63] tabular-nums">
                          Character Lock #{idx + 1}
                        </span>
                        {characterSeeds.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveSeedRow(idx)}
                            aria-label={`Remove character lock ${idx + 1}`}
                            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#C84B31] hover:bg-[#F9ECE8]"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <div className="grid gap-2 sm:grid-cols-3">
                        <input
                          type="text"
                          value={seedRow.name}
                          onChange={(e) => handleUpdateSeedRow(idx, 'name', e.target.value)}
                          placeholder="Character Name"
                          className="min-h-[44px] rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                        />
                        <input
                          type="text"
                          value={seedRow.seed}
                          onChange={(e) => handleUpdateSeedRow(idx, 'seed', e.target.value)}
                          placeholder="Seed (e.g. 384920194)"
                          className="min-h-[44px] rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs text-[#191817] tabular-nums placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                        />
                        <input
                          type="text"
                          value={seedRow.sref_code ?? ''}
                          onChange={(e) => handleUpdateSeedRow(idx, 'sref_code', e.target.value)}
                          placeholder="--sref 4920194"
                          className="min-h-[44px] rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <input
                        type="text"
                        value={seedRow.style_notes ?? ''}
                        onChange={(e) => handleUpdateSeedRow(idx, 'style_notes', e.target.value)}
                        placeholder="Wardrobe, lighting, or lens notes..."
                        className="min-h-[44px] w-full rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {launchError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-4 py-3 text-xs font-medium text-[#C84B31]"
                >
                  {launchError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setLaunchOpen(false)}
                  disabled={launching}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={launching}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-60"
                >
                  <Sparkles className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                  <span>{launching ? 'Publishing Bounty...' : 'Publish Open-Canon Bounty'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
