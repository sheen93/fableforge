'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  Bookmark,
  BookOpen,
  Check,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  FileText,
  Layers,
  ShieldCheck,
  Terminal,
  Users,
} from 'lucide-react';
import type {
  CharacterSheetItem,
  EmbeddedCraftComparison,
  ShowBible,
} from '@/lib/types/database.types';
import type { SeriesCraftComparison } from '@/lib/types/phase8-finishing-nle.types';
import {
  computeShowBibleProvenance,
  type ProvenanceFingerprintResult,
} from '@/lib/provenance/fingerprint';
import { readLocalCraftComparisons } from '@/lib/storage/finishing-storage';
import { toggleSavedPromptStack } from '@/lib/storage/vault-storage';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import { formatTimecode } from '@/lib/xray/timeline-cue-engine';
import { SafeImage } from '@/components/ui/SafeImage';
import { CraftComparisonSlider } from '@/components/showbible/CraftComparisonSlider';
import { HeadlessBadgeModal } from '@/components/showbible/HeadlessBadgeModal';

export type ShowBibleTabKey = 'prompts' | 'stack' | 'characters' | 'lore' | 'usco';

const CRAFT_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ZERO_SERIES_UUID = '00000000-0000-0000-0000-000000000000';

function parseApiCraftComparisons(
  payload: unknown
): Array<SeriesCraftComparison | EmbeddedCraftComparison> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return [];
  }
  const record = payload as Record<string, unknown>;
  const list = Array.isArray(record.comparisons)
    ? record.comparisons
    : Array.isArray(record.items)
      ? record.items
      : Array.isArray(record.data)
        ? record.data
        : [];

  return list
    .filter(
      (item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null && !Array.isArray(item)
    )
    .map((item, idx): EmbeddedCraftComparison => {
      const epRaw = Number(item.episode_number ?? 1);
      const shotRaw =
        item.shot_number === null || item.shot_number === undefined
          ? null
          : Number(item.shot_number);
      const minsRaw = Number(item.manual_minutes_logged ?? 15);
      return {
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `craft-hydrated-${idx + 1}`,
        episode_number:
          Number.isFinite(epRaw) && epRaw >= 1 ? Math.round(epRaw) : 1,
        shot_number:
          shotRaw !== null && Number.isFinite(shotRaw) && shotRaw >= 1
            ? Math.round(shotRaw)
            : null,
        title:
          typeof item.title === 'string' && item.title.trim()
            ? item.title.trim()
            : 'Craft Comparison',
        raw_gen_image_url:
          typeof item.raw_gen_image_url === 'string'
            ? item.raw_gen_image_url
            : '',
        crafted_final_image_url:
          typeof item.crafted_final_image_url === 'string'
            ? item.crafted_final_image_url
            : '',
        craft_categories: Array.isArray(item.craft_categories)
          ? item.craft_categories.filter(
              (cat): cat is string =>
                typeof cat === 'string' && cat.trim().length > 0
            )
          : [],
        human_delta_note:
          typeof item.human_delta_note === 'string'
            ? item.human_delta_note
            : '',
        manual_minutes_logged:
          Number.isFinite(minsRaw) && minsRaw >= 1 && minsRaw <= 2000
            ? Math.round(minsRaw)
            : 15,
        model_used:
          typeof item.model_used === 'string' && item.model_used.trim()
            ? item.model_used.trim()
            : 'Multi-Model Pipeline',
      };
    });
}

export interface ShowBibleTabsProps {
  showBible: ShowBible | null;
  seriesSlug: string;
  creatorHandle: string;
  uscoVerified: boolean;
  onSeekToTimestamp: (seconds: number) => void;
  initialTab?: ShowBibleTabKey;
  activeTab?: ShowBibleTabKey;
  onTabChange?: (tab: ShowBibleTabKey) => void;
  activeShotIndex?: number | null;
  onSelectShot?: (seconds: number, shotIndex: number) => void;
  activeXRayShotNumber?: number | null;
  activeEpisodeNumber?: number | null;
  onSeekToSeconds?: (seconds: number) => void;
  seriesId?: string;
  seriesTitle?: string;
  thumbnailUrl?: string | null;
  genreTags?: string[];
  creatorDisplayName?: string;
  provenanceFingerprint?: ProvenanceFingerprintResult | null;
  initialCraftComparisons?: SeriesCraftComparison[];
}

const PROMPTS_STORAGE_KEY = 'fableforge_vault_prompts_v1';
const VAULT_EVENT_NAME = 'ff-vault-change';

function parseEpisodePrefixFromTimestamp(timestamp: string): number | null {
  const epMatch = /E(?:P)?\s*(\d+)/i.exec(timestamp);
  return epMatch ? Number.parseInt(epMatch[1], 10) : null;
}

export function parseTimestampToSeconds(timestamp: string): number {
  const timeMatch = /(\d{1,2}:\d{2}(?::\d{2})?)/.exec(timestamp);
  const candidate = timeMatch ? timeMatch[1] : timestamp;
  const parts = candidate.split(':').map((n) => Number.parseInt(n, 10));
  if (parts.some((n) => Number.isNaN(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] ?? 0;
}

function extractSrefToken(
  positivePrompt: string,
  characterSheets: CharacterSheetItem[]
): string | null {
  const match = positivePrompt.match(/--sref\s+([^\s,]+)/i);
  if (match && match[1]) {
    return match[1].trim();
  }
  const sheetSref = characterSheets.find((c) => Boolean(c.sref_code))?.sref_code;
  if (!sheetSref) return null;
  return sheetSref.replace(/^--sref\s+/i, '').trim() || null;
}

function subscribeVaultPrompts(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('storage', callback);
  window.addEventListener(VAULT_EVENT_NAME, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(VAULT_EVENT_NAME, callback);
  };
}

function getVaultPromptsRawSnapshot(): string {
  if (typeof window === 'undefined') return '[]';
  try {
    return window.localStorage.getItem(PROMPTS_STORAGE_KEY) ?? '[]';
  } catch (err) {
    console.warn('[ShowBibleTabs] unable to read saved prompt stacks:', err);
    return '[]';
  }
}

export function ShowBibleTabs({
  showBible,
  seriesSlug,
  creatorHandle,
  uscoVerified,
  onSeekToTimestamp,
  initialTab,
  activeTab: controlledTab,
  onTabChange,
  activeShotIndex,
  onSelectShot,
  activeXRayShotNumber,
  activeEpisodeNumber,
  onSeekToSeconds,
  seriesId,
  seriesTitle,
  thumbnailUrl,
  genreTags,
  creatorDisplayName,
  provenanceFingerprint,
  initialCraftComparisons,
}: ShowBibleTabsProps) {
  const defaultTab: ShowBibleTabKey =
    initialTab ??
    (showBible && showBible.prompt_ledger.length > 0 ? 'prompts' : 'stack');

  const [internalTab, setInternalTab] = useState<ShowBibleTabKey>(defaultTab);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [autoFollow, setAutoFollow] = useState<boolean>(false);
  const [badgeModalOpen, setBadgeModalOpen] = useState<boolean>(false);
  const [serverBadgeHashes, setServerBadgeHashes] = useState<{
    slug: string;
    sha256: string;
    shortHash: string;
  } | null>(null);
  const [hydratedCraftComparisons, setHydratedCraftComparisons] = useState<{
    seriesId: string;
    items: Array<SeriesCraftComparison | EmbeddedCraftComparison>;
  } | null>(null);
  const shotRowRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const activeTab = controlledTab ?? internalTab;

  const setActiveTab = (tab: ShowBibleTabKey) => {
    setInternalTab(tab);
    onTabChange?.(tab);
  };

  const resolvedSeriesId = seriesId ?? showBible?.series_id ?? seriesSlug;
  const resolvedSeriesTitle = seriesTitle ?? seriesSlug;
  const resolvedCreatorDisplayName = creatorDisplayName?.trim() || creatorHandle;

  const hasInitialCraftComparisons = Boolean(
    initialCraftComparisons && initialCraftComparisons.length > 0
  );
  const embeddedCraftComparisons =
    showBible?.human_authorship_log?.craft_comparisons;
  const hasEmbeddedCraftComparisons = Boolean(
    embeddedCraftComparisons && embeddedCraftComparisons.length > 0
  );
  const fetchableCraftSeriesId = (seriesId ?? showBible?.series_id ?? '').trim();
  const shouldHydrateCraftComparisons =
    CRAFT_UUID_RE.test(fetchableCraftSeriesId) &&
    fetchableCraftSeriesId !== ZERO_SERIES_UUID &&
    !hasInitialCraftComparisons &&
    !hasEmbeddedCraftComparisons;

  useEffect(() => {
    if (!shouldHydrateCraftComparisons || !fetchableCraftSeriesId) {
      return;
    }

    const controller = new AbortController();

    const hydrateCraftComparisons = async () => {
      try {
        const response = await fetch(
          `/api/forge/craft-comparisons?seriesId=${encodeURIComponent(fetchableCraftSeriesId)}`,
          { signal: controller.signal }
        );

        if (response.ok) {
          const payload: unknown = await response.json();
          const parsed = parseApiCraftComparisons(payload);
          if (parsed.length > 0) {
            setHydratedCraftComparisons({
              seriesId: fetchableCraftSeriesId,
              items: parsed,
            });
            return;
          }
        }

        const localFallback = readLocalCraftComparisons(fetchableCraftSeriesId);
        if (localFallback.length > 0) {
          setHydratedCraftComparisons({
            seriesId: fetchableCraftSeriesId,
            items: localFallback,
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        console.warn(
          '[ShowBibleTabs] craft-comparisons hydration fallback:',
          err
        );
        const localFallback = readLocalCraftComparisons(fetchableCraftSeriesId);
        if (localFallback.length > 0) {
          setHydratedCraftComparisons({
            seriesId: fetchableCraftSeriesId,
            items: localFallback,
          });
        }
      }
    };

    void hydrateCraftComparisons();

    return () => {
      controller.abort();
    };
  }, [shouldHydrateCraftComparisons, fetchableCraftSeriesId]);

  const craftComparisons = useMemo<
    Array<SeriesCraftComparison | EmbeddedCraftComparison>
  >(() => {
    if (initialCraftComparisons && initialCraftComparisons.length > 0) {
      return initialCraftComparisons;
    }
    const embedded = showBible?.human_authorship_log?.craft_comparisons;
    if (embedded && embedded.length > 0) {
      return embedded;
    }
    if (
      hydratedCraftComparisons &&
      hydratedCraftComparisons.seriesId === fetchableCraftSeriesId
    ) {
      return hydratedCraftComparisons.items;
    }
    return [];
  }, [
    initialCraftComparisons,
    showBible,
    hydratedCraftComparisons,
    fetchableCraftSeriesId,
  ]);

  const baselineFingerprint = useMemo<ProvenanceFingerprintResult>(() => {
    if (provenanceFingerprint) {
      return provenanceFingerprint;
    }
    return computeShowBibleProvenance({
      series: {
        slug: seriesSlug,
        title: resolvedSeriesTitle,
        format_type: 'serialized',
        primary_aspect_ratio: '16:9',
        usco_human_authorship_verified: uscoVerified,
      },
      creatorHandle,
      episodes: [],
      showBible,
    });
  }, [
    provenanceFingerprint,
    seriesSlug,
    resolvedSeriesTitle,
    uscoVerified,
    creatorHandle,
    showBible,
  ]);

  const shouldSyncServerHashes = activeTab === 'usco' || badgeModalOpen;

  useEffect(() => {
    if (!shouldSyncServerHashes || !seriesSlug) {
      return;
    }

    const controller = new AbortController();

    const syncServerBadgeHeaders = async () => {
      try {
        const response = await fetch(
          `/api/badge/${encodeURIComponent(seriesSlug)}`,
          {
            method: 'HEAD',
            signal: controller.signal,
          }
        );

        if (!response.ok) {
          return;
        }

        const headerSha256 = response.headers
          .get('X-FableForge-Provenance-Hash')
          ?.trim();
        const headerShortHash = response.headers
          .get('X-FableForge-Short-Hash')
          ?.trim();

        if (headerSha256 && headerShortHash) {
          setServerBadgeHashes({
            slug: seriesSlug,
            sha256: headerSha256,
            shortHash: headerShortHash,
          });
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        console.warn('[ShowBibleTabs] unable to sync authoritative badge headers:', err);
      }
    };

    void syncServerBadgeHeaders();

    return () => {
      controller.abort();
    };
  }, [shouldSyncServerHashes, seriesSlug]);

  const effectiveFingerprint = useMemo<ProvenanceFingerprintResult>(() => {
    if (serverBadgeHashes && serverBadgeHashes.slug === seriesSlug) {
      return {
        ...baselineFingerprint,
        sha256: serverBadgeHashes.sha256,
        shortHash: serverBadgeHashes.shortHash,
      };
    }
    return baselineFingerprint;
  }, [baselineFingerprint, serverBadgeHashes, seriesSlug]);

  const toolNames = useMemo(
    () =>
      showBible
        ? showBible.generation_stack.map((item) => item.tool_name).filter(Boolean)
        : [],
    [showBible]
  );

  const savedPromptsRaw = useSyncExternalStore(
    subscribeVaultPrompts,
    getVaultPromptsRawSnapshot,
    () => '[]'
  );

  const savedPromptIds = useMemo(() => {
    const ids = new Set<string>();
    try {
      const parsed: unknown = JSON.parse(savedPromptsRaw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (
            typeof item === 'object' &&
            item !== null &&
            'id' in item &&
            typeof (item as { id?: unknown }).id === 'string'
          ) {
            ids.add((item as { id: string }).id);
          }
        }
      }
    } catch (err) {
      console.warn('[ShowBibleTabs] invalid saved prompts JSON:', err);
    }
    return ids;
  }, [savedPromptsRaw]);

  const copyText = async (value: string, labelKey: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedToken(labelKey);
      window.setTimeout(() => {
        setCopiedToken((prev) => (prev === labelKey ? null : prev));
      }, 1800);
    } catch (err) {
      console.warn('[ShowBibleTabs] clipboard API unavailable:', err);
    }
  };

  const tabs: { key: ShowBibleTabKey; label: string; icon: typeof Layers }[] = [
    { key: 'prompts', label: 'Prompts', icon: Terminal },
    { key: 'stack', label: 'Tools', icon: Layers },
    { key: 'characters', label: 'Cast Seeds', icon: Users },
    { key: 'lore', label: 'World Lore', icon: BookOpen },
    { key: 'usco', label: 'Provenance', icon: ShieldCheck },
  ];

  const promptLedgerEntries = useMemo(() => {
    const ledger = showBible?.prompt_ledger ?? [];
    if (ledger.length === 0) {
      return [];
    }

    const hasEpisodeScopedItems =
      activeEpisodeNumber != null &&
      ledger.some(
        (item) =>
          item.episode_number === activeEpisodeNumber ||
          parseEpisodePrefixFromTimestamp(item.shot_timestamp) === activeEpisodeNumber
      );

    const usesXRaySync = activeXRayShotNumber !== undefined;
    let scopedCounter = 0;

    return ledger.map((shot, idx) => {
      const itemEpNumber =
        shot.episode_number ?? parseEpisodePrefixFromTimestamp(shot.shot_timestamp);
      const belongsToActiveEpisode =
        activeEpisodeNumber == null || !hasEpisodeScopedItems
          ? true
          : itemEpNumber === activeEpisodeNumber;

      if (belongsToActiveEpisode) {
        scopedCounter += 1;
      }

      const resolvedShotNumber =
        shot.shot_number ?? (belongsToActiveEpisode ? scopedCounter : idx + 1);

      const isActiveShot = usesXRaySync
        ? activeXRayShotNumber !== null &&
          belongsToActiveEpisode &&
          resolvedShotNumber === activeXRayShotNumber
        : activeShotIndex === idx;

      return {
        shot,
        idx,
        itemEpNumber,
        resolvedShotNumber,
        isActiveShot,
      };
    });
  }, [showBible, activeEpisodeNumber, activeXRayShotNumber, activeShotIndex]);

  const activeMatchedEntry =
    promptLedgerEntries.find((entry) => entry.isActiveShot) ?? null;
  const activeMatchedIdx = activeMatchedEntry ? activeMatchedEntry.idx : null;

  useEffect(() => {
    if (!autoFollow || activeTab !== 'prompts' || activeMatchedIdx === null) {
      return;
    }
    const rowEl = shotRowRefs.current.get(activeMatchedIdx);
    if (!rowEl) return;
    rowEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [autoFollow, activeTab, activeMatchedIdx]);

  const activeShot = activeMatchedEntry?.shot ?? null;

  const toolSummary =
    showBible && showBible.generation_stack.length > 0
      ? showBible.generation_stack
          .slice(0, 3)
          .map((t) => t.tool_name)
          .join(' · ')
      : 'Show Bible Stack';

  return (
    <>
      <aside className="flex flex-col rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_4px_24px_rgba(25,24,23,0.06)] overflow-hidden">
      <div className="border-b border-[#E2DFD7] bg-[#FAF9F6] px-4 py-3.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#C84B31] shrink-0" aria-hidden="true" />
            <h3 className="font-serif text-lg font-medium tracking-[-0.01em] text-[#191817]">
              Behind the Shot
            </h3>
          </div>
          <p className="mt-0.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
            {activeMatchedEntry
              ? `Synced to Shot ${String(activeMatchedEntry.resolvedShotNumber).padStart(2, '0')} · ${
                  typeof activeShot?.start_seconds === 'number'
                    ? formatTimecode(activeShot.start_seconds)
                    : activeShot?.shot_timestamp ?? ''
                }`
              : activeXRayShotNumber != null
                ? `Live Shot ${String(activeXRayShotNumber).padStart(2, '0')}`
                : 'Production Blueprint & Provenance'}
          </p>
        </div>

        {uscoVerified && (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E6EFEA] border border-[#3B6E5C]/25 px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
            <ShieldCheck className="h-3.5 w-3.5" />
            USCO Logged
          </span>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Behind the Shot Blueprint Sections"
        className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-[#E2DFD7] bg-white px-3"
      >
        {tabs.map(({ key, label, icon: Icon }) => {
          const selected = activeTab === key;
          return (
            <button
              key={key}
              role="tab"
              type="button"
              aria-selected={selected}
              onClick={() => setActiveTab(key)}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 px-2.5 text-xs whitespace-nowrap transition-colors border-b-2 ${
                selected
                  ? 'border-[#191817] font-semibold text-[#191817]'
                  : 'border-transparent font-medium text-[#6E6A63] hover:text-[#191817]'
              }`}
            >
              <Icon
                className={`h-3.5 w-3.5 ${selected ? 'text-[#C84B31]' : 'text-[#6E6A63]'}`}
              />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" className="p-4 sm:p-5 space-y-3 max-h-[640px] overflow-y-auto">
        {activeTab === 'usco' ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA] p-3.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#3B6E5C]">
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>U.S. Copyright Office Evidentiary Ledger</span>
              </div>
              <p className="mt-1 text-xs text-[#191817]/80 leading-relaxed">
                Documents human creative selection, arrangement, inpainting, and post-production
                modification alongside AI generation assets.
              </p>
            </div>

            {/* Live SVG Provenance Shield Preview */}
            <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Provenance Shield ({effectiveFingerprint.schemaVersion})
                </span>
                <span
                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                    effectiveFingerprint.uscoVerified
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                  }`}
                >
                  {effectiveFingerprint.shortHash}
                </span>
              </div>

              <div className="overflow-x-auto py-0.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/badge/${encodeURIComponent(seriesSlug)}`}
                  alt={`FableForge USCO Provenance shield for ${resolvedSeriesTitle}`}
                  className="h-7 w-auto"
                />
              </div>

              <p className="text-[10px] font-medium text-[#6E6A63] truncate tabular-nums">
                SHA-256: {effectiveFingerprint.sha256}
              </p>
            </div>

            {showBible && (
              <dl className="space-y-2 text-xs">
                {showBible.human_authorship_log.script_author && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                      Screenplay &amp; Direction
                    </dt>
                    <dd className="mt-1 font-medium text-[#191817]">
                      {showBible.human_authorship_log.script_author}
                    </dd>
                  </div>
                )}
                {showBible.human_authorship_log.nle_editor && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                      NLE &amp; Manual Inpainting Hours
                    </dt>
                    <dd className="mt-1 font-medium text-[#191817] tabular-nums">
                      {showBible.human_authorship_log.nle_editor}
                      {showBible.human_authorship_log.manual_inpainting_hours !== undefined &&
                        ` · ${showBible.human_authorship_log.manual_inpainting_hours} hrs logged`}
                    </dd>
                  </div>
                )}
                {showBible.human_authorship_log.compositing_notes && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                      Human Compositing &amp; Arrangement
                    </dt>
                    <dd className="mt-1 text-[#191817] leading-relaxed">
                      {showBible.human_authorship_log.compositing_notes}
                    </dd>
                  </div>
                )}
                {showBible.human_authorship_log.voice_provenance && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                      Voice &amp; Audio Provenance
                    </dt>
                    <dd className="mt-1 text-[#191817] leading-relaxed">
                      {showBible.human_authorship_log.voice_provenance}
                    </dd>
                  </div>
                )}
                {showBible.human_authorship_log.finishing_look_summary && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                      Finishing Look &amp; Grade Summary
                    </dt>
                    <dd className="mt-1 text-[#191817] leading-relaxed">
                      {showBible.human_authorship_log.finishing_look_summary}
                    </dd>
                  </div>
                )}
              </dl>
            )}

            {/* Raw Gen vs. Human Craft — Visual Authorship Proof */}
            <section
              aria-label="Raw Gen vs. Human Craft — Visual Authorship Proof"
              className="space-y-2.5 pt-1 min-w-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <h4 className="font-serif text-sm font-medium text-[#191817]">
                  Raw Gen vs. Human Craft — Visual Authorship Proof
                </h4>
                {craftComparisons.length > 0 && (
                  <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C] tabular-nums">
                    {craftComparisons.length} Verified
                  </span>
                )}
              </div>

              {craftComparisons.length > 0 ? (
                <div className="space-y-3 min-w-0">
                  {craftComparisons.map((comparison) => (
                    <CraftComparisonSlider
                      key={comparison.id}
                      comparison={comparison}
                      compact
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 text-xs text-[#6E6A63] leading-relaxed">
                  No Raw Gen vs. Human Craft comparison pairs have been attached to
                  this series yet.
                </div>
              )}
            </section>

            <div className="space-y-2 pt-0.5">
              <button
                type="button"
                onClick={() => setBadgeModalOpen(true)}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
              >
                <Code2 className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                <span>Embed Badge &amp; YouTube Credits</span>
              </button>

              <Link
                href={`/series/${encodeURIComponent(seriesSlug)}/certificate`}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>Open Printable USCO Dossier →</span>
              </Link>
            </div>
          </div>
        ) : !showBible ? (
          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-6 text-center space-y-2">
            <p className="text-sm font-medium text-[#191817]">
              No Show Bible blueprint attached yet
            </p>
            <p className="text-xs text-[#6E6A63]">
              The director has not published shot prompts or generation metadata for this series.
            </p>
          </div>
        ) : (
          <>
            {activeTab === 'prompts' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-[#6E6A63]">
                    Tap a timestamp to seek the cinema viewport and inspect prompt tokens:
                  </p>
                  <button
                    type="button"
                    onClick={() => setAutoFollow((prev) => !prev)}
                    aria-pressed={autoFollow}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                      autoFollow
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#6E6A63] hover:text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        autoFollow ? 'bg-[#C84B31]' : 'bg-[#6E6A63]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>Auto-Follow</span>
                  </button>
                </div>

                {promptLedgerEntries.length === 0 ? (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-5 text-center text-xs text-[#6E6A63]">
                    No shot prompts recorded for this episode yet.
                  </div>
                ) : (
                  promptLedgerEntries.map(
                    ({ shot, idx, itemEpNumber, resolvedShotNumber, isActiveShot }) => {
                      const srefValue = extractSrefToken(
                        shot.positive_prompt,
                        showBible.character_sheets
                      );
                      const stackId = `${resolvedSeriesId}:${shot.shot_timestamp}:${idx}`;
                      const isStackSaved = savedPromptIds.has(stackId);
                      const promptCopyKey = `prompt-${idx}`;
                      const srefCopyKey = `sref-prompt-${idx}`;
                      const hasExplicitStart = typeof shot.start_seconds === 'number';
                      const targetSeekSeconds = hasExplicitStart
                        ? (shot.start_seconds as number)
                        : parseTimestampToSeconds(shot.shot_timestamp);
                      const timestampPillLabel = hasExplicitStart
                        ? formatTimecode(shot.start_seconds as number)
                        : shot.shot_timestamp;

                      return (
                        <div
                          key={`${shot.shot_timestamp}-${idx}`}
                          ref={(node) => {
                            if (node) {
                              shotRowRefs.current.set(idx, node);
                            } else {
                              shotRowRefs.current.delete(idx);
                            }
                          }}
                          className={`rounded-xl p-3.5 space-y-2.5 transition-all ${
                            isActiveShot
                              ? 'border-2 border-[#C84B31] bg-[#ECE9E1]'
                              : 'border border-[#E2DFD7] bg-[#F6F4EF]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  const seekFn = onSeekToSeconds ?? onSeekToTimestamp;
                                  seekFn(targetSeekSeconds);
                                  onSelectShot?.(targetSeekSeconds, idx);
                                }}
                                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold tabular-nums transition-colors ${
                                  isActiveShot
                                    ? 'bg-[#191817] text-[#FAF9F6]'
                                    : 'border border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                                }`}
                              >
                                {isActiveShot ? (
                                  <span
                                    className="h-1.5 w-1.5 rounded-full bg-[#C84B31]"
                                    aria-hidden="true"
                                  />
                                ) : (
                                  <Clock className="h-3.5 w-3.5 text-[#C84B31]" />
                                )}
                                <span>{timestampPillLabel}</span>
                              </button>

                              <span className="text-[11px] font-semibold text-[#6E6A63] tabular-nums">
                                {itemEpNumber != null ? `Ep ${itemEpNumber} · ` : ''}
                                Shot {String(resolvedShotNumber).padStart(2, '0')}
                              </span>

                              {isActiveShot && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[#C84B31] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#FAF9F6]">
                                  <span
                                    className="h-1.5 w-1.5 rounded-full bg-[#FAF9F6] animate-pulse"
                                    aria-hidden="true"
                                  />
                                  <span>LIVE NOW</span>
                                </span>
                              )}
                            </div>

                            <div className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                              {shot.model_label && <span>{shot.model_label}</span>}
                              {shot.model_label && shot.sampler && <span> · </span>}
                              {shot.sampler && <span>{shot.sampler}</span>}
                              {shot.cfg !== undefined && <span> · CFG {shot.cfg}</span>}
                            </div>
                          </div>

                        <p className="rounded-lg border border-[#E2DFD7] bg-white p-2.5 text-xs leading-relaxed text-[#191817] tabular-nums">
                          {shot.positive_prompt}
                        </p>

                        {shot.negative_prompt && (
                          <p className="text-[11px] text-[#6E6A63]">
                            <span className="font-semibold text-[#C84B31]">Neg:</span>{' '}
                            {shot.negative_prompt}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => copyText(shot.positive_prompt, promptCopyKey)}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                          >
                            {copiedToken === promptCopyKey ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-[#3B6E5C]" />
                                <span className="text-[#3B6E5C] font-semibold">Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5 text-[#6E6A63]" />
                                <span>Copy Prompt</span>
                              </>
                            )}
                          </button>

                          {srefValue && (
                            <button
                              type="button"
                              onClick={() => copyText(`--sref ${srefValue}`, srefCopyKey)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors tabular-nums"
                            >
                              {copiedToken === srefCopyKey ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#3B6E5C]" />
                                  <span className="text-[#3B6E5C] font-semibold">Copied!</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5 text-[#6E6A63]" />
                                  <span>Copy --sref {srefValue}</span>
                                </>
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              toggleSavedPromptStack({
                                id: stackId,
                                seriesId: resolvedSeriesId,
                                seriesSlug,
                                seriesTitle: resolvedSeriesTitle,
                                creatorHandle,
                                title: `${resolvedSeriesTitle} · ${shot.shot_timestamp}`,
                                shotTimestamp: shot.shot_timestamp,
                                positivePrompt: shot.positive_prompt,
                                srefCode: srefValue ?? undefined,
                                toolSummary,
                                thumbnailUrl: thumbnailUrl ?? null,
                                genreTags: genreTags ?? [],
                                savedAt: new Date().toISOString(),
                              });
                              window.dispatchEvent(new Event(VAULT_EVENT_NAME));
                            }}
                            aria-pressed={isStackSaved}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                              isStackSaved
                                ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                            }`}
                          >
                            <Bookmark
                              className="h-3.5 w-3.5"
                              fill={isStackSaved ? 'currentColor' : 'none'}
                            />
                            <span>{isStackSaved ? 'Prompt Saved' : 'Bookmark Prompt'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {activeTab === 'stack' && (
              <div className="space-y-3">
                <p className="text-xs text-[#6E6A63]">
                  Models and post-production tools verified for this series:
                </p>
                {showBible.generation_stack.length === 0 ? (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-5 text-center text-xs text-[#6E6A63]">
                    No generation tools logged yet.
                  </div>
                ) : (
                  showBible.generation_stack.map((item, index) => (
                    <div
                      key={`${item.tool_slug}-${index}`}
                      className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                            {item.category}
                          </span>
                          <h4 className="font-serif text-base font-medium text-[#191817]">
                            {item.tool_name}
                          </h4>
                        </div>
                        {item.tool_slug && (
                          <a
                            href={`/api/out?tool=${encodeURIComponent(item.tool_slug)}&series=${encodeURIComponent(seriesSlug)}&creator=${encodeURIComponent(creatorHandle)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#191817] px-3.5 py-1.5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/85 transition-colors"
                          >
                            <span>Try {item.tool_name}</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                      {item.notes && (
                        <p className="text-xs text-[#6E6A63] leading-relaxed">{item.notes}</p>
                      )}
                    </div>
                  ))
                )}
              </div>
            )}

            {activeTab === 'characters' && (
              <div className="space-y-3">
                {showBible.character_sheets.length === 0 ? (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-5 text-center text-xs text-[#6E6A63]">
                    No character sheets published yet.
                  </div>
                ) : (
                  showBible.character_sheets.map((char, idx) => {
                    const safeLoraUrl = isSafeExternalHttpUrl(char.lora_url)
                      ? char.lora_url
                      : null;

                    return (
                      <div
                        key={`${char.name}-${idx}`}
                        className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h4 className="font-serif text-base font-medium text-[#191817]">
                            {char.name}
                          </h4>
                          {safeLoraUrl && (
                            <a
                              href={safeLoraUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-[#C84B31] hover:underline"
                            >
                              <span>LoRA Weights</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>

                        {char.turnaround_img && (
                          <div className="overflow-hidden rounded-lg border border-[#E2DFD7] bg-[#161514]">
                            <SafeImage
                              src={char.turnaround_img}
                              alt={`${char.name} turnaround sheet`}
                              className="w-full object-cover max-h-44"
                              fallback={
                                <div className="flex h-28 items-center justify-center text-xs text-[#FAF9F6]/70">
                                  Character turnaround preview unavailable
                                </div>
                              }
                            />
                          </div>
                        )}

                        <div className="flex flex-wrap gap-2">
                          {char.seed && (
                            <button
                              type="button"
                              onClick={() => copyText(char.seed, `seed-${idx}`)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors tabular-nums"
                            >
                              <span>Seed: {char.seed}</span>
                              {copiedToken === `seed-${idx}` ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#3B6E5C]" />
                                  <span className="text-[#3B6E5C] font-semibold">Copied!</span>
                                </>
                              ) : (
                                <Copy className="h-3.5 w-3.5 text-[#6E6A63]" />
                              )}
                            </button>
                          )}
                          {char.sref_code && (
                            <button
                              type="button"
                              onClick={() => copyText(char.sref_code!, `sref-${idx}`)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors tabular-nums"
                            >
                              <span>{char.sref_code}</span>
                              {copiedToken === `sref-${idx}` ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-[#3B6E5C]" />
                                  <span className="text-[#3B6E5C] font-semibold">Copied!</span>
                                </>
                              ) : (
                                <Copy className="h-3.5 w-3.5 text-[#6E6A63]" />
                              )}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {activeTab === 'lore' && (
              <div className="space-y-3 text-sm text-[#191817]">
                {showBible.world_lore_markdown ? (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 whitespace-pre-line text-xs leading-relaxed text-[#191817]">
                    {showBible.world_lore_markdown}
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-5 text-center text-xs text-[#6E6A63]">
                    No world lore notes added yet.
                  </div>
                )}

                {showBible.timeline_rules_markdown && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 whitespace-pre-line text-xs leading-relaxed text-[#191817]">
                    <h4 className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#C84B31]">
                      Timeline Canon
                    </h4>
                    {showBible.timeline_rules_markdown}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
      </aside>

      <HeadlessBadgeModal
        isOpen={badgeModalOpen}
        onClose={() => setBadgeModalOpen(false)}
        seriesSlug={seriesSlug}
        seriesTitle={resolvedSeriesTitle}
        creatorHandle={creatorHandle}
        creatorDisplayName={resolvedCreatorDisplayName}
        toolNames={toolNames}
        fingerprint={effectiveFingerprint}
      />
    </>
  );
}
