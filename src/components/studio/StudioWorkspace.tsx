'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  Clapperboard,
  ExternalLink,
  Eye,
  EyeOff,
  FileUp,
  Film,
  Link2,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  X,
  Zap,
} from 'lucide-react';
import {
  MAKER_LEVELS,
  PROFILE_CLASS_META,
  normalizeCreatorClassState,
  resolveForgeCapabilities,
  type ForgeCapabilities,
} from '@/lib/constants/classes';
import { readDeviceByokVault } from '@/lib/storage/byok-vault';
import {
  readForgeDeskSession,
  writeForgeDeskSession,
} from '@/lib/storage/forge-desk-session';
import type {
  AspectRatio,
  Creator,
  Episode,
  Series,
  SeriesAspectRatio,
  ShowBible,
} from '@/lib/types/database.types';
import type { MakerToolkitItem } from '@/lib/types/phase4-bounties-maker.types';
import type {
  ForgeEpisodePlan,
  ForgeShotCard,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeRoomSlug,
  ForgeTopMode,
  ToolkitStampPayload,
} from '@/lib/types/phase11-ultimate-forge-ui.types';
import type {
  ByokConnectionRecord,
  ByokProviderSlug,
} from '@/lib/types/phase6-odin-bridge.types';
import type { ParsedPngMetadata } from '@/lib/comfy-png-parser';
import type { BlueprintImportApiResponse } from '@/lib/forge/blueprint-io';
import { sanitizeHandle } from '@/lib/video/providers';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';
import { SeriesFormModal } from '@/components/studio/SeriesFormModal';
import { EpisodeManager } from '@/components/studio/EpisodeManager';
import {
  ShowBibleDrawer,
  type ImportedPngPayload,
} from '@/components/studio/ShowBibleDrawer';
import { ForgeTopCommandBar } from '@/components/studio/forge/ForgeTopCommandBar';
import { OdinIrisIcon } from '@/components/studio/forge/odin/OdinIrisIcon';

const ForgeProductionWorkbench = dynamic(
  () =>
    import('@/components/studio/forge/ForgeProductionWorkbench').then(
      (m) => m.ForgeProductionWorkbench
    ),
  { ssr: false, loading: () => <WorkbenchSkeleton /> }
);

const QuickSparkLab = dynamic(
  () =>
    import('@/components/studio/forge/QuickSparkLab').then(
      (m) => m.QuickSparkLab
    ),
  { ssr: false, loading: () => <SparkSkeleton /> }
);

const ForgeToolkitRack = dynamic(
  () =>
    import('@/components/studio/forge/ForgeToolkitRack').then(
      (m) => m.ForgeToolkitRack
    ),
  { ssr: false, loading: () => <ToolkitSkeleton /> }
);

const ForgeBlueprintImportExportModal = dynamic(
  () =>
    import('@/components/studio/forge/ForgeBlueprintImportExportModal').then(
      (m) => m.ForgeBlueprintImportExportModal
    ),
  { ssr: false }
);

function WorkbenchSkeleton() {
  return (
    <div
      aria-label="Loading Forge Desk"
      className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5 animate-pulse"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
        <div className="space-y-2">
          <div className="h-6 w-56 rounded-lg bg-[#ECE9E1]" />
          <div className="h-3.5 w-44 rounded-full bg-[#F1EFEA]" />
        </div>
        <div className="h-10 w-28 rounded-full bg-[#ECE9E1]" />
      </div>
      <div className="grid grid-cols-5 gap-1.5 rounded-full bg-[#ECE9E1] p-1">
        <div className="h-9 rounded-full bg-white/70" />
        <div className="h-9 rounded-full bg-white/40" />
        <div className="h-9 rounded-full bg-white/40" />
        <div className="h-9 rounded-full bg-white/40" />
        <div className="h-9 rounded-full bg-white/40" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="h-64 rounded-2xl bg-[#F1EFEA]" />
        <div className="lg:col-span-2 h-64 rounded-2xl bg-[#F1EFEA]" />
      </div>
    </div>
  );
}

function SparkSkeleton() {
  return (
    <div
      aria-label="Loading Quick Spark Lab"
      className="rounded-2xl border border-[#E2DFD7] bg-white p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4 animate-pulse"
    >
      <div className="h-6 w-48 rounded-lg bg-[#ECE9E1]" />
      <div className="h-28 rounded-xl bg-[#F1EFEA]" />
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="h-10 rounded-full bg-[#ECE9E1]" />
        <div className="h-10 rounded-full bg-[#ECE9E1]" />
        <div className="h-10 rounded-full bg-[#ECE9E1]" />
        <div className="h-10 rounded-full bg-[#ECE9E1]" />
      </div>
    </div>
  );
}

function ToolkitSkeleton() {
  return (
    <div
      aria-label="Loading Forge Armory"
      className="rounded-2xl border border-[#E2DFD7] bg-white p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4 animate-pulse"
    >
      <div className="h-7 w-52 rounded-lg bg-[#ECE9E1]" />
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="h-36 rounded-2xl bg-[#F1EFEA]" />
        <div className="h-36 rounded-2xl bg-[#F1EFEA]" />
        <div className="h-36 rounded-2xl bg-[#F1EFEA]" />
      </div>
    </div>
  );
}

function resolveSeriesAspectRatio(ratio: SeriesAspectRatio): AspectRatio {
  return ratio === 'mixed' ? '16:9' : ratio;
}

function buildRandomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `spark-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export interface StudioSeriesBundle {
  series: Series;
  episodes: Episode[];
  showBible: ShowBible | null;
}

interface StudioWorkspaceProps {
  initialCreator: Creator | null;
  initialBundles: StudioSeriesBundle[];
  userEmail: string;
  capabilities?: ForgeCapabilities;
  isCurator?: boolean;
  initialLoadError?: string | null;
  initialToolkitItems?: MakerToolkitItem[];
  autoDetectedTools?: MakerToolkitItem[];
  schema0004Applied?: boolean;
  initialMode?: ForgeTopMode;
  hasExplicitMode?: boolean;
  initialSeriesSlug?: string | null;
}

interface ManagePanelState {
  seriesId: string;
  kind: 'episodes' | 'bible';
}

function ApprenticeFastTrackBanner() {
  return (
    <section
      aria-label="Apprentice Fast-Track Open-Canon Bounties"
      className="rounded-2xl border border-[#C84B31]/25 bg-white p-4 sm:p-5 shadow-[0_4px_16px_rgba(25,24,23,0.05)]"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#C84B31]/20 bg-[#FBF1EE] text-[#A63A22]">
            <Award className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-0.5 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#A63A22]">
              Open-Canon Fast-Track
            </p>
            <p className="text-xs sm:text-sm font-medium text-[#191817] leading-relaxed">
              Apprentice Fast-Track: Direct a 60s scene in an Open-Canon Bounty to earn
              your Lv. 2 Artisan Maker Badge &amp; unlock Show Bibles
            </p>
          </div>
        </div>
        <Link
          href="/bounties"
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
        >
          <span>Enter Open Bounties</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

export function StudioWorkspace({
  initialCreator,
  initialBundles,
  userEmail,
  capabilities,
  isCurator = false,
  initialLoadError = null,
  initialToolkitItems = [],
  autoDetectedTools = [],
  schema0004Applied = true,
  initialMode = 'desk',
  hasExplicitMode = false,
  initialSeriesSlug = null,
}: StudioWorkspaceProps) {
  const [creator, setCreator] = useState<Creator | null>(initialCreator);
  const [bundles, setBundles] = useState<StudioSeriesBundle[]>(initialBundles);
  const [toolkitItems, setToolkitItems] =
    useState<MakerToolkitItem[]>(initialToolkitItems);

  const initialMatchedSeries = initialSeriesSlug
    ? initialBundles.find((b) => b.series.slug === initialSeriesSlug)?.series.id ??
      null
    : null;

  const [selectedSeriesId, setSelectedSeriesId] = useState<string | null>(
    initialMatchedSeries ?? initialBundles[0]?.series.id ?? null
  );

  // Phase 11 / 11.6 Top Command Bar & Desk Session state
  const [activeMode, setActiveMode] = useState<ForgeTopMode>(initialMode);
  const [sparkReturnMode, setSparkReturnMode] = useState<'projects' | 'desk'>(
    'projects'
  );
  const [bifrostActiveCount, setBifrostActiveCount] = useState(0);
  const [odinOpenNonce, setOdinOpenNonce] = useState(0);
  const [odinQuickStartOpen, setOdinQuickStartOpen] = useState(false);
  const [blueprintModalOpen, setBlueprintModalOpen] = useState(false);
  const [blueprintReloadNonce, setBlueprintReloadNonce] = useState(0);
  const [activeShotLabel, setActiveShotLabel] = useState<string | null>(null);
  const [odinContinuityScore, setOdinContinuityScore] = useState<number | null>(
    null
  );
  const [odinActiveRuneCount, setOdinActiveRuneCount] = useState(0);
  const [pendingToolkitStamp, setPendingToolkitStamp] =
    useState<ToolkitStampPayload | null>(null);
  const [sessionRoom, setSessionRoom] = useState<ForgeRoomSlug | undefined>(
    undefined
  );
  const [sessionEpisodePlanId, setSessionEpisodePlanId] = useState<
    string | null | undefined
  >(undefined);
  const [sessionShotId, setSessionShotId] = useState<string | null | undefined>(
    undefined
  );
  const sessionRestoredRef = useRef(false);

  // Onboarding & Profile edit state
  const [editingProfile, setEditingProfile] = useState(false);
  const [handleInput, setHandleInput] = useState(initialCreator?.handle ?? '');
  const [displayNameInput, setDisplayNameInput] = useState(
    initialCreator?.display_name ?? ''
  );
  const [avatarUrlInput, setAvatarUrlInput] = useState(
    initialCreator?.avatar_url ?? ''
  );
  const [bioInput, setBioInput] = useState(initialCreator?.bio ?? '');
  const [xHandleInput, setXHandleInput] = useState(initialCreator?.x_handle ?? '');
  const [ytChannelInput, setYtChannelInput] = useState(
    initialCreator?.youtube_channel_url ?? ''
  );
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  // Series modal, delete, publish, & Projects detail panels
  const [seriesModalOpen, setSeriesModalOpen] = useState(false);
  const [editingSeriesTarget, setEditingSeriesTarget] = useState<Series | null>(
    null
  );
  const [confirmDeleteSeriesId, setConfirmDeleteSeriesId] = useState<string | null>(
    null
  );
  const [seriesActionError, setSeriesActionError] = useState<string | null>(null);
  const [togglingSeriesId, setTogglingSeriesId] = useState<string | null>(null);
  const [managePanel, setManagePanel] = useState<ManagePanelState | null>(null);
  const [importedPng, setImportedPng] = useState<ImportedPngPayload | null>(null);
  const [openSeriesMenuId, setOpenSeriesMenuId] = useState<string | null>(null);
  const [copiedSeriesSlug, setCopiedSeriesSlug] = useState<string | null>(null);
  const copySeriesTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copySeriesTimerRef.current !== null) {
        window.clearTimeout(copySeriesTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!openSeriesMenuId) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(`[data-series-menu-id="${openSeriesMenuId}"]`)
      ) {
        return;
      }
      setOpenSeriesMenuId(null);
      setConfirmDeleteSeriesId(null);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenSeriesMenuId(null);
        setConfirmDeleteSeriesId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openSeriesMenuId]);

  const handleCopySeriesLink = useCallback(async (slug: string) => {
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://fableforge-gamma.vercel.app';
    const url = `${origin}/series/${slug}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      setCopiedSeriesSlug(slug);
      if (copySeriesTimerRef.current !== null) {
        window.clearTimeout(copySeriesTimerRef.current);
      }
      copySeriesTimerRef.current = window.setTimeout(() => {
        setCopiedSeriesSlug(null);
        copySeriesTimerRef.current = null;
      }, 2200);
    } catch (err) {
      console.warn('[StudioWorkspace] Copy series link failed:', err);
      setSeriesActionError('Could not copy link — copy it directly from the public theater page.');
    }
  }, []);

  const resolvedIsCurator = Boolean(isCurator);
  const resolvedCapabilities =
    capabilities && creator === initialCreator
      ? capabilities
      : resolveForgeCapabilities(creator, resolvedIsCurator);
  const normalizedClass = normalizeCreatorClassState(creator);
  const showApprenticeFastTrack =
    !resolvedCapabilities.hasMakerBadge && !resolvedIsCurator;
  const canHostCanonBounties =
    resolvedCapabilities.isStudioBridgeEligible ||
    (resolvedCapabilities.levelNumber ?? 0) >= 4 ||
    resolvedIsCurator;

  const activeBundle =
    bundles.find((b) => b.series.id === selectedSeriesId) ?? bundles[0] ?? null;

  const managedBundle = managePanel
    ? bundles.find((b) => b.series.id === managePanel.seriesId) ?? null
    : null;

  const allSeriesOptions = useMemo(
    () =>
      bundles.map((b) => ({
        id: b.series.id,
        title: b.series.title,
        slug: b.series.slug,
        episodeCount: b.episodes.length,
      })),
    [bundles]
  );

  const combinedToolkitItems = useMemo(() => {
    const merged: MakerToolkitItem[] = [...toolkitItems];
    const seen = new Set(
      toolkitItems.map((item) => (item.tool_slug || item.tool_name).toLowerCase())
    );
    for (const autoItem of autoDetectedTools) {
      const key = (autoItem.tool_slug || autoItem.tool_name).toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        merged.push(autoItem);
      }
    }
    return merged;
  }, [autoDetectedTools, toolkitItems]);

  const syncBifrostCount = useCallback(async () => {
    const localEntries = readDeviceByokVault();
    const providerSet = new Set<ByokProviderSlug>(
      localEntries.map((entry) => entry.provider)
    );
    setBifrostActiveCount(providerSet.size);

    try {
      const response = await fetch('/api/maker/byok', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) return;
      const data = (await response.json()) as {
        connections?: ByokConnectionRecord[];
      } | null;
      if (Array.isArray(data?.connections)) {
        for (const conn of data.connections) {
          if (conn.is_active) {
            providerSet.add(conn.provider);
          }
        }
        setBifrostActiveCount(providerSet.size);
      }
    } catch (err) {
      console.warn('[StudioWorkspace] Bifrost active count check skipped:', err);
    }
  }, []);

  useEffect(() => {
    void syncBifrostCount();
    const handleByokUpdated = () => {
      void syncBifrostCount();
    };
    window.addEventListener('fableforge:byok-updated', handleByokUpdated);
    return () => {
      window.removeEventListener('fableforge:byok-updated', handleByokUpdated);
    };
  }, [syncBifrostCount]);

  // Restore last Forge Desk session once on client when URL doesn't explicitly override
  useEffect(() => {
    if (sessionRestoredRef.current) return;
    sessionRestoredRef.current = true;
    const saved = readForgeDeskSession();

    if (initialMatchedSeries) {
      writeForgeDeskSession({
        lastSeriesId: initialMatchedSeries,
        ...(hasExplicitMode ? { lastMode: initialMode } : {}),
      });
      return;
    }

    if (!saved) return;

    if (!hasExplicitMode && saved.lastMode) {
      setActiveMode(saved.lastMode);
    }

    if (
      saved.lastSeriesId &&
      bundles.some((b) => b.series.id === saved.lastSeriesId)
    ) {
      setSelectedSeriesId(saved.lastSeriesId);
    }

    if (saved.lastRoom) {
      setSessionRoom(saved.lastRoom);
    }
    if (saved.lastEpisodePlanId) {
      setSessionEpisodePlanId(saved.lastEpisodePlanId);
    }
    if (saved.lastShotId) {
      setSessionShotId(saved.lastShotId);
    }
  }, [bundles, hasExplicitMode, initialMatchedSeries, initialMode]);

  const handleModeChange = useCallback((nextMode: ForgeTopMode) => {
    setActiveMode(nextMode);
    writeForgeDeskSession({ lastMode: nextMode });
  }, []);

  const handleSwitchSeries = useCallback((nextSeriesId: string) => {
    setSelectedSeriesId(nextSeriesId);
    setSessionEpisodePlanId(null);
    setSessionShotId(null);
    setActiveShotLabel(null);
    setOdinActiveRuneCount(0);
    setConfirmDeleteSeriesId(null);
    setSeriesActionError(null);
    writeForgeDeskSession({
      lastSeriesId: nextSeriesId,
      lastEpisodePlanId: null,
      lastShotId: null,
    });
  }, []);

  const handleWorkbenchSessionChange = useCallback(
    (partial: {
      seriesId: string;
      episodePlanId: string | null;
      room: ForgeRoomSlug;
      shotId: string | null;
    }) => {
      setSessionRoom(partial.room);
      setSessionEpisodePlanId(partial.episodePlanId);
      setSessionShotId(partial.shotId);
      writeForgeDeskSession({
        lastSeriesId: partial.seriesId,
        lastEpisodePlanId: partial.episodePlanId,
        lastRoom: partial.room,
        lastShotId: partial.shotId,
      });
    },
    []
  );

  const handleOpenOdin = useCallback(() => {
    if (bundles.length >= 1) {
      setActiveMode('desk');
      writeForgeDeskSession({ lastMode: 'desk' });
      setOdinOpenNonce((n) => n + 1);
    } else {
      setOdinQuickStartOpen(true);
    }
  }, [bundles.length]);

  useEffect(() => {
    if (!odinQuickStartOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOdinQuickStartOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [odinQuickStartOpen]);

  const handleSavedToToolkit = useCallback((item: MakerToolkitItem) => {
    setToolkitItems((prev) => {
      const exists = prev.some((existing) => existing.id === item.id);
      if (exists) {
        return prev.map((existing) => (existing.id === item.id ? item : existing));
      }
      return [item, ...prev];
    });
  }, []);

  const handleStampPresetFromToolkit = useCallback(
    (payload: ToolkitStampPayload) => {
      setPendingToolkitStamp(payload);
      setSessionRoom('shots');
      setActiveMode('desk');
      writeForgeDeskSession({
        lastMode: 'desk',
        lastRoom: 'shots',
      });
    },
    []
  );

  const handleConsumeToolkitStamp = useCallback(() => {
    setPendingToolkitStamp(null);
  }, []);

  const handleOpenToolkitTab = useCallback(() => {
    setActiveMode('armory');
    writeForgeDeskSession({ lastMode: 'armory' });
  }, []);

  const refreshToolkitItems = useCallback(() => {
    void fetch('/api/maker/toolkit', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as {
          items?: MakerToolkitItem[];
        } | null;
        if (Array.isArray(data?.items)) {
          setToolkitItems(data.items);
        }
      })
      .catch((err) => {
        console.warn(
          '[StudioWorkspace] Toolkit refresh after blueprint import failed:',
          err
        );
      });
  }, []);

  const handleBlueprintImportSuccess = useCallback(
    (result: BlueprintImportApiResponse) => {
      const snap = result.series;
      if (result.seriesId && snap) {
        setBundles((prev) => {
          const exists = prev.some((b) => b.series.id === result.seriesId);
          if (exists) {
            return prev.map((b) =>
              b.series.id === result.seriesId
                ? {
                    ...b,
                    series: {
                      ...b.series,
                      id: snap.id,
                      slug: snap.slug,
                      title: snap.title,
                      logline: snap.logline,
                      synopsis: snap.synopsis,
                      format_type: snap.format_type,
                      genre_tags: snap.genre_tags,
                      primary_aspect_ratio: snap.primary_aspect_ratio,
                      cover_poster_url: snap.cover_poster_url,
                      is_published: snap.is_published,
                      creator_id: snap.creator_id,
                      created_at: snap.created_at,
                    },
                  }
                : b
            );
          }
          const createdSeries: Series = {
            id: snap.id,
            creator_id: snap.creator_id,
            slug: snap.slug,
            title: snap.title,
            logline: snap.logline,
            synopsis: snap.synopsis,
            format_type: snap.format_type,
            genre_tags: snap.genre_tags,
            primary_aspect_ratio: snap.primary_aspect_ratio,
            cover_poster_url: snap.cover_poster_url,
            hero_banner_url: null,
            usco_human_authorship_verified: false,
            total_views: 0,
            endorsement_consistency: 0,
            endorsement_lore: 0,
            endorsement_sound: 0,
            is_featured: false,
            is_published: snap.is_published,
            created_at: snap.created_at,
          };
          const newBundle: StudioSeriesBundle = {
            series: createdSeries,
            episodes: [],
            showBible: null,
          };
          return [newBundle, ...prev];
        });
      }

      if (result.seriesId) {
        setSelectedSeriesId(result.seriesId);
        setSessionEpisodePlanId(result.episodePlanId ?? null);
        setSessionShotId(null);
        setSessionRoom('shots');
        setActiveMode('desk');
        setBlueprintReloadNonce((n) => n + 1);
        writeForgeDeskSession({
          lastMode: 'desk',
          lastSeriesId: result.seriesId,
          lastEpisodePlanId: result.episodePlanId ?? null,
          lastRoom: 'shots',
          lastShotId: null,
        });
      }

      setBlueprintModalOpen(false);

      if ((result.counts?.armoryPresets ?? 0) > 0) {
        refreshToolkitItems();
      }
    },
    [refreshToolkitItems]
  );

  const handlePromoteSparkToSeries = useCallback(
    async (draft: {
      title: string;
      aspectRatio: AspectRatio;
      visualPrompt: string;
      targetModel: string;
      seedUsed: string;
      negativePrompt: string;
    }) => {
      const cleanTitle = draft.title.trim().slice(0, 110);
      const safeTitle =
        cleanTitle.length >= 2 ? cleanTitle : 'Untitled Spark Film';
      const promptSnippet = draft.visualPrompt.trim();
      const safeLogline =
        promptSnippet.length >= 5
          ? promptSnippet.slice(0, 280)
          : 'Synthetic cinema concept promoted directly from the Quick Spark Lab.';

      const seriesRes = await fetch('/api/studio/series', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: safeTitle,
          logline: safeLogline,
          format_type: 'serialized',
          genre_tags: ['Sci-Fi'],
          primary_aspect_ratio: draft.aspectRatio,
          is_published: false,
        }),
      });

      const seriesData = (await seriesRes.json()) as {
        series?: Series;
        error?: string;
      };
      if (!seriesRes.ok || !seriesData.series) {
        throw new Error(seriesData.error ?? 'Unable to create series from spark.');
      }

      const createdSeries = seriesData.series;
      let createdEpisodePlanId: string | null = null;

      try {
        const epRes = await fetch('/api/forge/episode-plans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesId: createdSeries.id,
            season_number: 1,
            episode_number: 1,
            title: 'Episode 01',
            status: 'concept',
            logline_beat: safeLogline,
            target_duration_seconds: 120,
            target_aspect_ratio: draft.aspectRatio,
          }),
        });
        if (epRes.ok) {
          const epData = (await epRes.json()) as {
            episodePlan?: ForgeEpisodePlan;
          };
          createdEpisodePlanId = epData.episodePlan?.id ?? null;
        }
      } catch (err) {
        console.warn(
          '[StudioWorkspace] spark promote episode-plan warning:',
          err
        );
      }

      if (createdEpisodePlanId) {
        const nowIso = new Date().toISOString();
        const initialShot: ForgeShotCard = {
          id: buildRandomId(),
          episode_plan_id: createdEpisodePlanId,
          series_id: createdSeries.id,
          shot_number: 1,
          scene_slugline: 'INT. OPENING SPARK - NIGHT',
          shot_type: 'establishing',
          camera_motion: 'slow_push_in',
          aspect_ratio: draft.aspectRatio,
          duration_seconds: 5,
          target_model: draft.targetModel || 'Kling 2.0',
          visual_prompt: promptSnippet,
          negative_prompt: draft.negativePrompt || '',
          seed_used: draft.seedUsed || null,
          sampler_cfg: null,
          dialogue_line: '',
          speaker_name: '',
          sfx_ambient_note: '',
          first_frame_url: null,
          last_frame_url: null,
          links_from_prev_end_frame: false,
          character_asset_ids: [],
          wardrobe_variant_label: null,
          location_asset_id: null,
          lens_asset_id: null,
          human_craft_note: 'Promoted from Quick Spark Lab.',
          render_status: 'planned',
          created_at: nowIso,
          updated_at: nowIso,
        };

        try {
          const shotRes = await fetch('/api/forge/shots', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              seriesId: createdSeries.id,
              episodePlanId: createdEpisodePlanId,
              shots: [initialShot],
            }),
          });
          if (!shotRes.ok) {
            console.warn(
              '[StudioWorkspace] non-fatal spark shot save status:',
              shotRes.status
            );
          }
        } catch (err) {
          console.warn(
            '[StudioWorkspace] non-fatal spark shot save error:',
            err
          );
        }
      }

      const newBundle: StudioSeriesBundle = {
        series: createdSeries,
        episodes: [],
        showBible: null,
      };
      setBundles((prev) => [newBundle, ...prev]);
      setSelectedSeriesId(createdSeries.id);
      setSessionEpisodePlanId(createdEpisodePlanId);
      setSessionRoom('shots');
      setSessionShotId(null);
      setActiveMode('desk');
      writeForgeDeskSession({
        lastMode: 'desk',
        lastSeriesId: createdSeries.id,
        lastEpisodePlanId: createdEpisodePlanId,
        lastRoom: 'shots',
        lastShotId: null,
      });
    },
    []
  );

  const handleSaveCreatorProfile = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    const method = creator ? 'PATCH' : 'POST';
    setProfileSaving(true);
    try {
      const response = await fetch('/api/studio/creator', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          handle: sanitizeHandle(handleInput),
          display_name: displayNameInput,
          avatar_url: avatarUrlInput || null,
          bio: bioInput || null,
          x_handle: xHandleInput || null,
          youtube_channel_url: ytChannelInput || null,
        }),
      });

      const data = (await response.json()) as {
        creator?: Creator;
        error?: string;
      };
      if (!response.ok || !data.creator) {
        setProfileError(data.error ?? 'Unable to save creator profile.');
        return;
      }

      setCreator(data.creator);
      setHandleInput(data.creator.handle);
      setDisplayNameInput(data.creator.display_name);
      setEditingProfile(false);
      setProfileSuccess(
        creator
          ? 'Channel profile updated.'
          : 'Creator Forge activated! Start with a Quick Spark or create a Series.'
      );
    } catch (err) {
      console.error('[StudioWorkspace] profile save failed:', err);
      setProfileError('Network error saving creator profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleTogglePublish = async (series: Series) => {
    if (togglingSeriesId) return;
    setSeriesActionError(null);
    const nextPublished = !series.is_published;
    setTogglingSeriesId(series.id);
    try {
      const response = await fetch(`/api/studio/series/${series.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_published: nextPublished }),
      });

      const data = (await response.json()) as {
        series?: Series;
        error?: string;
      };
      if (!response.ok || !data.series) {
        setSeriesActionError(data.error ?? 'Unable to toggle publish state.');
        return;
      }

      setBundles((prev) =>
        prev.map((b) =>
          b.series.id === series.id ? { ...b, series: data.series! } : b
        )
      );
    } catch (err) {
      console.error('[StudioWorkspace] publish toggle failed:', err);
      setSeriesActionError('Network error updating publish status.');
    } finally {
      setTogglingSeriesId(null);
    }
  };

  const handleDeleteSeries = async (seriesId: string) => {
    setSeriesActionError(null);
    try {
      const response = await fetch(`/api/studio/series/${seriesId}`, {
        method: 'DELETE',
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setSeriesActionError(data.error ?? 'Unable to delete series.');
        return;
      }

      const remaining = bundles.filter((b) => b.series.id !== seriesId);
      setBundles(remaining);
      const nextId = remaining[0]?.series.id ?? null;
      setSelectedSeriesId(nextId);
      setActiveShotLabel(null);
      if (managePanel?.seriesId === seriesId) {
        setManagePanel(null);
      }
      setConfirmDeleteSeriesId(null);
      writeForgeDeskSession({
        lastSeriesId: nextId,
        lastEpisodePlanId: null,
        lastShotId: null,
      });
    } catch (err) {
      console.error('[StudioWorkspace] delete series failed:', err);
      setSeriesActionError('Network error deleting series.');
    }
  };

  const handlePngMetadataImported = (
    fileName: string,
    data: ParsedPngMetadata
  ) => {
    setImportedPng({
      nonce: Date.now(),
      fileName,
      data,
    });
  };

  // STEP 1: 10-Second Creator Onboarding
  if (!creator) {
    const cleanPreview = sanitizeHandle(handleInput);
    return (
      <div className="px-4 sm:px-5 md:px-0 py-6">
        <div className="mx-auto max-w-xl space-y-5">
          {showApprenticeFastTrack && <ApprenticeFastTrackBanner />}
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 text-xs font-semibold text-[#191817]">
                  <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" />
                  10-Second Forge Activation
                </span>
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#191817]">
                Activate your @handle to enter Forge
              </h1>
              <p className="text-xs sm:text-sm text-[#57534E]">
                Pick your public{' '}
                <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-semibold text-xs text-[#191817]">
                  @handle
                </code>{' '}
                to launch your Creator Forge channel as a Maker Lv. 1 Apprentice and
                publish serialized AI cinema, anthology playlists, or starter reels.
              </p>
            </div>

            {profileError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] p-3.5 text-xs text-[#A63A22]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{profileError}</span>
              </div>
            )}

            <form onSubmit={handleSaveCreatorProfile} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="onboard-handle"
                  className="block text-xs font-medium text-[#57534E]"
                >
                  Channel Handle * (lowercase letters, numbers, underscores)
                </label>
                <div className="flex items-center rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3.5 focus-within:border-[#191817] focus-within:bg-white">
                  <span className="text-sm font-semibold text-[#191817]">@</span>
                  <input
                    id="onboard-handle"
                    type="text"
                    required
                    value={handleInput}
                    onChange={(e) => setHandleInput(e.target.value)}
                    placeholder="nebula_director"
                    className="min-h-[44px] w-full bg-transparent pl-1.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:outline-none"
                  />
                </div>
                {cleanPreview && (
                  <p className="text-[11px] text-[#57534E]">
                    Channel URL:{' '}
                    <span className="font-medium text-[#191817]">
                      /creator/{cleanPreview}
                    </span>
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="onboard-name"
                  className="block text-xs font-medium text-[#57534E]"
                >
                  Display Name *
                </label>
                <input
                  id="onboard-name"
                  type="text"
                  required
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  placeholder="Aria Chen"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="onboard-avatar"
                  className="block text-xs font-medium text-[#57534E]"
                >
                  Optional Avatar Image URL
                </label>
                <input
                  id="onboard-avatar"
                  type="url"
                  value={avatarUrlInput}
                  onChange={(e) => setAvatarUrlInput(e.target.value)}
                  placeholder="https://..."
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="onboard-bio"
                  className="block text-xs font-medium text-[#57534E]"
                >
                  Optional Channel Bio
                </label>
                <textarea
                  id="onboard-bio"
                  rows={2}
                  value={bioInput}
                  onChange={(e) => setBioInput(e.target.value)}
                  placeholder="Directing synthetic sci-fi and archival worldbuilding..."
                  className="w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 p-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={profileSaving}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-6 text-sm font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
              >
                <UserCheck className="h-4 w-4" />
                {profileSaving ? 'Activating Forge...' : 'Activate Creator Forge'}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  const initials = creator.display_name.slice(0, 2).toUpperCase();
  const currentClassSummary =
    normalizedClass.profile_class === 'maker'
      ? `Maker Lv. ${normalizedClass.maker_level} · ${MAKER_LEVELS[normalizedClass.maker_level].title} — Beginner Forge is active.`
      : `${PROFILE_CLASS_META[normalizedClass.profile_class].label} — Beginner Forge is active.`;

  return (
    <div className="px-4 sm:px-5 md:px-0 pt-0 md:pt-0 space-y-1 sm:space-y-3 md:space-y-5 min-w-0 overflow-x-clip">
      {/* Persistent Sticky Top Command Bar — ancestor uses overflow-x-clip (never overflow-hidden) */}
      <ForgeTopCommandBar
        activeMode={activeMode}
        onModeChange={handleModeChange}
        onOpenOdin={handleOpenOdin}
        odinContinuityScore={odinContinuityScore}
        odinActiveRuneCount={odinActiveRuneCount}
        armoryCount={combinedToolkitItems.length}
        projectCount={bundles.length}
        bifrostActiveCount={bifrostActiveCount}
      />

      {initialLoadError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] p-3.5 text-xs text-[#A63A22]"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="min-w-0">{initialLoadError}</span>
        </div>
      )}

      {profileSuccess && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3 text-xs text-[#3B6E5C]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{profileSuccess}</span>
        </div>
      )}

      {/* MODE 1: DESK */}
      {activeMode === 'desk' && (
        <div className="space-y-4 min-w-0">
          {bundles.length >= 1 && activeBundle ? (
            <ForgeProductionWorkbench
              key={`workbench-${activeBundle.series.id}`}
              seriesId={activeBundle.series.id}
              seriesSlug={activeBundle.series.slug}
              seriesTitle={activeBundle.series.title}
              defaultAspectRatio={resolveSeriesAspectRatio(
                activeBundle.series.primary_aspect_ratio
              )}
              creatorName={creator.display_name}
              creatorHandle={creator.handle}
              initialShowBible={activeBundle.showBible}
              capabilities={resolvedCapabilities}
              isCurator={resolvedIsCurator}
              allSeriesOptions={allSeriesOptions}
              onSwitchSeries={handleSwitchSeries}
              seriesMeta={{
                logline: activeBundle.series.logline,
                synopsis: activeBundle.series.synopsis,
                formatType: activeBundle.series.format_type,
                genreTags: activeBundle.series.genre_tags,
                primaryAspectRatio: activeBundle.series.primary_aspect_ratio,
                coverPosterUrl: activeBundle.series.cover_poster_url,
              }}
              externalReloadNonce={blueprintReloadNonce}
              onBlueprintImported={handleBlueprintImportSuccess}
              onRefreshToolkit={refreshToolkitItems}
              externalOdinOpenNonce={odinOpenNonce}
              pendingToolkitStamp={pendingToolkitStamp}
              onConsumeToolkitStamp={handleConsumeToolkitStamp}
              toolkitItems={combinedToolkitItems}
              initialRoom={pendingToolkitStamp ? 'shots' : sessionRoom}
              initialEpisodePlanId={sessionEpisodePlanId}
              initialShotId={sessionShotId}
              onSessionChange={handleWorkbenchSessionChange}
              onActiveShotLabelChange={setActiveShotLabel}
              onContinuityScoreChange={setOdinContinuityScore}
              onActiveRuneCountChange={setOdinActiveRuneCount}
              onOpenToolkitTab={handleOpenToolkitTab}
              onClose={() => handleModeChange('projects')}
              onShowBibleCompiled={(updatedBible, uscoVerified) =>
                setBundles((prev) =>
                  prev.map((b) =>
                    b.series.id === activeBundle.series.id
                      ? {
                          ...b,
                          showBible: updatedBible,
                          series: {
                            ...b.series,
                            usco_human_authorship_verified: uscoVerified,
                          },
                        }
                      : b
                  )
                )
              }
            />
          ) : (
            <div className="space-y-5 min-w-0">
              {showApprenticeFastTrack && <ApprenticeFastTrackBanner />}
              <QuickSparkLab
                mode="inline"
                isAuthenticated={true}
                creatorHandle={creator.handle}
                onSavedToToolkit={handleSavedToToolkit}
                onPromoteSparkToSeries={handlePromoteSparkToSeries}
              />
            </div>
          )}
        </div>
      )}

      {/* MODE 2: PROJECTS */}
      {activeMode === 'projects' && (
        <div className="space-y-3 sm:space-y-5 min-w-0">
          {/* Compact Projects Header */}
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-3 sm:p-5 shadow-[0_6px_24px_rgba(25,24,23,0.06)] flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 sm:gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <span className="flex h-9 w-9 sm:h-11 sm:w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] font-serif text-xs sm:text-sm font-medium text-[#191817]">
                <SafeImage
                  src={creator.avatar_url}
                  alt={creator.display_name}
                  className="h-full w-full object-cover"
                  fallback={<span>{initials}</span>}
                />
              </span>
              <div className="min-w-0 space-y-0.5">
                <h1 className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.02em] text-[#191817] leading-tight truncate">
                  Your Projects &amp; Playlists
                </h1>
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs text-[#57534E]">
                  <span className="font-medium text-[#191817] tabular-nums">
                    @{creator.handle}
                  </span>
                  <ClassBadgePill
                    creator={creator}
                    isCurator={resolvedIsCurator}
                    size="sm"
                  />
                  <span className="tabular-nums">
                    {bundles.length} {bundles.length === 1 ? 'series' : 'series'}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar sm:flex-wrap">
              <button
                type="button"
                onClick={() => {
                  setEditingSeriesTarget(null);
                  setSeriesModalOpen(true);
                }}
                className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full bg-[#191817] px-4 sm:px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>New Series</span>
              </button>

              <button
                type="button"
                onClick={() => setBlueprintModalOpen(true)}
                className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 sm:px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <FileUp className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Import Blueprint</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSparkReturnMode('projects');
                  setActiveMode('spark');
                }}
                className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#FBF1EE] px-3.5 sm:px-4 text-xs font-semibold text-[#A63A22] hover:bg-[#F5E2DC] transition-colors"
              >
                <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Quick Spark</span>
              </button>

              <button
                type="button"
                onClick={() => setEditingProfile((prev) => !prev)}
                className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 sm:px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{editingProfile ? 'Close Channel' : 'Edit Channel'}</span>
              </button>
            </div>
          </div>

          {editingProfile && (
            <form
              onSubmit={handleSaveCreatorProfile}
              className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_4px_16px_rgba(25,24,23,0.05)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-serif text-base font-medium text-[#191817] min-w-0 truncate">
                  Channel Profile · {userEmail}
                </p>
                <Link
                  href={`/creator/${creator.handle}`}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-xs font-medium text-[#57534E] hover:text-[#191817]"
                >
                  <span>View Channel</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>

              {profileError && (
                <p className="text-xs text-[#A63A22]" role="alert">
                  {profileError}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  placeholder="Display Name"
                  className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
                <input
                  type="text"
                  required
                  value={handleInput}
                  onChange={(e) => setHandleInput(e.target.value)}
                  placeholder="Handle"
                  className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-xs tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
                <input
                  type="url"
                  value={avatarUrlInput}
                  onChange={(e) => setAvatarUrlInput(e.target.value)}
                  placeholder="Avatar Image URL (https://...)"
                  className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={xHandleInput}
                  onChange={(e) => setXHandleInput(e.target.value)}
                  placeholder="X handle (e.g. @auteur)"
                  className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
                <input
                  type="url"
                  value={ytChannelInput}
                  onChange={(e) => setYtChannelInput(e.target.value)}
                  placeholder="YouTube Channel URL (https://youtube.com/...)"
                  className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <textarea
                rows={2}
                value={bioInput}
                onChange={(e) => setBioInput(e.target.value)}
                placeholder="Channel bio..."
                className="w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 p-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={profileSaving}
                  className="min-h-[44px] rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
                >
                  {profileSaving ? 'Saving...' : 'Save Channel Profile'}
                </button>
              </div>
            </form>
          )}

          {showApprenticeFastTrack && <ApprenticeFastTrackBanner />}

          {seriesActionError && (
            <div
              role="alert"
              className="rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] p-3 text-xs text-[#A63A22]"
            >
              {seriesActionError}
            </div>
          )}

          {bundles.length === 0 ? (
            <section className="rounded-2xl border border-[#E2DFD7] bg-white p-8 sm:p-10 text-center shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
                <Clapperboard className="h-5 w-5" aria-hidden="true" />
              </span>
              <div className="space-y-1.5">
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  Create your first Series or Playlist
                </h2>
                <p className="mx-auto max-w-md text-xs sm:text-sm text-[#57534E]">
                  Start from a quick shot prompt in Desk, or create a series shell
                  for your YouTube, Vimeo, or Bunny episode embeds.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleModeChange('desk')}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#191817] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Open Quick Spark Lab</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingSeriesTarget(null);
                    setSeriesModalOpen(true);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>New Series</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBlueprintModalOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors whitespace-nowrap"
                >
                  <FileUp className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                  <span>Import Blueprint</span>
                </button>
              </div>
            </section>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 min-w-0">
              {bundles.map((bundle) => {
                const isSelected = activeBundle?.series.id === bundle.series.id;
                const isDeleting = confirmDeleteSeriesId === bundle.series.id;
                const isToggling = togglingSeriesId === bundle.series.id;
                const isManagingEpisodes =
                  managePanel?.seriesId === bundle.series.id &&
                  managePanel.kind === 'episodes';
                const isManagingBible =
                  managePanel?.seriesId === bundle.series.id &&
                  managePanel.kind === 'bible';

                return (
                  <article
                    key={bundle.series.id}
                    className={`flex flex-col rounded-2xl border bg-white shadow-[0_6px_24px_rgba(25,24,23,0.06)] transition-colors min-w-0 ${
                      isSelected ? 'border-[#191817]' : 'border-[#E2DFD7]'
                    }`}
                  >
                    {/* Visual Poster Header */}
                    <div className="relative aspect-[16/9] w-full rounded-t-2xl bg-[#161514] overflow-hidden">
                      <SafeImage
                        src={bundle.series.cover_poster_url}
                        alt={bundle.series.title}
                        className="h-full w-full object-cover"
                        fallback={
                          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#161514] text-[#FAF9F6]/70">
                            <Clapperboard
                              className="h-7 w-7 text-[#C84B31]"
                              aria-hidden="true"
                            />
                            <span className="font-serif text-sm tracking-wide">
                              {bundle.series.primary_aspect_ratio}
                            </span>
                          </div>
                        }
                      />
                      <div className="absolute top-3 left-3 flex items-center gap-1.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            bundle.series.is_published
                              ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                              : 'bg-[#ECE9E1] text-[#191817]'
                          }`}
                        >
                          {bundle.series.is_published ? 'Published' : 'Draft'}
                        </span>
                        <span className="rounded-full bg-[#161514]/80 px-2.5 py-0.5 text-[10px] font-semibold text-[#FAF9F6] tabular-nums">
                          {bundle.series.primary_aspect_ratio}
                        </span>
                      </div>
                      <span className="absolute bottom-3 right-3 rounded-full bg-[#161514]/80 px-2.5 py-0.5 text-[10px] font-semibold text-[#FAF9F6] tabular-nums">
                        {bundle.episodes.length}{' '}
                        {bundle.episodes.length === 1 ? 'ep' : 'eps'}
                      </span>
                    </div>

                    {/* Poster Card Body */}
                    <div className="flex flex-1 flex-col p-4 space-y-3 min-w-0">
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-[#F1EFEA] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                            {bundle.series.format_type}
                          </span>
                          {bundle.series.usco_human_authorship_verified && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                              <span>USCO</span>
                            </span>
                          )}
                        </div>
                        <h2 className="font-serif text-lg font-medium text-[#191817] leading-snug truncate">
                          {bundle.series.title}
                        </h2>
                        <p className="text-xs text-[#57534E] line-clamp-2 leading-relaxed">
                          {bundle.series.logline}
                        </p>
                      </div>

                      {/* Primary Actions + Overflow Menu */}
                      <div className="mt-auto pt-2 border-t border-[#E2DFD7] flex items-center gap-2 min-w-0">
                        <button
                          type="button"
                          onClick={() => {
                            handleSwitchSeries(bundle.series.id);
                            handleModeChange('desk');
                          }}
                          className="inline-flex min-h-[44px] flex-1 min-w-0 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                        >
                          <span className="truncate">Open Desk</span>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setSelectedSeriesId(bundle.series.id);
                            setManagePanel(
                              isManagingEpisodes
                                ? null
                                : { seriesId: bundle.series.id, kind: 'episodes' }
                            );
                          }}
                          className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                            isManagingEpisodes
                              ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
                              : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                          }`}
                        >
                          <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Episodes</span>
                        </button>

                        <div
                          className="relative shrink-0"
                          data-series-menu-id={bundle.series.id}
                        >
                          <button
                            type="button"
                            aria-label={`More actions for ${bundle.series.title}`}
                            aria-haspopup="menu"
                            aria-expanded={openSeriesMenuId === bundle.series.id}
                            onClick={() => {
                              setConfirmDeleteSeriesId(null);
                              setOpenSeriesMenuId((prev) =>
                                prev === bundle.series.id ? null : bundle.series.id
                              );
                            }}
                            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors ${
                              openSeriesMenuId === bundle.series.id
                                ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
                                : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                            }`}
                          >
                            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                          </button>

                          {openSeriesMenuId === bundle.series.id && (
                            <div
                              role="menu"
                              aria-label={`${bundle.series.title} actions`}
                              className="absolute right-0 bottom-full z-30 mb-2 w-56 rounded-2xl border border-[#E2DFD7] bg-white p-1.5 shadow-[0_12px_32px_rgba(25,24,23,0.14)] space-y-0.5"
                            >
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setOpenSeriesMenuId(null);
                                  setEditingSeriesTarget(bundle.series);
                                  setSeriesModalOpen(true);
                                }}
                                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                              >
                                <Pencil className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                                <span>Edit Details</span>
                              </button>

                              {resolvedCapabilities.canUseAdvancedForge ? (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenSeriesMenuId(null);
                                    setSelectedSeriesId(bundle.series.id);
                                    setManagePanel(
                                      isManagingBible
                                        ? null
                                        : { seriesId: bundle.series.id, kind: 'bible' }
                                    );
                                  }}
                                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                                >
                                  <BookOpen className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                                  <span>Show Bible</span>
                                </button>
                              ) : (
                                <Link
                                  href="/maker?tab=guild"
                                  role="menuitem"
                                  onClick={() => setOpenSeriesMenuId(null)}
                                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-[#57534E] hover:bg-[#F6F4EF] hover:text-[#191817] transition-colors"
                                >
                                  <Lock className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                                  <span>Show Bible (Lv. 2+)</span>
                                </Link>
                              )}

                              <Link
                                href={`/series/${bundle.series.slug}`}
                                role="menuitem"
                                onClick={() => setOpenSeriesMenuId(null)}
                                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                              >
                                <ExternalLink className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                                <span>View Public Theater</span>
                              </Link>

                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => void handleCopySeriesLink(bundle.series.slug)}
                                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                              >
                                <Link2 className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                                <span>
                                  {copiedSeriesSlug === bundle.series.slug
                                    ? 'Link Copied!'
                                    : 'Copy Link'}
                                </span>
                              </button>

                              <button
                                type="button"
                                role="menuitem"
                                disabled={isToggling}
                                onClick={() => {
                                  setOpenSeriesMenuId(null);
                                  void handleTogglePublish(bundle.series);
                                }}
                                className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] disabled:opacity-50 transition-colors"
                              >
                                {bundle.series.is_published ? (
                                  <>
                                    <EyeOff className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                                    <span>Unpublish</span>
                                  </>
                                ) : (
                                  <>
                                    <Eye className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                                    <span>Publish</span>
                                  </>
                                )}
                              </button>

                              {resolvedCapabilities.canUseAdvancedForge && (
                                <Link
                                  href={`/series/${bundle.series.slug}/certificate`}
                                  role="menuitem"
                                  onClick={() => setOpenSeriesMenuId(null)}
                                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-[#3B6E5C] hover:bg-[#E6EFEA] transition-colors"
                                >
                                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>USCO Certificate</span>
                                </Link>
                              )}

                              {canHostCanonBounties && bundle.series.is_published && (
                                <Link
                                  href={`/bounties?hostSeries=${encodeURIComponent(bundle.series.slug)}`}
                                  role="menuitem"
                                  onClick={() => setOpenSeriesMenuId(null)}
                                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-[#A63A22] hover:bg-[#FBF1EE] transition-colors"
                                >
                                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Open Canon Bounty</span>
                                </Link>
                              )}

                              <div className="my-1 border-t border-[#E2DFD7]" />

                              {isDeleting ? (
                                <div className="flex items-center gap-1.5 px-1.5 py-1">
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setOpenSeriesMenuId(null);
                                      void handleDeleteSeries(bundle.series.id);
                                    }}
                                    className="min-h-[44px] flex-1 rounded-xl border border-[#C84B31]/40 bg-[#FBF1EE] px-2.5 text-[11px] font-semibold text-[#A63A22] hover:bg-[#F9ECE8]"
                                  >
                                    Confirm Delete
                                  </button>
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => setConfirmDeleteSeriesId(null)}
                                    className="min-h-[44px] rounded-xl border border-[#E2DFD7] bg-white px-2.5 text-[11px] font-semibold text-[#57534E] hover:text-[#191817]"
                                  >
                                    Cancel
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => setConfirmDeleteSeriesId(bundle.series.id)}
                                  className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-semibold text-[#A63A22] hover:bg-[#FBF1EE] transition-colors"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Delete</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {/* Expanded Episode Links / Manual Show Bible Management Panel */}
          {managedBundle && managePanel && (
            <section className="rounded-2xl border border-[#191817]/20 bg-white p-4 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4 min-w-0">
              <div className="flex items-center justify-between gap-3 border-b border-[#E2DFD7] pb-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                    {managePanel.kind === 'episodes'
                      ? 'Episode Links & Filmstrip Sorter'
                      : 'Manual Show Bible Editor'}
                  </p>
                  <h3 className="font-serif text-xl font-medium text-[#191817] truncate">
                    {managedBundle.series.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setManagePanel(null)}
                  aria-label="Close management panel"
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {managePanel.kind === 'episodes' ? (
                <EpisodeManager
                  key={`ep-${managedBundle.series.id}`}
                  seriesId={managedBundle.series.id}
                  defaultAspectRatio={managedBundle.series.primary_aspect_ratio}
                  episodes={managedBundle.episodes}
                  canUseAdvancedForge={resolvedCapabilities.canUseAdvancedForge}
                  onPngMetadataImported={handlePngMetadataImported}
                  onEpisodesChange={(nextEps) =>
                    setBundles((prev) =>
                      prev.map((b) =>
                        b.series.id === managedBundle.series.id
                          ? { ...b, episodes: nextEps }
                          : b
                      )
                    )
                  }
                />
              ) : resolvedCapabilities.canUseAdvancedForge ? (
                <ShowBibleDrawer
                  key={`bible-${managedBundle.series.id}`}
                  seriesId={managedBundle.series.id}
                  seriesSlug={managedBundle.series.slug}
                  initialShowBible={managedBundle.showBible}
                  importedPng={importedPng}
                  defaultOpen={true}
                  onSaved={(updatedBible, uscoVerified) =>
                    setBundles((prev) =>
                      prev.map((b) =>
                        b.series.id === managedBundle.series.id
                          ? {
                              ...b,
                              showBible: updatedBible,
                              series: {
                                ...b.series,
                                usco_human_authorship_verified: uscoVerified,
                              },
                            }
                          : b
                      )
                    )
                  }
                />
              ) : null}
            </section>
          )}

          {/* Apprentice Progression Card (when below Lv. 2) */}
          {!resolvedCapabilities.canUseAdvancedForge && (
            <section
              aria-label="Advanced Forge Progression"
              className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_4px_16px_rgba(25,24,23,0.04)] space-y-4"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold text-[#191817]">
                    <Lock className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                    <span>Maker Badge Feature — Lv. 2 Artisan</span>
                  </span>
                  <ClassBadgePill
                    creator={creator}
                    isCurator={resolvedIsCurator}
                    size="sm"
                  />
                </div>
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  Unlock Show Bibles &amp; USCO Provenance Dossiers
                </h2>
                <p className="text-xs sm:text-sm text-[#57534E] max-w-2xl">
                  {currentClassSummary} Earn your{' '}
                  <span className="font-semibold text-[#191817]">
                    Maker Level 2 (Artisan) Badge
                  </span>{' '}
                  to unlock manual Show Bibles, ComfyUI PNG metadata parsing, and
                  cryptographic authorship dossiers.
                </p>
              </div>
              <Link
                href="/maker"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <span>View Maker Progression Ladder</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </section>
          )}
        </div>
      )}

      {/* MODE 3: ARMORY (PRESETS & CRAFT KIT) */}
      {activeMode === 'armory' && (
        <div className="min-w-0">
          <ForgeToolkitRack
            view="armory"
            initialItems={toolkitItems}
            autoDetectedTools={autoDetectedTools}
            schema0004Applied={schema0004Applied}
            isAuthenticated={true}
            makerLevel={normalizedClass.maker_level}
            isCurator={resolvedIsCurator}
            creatorHandle={creator.handle}
            activeShotLabel={
              activeShotLabel ?? (activeBundle ? activeBundle.series.title : null)
            }
            onStampPreset={handleStampPresetFromToolkit}
            onItemsChange={setToolkitItems}
            onActiveCountChange={setBifrostActiveCount}
          />
        </div>
      )}

      {/* MODE 4: THE BIFROST (ENGINES & KEYS) */}
      {activeMode === 'bifrost' && (
        <div className="min-w-0">
          <ForgeToolkitRack
            view="bifrost"
            initialItems={toolkitItems}
            autoDetectedTools={autoDetectedTools}
            schema0004Applied={schema0004Applied}
            isAuthenticated={true}
            makerLevel={normalizedClass.maker_level}
            isCurator={resolvedIsCurator}
            creatorHandle={creator.handle}
            activeShotLabel={
              activeShotLabel ?? (activeBundle ? activeBundle.series.title : null)
            }
            onStampPreset={handleStampPresetFromToolkit}
            onItemsChange={setToolkitItems}
            onActiveCountChange={setBifrostActiveCount}
          />
        </div>
      )}

      {/* MODE 5: QUICK SPARK LAB (LAUNCHED FROM PROJECTS) */}
      {activeMode === 'spark' && (
        <div className="space-y-4 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E2DFD7] bg-white px-4 py-2.5 shadow-[0_2px_10px_rgba(25,24,23,0.04)]">
            <button
              type="button"
              onClick={() => handleModeChange(sparkReturnMode)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {sparkReturnMode === 'desk' ? 'Back to Desk' : 'Back to Projects'}
              </span>
            </button>

            {bundles.length >= 1 && sparkReturnMode !== 'desk' && (
              <button
                type="button"
                onClick={() => handleModeChange('desk')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-medium text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors"
              >
                <span>Open Active Desk</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <QuickSparkLab
            mode="inline"
            isAuthenticated={true}
            creatorHandle={creator.handle}
            onSavedToToolkit={handleSavedToToolkit}
            onPromoteSparkToSeries={handlePromoteSparkToSeries}
          />
        </div>
      )}

      {/* Series Create / Edit Modal */}
      {seriesModalOpen && (
        <SeriesFormModal
          existingSeries={editingSeriesTarget}
          onClose={() => {
            setSeriesModalOpen(false);
            setEditingSeriesTarget(null);
          }}
          onSaved={(savedSeries, isNew) => {
            if (isNew) {
              const newBundle: StudioSeriesBundle = {
                series: savedSeries,
                episodes: [],
                showBible: null,
              };
              setBundles((prev) => [newBundle, ...prev]);
              setSelectedSeriesId(savedSeries.id);
              setActiveMode('desk');
              setSessionRoom('arc');
              setSessionEpisodePlanId(null);
              setSessionShotId(null);
              setActiveShotLabel(null);
              writeForgeDeskSession({
                lastMode: 'desk',
                lastSeriesId: savedSeries.id,
                lastRoom: 'arc',
                lastEpisodePlanId: null,
                lastShotId: null,
              });
            } else {
              setBundles((prev) =>
                prev.map((b) =>
                  b.series.id === savedSeries.id ? { ...b, series: savedSeries } : b
                )
              );
            }
            setSeriesModalOpen(false);
            setEditingSeriesTarget(null);
          }}
        />
      )}

      {/* Eye of Odin Quick-Start Modal (when 0 series exist) */}
      {odinQuickStartOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Eye of Odin · AI Director & Continuity Check"
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#191817]/55 p-0 sm:p-4 backdrop-blur-sm"
        >
          <button
            type="button"
            aria-label="Close Eye of Odin Quick-Start"
            onClick={() => setOdinQuickStartOpen(false)}
            className="fixed inset-0 cursor-default"
          />
          <div className="relative z-10 w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-[#E2DFD7] bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-[0_20px_60px_rgba(25,24,23,0.18)] space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#191817] text-[#FAF9F6]">
                  <OdinIrisIcon size={20} className="text-[#FAF9F6]" />
                </span>
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                    AI Director &amp; Continuity Check
                  </p>
                  <h2 className="font-serif text-xl font-medium text-[#191817] leading-snug">
                    Eye of Odin
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOdinQuickStartOpen(false)}
                aria-label="Close dialog"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E] hover:text-[#191817] transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-xs sm:text-sm leading-relaxed text-[#57534E]">
              Eye of Odin audits your episode arc, character seed locks, match-cut transitions, and cross-model prompts in real time. Create a series or draft your first shot in Quick Spark to activate continuity checks.
            </p>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setOdinQuickStartOpen(false);
                  setActiveMode('desk');
                  writeForgeDeskSession({ lastMode: 'desk' });
                }}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full border border-[#191817] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Start Quick Spark</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setOdinQuickStartOpen(false);
                  setEditingSeriesTarget(null);
                  setSeriesModalOpen(true);
                }}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>New Series</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Production Blueprint Import / Export Modal */}
      {blueprintModalOpen && (
        <ForgeBlueprintImportExportModal
          isOpen={blueprintModalOpen}
          initialTab="import"
          exportAvailable={false}
          activeSeries={
            activeBundle
              ? {
                  id: activeBundle.series.id,
                  slug: activeBundle.series.slug,
                  title: activeBundle.series.title,
                  logline: activeBundle.series.logline,
                  synopsis: activeBundle.series.synopsis,
                  formatType: activeBundle.series.format_type,
                  genreTags: activeBundle.series.genre_tags,
                  primaryAspectRatio: activeBundle.series.primary_aspect_ratio,
                  coverPosterUrl: activeBundle.series.cover_poster_url,
                }
              : null
          }
          armoryPresets={combinedToolkitItems}
          onClose={() => setBlueprintModalOpen(false)}
          onImportSuccess={handleBlueprintImportSuccess}
        />
      )}
    </div>
  );
}
