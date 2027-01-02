'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  Check,
  CheckCircle2,
  Clapperboard,
  Clock,
  CloudCheck,
  Code2,
  Copy,
  Cpu,
  ExternalLink,
  FileText,
  Film,
  HardDrive,
  KeyRound,
  Layers,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Users,
  Wand2,
} from 'lucide-react';
import { FableForgeBrand } from '@/components/shared/FableForgeBrand';
import { TierUnlockCard } from '@/components/shared/TierUnlockCard';
import { canDispatchLocalGpu } from '@/lib/constants/classes';
import { compileForgeWorkspaceToShowBible } from '@/lib/forge/bible-compiler';
import {
  mergeShotTakesWithPriority,
  seedPersistedTakePosters,
} from '@/lib/forge/gemini-media-preview-cache';
import {
  LOOK_PRESET_MAP,
  buildFinishingLookSummaryText,
  createDefaultFinishingProfile,
} from '@/lib/forge/finishing-look-engine';
import { auditWorkspaceContinuity } from '@/lib/forge/odin-continuity-auditor';
import type {
  OdinCortexRecallResponse,
  OdinShotDnaEntry,
} from '@/lib/forge/odin-cortex-adapters';
import {
  inferSeriesMediumTag,
  type OdinDirectoryAuditEntry,
  type OdinDirectoryGetResponse,
  type OdinKnowledgeRune,
} from '@/lib/forge/odin-directory-guardrails';
import {
  BUILTIN_ODIN_MOTION_BLUEPRINTS,
  type OdinMotionBlueprint,
} from '@/lib/forge/odin-motion-blueprints';
import {
  cleanCollidingNegativesAcrossWorkspace,
  scrubPrematureClimaxFromLook,
  splitInternalCutShot,
} from '@/lib/forge/odin-semantic-linter';
import { isUnexpiredR2PresignedUrl } from '@/lib/forge/r2-vault-contract';
import { FORGE_ODIN_OPEN_EVENT } from '@/lib/odin/odin-events';
import { dispatchSparkWalletUpdated } from '@/lib/forge/use-spark-wallet';
import {
  getByokHeaderForProvider,
  maskApiKeyHint,
  readDeviceByokVault,
  readLocalShotTakes,
  writeLocalShotTakes,
} from '@/lib/storage/byok-vault';
import {
  readOdinDockMode,
  writeOdinDockMode,
} from '@/lib/storage/odin-counsel-storage';
import {
  readLocalCraftComparisons,
  readLocalFinishingProfile,
  writeLocalCraftComparisons,
  writeLocalFinishingProfile,
} from '@/lib/storage/finishing-storage';
import {
  readForgeDraft,
  writeBountyWorldKitHandoff,
  writeForgeDraft,
} from '@/lib/storage/forge-draft-storage';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import {
  compileForgeShotsToXRayCues,
  formatTimecode,
} from '@/lib/xray/timeline-cue-engine';
import type { BlueprintImportApiResponse } from '@/lib/forge/blueprint-io';
import type { Episode, SeriesAspectRatio, SeriesFormat, ShowBible } from '@/lib/types/database.types';
import type {
  CanonCharacterSeedLock,
  MakerToolkitItem,
} from '@/lib/types/phase4-bounties-maker.types';
import type {
  ForgeRoomSlug,
  ShotInspectorMicroTab,
  ToolkitStampPayload,
} from '@/lib/types/phase11-ultimate-forge-ui.types';
import type {
  BountyWorldKitHandoff,
  ForgeEpisodePlan,
  ForgeEpisodePlanUpsertInput,
  ForgeProductionWorkbenchProps,
  ForgeShotCard,
  ForgeShotDraft,
  ForgeTempoPacing,
  ForgeWorldAsset,
  ForgeWorldAssetDraftInput,
  ForgeWorkspaceSnapshot,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ByokConnectionRecord,
  ByokProviderSlug,
  ForgeShotTake,
  KeyframeMotionVectorV1,
  OdinDialectPacket,
  OdinPlatformSlug,
  SequenceTopologyMode,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  CanvasVectorShape,
  ForgeFinishingProfile,
  ImpactFlashMarker,
  SeriesCraftComparison,
  ShotEditDecision,
  SilenceGateWindow,
} from '@/lib/types/phase8-finishing-nle.types';
import type {
  OdinCounselActionExecutionResult,
  OdinCounselFocusTarget,
  OdinCounselWorkspaceAction,
  OdinDockDisplayMode,
} from '@/lib/types/phase21-odin-counsel.types';
import { AnimaticPreviewModal } from '@/components/studio/forge/AnimaticPreviewModal';
import { SeasonBeatBoard } from '@/components/studio/forge/SeasonBeatBoard';
import {
  ShotSequencerRoom,
  type ShotSequencerRoomExtendedProps,
} from '@/components/studio/forge/ShotSequencerRoom';
import { WorldVaultPanel } from '@/components/studio/forge/WorldVaultPanel';

const ToolkitStampDock = dynamic(
  () =>
    import('@/components/studio/forge/ToolkitStampDock').then(
      (m) => m.ToolkitStampDock
    ),
  { ssr: false }
);

const EyeOfOdinDrawer = dynamic(
  () =>
    import('@/components/studio/forge/odin/EyeOfOdinDrawer').then(
      (m) => m.EyeOfOdinDrawer
    ),
  { ssr: false }
);

const OdinDialectInspectorModal = dynamic(
  () =>
    import('@/components/studio/forge/odin/OdinDialectInspectorModal').then(
      (m) => m.OdinDialectInspectorModal
    ),
  { ssr: false }
);

const ShotTakeBinDrawer = dynamic(
  () =>
    import('@/components/studio/forge/bridge/ShotTakeBinDrawer').then(
      (m) => m.ShotTakeBinDrawer
    ),
  { ssr: false }
);

const ByokProviderVaultModal = dynamic(
  () =>
    import('@/components/maker/ByokProviderVaultModal').then(
      (m) => m.ByokProviderVaultModal
    ),
  { ssr: false }
);

const ComfyBridgeModal = dynamic(
  () =>
    import('./comfy/ComfyBridgeModal').then((m) => m.ComfyBridgeModal),
  { ssr: false }
);

const KeyframeCanvasModal = dynamic(
  () =>
    import('./finishing/KeyframeCanvasModal').then(
      (m) => m.KeyframeCanvasModal
    ),
  { ssr: false }
);

const FinishingTimelineRoom = dynamic(
  () =>
    import('./finishing/FinishingTimelineRoom').then(
      (m) => m.FinishingTimelineRoom
    ),
  { ssr: false }
);

const CraftProofManager = dynamic(
  () =>
    import('./finishing/CraftProofManager').then((m) => m.CraftProofManager),
  { ssr: false }
);

const ForgeBlueprintImportExportModal = dynamic(
  () =>
    import('@/components/studio/forge/ForgeBlueprintImportExportModal').then(
      (m) => m.ForgeBlueprintImportExportModal
    ),
  { ssr: false }
);

type WorkbenchRoomId =
  | 'writers_room'
  | 'world_vault'
  | 'shot_sequencer'
  | 'finishing_suite'
  | 'bible_compiler';

const ROOM_SLUG_TO_ID: Record<ForgeRoomSlug, WorkbenchRoomId> = {
  arc: 'writers_room',
  world: 'world_vault',
  shots: 'shot_sequencer',
  finish: 'finishing_suite',
  publish: 'bible_compiler',
};

const ROOM_ID_TO_SLUG: Record<WorkbenchRoomId, ForgeRoomSlug> = {
  writers_room: 'arc',
  world_vault: 'world',
  shot_sequencer: 'shots',
  finishing_suite: 'finish',
  bible_compiler: 'publish',
};

function mapToolSlugToTargetModel(toolSlug?: string): string | null {
  if (!toolSlug) return null;
  const normalized = toolSlug.toLowerCase();
  if (normalized.includes('kling')) return 'Kling 2.0';
  if (normalized.includes('veo')) return 'Google Veo 3';
  if (normalized.includes('runway')) return 'Runway Gen-4';
  if (normalized.includes('luma')) return 'Luma Ray 2';
  if (normalized.includes('sora')) return 'Sora';
  if (normalized.includes('higgsfield')) return 'Higgsfield';
  if (normalized.includes('comfy')) return 'ComfyUI (Local GPU)';
  if (normalized.includes('flux')) return 'Flux Pro';
  if (normalized.includes('midjourney')) return 'Midjourney v7';
  return null;
}

export interface ForgeSeriesOption {
  id: string;
  title: string;
  slug: string;
  episodeCount: number;
}

export interface ForgeProductionWorkbenchExtendedProps
  extends ForgeProductionWorkbenchProps {
  externalOdinOpenNonce?: number;
  pendingToolkitStamp?: ToolkitStampPayload | null;
  onConsumeToolkitStamp?: () => void;
  toolkitItems?: MakerToolkitItem[];
  initialRoom?: ForgeRoomSlug;
  initialEpisodePlanId?: string | null;
  initialShotId?: string | null;
  onSessionChange?: (partial: {
    seriesId: string;
    episodePlanId: string | null;
    room: ForgeRoomSlug;
    shotId: string | null;
  }) => void;
  onContinuityScoreChange?: (score: number) => void;
  onActiveShotLabelChange?: (label: string | null) => void;
  onOpenToolkitTab?: () => void;
  allSeriesOptions?: ForgeSeriesOption[];
  onSwitchSeries?: (seriesId: string) => void;
  seriesMeta?: {
    logline?: string;
    synopsis?: string | null;
    formatType?: SeriesFormat;
    genreTags?: string[];
    primaryAspectRatio?: SeriesAspectRatio;
    coverPosterUrl?: string | null;
  };
  externalReloadNonce?: number;
  onBlueprintImported?: (result: BlueprintImportApiResponse) => void;
  onRefreshToolkit?: () => void;
  onActiveRuneCountChange?: (count: number) => void;
}

type FinishingSubTab = 'timeline_nle' | 'craft_proof';

type CompilerPreviewTab = 'markdown' | 'json';

interface ApiErrorPayload {
  error?: string;
}

interface WorldAssetMutationResponse extends ApiErrorPayload {
  ok?: boolean;
  persistedToServer?: boolean;
  migration0005Required?: boolean;
  asset?: ForgeWorldAsset;
}

interface EpisodePlanMutationResponse extends ApiErrorPayload {
  ok?: boolean;
  persistedToServer?: boolean;
  migration0005Required?: boolean;
  episodePlan?: ForgeEpisodePlan;
  episodePlans?: ForgeEpisodePlan[];
}

interface ShotsMutationResponse extends ApiErrorPayload {
  ok?: boolean;
  persistedToServer?: boolean;
  migration0005Required?: boolean;
  shots?: ForgeShotCard[];
}

interface CompileBibleResponse extends ApiErrorPayload {
  showBible?: ShowBible;
  uscoVerified?: boolean;
}

interface PublishPilotResponse extends ApiErrorPayload {
  ok?: boolean;
  persistedToServer?: boolean;
  migration0010Required?: boolean;
  episodeId?: string | null;
  seasonNumber?: number;
  episodeNumber?: number;
  title?: string;
  seriesSlug?: string;
  watchPath?: string;
  frameCount?: number;
  totalDurationSeconds?: number;
  keptExistingVideo?: boolean;
}

interface ShotTakesListResponse extends ApiErrorPayload {
  ok?: boolean;
  takes?: ForgeShotTake[];
  schema0006Applied?: boolean;
}

interface ShotTakeMutationResponse extends ApiErrorPayload {
  ok?: boolean;
  persistedToServer?: boolean;
  migration0006Required?: boolean;
  take?: ForgeShotTake;
}

interface FinishingProfileGetResponse extends ApiErrorPayload {
  ok?: boolean;
  profile?: ForgeFinishingProfile | null;
  finishingProfile?: ForgeFinishingProfile | null;
  profiles?: ForgeFinishingProfile[];
  schema0008Applied?: boolean;
  migration0008Required?: boolean;
}

interface FinishingProfileMutationResponse extends ApiErrorPayload {
  ok?: boolean;
  persistedToServer?: boolean;
  schema0008Applied?: boolean;
  migration0008Required?: boolean;
  profile?: ForgeFinishingProfile;
  finishingProfile?: ForgeFinishingProfile;
}

interface CraftComparisonsListResponse extends ApiErrorPayload {
  ok?: boolean;
  comparisons?: SeriesCraftComparison[];
  craftComparisons?: SeriesCraftComparison[];
  schema0008Applied?: boolean;
  migration0008Required?: boolean;
}

function upsertSpatialBlockingDirective(
  existingText: string,
  directive: string
): string {
  const trimmedDirective = directive.trim();
  if (!trimmedDirective) return existingText;
  const trimmedExisting = existingText.trim();
  if (!trimmedExisting) return trimmedDirective;
  if (/\[Blocking:[^\]]*\]/.test(trimmedExisting)) {
    return trimmedExisting
      .replace(/\[Blocking:[^\]]*\]/, trimmedDirective)
      .trim();
  }
  return `${trimmedExisting} ${trimmedDirective}`;
}

function formatEpisodeCode(plan: ForgeEpisodePlan): string {
  return `S${String(plan.season_number).padStart(2, '0')}E${String(
    plan.episode_number
  ).padStart(2, '0')}`;
}

function upsertSeriesShotTake(
  existing: ForgeShotTake[],
  incoming: ForgeShotTake
): ForgeShotTake[] {
  const filtered = existing.filter((t) => t.id !== incoming.id);
  return [incoming, ...filtered].sort(
    (a, b) =>
      b.take_number - a.take_number || b.created_at.localeCompare(a.created_at)
  );
}

function stripTransientR2Urls(
  takes: ReadonlyArray<ForgeShotTake>
): ForgeShotTake[] {
  return takes.map((take) => {
    if (take.r2PlaybackUrl === undefined && take.r2DownloadUrl === undefined) {
      return take;
    }
    const {
      r2PlaybackUrl: playbackUrl,
      r2DownloadUrl: downloadUrl,
      ...rest
    } = take;
    void playbackUrl;
    void downloadUrl;
    return rest;
  });
}

function mergeShotTakesPreservingFreshR2(
  serverTakes: ReadonlyArray<ForgeShotTake>,
  existingTakes: ReadonlyArray<ForgeShotTake>
): ForgeShotTake[] {
  const merged = mergeShotTakesWithPriority(serverTakes, existingTakes);
  const serverById = new Map<string, ForgeShotTake>(
    serverTakes.map((take) => [take.id, take])
  );
  const existingById = new Map<string, ForgeShotTake>(
    existingTakes.map((take) => [take.id, take])
  );

  return merged.map((take) => {
    const serverTake = serverById.get(take.id);
    const existingTake = existingById.get(take.id);

    const freshPlaybackUrl = isUnexpiredR2PresignedUrl(serverTake?.r2PlaybackUrl)
      ? serverTake?.r2PlaybackUrl ?? null
      : isUnexpiredR2PresignedUrl(existingTake?.r2PlaybackUrl)
        ? existingTake?.r2PlaybackUrl ?? null
        : undefined;
    const freshDownloadUrl = isUnexpiredR2PresignedUrl(serverTake?.r2DownloadUrl)
      ? serverTake?.r2DownloadUrl ?? null
      : isUnexpiredR2PresignedUrl(existingTake?.r2DownloadUrl)
        ? existingTake?.r2DownloadUrl ?? null
        : undefined;

    const storageStatus =
      serverTake?.storage_status ??
      existingTake?.storage_status ??
      take.storage_status;
    const isDeleted = storageStatus === 'r2_deleted';

    return {
      ...take,
      ...(serverTake?.r2_object_key !== undefined
        ? { r2_object_key: serverTake.r2_object_key }
        : {}),
      ...(serverTake?.r2_size_bytes !== undefined
        ? { r2_size_bytes: serverTake.r2_size_bytes }
        : {}),
      ...(serverTake?.r2_sha256 !== undefined
        ? { r2_sha256: serverTake.r2_sha256 }
        : {}),
      ...(serverTake?.r2_synced_at !== undefined
        ? { r2_synced_at: serverTake.r2_synced_at }
        : {}),
      ...(storageStatus !== undefined ? { storage_status: storageStatus } : {}),
      ...(serverTake?.is_pinned !== undefined
        ? { is_pinned: serverTake.is_pinned }
        : {}),
      ...(isDeleted
        ? { r2PlaybackUrl: null, r2DownloadUrl: null }
        : {
            ...(freshPlaybackUrl !== undefined
              ? { r2PlaybackUrl: freshPlaybackUrl }
              : {}),
            ...(freshDownloadUrl !== undefined
              ? { r2DownloadUrl: freshDownloadUrl }
              : {}),
          }),
    };
  });
}

function sortEpisodePlans(plans: ForgeEpisodePlan[]): ForgeEpisodePlan[] {
  return [...plans].sort((a, b) =>
    a.season_number !== b.season_number
      ? a.season_number - b.season_number
      : a.episode_number - b.episode_number
  );
}

function sortWorldAssets(assets: ForgeWorldAsset[]): ForgeWorldAsset[] {
  return [...assets].sort((a, b) =>
    a.sort_order !== b.sort_order
      ? a.sort_order - b.sort_order
      : a.created_at.localeCompare(b.created_at)
  );
}

function buildRandomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `forge-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch (err) {
    console.warn('[ForgeProductionWorkbench] Failed parsing JSON response:', err);
    return null;
  }
}

export function ForgeProductionWorkbench({
  seriesId,
  seriesSlug,
  seriesTitle,
  defaultAspectRatio,
  creatorName,
  creatorHandle,
  initialShowBible,
  capabilities,
  isCurator,
  onClose,
  onShowBibleCompiled,
  externalOdinOpenNonce = 0,
  pendingToolkitStamp = null,
  onConsumeToolkitStamp,
  toolkitItems = [],
  initialRoom,
  initialEpisodePlanId = null,
  initialShotId = null,
  onSessionChange,
  onContinuityScoreChange,
  onActiveShotLabelChange,
  onOpenToolkitTab,
  allSeriesOptions,
  onSwitchSeries,
  seriesMeta,
  externalReloadNonce,
  onBlueprintImported,
  onRefreshToolkit,
  onActiveRuneCountChange,
}: ForgeProductionWorkbenchExtendedProps) {
  const router = useRouter();

  const [activeRoom, setActiveRoom] = useState<WorkbenchRoomId>(
    initialRoom ? ROOM_SLUG_TO_ID[initialRoom] : 'writers_room'
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [syncWarning, setSyncWarning] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const [schema0005Applied, setSchema0005Applied] = useState<boolean>(true);
  const [resolvedCapabilities, setResolvedCapabilities] = useState(capabilities);
  const [existingShowBible, setExistingShowBible] = useState<ShowBible | null>(
    initialShowBible
  );

  const [worldAssets, setWorldAssets] = useState<ForgeWorldAsset[]>([]);
  const [episodePlans, setEpisodePlans] = useState<ForgeEpisodePlan[]>([]);
  const [shotCards, setShotCards] = useState<ForgeShotCard[]>([]);
  const [publishedEpisodes, setPublishedEpisodes] = useState<Episode[]>([]);
  const [shotTakes, setShotTakes] = useState<ForgeShotTake[]>([]);
  const [selectedEpisodePlanId, setSelectedEpisodePlanId] = useState<string | null>(
    initialEpisodePlanId
  );
  const [selectedShotId, setSelectedShotId] = useState<string | null>(initialShotId);
  const [requestedMicroTab, setRequestedMicroTab] = useState<{
    shotId: string;
    tab: ShotInspectorMicroTab;
    token: number;
  } | null>(null);
  const [animaticOpen, setAnimaticOpen] = useState(false);
  const [blueprintModalOpen, setBlueprintModalOpen] = useState(false);
  const [finishingReloadNonce, setFinishingReloadNonce] = useState(0);

  // Phase 11 Toolkit Stamp Dock state
  const [toolkitDockOpen, setToolkitDockOpen] = useState(false);
  const [toolkitDockShotId, setToolkitDockShotId] = useState<string | null>(null);
  const [stampNotice, setStampNotice] = useState<string | null>(null);

  // Phase 6 & 7 Eye of Odin, Dialect Inspector, Take Bin, BYOK Vault & ComfyUI Bridge overlays
  const [odinDrawerOpen, setOdinDrawerOpen] = useState(false);
  const [odinInitialTab, setOdinInitialTab] = useState<
    'counsel' | 'director_audit' | 'research_learn' | 'directory_runes'
  >('director_audit');
  const [odinDockMode, setOdinDockMode] = useState<OdinDockDisplayMode>('drawer');
  const [isDesktopLg, setIsDesktopLg] = useState<boolean>(false);
  const [odinCounselFocus, setOdinCounselFocus] =
    useState<OdinCounselFocusTarget | null>(null);
  const [surgicalEditPrefill, setSurgicalEditPrefill] = useState<{
    takeId: string;
    instruction: string;
    nonce: number;
  } | null>(null);
  const surgicalPrefillNonceRef = useRef(0);
  const [seriesRunes, setSeriesRunes] = useState<OdinKnowledgeRune[]>([]);
  const [makerRunes, setMakerRunes] = useState<OdinKnowledgeRune[]>([]);
  const [globalRunes, setGlobalRunes] = useState<OdinKnowledgeRune[]>([]);
  const [quarantinedRunes, setQuarantinedRunes] = useState<OdinKnowledgeRune[]>([]);
  const [odinAuditLog, setOdinAuditLog] = useState<OdinDirectoryAuditEntry[]>([]);
  const [schema0016Applied, setSchema0016Applied] = useState<boolean>(true);
  const [cortexMotionBlueprints, setCortexMotionBlueprints] = useState<
    OdinMotionBlueprint[]
  >(() => [...BUILTIN_ODIN_MOTION_BLUEPRINTS]);
  const [cortexMatchedShotDna, setCortexMatchedShotDna] = useState<
    OdinShotDnaEntry[]
  >([]);
  const [importedSeriesGenres, setImportedSeriesGenres] = useState<string[] | null>(null);
  const odinFetchReqIdRef = useRef(0);
  const cortexFetchReqIdRef = useRef(0);
  const [byokVaultOpen, setByokVaultOpen] = useState(false);
  const [comfyBridgeOpen, setComfyBridgeOpen] = useState(false);
  const [comfyTargetShotId, setComfyTargetShotId] = useState<string | null>(null);
  const [connectedByokCount, setConnectedByokCount] = useState(0);
  const autoSyncedByokRef = useRef(false);
  const attemptedAutoHealIdsRef = useRef<Set<string>>(new Set());
  const [dialectInspectorTarget, setDialectInspectorTarget] = useState<{
    shotId: string;
    platform?: OdinPlatformSlug;
  } | null>(null);
  const [takeBinShotId, setTakeBinShotId] = useState<string | null>(null);

  // Phase 8 Finishing Suite, Keyframe Canvas & Craft Proof Sliders
  const [schema0008Applied, setSchema0008Applied] = useState<boolean>(true);
  const [finishingProfilesByEpisodeId, setFinishingProfilesByEpisodeId] =
    useState<Record<string, ForgeFinishingProfile>>({});
  const [savingFinishingProfile, setSavingFinishingProfile] = useState(false);
  const [finishingSubTab, setFinishingSubTab] =
    useState<FinishingSubTab>('timeline_nle');
  const [craftComparisons, setCraftComparisons] = useState<
    SeriesCraftComparison[]
  >([]);
  const [canvasTargetShotId, setCanvasTargetShotId] = useState<string | null>(
    null
  );
  const [canvasLayerMode, setCanvasLayerMode] = useState<
    'blocking' | 'motion_vectors' | 'repair_mask'
  >('blocking');
  const [canvasMaskTargetTake, setCanvasMaskTargetTake] =
    useState<ForgeShotTake | null>(null);

  // Publish Show Bible compiler UI state
  const [compilerTab, setCompilerTab] = useState<CompilerPreviewTab>('markdown');
  const [compilingBible, setCompilingBible] = useState(false);
  const [compileError, setCompileError] = useState<string | null>(null);
  const [compiledNotice, setCompiledNotice] = useState<string | null>(null);
  const [copiedCompilerOutput, setCopiedCompilerOutput] = useState(false);

  // Phase 10 Playable Storyboard Pilot publishing state
  const [publishingPilot, setPublishingPilot] = useState(false);
  const [pilotFeedback, setPilotFeedback] = useState<{
    kind: 'success' | 'notice' | 'error';
    message: string;
    watchPath?: string;
  } | null>(null);

  const hydratedRef = useRef(false);
  const draftToPersistedIdRef = useRef<Map<string, string>>(new Map());
  const initialRoomAppliedRef = useRef(Boolean(initialRoom));
  const lastOdinNonceRef = useRef(0);
  const lastHandledReloadNonceRef = useRef(externalReloadNonce ?? 0);
  const appliedStampRef = useRef<ToolkitStampPayload | null>(null);
  const dockCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (dockCloseTimerRef.current) {
        clearTimeout(dockCloseTimerRef.current);
        dockCloseTimerRef.current = null;
      }
    };
  }, []);

  const persistLocalDraft = useCallback(
    (
      nextAssets: ForgeWorldAsset[],
      nextPlans: ForgeEpisodePlan[],
      nextShots: ForgeShotCard[]
    ) => {
      writeForgeDraft(seriesId, {
        worldAssets: nextAssets,
        episodePlans: nextPlans,
        shotCards: nextShots,
      });
    },
    [seriesId]
  );

  const loadWorkspace = useCallback(
    async (preferredEpisodePlanId?: string | null) => {
      setLoading(true);
      setLoadError(null);
      setSyncWarning(null);
      hydratedRef.current = false;

      try {
        const response = await fetch(
          `/api/forge/workspace?seriesId=${encodeURIComponent(seriesId)}`,
          { cache: 'no-store' }
        );
        const data = await readJsonSafe<ForgeWorkspaceSnapshot & ApiErrorPayload>(
          response
        );

        if (!response.ok || !data || !Array.isArray(data.episodePlans)) {
          const message =
            data?.error ?? 'Unable to load Forge Desk workspace.';
          throw new Error(message);
        }

        const applied = Boolean(data.schema0005Applied);
        setSchema0005Applied(applied);
        setResolvedCapabilities(data.capabilities ?? capabilities);
        setExistingShowBible(data.existingShowBible ?? initialShowBible);
        setPublishedEpisodes(data.publishedEpisodes ?? []);

        let nextAssets = sortWorldAssets(data.worldAssets ?? []);
        let nextPlans = sortEpisodePlans(data.episodePlans ?? []);
        let nextShots = [...(data.shotCards ?? [])];

        if (!applied) {
          const localDraft = readForgeDraft(seriesId);
          if (localDraft) {
            nextAssets = sortWorldAssets(localDraft.worldAssets);
            if (localDraft.episodePlans.length > 0) {
              nextPlans = sortEpisodePlans(localDraft.episodePlans);
            }
            nextShots = [...localDraft.shotCards];
          }
        }

        setWorldAssets(nextAssets);
        setEpisodePlans(nextPlans);
        setShotCards(nextShots);
        if (Array.isArray(data.takes) && data.takes.length > 0) {
          const incomingServerTakes = data.takes;
          seedPersistedTakePosters(incomingServerTakes);
          setShotTakes((prev) => {
            const localFallback =
              prev.length > 0 ? prev : readLocalShotTakes(seriesId);
            const merged = mergeShotTakesPreservingFreshR2(
              incomingServerTakes,
              localFallback
            );
            writeLocalShotTakes(seriesId, stripTransientR2Urls(merged));
            return merged;
          });
        }
        const targetEpisodePlanId =
          preferredEpisodePlanId ?? initialEpisodePlanId;
        setSelectedEpisodePlanId((prev) => {
          if (
            preferredEpisodePlanId &&
            nextPlans.some((p) => p.id === preferredEpisodePlanId)
          ) {
            return preferredEpisodePlanId;
          }
          if (prev && nextPlans.some((p) => p.id === prev)) return prev;
          if (
            targetEpisodePlanId &&
            nextPlans.some((p) => p.id === targetEpisodePlanId)
          ) {
            return targetEpisodePlanId;
          }
          return nextPlans[0]?.id ?? null;
        });
        if (!initialRoomAppliedRef.current) {
          initialRoomAppliedRef.current = true;
          setActiveRoom(nextShots.length > 0 ? 'shot_sequencer' : 'writers_room');
        }
        hydratedRef.current = true;
      } catch (err) {
        console.error('[ForgeProductionWorkbench] workspace load failed:', err);
        const message =
          err instanceof Error
            ? err.message
            : 'Network error loading Forge Desk.';
        const localDraft = readForgeDraft(seriesId);

        if (localDraft) {
          const nextAssets = sortWorldAssets(localDraft.worldAssets);
          const nextPlans = sortEpisodePlans(localDraft.episodePlans);
          const nextShots = [...localDraft.shotCards];
          setSchema0005Applied(false);
          setWorldAssets(nextAssets);
          setEpisodePlans(nextPlans);
          setShotCards(nextShots);
          const targetEpisodePlanId =
            preferredEpisodePlanId ?? initialEpisodePlanId;
          setSelectedEpisodePlanId((prev) => {
            if (
              preferredEpisodePlanId &&
              nextPlans.some((p) => p.id === preferredEpisodePlanId)
            ) {
              return preferredEpisodePlanId;
            }
            if (prev && nextPlans.some((p) => p.id === prev)) return prev;
            if (
              targetEpisodePlanId &&
              nextPlans.some((p) => p.id === targetEpisodePlanId)
            ) {
              return targetEpisodePlanId;
            }
            return nextPlans[0]?.id ?? null;
          });
          if (!initialRoomAppliedRef.current) {
            initialRoomAppliedRef.current = true;
            setActiveRoom(
              nextShots.length > 0 ? 'shot_sequencer' : 'writers_room'
            );
          }
          setSyncWarning(
            `${message} Loaded your browser local draft so work continues uninterrupted.`
          );
          hydratedRef.current = true;
        } else {
          setLoadError(message);
        }
      } finally {
        setLoading(false);
      }
    },
    [capabilities, initialEpisodePlanId, initialShowBible, seriesId]
  );

  const syncByokCount = useCallback(async () => {
    const localEntries = readDeviceByokVault();
    const providerSet = new Set<ByokProviderSlug>(
      localEntries.map((entry) => entry.provider)
    );
    setConnectedByokCount(providerSet.size);

    try {
      const response = await fetch('/api/maker/byok', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) return;

      const data = (await response.json()) as {
        ok?: boolean;
        cloudEncryptionAvailable?: boolean;
        connections?: ByokConnectionRecord[];
      } | null;
      const connections = Array.isArray(data?.connections) ? data.connections : [];
      for (const conn of connections) {
        if (conn.is_active) {
          providerSet.add(conn.provider);
        }
      }

      if (
        !autoSyncedByokRef.current &&
        data?.cloudEncryptionAvailable &&
        localEntries.length > 0
      ) {
        autoSyncedByokRef.current = true;
        const unsynced = localEntries.filter(
          (entry) =>
            !entry.sessionOnly &&
            !connections.some(
              (conn) =>
                conn.provider === entry.provider &&
                conn.storage_mode === 'encrypted_cloud' &&
                conn.is_active
            )
        );
        let syncedAny = false;
        for (const entry of unsynced) {
          try {
            const keyHint = maskApiKeyHint(entry.apiKey);
            const postRes = await fetch('/api/maker/byok', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                provider: entry.provider,
                storage_mode: 'encrypted_cloud',
                storageMode: 'encrypted_cloud',
                key_hint: keyHint,
                keyHint,
                apiKey: entry.apiKey,
              }),
            });
            if (postRes.ok) {
              syncedAny = true;
              providerSet.add(entry.provider);
            }
          } catch (syncErr) {
            console.warn(
              '[ForgeProductionWorkbench] Automatic cloud BYOK sync skipped:',
              syncErr
            );
          }
        }
        if (syncedAny && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('fableforge:byok-updated'));
        }
      }

      setConnectedByokCount(providerSet.size);
    } catch (err) {
      console.warn('[ForgeProductionWorkbench] Cloud BYOK union count check skipped:', err);
    }
  }, []);

  useEffect(() => {
    void syncByokCount();
    const handleVaultUpdated = () => {
      void syncByokCount();
    };
    window.addEventListener('fableforge:byok-updated', handleVaultUpdated);
    return () => {
      window.removeEventListener('fableforge:byok-updated', handleVaultUpdated);
    };
  }, [syncByokCount]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  const activeRunes = useMemo(
    () => [...seriesRunes, ...makerRunes, ...globalRunes],
    [globalRunes, makerRunes, seriesRunes]
  );

  useEffect(() => {
    setImportedSeriesGenres(null);
  }, [seriesId]);

  const effectiveSeriesGenres = useMemo(
    () => importedSeriesGenres ?? seriesMeta?.genreTags,
    [importedSeriesGenres, seriesMeta?.genreTags]
  );

  useEffect(() => {
    onActiveRuneCountChange?.(activeRunes.length);
  }, [activeRunes.length, onActiveRuneCountChange]);

  const refreshOdinDirectory = useCallback(async () => {
    const reqId = ++odinFetchReqIdRef.current;
    try {
      const response = await fetch(
        `/api/forge/odin/directory?seriesId=${encodeURIComponent(seriesId)}`,
        { cache: 'no-store' }
      );
      if (!response.ok) {
        console.warn(
          '[ForgeProductionWorkbench] Odin directory fetch returned status:',
          response.status
        );
        return;
      }
      const data = await readJsonSafe<OdinDirectoryGetResponse>(response);
      if (reqId !== odinFetchReqIdRef.current || !data || data.ok === false) {
        return;
      }
      setSeriesRunes(Array.isArray(data.seriesRunes) ? data.seriesRunes : []);
      setMakerRunes(Array.isArray(data.makerRunes) ? data.makerRunes : []);
      setGlobalRunes(Array.isArray(data.globalRunes) ? data.globalRunes : []);
      setQuarantinedRunes(
        Array.isArray(data.quarantinedRunes) ? data.quarantinedRunes : []
      );
      setOdinAuditLog(Array.isArray(data.auditLog) ? data.auditLog : []);
      setSchema0016Applied(data.schema0016Applied !== false);
    } catch (err) {
      console.warn(
        '[ForgeProductionWorkbench] Odin directory fetch skipped:',
        err
      );
    }
  }, [seriesId]);

  useEffect(() => {
    const reqRef = odinFetchReqIdRef;
    void refreshOdinDirectory();
    return () => {
      reqRef.current += 1;
    };
  }, [refreshOdinDirectory]);

  const handleOpenOdinDirectory = useCallback(() => {
    setOdinInitialTab('directory_runes');
    setTakeBinShotId(null);
    setOdinDrawerOpen(true);
  }, []);

  const handleToggleOdinDockMode = useCallback(() => {
    setOdinDockMode((prev) => {
      const next: OdinDockDisplayMode = prev === 'docked' ? 'drawer' : 'docked';
      writeOdinDockMode(next);
      return next;
    });
  }, []);

  const handleAskOdinFromWorkspace = useCallback(
    (focus: OdinCounselFocusTarget) => {
      setOdinCounselFocus(focus);
      setOdinInitialTab('counsel');
      setTakeBinShotId(null);
      setOdinDrawerOpen(true);
    },
    []
  );

  useEffect(() => {
    setOdinDockMode(readOdinDockMode());
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mql = window.matchMedia('(min-width: 1024px)');
    setIsDesktopLg(mql.matches);
    const handleMediaChange = (event: MediaQueryListEvent) => {
      setIsDesktopLg(event.matches);
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', handleMediaChange);
      return () => mql.removeEventListener('change', handleMediaChange);
    }
    mql.addListener(handleMediaChange);
    return () => mql.removeListener(handleMediaChange);
  }, []);

  const handleRuneLearned = useCallback(() => {
    void refreshOdinDirectory();
  }, [refreshOdinDirectory]);

  // Load shot takes once per series with priority merge & persisted poster seeding
  useEffect(() => {
    let active = true;

    const loadShotTakes = async () => {
      const localTakes = readLocalShotTakes(seriesId);
      seedPersistedTakePosters(localTakes);

      let mergedTakes: ForgeShotTake[] = localTakes;
      try {
        const response = await fetch(
          `/api/forge/takes?seriesId=${encodeURIComponent(seriesId)}`,
          { cache: 'no-store' }
        );
        const data = await readJsonSafe<ShotTakesListResponse>(response);
        if (!active) return;

        if (response.ok && data?.ok && Array.isArray(data.takes)) {
          const serverTakes = data.takes;
          setShotTakes((prev) => {
            const baseLocal = prev.length > 0 ? prev : localTakes;
            mergedTakes = mergeShotTakesPreservingFreshR2(
              serverTakes,
              baseLocal
            );
            seedPersistedTakePosters(mergedTakes);
            writeLocalShotTakes(seriesId, stripTransientR2Urls(mergedTakes));
            return mergedTakes;
          });
        } else {
          setShotTakes((prev) => (prev.length > 0 ? prev : localTakes));
        }
      } catch (err) {
        console.warn('[ForgeProductionWorkbench] shot takes load failed, using local fallback:', err);
        if (active) {
          setShotTakes(localTakes);
        }
      }
    };

    void loadShotTakes();

    return () => {
      active = false;
    };
  }, [seriesId]);

  // Guarded one-time auto-heal of stale failed/running Gemini Omni takes (v1_... IDs)
  useEffect(() => {
    const staleGeminiTakes = shotTakes.filter((take) => {
      const jobId = take.provider_job_id?.trim() ?? '';
      if (!jobId.startsWith('v1_')) return false;
      if (take.status === 'succeeded') return false;
      if (attemptedAutoHealIdsRef.current.has(take.id)) return false;
      return true;
    });

    if (staleGeminiTakes.length === 0) return;

    let cancelled = false;

    const healTakes = async () => {
      const byokHeaders = getByokHeaderForProvider('gemini_veo');
      for (const take of staleGeminiTakes) {
        if (cancelled) return;
        attemptedAutoHealIdsRef.current.add(take.id);

        try {
          const isSparkTake = take.billing_mode === 'spark_credits';
          const response = await fetch('/api/forge/render/status', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(isSparkTake ? {} : byokHeaders),
            },
            body: JSON.stringify({
              seriesId,
              takeId: take.id,
              providerJobId: take.provider_job_id,
              platformSlug: take.platform_slug,
              byokProvider: 'gemini_veo',
              ...(isSparkTake ? { billingMode: 'spark_credits' as const } : {}),
            }),
          });
          if (!response.ok || cancelled) {
            if (
              !isSparkTake &&
              (response.status === 400 ||
                response.status === 401 ||
                response.status === 403)
            ) {
              break;
            }
            continue;
          }

          const payload = (await response.json()) as {
            ok?: boolean;
            status?: ForgeShotTake['status'];
            preview_video_url?: string | null;
            preview_expires_at?: string | null;
            error_message?: string | null;
            take?: ForgeShotTake | null;
          } | null;

          if (!payload?.ok || payload.status !== 'succeeded' || cancelled) {
            continue;
          }

          const healedTake: ForgeShotTake = payload.take
            ? {
                ...payload.take,
                billing_mode: payload.take.billing_mode ?? take.billing_mode,
                spark_credits_charged:
                  payload.take.spark_credits_charged ?? take.spark_credits_charged,
                spark_hold_id: payload.take.spark_hold_id ?? take.spark_hold_id,
              }
            : {
                ...take,
                status: 'succeeded',
                preview_video_url: payload.preview_video_url ?? take.preview_video_url,
                preview_expires_at: payload.preview_expires_at ?? take.preview_expires_at,
                error_message: null,
                updated_at: new Date().toISOString(),
              };

          setShotTakes((prev) => {
            const next = mergeShotTakesWithPriority([healedTake], prev);
            writeLocalShotTakes(seriesId, stripTransientR2Urls(next));
            return next;
          });

          if (healedTake.shot_card_id) {
            setShotCards((prev) =>
              prev.map((card) =>
                card.id === healedTake.shot_card_id &&
                (card.render_status === 'planned' || card.render_status === 'keyframed')
                  ? {
                      ...card,
                      render_status: 'rendered',
                      updated_at: new Date().toISOString(),
                    }
                  : card
              )
            );
          }
        } catch (err) {
          console.warn('[ForgeProductionWorkbench] Auto-heal Gemini take skipped:', err);
        }
      }
    };

    void healTakes();

    return () => {
      cancelled = true;
    };
  }, [seriesId, shotTakes]);

  // Load Raw vs. Human Craft comparisons once per series with pre-0008 localStorage fallback
  useEffect(() => {
    let active = true;

    const loadCraftComparisons = async () => {
      const localItems = readLocalCraftComparisons(seriesId);
      try {
        const response = await fetch(
          `/api/forge/craft-comparisons?seriesId=${encodeURIComponent(seriesId)}`,
          { cache: 'no-store' }
        );
        const data = await readJsonSafe<CraftComparisonsListResponse>(response);
        if (!active) return;

        if (data?.migration0008Required || data?.schema0008Applied === false) {
          setSchema0008Applied(false);
        }

        const serverItems = Array.isArray(data?.comparisons)
          ? data.comparisons
          : Array.isArray(data?.craftComparisons)
            ? data.craftComparisons
            : null;

        if (response.ok && data?.ok !== false && serverItems) {
          if (data?.schema0008Applied && !data?.migration0008Required) {
            setCraftComparisons(serverItems);
            writeLocalCraftComparisons(seriesId, serverItems);
          } else {
            const merged = localItems.length > 0 ? localItems : serverItems;
            setCraftComparisons(merged);
          }
          return;
        }
      } catch (err) {
        console.warn(
          '[ForgeProductionWorkbench] craft comparisons load failed, using local fallback:',
          err
        );
      }

      if (active) {
        setCraftComparisons(localItems);
      }
    };

    void loadCraftComparisons();

    return () => {
      active = false;
    };
  }, [seriesId]);

  // Keep localStorage draft continuously synced when operating pre-0005
  useEffect(() => {
    if (!hydratedRef.current || schema0005Applied) return;
    persistLocalDraft(worldAssets, episodePlans, shotCards);
  }, [episodePlans, persistLocalDraft, schema0005Applied, shotCards, worldAssets]);

  useEffect(() => {
    if (!copiedCompilerOutput) return;
    const timer = window.setTimeout(() => setCopiedCompilerOutput(false), 2200);
    return () => window.clearTimeout(timer);
  }, [copiedCompilerOutput]);

  useEffect(() => {
    if (!stampNotice) return;
    const timer = window.setTimeout(() => setStampNotice(null), 3200);
    return () => window.clearTimeout(timer);
  }, [stampNotice]);

  useEffect(() => {
    if (
      externalOdinOpenNonce > 0 &&
      externalOdinOpenNonce !== lastOdinNonceRef.current
    ) {
      lastOdinNonceRef.current = externalOdinOpenNonce;
      setOdinInitialTab('director_audit');
      setOdinDrawerOpen(true);
    }
  }, [externalOdinOpenNonce]);

  useEffect(() => {
    const handleForgeOdinOpen = () => {
      if (!odinDrawerOpen) {
        setOdinInitialTab('counsel');
        setTakeBinShotId(null);
        setOdinDrawerOpen(true);
        return;
      }
      setOdinDrawerOpen(false);
    };
    window.addEventListener(FORGE_ODIN_OPEN_EVENT, handleForgeOdinOpen);
    return () => {
      window.removeEventListener(FORGE_ODIN_OPEN_EVENT, handleForgeOdinOpen);
    };
  }, [odinDrawerOpen]);

  useEffect(() => {
    if (
      externalReloadNonce !== undefined &&
      externalReloadNonce > lastHandledReloadNonceRef.current
    ) {
      lastHandledReloadNonceRef.current = externalReloadNonce;
      setSyncWarning(null);
      setActiveRoom('shot_sequencer');
      void loadWorkspace(initialEpisodePlanId);
      void refreshOdinDirectory();
    }
  }, [externalReloadNonce, initialEpisodePlanId, loadWorkspace, refreshOdinDirectory]);

  const sortedPlans = useMemo(
    () => sortEpisodePlans(episodePlans),
    [episodePlans]
  );

  const activeEpisodePlan = useMemo(() => {
    if (sortedPlans.length === 0) return null;
    if (selectedEpisodePlanId) {
      const matched = sortedPlans.find((p) => p.id === selectedEpisodePlanId);
      if (matched) return matched;
    }
    return sortedPlans[0];
  }, [selectedEpisodePlanId, sortedPlans]);

  const activeAutoPruneTakes = activeEpisodePlan?.auto_prune_takes ?? true;

  // Hydrate ForgeFinishingProfile for the active episode plan from /api/forge/finishing + localStorage fallback
  useEffect(() => {
    const epPlanId = activeEpisodePlan?.id;
    if (!epPlanId) return;
    let active = true;

    const localProfile = readLocalFinishingProfile(seriesId, epPlanId);
    setFinishingProfilesByEpisodeId((prev) => {
      if (prev[epPlanId]) return prev;
      return {
        ...prev,
        [epPlanId]: localProfile ?? createDefaultFinishingProfile(seriesId, epPlanId),
      };
    });

    const loadFinishingProfile = async () => {
      try {
        const response = await fetch(
          `/api/forge/finishing?seriesId=${encodeURIComponent(
            seriesId
          )}&episodePlanId=${encodeURIComponent(epPlanId)}`,
          { cache: 'no-store' }
        );
        const data = await readJsonSafe<FinishingProfileGetResponse>(response);
        if (!active) return;

        if (data?.migration0008Required || data?.schema0008Applied === false) {
          setSchema0008Applied(false);
        }

        const isCloudReady =
          response.ok &&
          data?.ok !== false &&
          data?.schema0008Applied !== false &&
          !data?.migration0008Required;

        if (isCloudReady && Array.isArray(data?.profiles)) {
          const batchProfiles = data.profiles;
          if (batchProfiles.length > 0) {
            setFinishingProfilesByEpisodeId((prev) => {
              const next = { ...prev };
              for (const prof of batchProfiles) {
                next[prof.episode_plan_id] = prof;
                writeLocalFinishingProfile(prof);
              }
              return next;
            });
          }
        }

        const serverProfile =
          data?.profile ??
          data?.finishingProfile ??
          data?.profiles?.find((p) => p.episode_plan_id === epPlanId) ??
          null;

        if (isCloudReady && serverProfile) {
          setFinishingProfilesByEpisodeId((prev) => ({
            ...prev,
            [epPlanId]: serverProfile,
          }));
          writeLocalFinishingProfile(serverProfile);
          return;
        }

        if (localProfile) {
          setFinishingProfilesByEpisodeId((prev) => ({
            ...prev,
            [epPlanId]: localProfile,
          }));
        }
      } catch (err) {
        console.warn(
          '[ForgeProductionWorkbench] finishing profile load failed, using local fallback:',
          err
        );
      }
    };

    void loadFinishingProfile();

    return () => {
      active = false;
    };
  }, [activeEpisodePlan?.id, seriesId, finishingReloadNonce, externalReloadNonce]);

  const activeEpisodeShots = useMemo(() => {
    if (!activeEpisodePlan) return [];
    return shotCards
      .filter((s) => s.episode_plan_id === activeEpisodePlan.id)
      .sort((a, b) => a.shot_number - b.shot_number);
  }, [activeEpisodePlan, shotCards]);

  const effectiveSelectedShotId = useMemo(() => {
    if (
      selectedShotId &&
      activeEpisodeShots.some((s) => s.id === selectedShotId)
    ) {
      return selectedShotId;
    }
    return activeEpisodeShots[0]?.id ?? null;
  }, [activeEpisodeShots, selectedShotId]);

  const effectiveSelectedShot = useMemo(() => {
    if (!effectiveSelectedShotId) return null;
    return (
      activeEpisodeShots.find((s) => s.id === effectiveSelectedShotId) ??
      shotCards.find((s) => s.id === effectiveSelectedShotId) ??
      null
    );
  }, [activeEpisodeShots, effectiveSelectedShotId, shotCards]);

  const effectiveMediumTag = useMemo(
    () =>
      inferSeriesMediumTag({
        seriesGenres: effectiveSeriesGenres,
        worldAssets,
      }),
    [effectiveSeriesGenres, worldAssets]
  );

  const selectedShotType = effectiveSelectedShot?.shot_type ?? '';
  const selectedCameraMotion = effectiveSelectedShot?.camera_motion ?? '';

  useEffect(() => {
    const reqId = ++cortexFetchReqIdRef.current;
    const reqRef = cortexFetchReqIdRef;
    const params = new URLSearchParams();
    params.set('mediumTag', effectiveMediumTag);
    if (selectedShotType) {
      params.set('shotType', selectedShotType);
    }
    if (selectedCameraMotion) {
      params.set('cameraMotion', selectedCameraMotion);
    }

    const hydrateCortex = async () => {
      try {
        const response = await fetch(`/api/forge/odin/cortex?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!response.ok) {
          return;
        }
        const data = await readJsonSafe<OdinCortexRecallResponse>(response);
        if (reqId !== reqRef.current || !data || !data.ok) {
          return;
        }
        if (Array.isArray(data.motionBlueprints) && data.motionBlueprints.length > 0) {
          setCortexMotionBlueprints(data.motionBlueprints);
        }
        if (Array.isArray(data.matchedShotDna)) {
          setCortexMatchedShotDna(data.matchedShotDna);
        }
      } catch (err) {
        console.warn(
          '[ForgeProductionWorkbench] Odin Cortex recall skipped, keeping built-in rigs:',
          err
        );
      }
    };

    void hydrateCortex();

    return () => {
      reqRef.current += 1;
    };
  }, [effectiveMediumTag, selectedCameraMotion, selectedShotType, seriesId]);

  const activeShotLabelForParent = useMemo(() => {
    if (!effectiveSelectedShot) return null;
    const shotCode = `S${String(effectiveSelectedShot.shot_number).padStart(2, '0')}`;
    const shotTypeText = effectiveSelectedShot.shot_type.replace(/_/g, ' ');
    return `${shotCode} · ${shotTypeText}`;
  }, [effectiveSelectedShot]);

  useEffect(() => {
    onActiveShotLabelChange?.(activeShotLabelForParent);
  }, [activeShotLabelForParent, onActiveShotLabelChange]);

  const canDispatchGpu = canDispatchLocalGpu({
    makerLevel: resolvedCapabilities.levelNumber,
    isCurator,
  });

  const canExportBountyKit = Boolean(
    isCurator ||
      resolvedCapabilities.isStudioBridgeEligible ||
      (resolvedCapabilities.levelNumber ?? 0) >= 4
  );

  const takesByShotId = useMemo(() => {
    const grouped: Record<string, ForgeShotTake[]> = {};
    for (const take of shotTakes) {
      if (!take.shot_card_id) continue;
      if (!grouped[take.shot_card_id]) {
        grouped[take.shot_card_id] = [];
      }
      grouped[take.shot_card_id].push(take);
    }
    for (const key of Object.keys(grouped)) {
      grouped[key].sort(
        (a, b) =>
          b.take_number - a.take_number || b.created_at.localeCompare(a.created_at)
      );
    }
    return grouped;
  }, [shotTakes]);

  const odinAudit = useMemo(
    () =>
      auditWorkspaceContinuity({
        episodePlans: sortedPlans,
        activeEpisodePlan,
        shotCards,
        worldAssets,
        activeRunes,
        seriesGenres: effectiveSeriesGenres,
      }),
    [
      activeEpisodePlan,
      activeRunes,
      effectiveSeriesGenres,
      shotCards,
      sortedPlans,
      worldAssets,
    ]
  );

  useEffect(() => {
    onContinuityScoreChange?.(odinAudit.score);
  }, [odinAudit.score, onContinuityScoreChange]);

  useEffect(() => {
    if (loading || !hydratedRef.current) return;
    onSessionChange?.({
      seriesId,
      episodePlanId: activeEpisodePlan?.id ?? null,
      room: ROOM_ID_TO_SLUG[activeRoom],
      shotId: effectiveSelectedShotId,
    });
  }, [
    activeEpisodePlan?.id,
    activeRoom,
    effectiveSelectedShotId,
    loading,
    onSessionChange,
    seriesId,
  ]);

  const dialectTargetShot = useMemo(() => {
    if (!dialectInspectorTarget) return null;
    return (
      shotCards.find((s) => s.id === dialectInspectorTarget.shotId) ?? null
    );
  }, [dialectInspectorTarget, shotCards]);

  const takeBinShot = useMemo(() => {
    if (!takeBinShotId) return null;
    return shotCards.find((s) => s.id === takeBinShotId) ?? null;
  }, [shotCards, takeBinShotId]);

  const takeBinEpisodePlan = useMemo(() => {
    if (!takeBinShot) return activeEpisodePlan;
    return (
      sortedPlans.find((p) => p.id === takeBinShot.episode_plan_id) ??
      activeEpisodePlan
    );
  }, [activeEpisodePlan, sortedPlans, takeBinShot]);

  const comfyTargetShot = useMemo(() => {
    if (comfyTargetShotId) {
      const matched = shotCards.find((s) => s.id === comfyTargetShotId);
      if (matched) return matched;
    }
    return activeEpisodeShots[0] ?? shotCards[0] ?? null;
  }, [activeEpisodeShots, comfyTargetShotId, shotCards]);

  const comfyCharacters = useMemo(() => {
    const allCharacters = worldAssets.filter((a) => a.asset_type === 'character');
    if (!comfyTargetShot) return allCharacters;
    const matched = comfyTargetShot.character_asset_ids
      .map((id) => worldAssets.find((a) => a.id === id))
      .filter((a): a is ForgeWorldAsset => Boolean(a));
    return matched.length > 0 ? matched : allCharacters;
  }, [comfyTargetShot, worldAssets]);

  const comfyLocation = useMemo(() => {
    if (!comfyTargetShot?.location_asset_id) return null;
    return (
      worldAssets.find((a) => a.id === comfyTargetShot.location_asset_id) ?? null
    );
  }, [comfyTargetShot, worldAssets]);

  const comfyLensLut = useMemo(() => {
    if (!comfyTargetShot?.lens_asset_id) return null;
    return (
      worldAssets.find((a) => a.id === comfyTargetShot.lens_asset_id) ?? null
    );
  }, [comfyTargetShot, worldAssets]);

  const compiledXRayCues = useMemo(
    () =>
      compileForgeShotsToXRayCues({
        seriesId,
        episodes: publishedEpisodes,
        episodePlans: sortedPlans,
        shotCards,
        worldAssets,
      }),
    [publishedEpisodes, seriesId, shotCards, sortedPlans, worldAssets]
  );

  const totalXRayCueSeconds = useMemo(
    () =>
      compiledXRayCues.reduce(
        (acc, cue) => acc + Math.max(0, cue.end_seconds - cue.start_seconds),
        0
      ),
    [compiledXRayCues]
  );

  const activeFinishingProfile = useMemo(() => {
    const epId = activeEpisodePlan?.id ?? 'default';
    const existing = finishingProfilesByEpisodeId[epId];
    if (existing) return existing;
    if (activeEpisodePlan) {
      const local = readLocalFinishingProfile(seriesId, epId);
      if (local) return local;
    }
    return createDefaultFinishingProfile(seriesId, epId);
  }, [activeEpisodePlan, finishingProfilesByEpisodeId, seriesId]);

  const allFinishingProfiles = useMemo(() => {
    const byId: Record<string, ForgeFinishingProfile> = {
      ...finishingProfilesByEpisodeId,
    };
    for (const plan of sortedPlans) {
      if (!byId[plan.id]) {
        const local = readLocalFinishingProfile(seriesId, plan.id);
        if (local) {
          byId[plan.id] = local;
        }
      }
    }
    if (activeEpisodePlan && !byId[activeEpisodePlan.id]) {
      byId[activeEpisodePlan.id] = activeFinishingProfile;
    }
    return Object.values(byId);
  }, [
    activeEpisodePlan,
    activeFinishingProfile,
    finishingProfilesByEpisodeId,
    seriesId,
    sortedPlans,
  ]);

  const canvasTargetShot = useMemo(() => {
    if (!canvasTargetShotId) return null;
    return shotCards.find((s) => s.id === canvasTargetShotId) ?? null;
  }, [canvasTargetShotId, shotCards]);

  const canvasTargetProfile = useMemo(() => {
    if (!canvasTargetShot) return activeFinishingProfile;
    const epId = canvasTargetShot.episode_plan_id;
    return (
      finishingProfilesByEpisodeId[epId] ??
      readLocalFinishingProfile(seriesId, epId) ??
      createDefaultFinishingProfile(seriesId, epId)
    );
  }, [
    activeFinishingProfile,
    canvasTargetShot,
    finishingProfilesByEpisodeId,
    seriesId,
  ]);

  const canvasInitialShapes = useMemo(() => {
    if (!canvasTargetShot) return [];
    return (
      canvasTargetProfile.shot_edit_decisions[canvasTargetShot.id]
        ?.canvasAnnotations ?? []
    );
  }, [canvasTargetProfile, canvasTargetShot]);

  const canvasCharacters = useMemo(() => {
    const allChars = worldAssets.filter((a) => a.asset_type === 'character');
    if (!canvasTargetShot || canvasTargetShot.character_asset_ids.length === 0) {
      return allChars;
    }
    const tagged = canvasTargetShot.character_asset_ids
      .map((id) => allChars.find((a) => a.id === id))
      .filter((a): a is ForgeWorldAsset => Boolean(a));
    return tagged.length > 0 ? tagged : allChars;
  }, [canvasTargetShot, worldAssets]);

  const totalBlockedShotsCount = useMemo(() => {
    const seenShotIds = new Set<string>();
    for (const profile of allFinishingProfiles) {
      for (const [shotId, decision] of Object.entries(
        profile.shot_edit_decisions ?? {}
      )) {
        if (
          Array.isArray(decision.canvasAnnotations) &&
          decision.canvasAnnotations.length > 0
        ) {
          seenShotIds.add(shotId);
        }
      }
    }
    return seenShotIds.size;
  }, [allFinishingProfiles]);

  const totalCraftComparisonMinutes = useMemo(
    () =>
      craftComparisons.reduce(
        (sum, item) =>
          sum +
          (Number.isFinite(item.manual_minutes_logged)
            ? Math.max(0, item.manual_minutes_logged)
            : 0),
        0
      ),
    [craftComparisons]
  );

  const activeLookPresetMeta = useMemo(
    () =>
      LOOK_PRESET_MAP[activeFinishingProfile.look_preset_slug] ??
      LOOK_PRESET_MAP.kodak_2383_print,
    [activeFinishingProfile.look_preset_slug]
  );

  const compiledPreview = useMemo(
    () =>
      compileForgeWorkspaceToShowBible({
        seriesTitle,
        creatorName,
        worldAssets,
        episodePlans: sortedPlans,
        shotCards,
        shotTakes,
        craftComparisons,
        finishingProfiles: allFinishingProfiles,
        existingBible: existingShowBible,
      }),
    [
      allFinishingProfiles,
      craftComparisons,
      creatorName,
      existingShowBible,
      seriesTitle,
      shotCards,
      shotTakes,
      sortedPlans,
      worldAssets,
    ]
  );

  const compiledMarkdownText = useMemo(() => {
    const sections: string[] = [
      `# ${seriesTitle} — Compiled Show Bible`,
      `**Director / Showrunner:** ${creatorName} (@${creatorHandle})`,
      `**Generation Stack (${compiledPreview.generation_stack.length} tools):** ${
        compiledPreview.generation_stack.length > 0
          ? compiledPreview.generation_stack.map((t) => t.tool_name).join(', ')
          : 'None logged yet'
      }`,
      `**Character Sheets (${compiledPreview.character_sheets.length}):** ${
        compiledPreview.character_sheets.length > 0
          ? compiledPreview.character_sheets
              .map((c) => `${c.name} [${c.seed}]`)
              .join(' · ')
          : 'None logged yet'
      }`,
    ];

    if (compiledPreview.world_lore_markdown) {
      sections.push(compiledPreview.world_lore_markdown);
    }
    if (compiledPreview.timeline_rules_markdown) {
      sections.push(compiledPreview.timeline_rules_markdown);
    }

    sections.push(
      '## Human Authorship & USCO Provenance',
      `- **Script Author:** ${compiledPreview.human_authorship_log.script_author ?? creatorName}`,
      `- **NLE & Sequence Editor:** ${compiledPreview.human_authorship_log.nle_editor ?? creatorName}`,
      `- **Estimated Human Craft Hours:** ${compiledPreview.human_authorship_log.manual_inpainting_hours ?? 0} hrs`,
      compiledPreview.human_authorship_log.finishing_look_summary
        ? `- **Finishing Look & NLE Master:** ${compiledPreview.human_authorship_log.finishing_look_summary}`
        : '',
      craftComparisons.length > 0
        ? `- **Raw vs. Human Craft Proof Sliders:** ${craftComparisons.length} documented before/after authorship proofs`
        : '',
      compiledPreview.human_authorship_log.voice_provenance
        ? `- **Voice & Sound Provenance:** ${compiledPreview.human_authorship_log.voice_provenance}`
        : '',
      compiledPreview.human_authorship_log.compositing_notes
        ? `- **Compositing & Craft Notes:** ${compiledPreview.human_authorship_log.compositing_notes}`
        : ''
    );

    if (compiledPreview.prompt_ledger.length > 0) {
      sections.push(
        `## Shot Prompt Ledger (${compiledPreview.prompt_ledger.length} entries)`,
        ...compiledPreview.prompt_ledger
          .slice(0, 24)
          .map(
            (entry) =>
              `- **${entry.shot_timestamp}**${entry.sampler ? ` (${entry.sampler})` : ''}: ${entry.positive_prompt}`
          )
      );
      if (compiledPreview.prompt_ledger.length > 24) {
        sections.push(
          `…and ${compiledPreview.prompt_ledger.length - 24} additional sequenced shot prompts.`
        );
      }
    }

    return sections.filter(Boolean).join('\n\n');
  }, [
    compiledPreview,
    craftComparisons.length,
    creatorHandle,
    creatorName,
    seriesTitle,
  ]);

  const compiledJsonText = useMemo(() => {
    const payload = {
      generation_stack: compiledPreview.generation_stack,
      character_sheets: compiledPreview.character_sheets,
      prompt_ledger: compiledPreview.prompt_ledger,
      world_lore_markdown: compiledPreview.world_lore_markdown,
      timeline_rules_markdown: compiledPreview.timeline_rules_markdown,
      human_authorship_log: compiledPreview.human_authorship_log,
    };
    return JSON.stringify(payload, null, 2);
  }, [compiledPreview]);

  const handleSelectEpisodePlan = useCallback((episodePlanId: string) => {
    const resolved =
      draftToPersistedIdRef.current.get(episodePlanId) ?? episodePlanId;
    setSelectedEpisodePlanId(resolved);
  }, []);

  // Arc Callbacks
  const handleSaveEpisodePlan = async (plan: ForgeEpisodePlanUpsertInput) => {
    setBusyAction('save-episode');
    try {
      const response = await fetch('/api/forge/episode-plans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seriesId, ...plan }),
      });

      const data = await readJsonSafe<EpisodePlanMutationResponse>(response);
      if (!response.ok || !data?.ok || !data.episodePlan) {
        throw new Error(data?.error ?? 'Unable to save episode plan.');
      }

      if (data.migration0005Required) {
        setSchema0005Applied(false);
      }

      const saved = data.episodePlan;
      draftToPersistedIdRef.current.set(plan.id, saved.id);

      setEpisodePlans((prev) => {
        const filtered = prev.filter(
          (p) =>
            p.id !== plan.id &&
            p.id !== saved.id &&
            !(
              p.season_number === saved.season_number &&
              p.episode_number === saved.episode_number
            )
        );
        return sortEpisodePlans([...filtered, saved]);
      });

      if (plan.id !== saved.id) {
        setShotCards((prev) =>
          prev.map((shot) =>
            shot.episode_plan_id === plan.id
              ? { ...shot, episode_plan_id: saved.id }
              : shot
          )
        );
      }
      setSelectedEpisodePlanId(saved.id);
    } catch (err) {
      if (!schema0005Applied && err instanceof TypeError) {
        const now = new Date().toISOString();
        const existing = episodePlans.find((p) => p.id === plan.id);
        const offlinePlan: ForgeEpisodePlan = {
          ...plan,
          created_at: existing?.created_at ?? now,
          updated_at: now,
        };
        const nextPlans = sortEpisodePlans([
          ...episodePlans.filter((p) => p.id !== plan.id),
          offlinePlan,
        ]);
        setEpisodePlans(nextPlans);
        setSelectedEpisodePlanId(offlinePlan.id);
        persistLocalDraft(worldAssets, nextPlans, shotCards);
        return;
      }
      throw err;
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteEpisodePlan = async (episodePlanId: string) => {
    setBusyAction('delete-episode');
    try {
      const response = await fetch(
        `/api/forge/episode-plans?seriesId=${encodeURIComponent(seriesId)}&id=${encodeURIComponent(episodePlanId)}`,
        { method: 'DELETE' }
      );
      const data = await readJsonSafe<EpisodePlanMutationResponse>(response);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error ?? 'Unable to delete episode plan.');
      }

      if (data.migration0005Required) {
        setSchema0005Applied(false);
      }

      const nextPlans = sortEpisodePlans(
        episodePlans.filter((p) => p.id !== episodePlanId)
      );
      const nextShots = shotCards.filter(
        (s) => s.episode_plan_id !== episodePlanId
      );
      setEpisodePlans(nextPlans);
      setShotCards(nextShots);
      setSelectedEpisodePlanId((prev) =>
        prev === episodePlanId ? (nextPlans[0]?.id ?? null) : prev
      );
    } catch (err) {
      if (!schema0005Applied && err instanceof TypeError) {
        const nextPlans = sortEpisodePlans(
          episodePlans.filter((p) => p.id !== episodePlanId)
        );
        const nextShots = shotCards.filter(
          (s) => s.episode_plan_id !== episodePlanId
        );
        setEpisodePlans(nextPlans);
        setShotCards(nextShots);
        setSelectedEpisodePlanId((prev) =>
          prev === episodePlanId ? (nextPlans[0]?.id ?? null) : prev
        );
        persistLocalDraft(worldAssets, nextPlans, nextShots);
        return;
      }
      throw err;
    } finally {
      setBusyAction(null);
    }
  };

  const handleSeedSeasonArc = async (episodeCount: 6 | 10 | 12) => {
    setBusyAction('seed-arc');
    try {
      const response = await fetch('/api/forge/episode-plans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          mode: 'seed_season_arc',
          episodeCount,
        }),
      });
      const data = await readJsonSafe<EpisodePlanMutationResponse>(response);
      if (!response.ok || !data?.ok || !Array.isArray(data.episodePlans)) {
        throw new Error(data?.error ?? 'Unable to scaffold season arc.');
      }

      if (data.migration0005Required) {
        setSchema0005Applied(false);
      }

      let nextPlans: ForgeEpisodePlan[];
      if (data.migration0005Required) {
        const existingByKey = new Map<string, ForgeEpisodePlan>();
        for (const plan of episodePlans) {
          existingByKey.set(`${plan.season_number}:${plan.episode_number}`, plan);
        }
        for (const seeded of data.episodePlans) {
          const key = `${seeded.season_number}:${seeded.episode_number}`;
          if (!existingByKey.has(key)) {
            existingByKey.set(key, seeded);
          }
        }
        nextPlans = sortEpisodePlans(Array.from(existingByKey.values()));
      } else {
        nextPlans = sortEpisodePlans(data.episodePlans);
      }

      setEpisodePlans(nextPlans);
      setSelectedEpisodePlanId((prev) => {
        if (prev && nextPlans.some((p) => p.id === prev)) return prev;
        return nextPlans[0]?.id ?? null;
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateShotsFromScript = async (
    episodePlanId: string,
    drafts: ForgeShotDraft[],
    replaceExisting: boolean
  ) => {
    setBusyAction('generate-shots');
    try {
      const now = new Date().toISOString();
      const existingEpisodeShots = shotCards
        .filter((s) => s.episode_plan_id === episodePlanId)
        .sort((a, b) => a.shot_number - b.shot_number);

      const draftedCards: ForgeShotCard[] = drafts.map((draft, idx) => ({
        ...draft,
        id: buildRandomId(),
        episode_plan_id: episodePlanId,
        series_id: seriesId,
        shot_number: idx + 1,
        created_at: now,
        updated_at: now,
      }));

      const combined = replaceExisting
        ? draftedCards
        : [...existingEpisodeShots, ...draftedCards].map((shot, idx) => ({
            ...shot,
            shot_number: idx + 1,
            links_from_prev_end_frame:
              idx === 0 ? false : shot.links_from_prev_end_frame,
          }));

      const response = await fetch('/api/forge/shots', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          episodePlanId,
          shots: combined,
        }),
      });

      const data = await readJsonSafe<ShotsMutationResponse>(response);
      if (!response.ok || !data?.ok || !Array.isArray(data.shots)) {
        throw new Error(data?.error ?? 'Unable to generate shots in Sequencer.');
      }

      if (data.migration0005Required) {
        setSchema0005Applied(false);
      }

      const savedEpisodeShots = data.shots;
      setShotCards((prev) => [
        ...prev.filter((s) => s.episode_plan_id !== episodePlanId),
        ...savedEpisodeShots,
      ]);
      setSelectedEpisodePlanId(episodePlanId);
    } catch (err) {
      if (!schema0005Applied && err instanceof TypeError) {
        const now = new Date().toISOString();
        const existingEpisodeShots = shotCards
          .filter((s) => s.episode_plan_id === episodePlanId)
          .sort((a, b) => a.shot_number - b.shot_number);
        const draftedCards: ForgeShotCard[] = drafts.map((draft, idx) => ({
          ...draft,
          id: buildRandomId(),
          episode_plan_id: episodePlanId,
          series_id: seriesId,
          shot_number: idx + 1,
          created_at: now,
          updated_at: now,
        }));
        const combined = replaceExisting
          ? draftedCards
          : [...existingEpisodeShots, ...draftedCards].map((shot, idx) => ({
              ...shot,
              shot_number: idx + 1,
            }));
        const nextShots = [
          ...shotCards.filter((s) => s.episode_plan_id !== episodePlanId),
          ...combined,
        ];
        setShotCards(nextShots);
        setSelectedEpisodePlanId(episodePlanId);
        persistLocalDraft(worldAssets, episodePlans, nextShots);
        return;
      }
      throw err;
    } finally {
      setBusyAction(null);
    }
  };

  // World Callbacks
  const handleCreateWorldAsset = async (input: ForgeWorldAssetDraftInput) => {
    setBusyAction('create-asset');
    try {
      const response = await fetch('/api/forge/world-assets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          ...input,
          existingCount: worldAssets.length,
        }),
      });
      const data = await readJsonSafe<WorldAssetMutationResponse>(response);
      if (!response.ok || !data?.ok || !data.asset) {
        throw new Error(data?.error ?? 'Unable to create World Vault card.');
      }

      if (data.migration0005Required) {
        setSchema0005Applied(false);
      }

      setWorldAssets((prev) => sortWorldAssets([...prev, data.asset!]));
    } catch (err) {
      if (!schema0005Applied && err instanceof TypeError) {
        const now = new Date().toISOString();
        const synthetic: ForgeWorldAsset = {
          id: buildRandomId(),
          series_id: seriesId,
          creator_id: creatorHandle,
          ...input,
          created_at: now,
          updated_at: now,
        };
        const nextAssets = sortWorldAssets([...worldAssets, synthetic]);
        setWorldAssets(nextAssets);
        persistLocalDraft(nextAssets, episodePlans, shotCards);
        return;
      }
      throw err;
    } finally {
      setBusyAction(null);
    }
  };

  const handleUpdateWorldAsset = async (asset: ForgeWorldAsset) => {
    setBusyAction('update-asset');
    try {
      const response = await fetch('/api/forge/world-assets', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seriesId, ...asset }),
      });
      const data = await readJsonSafe<WorldAssetMutationResponse>(response);
      if (!response.ok || !data?.ok || !data.asset) {
        throw new Error(data?.error ?? 'Unable to update World Vault card.');
      }

      if (data.migration0005Required) {
        setSchema0005Applied(false);
      }

      const saved = data.asset;
      setWorldAssets((prev) =>
        sortWorldAssets(prev.map((a) => (a.id === saved.id ? saved : a)))
      );
    } catch (err) {
      if (!schema0005Applied && err instanceof TypeError) {
        const updatedAsset: ForgeWorldAsset = {
          ...asset,
          updated_at: new Date().toISOString(),
        };
        setWorldAssets((prev) => {
          const nextAssets = sortWorldAssets(
            prev.map((a) => (a.id === asset.id ? updatedAsset : a))
          );
          if (!hydratedRef.current) {
            persistLocalDraft(nextAssets, episodePlans, shotCards);
          }
          return nextAssets;
        });
        return;
      }
      throw err;
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteWorldAsset = async (assetId: string) => {
    setBusyAction('delete-asset');
    try {
      const response = await fetch(
        `/api/forge/world-assets?seriesId=${encodeURIComponent(seriesId)}&id=${encodeURIComponent(assetId)}`,
        { method: 'DELETE' }
      );
      const data = await readJsonSafe<WorldAssetMutationResponse>(response);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error ?? 'Unable to delete World Vault card.');
      }

      if (data.migration0005Required) {
        setSchema0005Applied(false);
      }

      setWorldAssets((prev) => prev.filter((a) => a.id !== assetId));
      setShotCards((prev) =>
        prev.map((shot) => ({
          ...shot,
          character_asset_ids: shot.character_asset_ids.filter(
            (id) => id !== assetId
          ),
          location_asset_id:
            shot.location_asset_id === assetId ? null : shot.location_asset_id,
          lens_asset_id:
            shot.lens_asset_id === assetId ? null : shot.lens_asset_id,
        }))
      );
    } catch (err) {
      if (!schema0005Applied && err instanceof TypeError) {
        const nextAssets = worldAssets.filter((a) => a.id !== assetId);
        const nextShots = shotCards.map((shot) => ({
          ...shot,
          character_asset_ids: shot.character_asset_ids.filter(
            (id) => id !== assetId
          ),
          location_asset_id:
            shot.location_asset_id === assetId ? null : shot.location_asset_id,
          lens_asset_id:
            shot.lens_asset_id === assetId ? null : shot.lens_asset_id,
        }));
        setWorldAssets(nextAssets);
        setShotCards(nextShots);
        persistLocalDraft(nextAssets, episodePlans, nextShots);
        return;
      }
      throw err;
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportBountyKit = (selectedAssets: ForgeWorldAsset[]) => {
    const lockedCharacterSeeds: CanonCharacterSeedLock[] = selectedAssets
      .filter((asset) => asset.asset_type === 'character')
      .map((char) => {
        const srefMatch = /--sref\s+([A-Za-z0-9:_-]+)/i.exec(
          `${char.visual_prompt} ${char.seed_lock ?? ''}`
        );
        const notes = [
          char.role_tag ? `Role: ${char.role_tag}` : '',
          char.visual_prompt.trim(),
          char.model_checkpoint ? `Model: ${char.model_checkpoint}` : '',
          char.state_variants.length > 0
            ? `Variants: ${char.state_variants.map((v) => v.label).join(', ')}`
            : '',
        ]
          .filter(Boolean)
          .join(' · ')
          .slice(0, 300);

        return {
          name: char.name,
          seed: char.seed_lock?.trim() || 'open',
          ...(srefMatch?.[1] ? { sref_code: srefMatch[1] } : {}),
          ...(notes ? { style_notes: notes } : {}),
        };
      });

    const ruleLines: string[] = [];
    for (const asset of selectedAssets) {
      if (asset.asset_type === 'location') {
        ruleLines.push(
          `- **Location — ${asset.name}:** ${asset.visual_prompt.trim() || asset.role_tag || 'Preserve set plate architecture and lighting.'}`
        );
      } else if (asset.asset_type === 'lens_lut') {
        const r = asset.camera_lut_rules;
        const specs = [
          r.lensStock,
          r.filmGrain,
          r.lightingPalette,
          r.colorLut,
          r.aspectGuidance,
        ]
          .filter(Boolean)
          .join(' · ');
        ruleLines.push(
          `- **Virtual Lens & LUT — ${asset.name}:** ${specs || asset.visual_prompt.trim()}`
        );
      } else if (asset.asset_type === 'prop') {
        ruleLines.push(
          `- **Canon Prop — ${asset.name}:** ${asset.visual_prompt.trim() || asset.role_tag || 'Keep artifact design consistent.'}`
        );
      } else if (asset.asset_type === 'sound_motif') {
        ruleLines.push(
          `- **Sound Motif — ${asset.name}:** ${asset.voice_profile?.trim() || asset.visual_prompt.trim() || 'Match recurring score cue.'}`
        );
      }
    }
    if (ruleLines.length === 0 && existingShowBible?.world_lore_markdown) {
      ruleLines.push(existingShowBible.world_lore_markdown);
    }

    const charNames = selectedAssets
      .filter((a) => a.asset_type === 'character')
      .map((a) => a.name);
    const locNames = selectedAssets
      .filter((a) => a.asset_type === 'location')
      .map((a) => a.name);

    const promptBriefSuggestion = [
      `Direct a 30–90 second canonical scene inside "${seriesTitle}".`,
      charNames.length > 0 ? `Locked cast: ${charNames.join(', ')}.` : '',
      locNames.length > 0 ? `Setting plate: ${locNames.join(', ')}.` : '',
      activeEpisodePlan?.logline_beat
        ? `Arc anchor: ${activeEpisodePlan.logline_beat}`
        : '',
      'Honor the locked character seeds, framing ratio, and visual LUT guidelines.',
    ]
      .filter(Boolean)
      .join(' ');

    const handoff: BountyWorldKitHandoff = {
      seriesId,
      seriesSlug,
      seriesTitle,
      requiredAspectRatio: defaultAspectRatio,
      worldRulesMarkdown: ruleLines.join('\n').trim(),
      promptBriefSuggestion,
      lockedCharacterSeeds,
      exportedAt: new Date().toISOString(),
    };

    writeBountyWorldKitHandoff(handoff);
    router.push(
      `/bounties?fromForge=1&hostSeries=${encodeURIComponent(seriesSlug)}`
    );
  };

  // Shots Callbacks
  const handleSaveShotsForEpisode = useCallback(
    async (episodePlanId: string, nextShots: ForgeShotCard[]) => {
      setBusyAction('save-shots');
      try {
        const response = await fetch('/api/forge/shots', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesId,
            episodePlanId,
            shots: nextShots,
          }),
        });
        const data = await readJsonSafe<ShotsMutationResponse>(response);
        if (!response.ok || !data?.ok || !Array.isArray(data.shots)) {
          throw new Error(data?.error ?? 'Unable to save shot sequence.');
        }

        if (data.migration0005Required) {
          setSchema0005Applied(false);
        }

        const savedShots = data.shots;
        setShotCards((prev) => [
          ...prev.filter((s) => s.episode_plan_id !== episodePlanId),
          ...savedShots,
        ]);
      } catch (err) {
        if (!schema0005Applied && err instanceof TypeError) {
          setShotCards((prev) => {
            const merged = [
              ...prev.filter((s) => s.episode_plan_id !== episodePlanId),
              ...nextShots,
            ];
            if (!hydratedRef.current) {
              persistLocalDraft(worldAssets, episodePlans, merged);
            }
            return merged;
          });
          return;
        }
        throw err;
      } finally {
        setBusyAction(null);
      }
    },
    [episodePlans, persistLocalDraft, schema0005Applied, seriesId, worldAssets]
  );

  // Phase 6 Bridge & Odin Callbacks
  const handleOpenShotDialect = useCallback(
    (shotId: string, platform?: OdinPlatformSlug) => {
      setDialectInspectorTarget({ shotId, platform });
    },
    []
  );

  const handleOpenShotTakeBin = useCallback((shotId: string) => {
    setTakeBinShotId(shotId);
  }, []);

  const handleQuickLogLaunchpadTake = useCallback(
    async (shotId: string, packet: OdinDialectPacket) => {
      const targetShot = shotCards.find((s) => s.id === shotId) ?? null;
      const existingForShot = takesByShotId[shotId] ?? [];
      const nextTakeNumber =
        existingForShot.reduce((max, t) => Math.max(max, t.take_number), 0) + 1;

      const buildFallbackTake = (): ForgeShotTake => {
        const nowIso = new Date().toISOString();
        return {
          id: `local-take-${buildRandomId()}`,
          shot_card_id: shotId,
          series_id: seriesId,
          episode_plan_id:
            targetShot?.episode_plan_id ?? activeEpisodePlan?.id ?? null,
          take_number: nextTakeNumber,
          platform_slug: packet.platform,
          execution_mode: 'launchpad',
          compiled_prompt: packet.formattedPrompt,
          dialect_payload: packet.structuredParameters,
          provider_job_id: null,
          provider_status_url: null,
          status: 'awaiting_external',
          preview_video_url: null,
          preview_expires_at: null,
          embed_provider: null,
          embed_external_id: null,
          duration_seconds: targetShot?.duration_seconds ?? 5,
          estimated_cost_usd: packet.estimatedCostUsd,
          is_winning_take: false,
          selection_rationale: '',
          error_message: null,
          created_at: nowIso,
          updated_at: nowIso,
        };
      };

      try {
        const response = await fetch('/api/forge/takes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesId,
            shotCardId: shotId,
            episodePlanId:
              targetShot?.episode_plan_id ?? activeEpisodePlan?.id ?? null,
            platformSlug: packet.platform,
            executionMode: 'launchpad',
            compiledPrompt: packet.formattedPrompt,
            dialectPayload: packet.structuredParameters,
            status: 'awaiting_external',
            durationSeconds: targetShot?.duration_seconds ?? 5,
            estimatedCostUsd: packet.estimatedCostUsd,
            existingTakeCount: existingForShot.length,
          }),
        });

        const data = await readJsonSafe<ShotTakeMutationResponse>(response);
        if (!response.ok || !data?.take) {
          if (!schema0005Applied) {
            const localTake = buildFallbackTake();
            setShotTakes((prev) => {
              const next = upsertSeriesShotTake(prev, localTake);
              writeLocalShotTakes(seriesId, stripTransientR2Urls(next));
              return next;
            });
            return;
          }
          throw new Error(data?.error ?? 'Unable to log Launchpad take.');
        }

        const loggedTake = data.take;
        setShotTakes((prev) => {
          const next = upsertSeriesShotTake(prev, loggedTake);
          writeLocalShotTakes(seriesId, stripTransientR2Urls(next));
          return next;
        });
      } catch (err) {
        if (err instanceof TypeError || !schema0005Applied) {
          const localTake = buildFallbackTake();
          setShotTakes((prev) => {
            const next = upsertSeriesShotTake(prev, localTake);
            writeLocalShotTakes(seriesId, stripTransientR2Urls(next));
            return next;
          });
          return;
        }
        throw err;
      }
    },
    [activeEpisodePlan?.id, schema0005Applied, seriesId, shotCards, takesByShotId]
  );

  const handleLogLocalComfyTake = useCallback(
    async (payload: {
      shotCardId: string;
      episodePlanId: string;
      compiledPrompt: string;
      workflowSha256: string;
      gpuName: string;
      seed: string;
      checkpointName: string | null;
      artifactSummary: string;
      previewMediaUrl?: string | null;
    }) => {
      const targetShot =
        shotCards.find((s) => s.id === payload.shotCardId) ?? null;
      const resolvedEpisodePlanId =
        payload.episodePlanId ||
        targetShot?.episode_plan_id ||
        activeEpisodePlan?.id ||
        null;
      const existingForShot = takesByShotId[payload.shotCardId] ?? [];
      const nextTakeNumber =
        existingForShot.reduce((max, t) => Math.max(max, t.take_number), 0) + 1;
      const safePreviewUrl =
        payload.previewMediaUrl && isSafeExternalHttpUrl(payload.previewMediaUrl)
          ? payload.previewMediaUrl.trim()
          : null;
      const isImagePreview =
        safePreviewUrl !== null &&
        (/\.(png|jpe?g|webp|gif)(\?|$)/i.test(safePreviewUrl) ||
          /\/view\b/i.test(safePreviewUrl));

      const dialectPayload: Record<string, string> = {
        mode: 'local_comfyui_bridge',
        gpuName: payload.gpuName,
        seedUsed: payload.seed,
        outputLabel: payload.artifactSummary,
        workflowSha256: payload.workflowSha256,
        ...(payload.checkpointName ? { checkpointName: payload.checkpointName } : {}),
        ...(safePreviewUrl
          ? { previewMediaKind: isImagePreview ? 'image' : 'video' }
          : {}),
      };

      const selectionRationale = [
        `Local ComfyUI GPU (${payload.gpuName})`,
        `SHA-256 ${payload.workflowSha256.slice(0, 12)}`,
        payload.artifactSummary,
      ]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 1000);

      const buildFallbackTake = (): ForgeShotTake => {
        const nowIso = new Date().toISOString();
        return {
          id: `local-take-${buildRandomId()}`,
          shot_card_id: payload.shotCardId,
          series_id: seriesId,
          episode_plan_id: resolvedEpisodePlanId,
          take_number: nextTakeNumber,
          platform_slug: 'comfyui',
          execution_mode: 'launchpad',
          compiled_prompt: payload.compiledPrompt,
          dialect_payload: dialectPayload,
          provider_job_id: null,
          provider_status_url: null,
          status: 'succeeded',
          preview_video_url: safePreviewUrl,
          preview_expires_at: null,
          embed_provider: null,
          embed_external_id: null,
          duration_seconds: targetShot?.duration_seconds ?? 5,
          estimated_cost_usd: 0,
          is_winning_take: false,
          selection_rationale: selectionRationale,
          error_message: null,
          created_at: nowIso,
          updated_at: nowIso,
        };
      };

      try {
        const response = await fetch('/api/forge/takes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesId,
            shotCardId: payload.shotCardId,
            episodePlanId: resolvedEpisodePlanId,
            platformSlug: 'comfyui',
            executionMode: 'launchpad',
            status: 'succeeded',
            compiledPrompt: payload.compiledPrompt,
            dialectPayload,
            selectionRationale,
            ...(safePreviewUrl ? { previewVideoUrl: safePreviewUrl } : {}),
            durationSeconds: targetShot?.duration_seconds ?? 5,
            estimatedCostUsd: 0,
            existingTakeCount: existingForShot.length,
          }),
        });

        const data = await readJsonSafe<ShotTakeMutationResponse>(response);
        if (!response.ok || !data?.take) {
          if (!schema0005Applied) {
            const localTake = buildFallbackTake();
            setShotTakes((prev) => {
              const next = upsertSeriesShotTake(prev, localTake);
              writeLocalShotTakes(seriesId, stripTransientR2Urls(next));
              return next;
            });
            return;
          }
          throw new Error(data?.error ?? 'Unable to record local ComfyUI take.');
        }

        const loggedTake = data.take;
        setShotTakes((prev) => {
          const next = upsertSeriesShotTake(prev, loggedTake);
          writeLocalShotTakes(seriesId, stripTransientR2Urls(next));
          return next;
        });
      } catch (err) {
        if (err instanceof TypeError || !schema0005Applied) {
          const localTake = buildFallbackTake();
          setShotTakes((prev) => {
            const next = upsertSeriesShotTake(prev, localTake);
            writeLocalShotTakes(seriesId, stripTransientR2Urls(next));
            return next;
          });
          return;
        }
        throw err;
      }
    },
    [activeEpisodePlan?.id, schema0005Applied, seriesId, shotCards, takesByShotId]
  );

  const handleApplyPlatformRouting = useCallback(
    async (updatesByShotId: Record<string, string>) => {
      const nowIso = new Date().toISOString();
      const affectedEpisodeIds = new Set<string>();
      const updatedAllShots = shotCards.map((shot) => {
        const nextModel = updatesByShotId[shot.id];
        if (!nextModel || nextModel === shot.target_model) {
          return shot;
        }
        affectedEpisodeIds.add(shot.episode_plan_id);
        return {
          ...shot,
          target_model: nextModel,
          updated_at: nowIso,
        };
      });

      if (affectedEpisodeIds.size === 0) return;

      for (const episodePlanId of affectedEpisodeIds) {
        const epShots = updatedAllShots
          .filter((s) => s.episode_plan_id === episodePlanId)
          .sort((a, b) => a.shot_number - b.shot_number);
        await handleSaveShotsForEpisode(episodePlanId, epShots);
      }
    },
    [handleSaveShotsForEpisode, shotCards]
  );

  const handlePatchAndSaveSingleShot = useCallback(
    async (shotId: string, patch: Partial<ForgeShotCard>) => {
      const target = shotCards.find((s) => s.id === shotId);
      if (!target) return;
      const nowIso = new Date().toISOString();
      const nextEpShots = shotCards
        .filter((s) => s.episode_plan_id === target.episode_plan_id)
        .map((s) =>
          s.id === shotId ? { ...s, ...patch, updated_at: nowIso } : s
        )
        .sort((a, b) => a.shot_number - b.shot_number);

      const prevShotCards = shotCards;
      setShotCards((prev) =>
        prev.map((s) =>
          s.id === shotId ? { ...s, ...patch, updated_at: nowIso } : s
        )
      );

      try {
        await handleSaveShotsForEpisode(target.episode_plan_id, nextEpShots);
      } catch (err) {
        setShotCards(prevShotCards);
        console.warn('[ForgeProductionWorkbench] Failed persisting shot update:', err);
        throw err;
      }
    },
    [handleSaveShotsForEpisode, shotCards]
  );

  const handleApplyMotionBlueprint = useCallback(
    async (
      shotId: string,
      blueprintSlug: string,
      tempo?: ForgeTempoPacing
    ) => {
      await handlePatchAndSaveSingleShot(shotId, {
        motion_blueprint_slug: blueprintSlug,
        ...(tempo ? { tempo_pacing: tempo } : {}),
      });
    },
    [handlePatchAndSaveSingleShot]
  );

  const applyToolkitStampToShot = useCallback(
    async (payload: ToolkitStampPayload, explicitShotId?: string | null) => {
      setActiveRoom('shot_sequencer');
      const target =
        (explicitShotId
          ? shotCards.find((s) => s.id === explicitShotId)
          : null) ??
        effectiveSelectedShot ??
        activeEpisodeShots[0] ??
        shotCards[0] ??
        null;

      if (!target) {
        setStampNotice(
          `Add a shot in Shots first, then stamp "${payload.label}".`
        );
        return;
      }

      const snippet = payload.promptSnippet.trim();
      const existingPrompt = target.visual_prompt.trim();
      const nextPrompt =
        snippet.length === 0
          ? existingPrompt
          : existingPrompt.includes(snippet)
            ? existingPrompt
            : existingPrompt.length > 0
              ? `${existingPrompt}\n${snippet}`
              : snippet;
      const mappedModel = mapToolSlugToTargetModel(payload.toolSlug);

      const patch: Partial<ForgeShotCard> = {
        visual_prompt: nextPrompt,
        ...(mappedModel ? { target_model: mappedModel } : {}),
      };

      setSelectedShotId(target.id);
      if (target.episode_plan_id !== activeEpisodePlan?.id) {
        setSelectedEpisodePlanId(target.episode_plan_id);
      }
      setStampNotice(
        `Stamped "${payload.label}" into S${String(target.shot_number).padStart(2, '0')}.`
      );
      await handlePatchAndSaveSingleShot(target.id, patch);
    },
    [
      activeEpisodePlan?.id,
      activeEpisodeShots,
      effectiveSelectedShot,
      handlePatchAndSaveSingleShot,
      shotCards,
    ]
  );

  useEffect(() => {
    if (!pendingToolkitStamp) {
      appliedStampRef.current = null;
      return;
    }
    if (loading || !hydratedRef.current) return;
    if (appliedStampRef.current === pendingToolkitStamp) return;
    appliedStampRef.current = pendingToolkitStamp;
    void applyToolkitStampToShot(pendingToolkitStamp, effectiveSelectedShotId);
    onConsumeToolkitStamp?.();
  }, [
    applyToolkitStampToShot,
    effectiveSelectedShotId,
    loading,
    onConsumeToolkitStamp,
    pendingToolkitStamp,
  ]);

  const handleTakesUpdatedFromBin = useCallback(
    (nextTakesForSeries: ForgeShotTake[]) => {
      setShotTakes(nextTakesForSeries);
      writeLocalShotTakes(seriesId, stripTransientR2Urls(nextTakesForSeries));

      if (takeBinShotId) {
        const takesForShot = nextTakesForSeries.filter(
          (t) => t.shot_card_id === takeBinShotId
        );
        const hasWinner = takesForShot.some((t) => t.is_winning_take);
        const hasSucceeded = takesForShot.some((t) => t.status === 'succeeded');
        if (hasWinner || hasSucceeded) {
          setShotCards((prev) =>
            prev.map((s) => {
              if (s.id !== takeBinShotId) return s;
              if (hasWinner && s.render_status !== 'locked') {
                return {
                  ...s,
                  render_status: 'locked',
                  updated_at: new Date().toISOString(),
                };
              }
              if (
                !hasWinner &&
                hasSucceeded &&
                (s.render_status === 'planned' || s.render_status === 'keyframed')
              ) {
                return {
                  ...s,
                  render_status: 'rendered',
                  updated_at: new Date().toISOString(),
                };
              }
              return s;
            })
          );
        }
      }
    },
    [seriesId, takeBinShotId]
  );

  const handleToggleAutoPruneTakes = useCallback(
    async (enabled: boolean) => {
      if (!activeEpisodePlan) return;
      const planId = activeEpisodePlan.id;
      const previousValue = activeEpisodePlan.auto_prune_takes ?? true;
      const nowIso = new Date().toISOString();

      setEpisodePlans((prev) =>
        prev.map((plan) =>
          plan.id === planId
            ? { ...plan, auto_prune_takes: enabled, updated_at: nowIso }
            : plan
        )
      );

      try {
        const response = await fetch('/api/forge/episode-plans', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'set_auto_prune',
            seriesId,
            id: planId,
            autoPruneTakes: enabled,
          }),
        });
        const data = await readJsonSafe<{
          ok?: boolean;
          autoPruneTakes?: boolean;
          auto_prune_takes?: boolean;
          migration0022Required?: boolean;
          error?: string;
        }>(response);

        if (data?.migration0022Required) {
          setStampNotice(
            'Auto-Prune preference updated for this session. Apply Migration 0022 to persist across reloads.'
          );
          return;
        }

        if (!response.ok || data?.ok === false) {
          setEpisodePlans((prev) =>
            prev.map((plan) =>
              plan.id === planId
                ? { ...plan, auto_prune_takes: previousValue }
                : plan
            )
          );
          setSyncWarning(
            data?.error ?? 'Unable to update Auto-Prune preference right now.'
          );
          return;
        }

        const persistedAutoPrune = data?.autoPruneTakes ?? data?.auto_prune_takes;
        if (typeof persistedAutoPrune === 'boolean') {
          setEpisodePlans((prev) =>
            prev.map((plan) =>
              plan.id === planId
                ? { ...plan, auto_prune_takes: persistedAutoPrune }
                : plan
            )
          );
        }
      } catch (err) {
        console.warn(
          '[ForgeProductionWorkbench] Failed updating auto-prune preference:',
          err
        );
        setEpisodePlans((prev) =>
          prev.map((plan) =>
            plan.id === planId
              ? { ...plan, auto_prune_takes: previousValue }
              : plan
          )
        );
        setSyncWarning('Network error while saving Auto-Prune preference.');
      }
    },
    [activeEpisodePlan, seriesId]
  );

  const handleTakeVaultMutated = useCallback(
    (updatedTake: ForgeShotTake, prunedTakeIds?: string[]) => {
      const prunedSet = new Set(
        (prunedTakeIds ?? []).filter(
          (id): id is string =>
            typeof id === 'string' && id.length > 0 && id !== updatedTake.id
        )
      );
      const nowIso = new Date().toISOString();

      setShotTakes((prev) => {
        const previousMatch = prev.find((t) => t.id === updatedTake.id);
        const nextStorageStatus =
          updatedTake.storage_status ?? previousMatch?.storage_status;
        const isDeleted = nextStorageStatus === 'r2_deleted';
        const mergedTake: ForgeShotTake = {
          ...(previousMatch ?? {}),
          ...updatedTake,
          ...(isDeleted
            ? {
                r2PlaybackUrl: null,
                r2DownloadUrl: null,
              }
            : {
                ...(updatedTake.r2PlaybackUrl !== undefined
                  ? { r2PlaybackUrl: updatedTake.r2PlaybackUrl }
                  : isUnexpiredR2PresignedUrl(previousMatch?.r2PlaybackUrl)
                    ? { r2PlaybackUrl: previousMatch?.r2PlaybackUrl }
                    : previousMatch?.r2PlaybackUrl !== undefined
                      ? { r2PlaybackUrl: null }
                      : {}),
                ...(updatedTake.r2DownloadUrl !== undefined
                  ? { r2DownloadUrl: updatedTake.r2DownloadUrl }
                  : isUnexpiredR2PresignedUrl(previousMatch?.r2DownloadUrl)
                    ? { r2DownloadUrl: previousMatch?.r2DownloadUrl }
                    : previousMatch?.r2DownloadUrl !== undefined
                      ? { r2DownloadUrl: null }
                      : {}),
              }),
        };

        const filtered = prev
          .filter((item) => !prunedSet.has(item.id) && item.id !== mergedTake.id)
          .map((item) =>
            mergedTake.is_winning_take &&
            mergedTake.shot_card_id &&
            item.shot_card_id === mergedTake.shot_card_id &&
            item.is_winning_take
              ? { ...item, is_winning_take: false, updated_at: nowIso }
              : item
          );

        const nextTakes = upsertSeriesShotTake(filtered, mergedTake);
        writeLocalShotTakes(seriesId, stripTransientR2Urls(nextTakes));
        return nextTakes;
      });

      if (updatedTake.is_winning_take && updatedTake.shot_card_id) {
        const winningShotId = updatedTake.shot_card_id;
        setShotCards((prev) =>
          prev.map((s) =>
            s.id === winningShotId && s.render_status !== 'locked'
              ? { ...s, render_status: 'locked', updated_at: nowIso }
              : s
          )
        );
      }
    },
    [seriesId]
  );

  const handleCrownWinningTakeFromDesk = useCallback(
    async (shotId: string, take: ForgeShotTake) => {
      const rationale =
        take.selection_rationale?.trim() ||
        'Crowned from main Forge desk preview.';

      const response = await fetch('/api/forge/takes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          takeId: take.id,
          id: take.id,
          shotCardId: shotId,
          action: 'promote_winning_take',
          selectionRationale: rationale,
          autoPruneTakes: activeAutoPruneTakes,
        }),
      });

      let serverTake: ForgeShotTake | null = null;
      let serverPrunedIds: string[] = [];
      let serverError: string | null = null;
      try {
        const payload = (await response.json()) as {
          take?: ForgeShotTake;
          prunedTakeIds?: string[];
          error?: string;
        } | null;
        serverTake = payload?.take ?? null;
        serverPrunedIds = Array.isArray(payload?.prunedTakeIds)
          ? payload.prunedTakeIds.filter(
              (id): id is string =>
                typeof id === 'string' && id.length > 0 && id !== take.id
            )
          : [];
        serverError = payload?.error ?? null;
      } catch (err) {
        console.warn('[ForgeProductionWorkbench] Crown winner response parse warning:', err);
      }

      if (!response.ok && !(response.status === 400 && take.id.startsWith('local-'))) {
        throw new Error(
          serverError ?? `Unable to crown winning take (${response.status}).`
        );
      }

      const prunedSet = new Set(serverPrunedIds);
      const nowIso = new Date().toISOString();
      setShotTakes((prev) => {
        const nextTakes = prev
          .filter((item) => !prunedSet.has(item.id))
          .map((item) => {
            if (item.shot_card_id !== shotId) return item;
            if (item.id === take.id) {
              return {
                ...(serverTake ?? item),
                billing_mode: serverTake?.billing_mode ?? item.billing_mode,
                spark_credits_charged:
                  serverTake?.spark_credits_charged ?? item.spark_credits_charged,
                spark_hold_id: serverTake?.spark_hold_id ?? item.spark_hold_id,
                is_winning_take: true,
                selection_rationale: rationale,
                updated_at: nowIso,
              };
            }
            return { ...item, is_winning_take: false };
          });
        writeLocalShotTakes(seriesId, stripTransientR2Urls(nextTakes));
        return nextTakes;
      });

      setShotCards((prev) =>
        prev.map((s) =>
          s.id === shotId && s.render_status !== 'locked'
            ? { ...s, render_status: 'locked', updated_at: nowIso }
            : s
        )
      );
    },
    [activeAutoPruneTakes, seriesId]
  );

  // Finish Suite, Craft Proof & Keyframe Canvas Callbacks
  const handleUpdateFinishingProfile = useCallback(
    (nextProfile: ForgeFinishingProfile) => {
      const stamped: ForgeFinishingProfile = {
        ...nextProfile,
        series_id: seriesId,
        updated_at: new Date().toISOString(),
      };
      setFinishingProfilesByEpisodeId((prev) => ({
        ...prev,
        [stamped.episode_plan_id]: stamped,
      }));
      writeLocalFinishingProfile(stamped);
    },
    [seriesId]
  );

  const handlePersistFinishingProfile = useCallback(
    async (nextProfile: ForgeFinishingProfile) => {
      const stamped: ForgeFinishingProfile = {
        ...nextProfile,
        series_id: seriesId,
        updated_at: new Date().toISOString(),
      };
      setFinishingProfilesByEpisodeId((prev) => ({
        ...prev,
        [stamped.episode_plan_id]: stamped,
      }));
      writeLocalFinishingProfile(stamped);
      setSavingFinishingProfile(true);

      try {
        const response = await fetch('/api/forge/finishing', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seriesId,
            episodePlanId: stamped.episode_plan_id,
            ...stamped,
          }),
        });
        const data = await readJsonSafe<FinishingProfileMutationResponse>(response);

        if (data?.migration0008Required || data?.schema0008Applied === false) {
          setSchema0008Applied(false);
        }

        if (!response.ok) {
          if (!schema0008Applied || data?.migration0008Required) {
            return;
          }
          throw new Error(
            data?.error ?? 'Unable to persist finishing profile.'
          );
        }

        const saved = data?.profile ?? data?.finishingProfile ?? stamped;
        setFinishingProfilesByEpisodeId((prev) => ({
          ...prev,
          [saved.episode_plan_id]: saved,
        }));
        writeLocalFinishingProfile(saved);
      } catch (err) {
        if (err instanceof TypeError || !schema0008Applied) {
          return;
        }
        console.warn(
          '[ForgeProductionWorkbench] Failed persisting finishing profile:',
          err
        );
        throw err;
      } finally {
        setSavingFinishingProfile(false);
      }
    },
    [schema0008Applied, seriesId]
  );

  const handleCraftComparisonsChange = useCallback(
    (next: SeriesCraftComparison[]) => {
      setCraftComparisons(next);
      writeLocalCraftComparisons(seriesId, next);
    },
    [seriesId]
  );

  const handleApplyBlockingToShot = useCallback(
    ({
      shotId,
      shapes,
      spatialDirective,
      appendToPrompt,
    }: {
      shotId: string;
      shapes: CanvasVectorShape[];
      spatialDirective: string;
      appendToPrompt: boolean;
    }) => {
      const targetShot = shotCards.find((s) => s.id === shotId) ?? null;
      const epPlanId =
        targetShot?.episode_plan_id ?? activeEpisodePlan?.id ?? '';
      if (!epPlanId) return;

      const baseProfile =
        finishingProfilesByEpisodeId[epPlanId] ??
        readLocalFinishingProfile(seriesId, epPlanId) ??
        createDefaultFinishingProfile(seriesId, epPlanId);

      const existingDecision: ShotEditDecision =
        baseProfile.shot_edit_decisions[shotId] ?? {
          shotCardId: shotId,
          trimInSeconds: 0,
          trimOutSeconds: 0,
          jlAudioOffsetSeconds: 0,
          transition: 'hard_cut',
          canvasAnnotations: [],
        };

      const nextDecision: ShotEditDecision = {
        ...existingDecision,
        shotCardId: shotId,
        canvasAnnotations: shapes,
      };

      const nextProfile: ForgeFinishingProfile = {
        ...baseProfile,
        shot_edit_decisions: {
          ...baseProfile.shot_edit_decisions,
          [shotId]: nextDecision,
        },
        updated_at: new Date().toISOString(),
      };

      handleUpdateFinishingProfile(nextProfile);
      void handlePersistFinishingProfile(nextProfile).catch((err) => {
        console.warn(
          '[ForgeProductionWorkbench] Background finishing blocking persist warning:',
          err
        );
      });

      if (targetShot && appendToPrompt && spatialDirective.trim()) {
        const nextVisualPrompt = upsertSpatialBlockingDirective(
          targetShot.visual_prompt,
          spatialDirective
        );
        const nextHumanCraftNote = upsertSpatialBlockingDirective(
          targetShot.human_craft_note,
          spatialDirective
        );
        void handlePatchAndSaveSingleShot(shotId, {
          visual_prompt: nextVisualPrompt,
          human_craft_note: nextHumanCraftNote,
        }).catch((err: unknown) => {
          console.warn('[ForgeProductionWorkbench] Failed saving blocking directive:', err);
          setSyncWarning('Saved locally — unable to sync blocking update to server.');
        });
      }

      setCanvasTargetShotId(null);
      setCanvasLayerMode('blocking');
      setCanvasMaskTargetTake(null);
    },
    [
      activeEpisodePlan?.id,
      finishingProfilesByEpisodeId,
      handlePatchAndSaveSingleShot,
      handlePersistFinishingProfile,
      handleUpdateFinishingProfile,
      seriesId,
      shotCards,
    ]
  );

  const handleOpenBlockingCanvas = useCallback((shotId: string) => {
    setCanvasLayerMode('blocking');
    setCanvasMaskTargetTake(null);
    setCanvasTargetShotId(shotId);
  }, []);

  const handleOpenMaskRepairCanvas = useCallback(
    (shotId: string, take: ForgeShotTake) => {
      setCanvasLayerMode('repair_mask');
      setCanvasMaskTargetTake(take);
      setCanvasTargetShotId(shotId);
    },
    []
  );

  const handleApplyMotionVectors = useCallback(
    ({
      shotId,
      vectors,
      trajectoryDirective,
    }: {
      shotId: string;
      vectors: KeyframeMotionVectorV1[];
      trajectoryDirective: string;
    }) => {
      const targetShot = shotCards.find((s) => s.id === shotId) ?? null;
      if (!targetShot) return;
      const patch: Partial<ForgeShotCard> = {
        keyframe_vectors_json: vectors,
      };
      if (trajectoryDirective.trim()) {
        patch.human_craft_note = upsertSpatialBlockingDirective(
          targetShot.human_craft_note,
          trajectoryDirective.trim()
        );
      }
      void handlePatchAndSaveSingleShot(shotId, patch).catch((err: unknown) => {
        console.warn('[ForgeProductionWorkbench] Failed saving motion vectors:', err);
        setSyncWarning('Motion vectors updated locally — server sync failed.');
      });
      setStampNotice(
        vectors.length > 0
          ? `Saved ${vectors.length} motion trajectory vector${vectors.length === 1 ? '' : 's'} to shot.`
          : 'Cleared motion trajectory vectors.'
      );
      setCanvasTargetShotId(null);
      setCanvasLayerMode('blocking');
      setCanvasMaskTargetTake(null);
    },
    [handlePatchAndSaveSingleShot, shotCards]
  );

  const handleMaskInpaintCreated = useCallback(
    ({
      shotId,
      maskR2Key,
      newTake,
      notice,
    }: {
      shotId: string;
      maskR2Key: string;
      newTake?: ForgeShotTake | null;
      notice?: string;
    }) => {
      if (newTake) {
        handleTakeVaultMutated(newTake);
        dispatchSparkWalletUpdated();
        setTakeBinShotId(shotId);
      } else if (maskR2Key.trim().length > 0) {
        setShotTakes((prev) =>
          prev.map((t) =>
            t.shot_card_id === shotId &&
            canvasMaskTargetTake &&
            t.id === canvasMaskTargetTake.id
              ? { ...t, mask_r2_key: maskR2Key }
              : t
          )
        );
      }
      setStampNotice(
        notice?.trim() ||
          (newTake
            ? 'Mask Repair pass queued in Take Bin.'
            : 'RGBA repair mask saved to vault.')
      );
      setCanvasTargetShotId(null);
      setCanvasLayerMode('blocking');
      setCanvasMaskTargetTake(null);
    },
    [canvasMaskTargetTake, handleTakeVaultMutated]
  );

  // Phase 10 Playable Storyboard Pilot Publisher (open to ALL Maker levels Lv. 1–5)
  const handlePublishStoryboardPilot = async () => {
    if (publishingPilot) return;
    if (!activeEpisodePlan) {
      setPilotFeedback({
        kind: 'error',
        message: 'Select or create an episode plan first before publishing a Storyboard Pilot.',
      });
      return;
    }
    if (activeEpisodeShots.length < 2) {
      setPilotFeedback({
        kind: 'error',
        message:
          'At least 2 shot cards are required in the active episode to publish a Playable Storyboard Pilot.',
      });
      return;
    }

    setPublishingPilot(true);
    setPilotFeedback(null);

    try {
      const response = await fetch('/api/forge/publish-pilot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          episodePlanId: activeEpisodePlan.id,
          title: activeEpisodePlan.title,
          roomTonePreset: activeFinishingProfile.room_tone_preset || 'cinema_room_air',
          keepExistingVideo: true,
          shotCards: activeEpisodeShots,
        }),
      });

      const data = await readJsonSafe<PublishPilotResponse>(response);
      if (!response.ok || !data?.ok) {
        throw new Error(
          data?.error ?? 'Unable to publish Playable Storyboard Pilot right now.'
        );
      }

      if (data.migration0010Required || data.persistedToServer === false) {
        setPilotFeedback({
          kind: 'notice',
          message: isCurator
            ? `Pilot compiled cleanly (${data.frameCount ?? activeEpisodeShots.length} shots, ~${data.totalDurationSeconds ?? 15}s). Apply Migration 0010 in Curator Console to persist and stream it on /series/${seriesSlug}.`
            : `Pilot compiled cleanly (${data.frameCount ?? activeEpisodeShots.length} shots, ~${data.totalDurationSeconds ?? 15}s) and saved locally on this browser.`,
        });
        return;
      }

      if (data.episodeId) {
        const linkedId = data.episodeId;
        setEpisodePlans((prev) =>
          prev.map((plan) =>
            plan.id === activeEpisodePlan.id
              ? { ...plan, linked_episode_id: linkedId }
              : plan
          )
        );
      }

      const watchHref =
        data.watchPath ?? `/series/${seriesSlug}?ep=${activeEpisodePlan.episode_number}`;
      setPilotFeedback({
        kind: 'success',
        message: `Published Playable Storyboard Pilot (${data.frameCount ?? activeEpisodeShots.length} shots · ~${data.totalDurationSeconds ?? 15}s)${
          data.keptExistingVideo ? ' while preserving your existing real video link.' : '.'
        }`,
        watchPath: watchHref,
      });
      router.refresh();
    } catch (err) {
      console.error('[ForgeProductionWorkbench] publish-pilot failed:', err);
      setPilotFeedback({
        kind: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Network error publishing Storyboard Pilot.',
      });
    } finally {
      setPublishingPilot(false);
    }
  };

  // Publish Compile & Publish
  const handleCompileAndPublish = async () => {
    if (!resolvedCapabilities.canUseAdvancedForge || compilingBible) return;
    setCompileError(null);
    setCompiledNotice(null);
    setCompilingBible(true);

    try {
      const fallbackWorkspace = {
        worldAssets,
        episodePlans: sortedPlans,
        shotCards,
        shotTakes,
        craftComparisons,
        finishingProfiles: allFinishingProfiles,
      };

      const response = await fetch('/api/forge/compile-bible', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          ...(!schema0005Applied
            ? {
                worldAssets,
                episodePlans: sortedPlans,
                shotCards,
              }
            : {}),
          shotTakes,
          craftComparisons,
          finishingProfiles: allFinishingProfiles,
          fallbackWorkspace,
        }),
      });

      const data = await readJsonSafe<CompileBibleResponse>(response);
      if (!response.ok || !data?.showBible) {
        throw new Error(
          data?.error ?? 'Unable to compile and publish Show Bible.'
        );
      }

      const uscoVerified = Boolean(data.uscoVerified);
      setExistingShowBible(data.showBible);
      onShowBibleCompiled?.(data.showBible, uscoVerified);
      setCompiledNotice(
        uscoVerified
          ? 'Show Bible compiled and USCO Human Authorship dossier verified.'
          : 'Show Bible compiled and published to your Series Theater.'
      );
    } catch (err) {
      console.error('[ForgeProductionWorkbench] compile-bible failed:', err);
      setCompileError(
        err instanceof Error
          ? err.message
          : 'Network error compiling Show Bible.'
      );
    } finally {
      setCompilingBible(false);
    }
  };

  const handleCopyCompilerOutput = async () => {
    const text =
      compilerTab === 'markdown' ? compiledMarkdownText : compiledJsonText;
    try {
      if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
        throw new Error('Clipboard unavailable.');
      }
      await navigator.clipboard.writeText(text);
      setCopiedCompilerOutput(true);
    } catch (err) {
      console.warn('[ForgeProductionWorkbench] copy output failed:', err);
      setCompileError(
        'Could not access clipboard automatically. Copy directly from the preview well below.'
      );
    }
  };

  const roomItems: Array<{
    id: WorkbenchRoomId;
    label: string;
    countLabel: string;
    icon: typeof Clapperboard;
  }> = [
    {
      id: 'writers_room',
      label: 'Arc',
      countLabel: `${sortedPlans.length}`,
      icon: FileText,
    },
    {
      id: 'world_vault',
      label: 'World',
      countLabel: `${worldAssets.length}`,
      icon: Users,
    },
    {
      id: 'shot_sequencer',
      label: 'Shots',
      countLabel: `${shotCards.length}`,
      icon: Film,
    },
    {
      id: 'finishing_suite',
      label: 'Finish',
      countLabel:
        craftComparisons.length > 0
          ? `${craftComparisons.length}`
          : `${activeFinishingProfile.fps}fps`,
      icon: SlidersHorizontal,
    },
    {
      id: 'bible_compiler',
      label: 'Publish',
      countLabel: compiledPreview.summary.uscoReady ? 'Ready' : 'Draft',
      icon: BookOpen,
    },
  ];

  const isOdinDockedDesktop =
    odinDrawerOpen && odinDockMode === 'docked' && isDesktopLg;

  const handleSelectCounselShot = useCallback(
    (shotId: string | null) => {
      if (!shotId) return;
      const targetShot = shotCards.find((s) => s.id === shotId);
      if (targetShot && targetShot.episode_plan_id !== activeEpisodePlan?.id) {
        setSelectedEpisodePlanId(targetShot.episode_plan_id);
      }
      setSelectedShotId(shotId);
      setActiveRoom('shot_sequencer');
    },
    [activeEpisodePlan?.id, shotCards]
  );

  const handleExecuteCounselAction = async (
    action: OdinCounselWorkspaceAction
  ): Promise<OdinCounselActionExecutionResult> => {
    try {
      switch (action.kind) {
        case 'patch_shot_card': {
          const target = shotCards.find((s) => s.id === action.payload.shotId);
          if (!target) {
            return {
              ok: false,
              message: 'Target shot could not be found in this series.',
            };
          }
          await handlePatchAndSaveSingleShot(target.id, action.payload.patch);
          return {
            ok: true,
            message: `Updated Sh. ${String(target.shot_number).padStart(2, '0')} (${action.title}).`,
          };
        }

        case 'apply_motion_blueprint': {
          const target = shotCards.find((s) => s.id === action.payload.shotId);
          if (!target) {
            return {
              ok: false,
              message: 'Target shot could not be found in this series.',
            };
          }
          await handleApplyMotionBlueprint(
            target.id,
            action.payload.blueprintSlug,
            action.payload.tempoPacing
          );
          return {
            ok: true,
            message: `Applied motion rig "${action.payload.blueprintSlug}" to Sh. ${String(target.shot_number).padStart(2, '0')}.`,
          };
        }

        case 'draft_world_asset': {
          const draft = action.payload.draft;
          const input: ForgeWorldAssetDraftInput = {
            asset_type: draft.asset_type,
            name: draft.name.trim() || 'Untitled Canon Asset',
            role_tag: draft.role_tag ?? '',
            visual_prompt: draft.visual_prompt ?? '',
            negative_prompt: draft.negative_prompt ?? '',
            seed_lock: draft.seed_lock ?? null,
            model_checkpoint: draft.model_checkpoint ?? null,
            lora_hash: draft.lora_hash ?? null,
            voice_profile: draft.voice_profile ?? null,
            ...(draft.voice_profile_json
              ? { voice_profile_json: draft.voice_profile_json }
              : {}),
            reference_image_url: draft.reference_image_url ?? null,
            ...(draft.reference_sheet_json
              ? { reference_sheet_json: draft.reference_sheet_json }
              : {}),
            state_variants: Array.isArray(draft.state_variants)
              ? draft.state_variants
              : [],
            camera_lut_rules: draft.camera_lut_rules ?? {},
            sort_order:
              typeof draft.sort_order === 'number'
                ? draft.sort_order
                : worldAssets.length,
          };
          await handleCreateWorldAsset(input);
          return {
            ok: true,
            message: `Created "${input.name}" in World Vault.`,
          };
        }

        case 'append_shot_cards': {
          const targetEpisodeId =
            sortedPlans.find((p) => p.id === action.payload.episodePlanId)?.id ??
            activeEpisodePlan?.id ??
            '';
          if (!targetEpisodeId || action.payload.drafts.length === 0) {
            return {
              ok: false,
              message: 'No episode plan or shot drafts available to append.',
            };
          }
          await handleGenerateShotsFromScript(
            targetEpisodeId,
            action.payload.drafts,
            false
          );
          const count = action.payload.drafts.length;
          return {
            ok: true,
            message: `Appended ${count} shot card${count === 1 ? '' : 's'} to episode.`,
          };
        }

        case 'recommend_finishing_grade': {
          const prevProfile = activeFinishingProfile;
          const preset = LOOK_PRESET_MAP[action.payload.lookPresetSlug];
          const baseParams = preset
            ? preset.parameters
            : activeFinishingProfile.lut_parameters;
          const mergedLut = {
            ...baseParams,
            ...(action.payload.lutParameters ?? {}),
            ...(typeof action.payload.grainEnabled === 'boolean'
              ? {
                  grain: action.payload.grainEnabled
                    ? Math.max(
                        action.payload.lutParameters?.grain ?? baseParams.grain,
                        18
                      )
                    : 0,
                }
              : {}),
          };
          const nextProfile: ForgeFinishingProfile = {
            ...activeFinishingProfile,
            look_preset_slug: action.payload.lookPresetSlug,
            lut_parameters: mergedLut,
            ...(action.payload.roomTonePreset
              ? { room_tone_preset: action.payload.roomTonePreset }
              : {}),
          };
          handleUpdateFinishingProfile(nextProfile);
          try {
            await handlePersistFinishingProfile(nextProfile);
          } catch (err) {
            handleUpdateFinishingProfile(prevProfile);
            throw err;
          }
          setActiveRoom('finishing_suite');
          return {
            ok: true,
            message: `Applied "${preset?.label ?? action.payload.lookPresetSlug}" finishing grade and opened Finish Suite.`,
          };
        }

        case 'stage_keyframe_pair': {
          const targetShot = shotCards.find(
            (s) => s.id === action.payload.shotId
          );
          if (!targetShot) {
            return {
              ok: false,
              message: 'Target shot could not be found in this series.',
            };
          }
          if (targetShot.episode_plan_id !== activeEpisodePlan?.id) {
            setSelectedEpisodePlanId(targetShot.episode_plan_id);
          }
          setActiveRoom('shot_sequencer');
          setSelectedShotId(targetShot.id);
          setRequestedMicroTab({
            shotId: targetShot.id,
            tab: 'frame_dialect',
            token: Date.now(),
          });

          const geminiHeaders = getByokHeaderForProvider('gemini_veo');
          const localByokHeaders = geminiHeaders['x-ff-byok-key']
            ? geminiHeaders
            : getByokHeaderForProvider('fal_ai');
          const hasLocalDeviceKey = Boolean(localByokHeaders['x-ff-byok-key']);

          const response = await fetch('/api/forge/keyframe', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...localByokHeaders,
            },
            body: JSON.stringify({
              seriesId,
              shotId: targetShot.id,
              generationMode: 'motion_rig_pair',
              ...(action.payload.motionBlueprintSlug
                ? { motionBlueprintSlug: action.payload.motionBlueprintSlug }
                : targetShot.motion_blueprint_slug
                  ? { motionBlueprintSlug: targetShot.motion_blueprint_slug }
                  : {}),
              ...(action.payload.startPromptHint
                ? { startPromptHint: action.payload.startPromptHint }
                : {}),
              ...(action.payload.endPromptHint
                ? { endPromptHint: action.payload.endPromptHint }
                : {}),
              aspectRatio: targetShot.aspect_ratio,
              ...(hasLocalDeviceKey ? { billingMode: 'byok' as const } : {}),
            }),
          });

          const data = await readJsonSafe<{
            ok?: boolean;
            firstFrameUrl?: string;
            lastFrameUrl?: string;
            error?: string;
          }>(response);
          dispatchSparkWalletUpdated();

          const nextFirstUrl = data?.firstFrameUrl?.trim() ?? '';
          const nextLastUrl = data?.lastFrameUrl?.trim() ?? '';
          if (
            !response.ok ||
            !data?.ok ||
            (!nextFirstUrl && !nextLastUrl)
          ) {
            return {
              ok: false,
              message:
                response.status === 402
                  ? 'Not enough Spark credits. Add a Gemini or fal.ai key in Bifrost for $0, or top up Spark credits. Jumped to Frame & Dialect.'
                  : data?.error ??
                    'Unable to generate motion rig keyframe pair right now. Jumped to Frame & Dialect.',
            };
          }

          await handlePatchAndSaveSingleShot(targetShot.id, {
            ...(nextFirstUrl ? { first_frame_url: nextFirstUrl } : {}),
            ...(nextLastUrl ? { last_frame_url: nextLastUrl } : {}),
            render_status: 'keyframed',
          });
          return {
            ok: true,
            message: `Generated Start + End keyframes for Sh. ${String(targetShot.shot_number).padStart(2, '0')}.`,
          };
        }

        case 'stage_surgical_take_edit': {
          const targetShot = shotCards.find(
            (s) => s.id === action.payload.shotId
          );
          if (
            targetShot &&
            targetShot.episode_plan_id !== activeEpisodePlan?.id
          ) {
            setSelectedEpisodePlanId(targetShot.episode_plan_id);
          }
          setSelectedShotId(action.payload.shotId);
          const nextNonce = Math.max(
            Date.now(),
            surgicalPrefillNonceRef.current + 1
          );
          surgicalPrefillNonceRef.current = nextNonce;
          setSurgicalEditPrefill({
            takeId: action.payload.takeId,
            instruction: action.payload.instruction,
            nonce: nextNonce,
          });
          setTakeBinShotId(action.payload.shotId);
          if (!isOdinDockedDesktop) {
            setOdinDrawerOpen(false);
          }
          return {
            ok: true,
            message: 'Opened Take Bin with surgical edit instruction pre-filled.',
          };
        }

        case 'stage_tts_dialogue': {
          const targetShot = shotCards.find(
            (s) => s.id === action.payload.shotId
          );
          if (!targetShot) {
            return {
              ok: false,
              message: 'Target shot could not be found in this series.',
            };
          }
          const trimmedTranscript = action.payload.transcript.trim();
          if (!trimmedTranscript) {
            return {
              ok: false,
              message: 'Dialogue transcript is empty.',
            };
          }

          const byokHeaders = getByokHeaderForProvider('gemini_veo');
          const hasLocalDeviceKey = Boolean(byokHeaders['x-ff-byok-key']);
          const response = await fetch('/api/forge/audio/tts', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...byokHeaders,
            },
            body: JSON.stringify({
              seriesId,
              shotId: targetShot.id,
              ...(action.payload.characterAssetId
                ? { characterAssetId: action.payload.characterAssetId }
                : {}),
              transcript: trimmedTranscript,
              ...(action.payload.voiceName
                ? { voiceName: action.payload.voiceName }
                : {}),
              ...(action.payload.actingStyleCue
                ? { actingStyleCue: action.payload.actingStyleCue }
                : {}),
              ...(hasLocalDeviceKey ? { billingMode: 'byok' as const } : {}),
            }),
          });

          const data = await readJsonSafe<{
            ok?: boolean;
            audioUrl?: string;
            error?: string;
          }>(response);
          dispatchSparkWalletUpdated();

          const nextAudioUrl = data?.audioUrl?.trim() ?? '';
          if (!response.ok || !data?.ok || !nextAudioUrl) {
            return {
              ok: false,
              message:
                response.status === 402
                  ? 'Not enough Spark credits for TTS. Add a Gemini key in Bifrost for $0, or top up Spark credits.'
                  : data?.error ??
                    'Unable to synthesize dialogue audio stem right now.',
            };
          }

          if (nextAudioUrl.startsWith('data:audio/')) {
            return {
              ok: true,
              message:
                'Local voice preview ready. Audio persists to cloud storage once Migration 0018 is applied.',
            };
          }

          if (
            !isSafeExternalHttpUrl(nextAudioUrl) ||
            !nextAudioUrl.startsWith('https://')
          ) {
            return {
              ok: false,
              message: 'TTS response returned an invalid audio URL.',
            };
          }

          const currentAudioMode = targetShot.dialogue_audio_mode ?? 'native_video';
          const nextAudioMode =
            currentAudioMode === 'native_video'
              ? targetShot.dialogue_delivery_mode === 'telepathy_closed_mouth'
                ? 'tts_overlay_keep_sfx'
                : 'tts_replace_audio'
              : currentAudioMode;

          await handlePatchAndSaveSingleShot(targetShot.id, {
            override_dialogue_audio_url: nextAudioUrl,
            dialogue_audio_mode: nextAudioMode,
          });
          return {
            ok: true,
            message: `Synthesized and locked TTS dialogue stem on Sh. ${String(targetShot.shot_number).padStart(2, '0')}.`,
          };
        }

        case 'stage_lyria_ost': {
          const targetPlan =
            sortedPlans.find(
              (p) =>
                p.id === (action.payload.episodePlanId ?? activeEpisodePlan?.id)
            ) ?? activeEpisodePlan;
          const episodePlanId =
            targetPlan?.id ?? action.payload.episodePlanId ?? '';
          const episodeNumber = targetPlan?.episode_number ?? 1;
          const targetModel = action.payload.model ?? 'lyria-3-clip-preview';
          const cleanTitle =
            action.title.trim().slice(0, 120) ||
            `Ep.${String(episodeNumber).padStart(2, '0')} Score`;

          const byokHeaders = getByokHeaderForProvider('gemini_veo');
          const hasLocalDeviceKey = Boolean(byokHeaders['x-ff-byok-key']);
          const response = await fetch('/api/forge/audio/music', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...byokHeaders,
            },
            body: JSON.stringify({
              mode: 'generate_lyria',
              seriesId,
              episodeNumber,
              ...(episodePlanId ? { episodePlanId } : {}),
              title: cleanTitle,
              prompt: action.payload.prompt,
              lyriaModel: targetModel,
              ...(hasLocalDeviceKey ? { billingMode: 'byok' as const } : {}),
            }),
          });

          const data = await readJsonSafe<{
            ok?: boolean;
            status?: string;
            interactionId?: string;
            audioUrl?: string;
            trackUrl?: string;
            title?: string;
            error?: string;
          }>(response);
          dispatchSparkWalletUpdated();

          if (!response.ok) {
            return {
              ok: false,
              message:
                response.status === 402
                  ? 'Not enough Spark credits for Lyria score. Add a Gemini key in Bifrost for $0, or top up Spark credits.'
                  : data?.error ??
                    'Unable to generate Lyria soundtrack right now.',
            };
          }

          if (response.status === 202 || data?.status === 'running') {
            setActiveRoom('finishing_suite');
            return {
              ok: true,
              message:
                'Lyria score generation started. Opened Finishing Suite to monitor progress.',
            };
          }

          const trackUrl = (data?.audioUrl ?? data?.trackUrl ?? '').trim();
          if (trackUrl.startsWith('data:audio/')) {
            setActiveRoom('finishing_suite');
            return {
              ok: true,
              message:
                'Local score preview ready. Cloud persistence activates once Migration 0018 is applied.',
            };
          }

          if (
            trackUrl &&
            isSafeExternalHttpUrl(trackUrl) &&
            trackUrl.startsWith('https://')
          ) {
            const prevProfile = activeFinishingProfile;
            const nextProfile: ForgeFinishingProfile = {
              ...activeFinishingProfile,
              music_track_url: trackUrl,
              music_title: data?.title?.trim() || cleanTitle,
              ...(typeof action.payload.volumeDb === 'number'
                ? { music_volume_db: action.payload.volumeDb }
                : {}),
              ...(typeof action.payload.autoDuck === 'boolean'
                ? { music_auto_duck: action.payload.autoDuck }
                : {}),
              ...(targetModel === 'lyria-4' && data?.interactionId
                ? { music_interaction_id: data.interactionId }
                : {}),
            };
            handleUpdateFinishingProfile(nextProfile);
            try {
              await handlePersistFinishingProfile(nextProfile);
            } catch (err) {
              handleUpdateFinishingProfile(prevProfile);
              throw err;
            }
            setActiveRoom('finishing_suite');
            return {
              ok: true,
              message: `Generated "${nextProfile.music_title ?? cleanTitle}" and attached to Finishing Suite.`,
            };
          }

          setActiveRoom('finishing_suite');
          return {
            ok: true,
            message: 'Opened Finishing Suite to finish soundtrack setup.',
          };
        }
      }
    } catch (err) {
      console.warn('[ForgeProductionWorkbench] Counsel action failed:', err);
      return {
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : 'Unable to apply Odin Counsel action.',
      };
    }
  };

  const handleSequenceTakesUpdated = useCallback(
    (incomingTakes: ForgeShotTake[]) => {
      if (incomingTakes.length === 0) return;
      setShotTakes((prev) => {
        const byId = new Map<string, ForgeShotTake>(prev.map((t) => [t.id, t]));
        for (const nextTake of incomingTakes) {
          byId.set(nextTake.id, nextTake);
        }
        const merged = Array.from(byId.values());
        writeLocalShotTakes(seriesId, stripTransientR2Urls(merged));
        return merged;
      });
    },
    [seriesId]
  );

  const handleSequenceTopologyModeChange = useCallback(
    (nextMode: SequenceTopologyMode) => {
      const nextProfile: ForgeFinishingProfile = {
        ...activeFinishingProfile,
        sequence_topology_mode: nextMode,
        updated_at: new Date().toISOString(),
      };
      handleUpdateFinishingProfile(nextProfile);
      void handlePersistFinishingProfile(nextProfile).catch((err: unknown) => {
        console.warn(
          '[ForgeProductionWorkbench] Failed persisting sequence topology mode:',
          err
        );
      });
    },
    [
      activeFinishingProfile,
      handlePersistFinishingProfile,
      handleUpdateFinishingProfile,
    ]
  );

  const handlePersistFinishingHints = useCallback(
    (hints: {
      sequenceTopologyMode?: SequenceTopologyMode;
      silenceWindows?: SilenceGateWindow[];
      impactFlashMarkers?: ImpactFlashMarker[];
    }) => {
      const nextProfile: ForgeFinishingProfile = {
        ...activeFinishingProfile,
        ...(hints.sequenceTopologyMode !== undefined
          ? { sequence_topology_mode: hints.sequenceTopologyMode }
          : {}),
        ...(hints.silenceWindows !== undefined
          ? { silence_windows_json: hints.silenceWindows }
          : {}),
        ...(hints.impactFlashMarkers !== undefined
          ? { impact_flash_markers_json: hints.impactFlashMarkers }
          : {}),
        updated_at: new Date().toISOString(),
      };
      handleUpdateFinishingProfile(nextProfile);
      void handlePersistFinishingProfile(nextProfile).catch((err: unknown) => {
        console.warn(
          '[ForgeProductionWorkbench] Failed persisting sequence finishing hints:',
          err
        );
      });
    },
    [
      activeFinishingProfile,
      handlePersistFinishingProfile,
      handleUpdateFinishingProfile,
    ]
  );

  const shotSequencerExtendedProps: ShotSequencerRoomExtendedProps = {
    seriesId,
    seriesSlug,
    creatorHandle,
    episodePlans: sortedPlans,
    selectedEpisodePlanId: activeEpisodePlan?.id ?? null,
    shotCards,
    worldAssets,
    takesByShotId,
    editDecisionsByShotId: activeFinishingProfile.shot_edit_decisions,
    canUseAdvancedForge: resolvedCapabilities.canUseAdvancedForge,
    busyAction,
    selectedShotId: effectiveSelectedShotId,
    requestedMicroTab,
    onSelectShotId: setSelectedShotId,
    onOpenToolkitDock: (shotId: string) => {
      setSelectedShotId(shotId);
      setToolkitDockShotId(shotId);
      setToolkitDockOpen(true);
    },
    hideHeaderAnimatic: true,
    onGoToWritersRoom: () => setActiveRoom('writers_room'),
    onSelectEpisodePlan: handleSelectEpisodePlan,
    onSaveShotsForEpisode: handleSaveShotsForEpisode,
    onOpenAnimatic: () => setAnimaticOpen(true),
    onOpenKeyframeCanvas: handleOpenBlockingCanvas,
    onOpenShotDialect: handleOpenShotDialect,
    onOpenShotTakeBin: handleOpenShotTakeBin,
    onOpenByokVault: () => setByokVaultOpen(true),
    onQuickLogLaunchpadTake: handleQuickLogLaunchpadTake,
    onCrownWinningTake: handleCrownWinningTakeFromDesk,
    activeRunes,
    motionBlueprints: cortexMotionBlueprints,
    seriesGenres: effectiveSeriesGenres,
    onRuneLearned: handleRuneLearned,
    onOpenOdinDirectory: handleOpenOdinDirectory,
    onAskOdin: handleAskOdinFromWorkspace,
    sequenceTopologyMode:
      activeFinishingProfile.sequence_topology_mode ?? 'atomic_shots',
    onSequenceTopologyModeChange: handleSequenceTopologyModeChange,
    onUpdateWorldAsset: handleUpdateWorldAsset,
    onSequenceTakesUpdated: handleSequenceTakesUpdated,
    onPersistFinishingHints: handlePersistFinishingHints,
    storyLogline: seriesMeta?.logline ?? activeEpisodePlan?.logline_beat ?? '',
    episodePlanId: activeEpisodePlan?.id ?? null,
    autoPruneTakes: activeAutoPruneTakes,
    onToggleAutoPruneTakes: handleToggleAutoPruneTakes,
    onTakeVaultMutated: handleTakeVaultMutated,
  };

  const dockTargetShot =
    (toolkitDockShotId
      ? shotCards.find((s) => s.id === toolkitDockShotId)
      : null) ?? effectiveSelectedShot;
  const dockShotLabel = dockTargetShot
    ? `S${String(dockTargetShot.shot_number).padStart(2, '0')} · ${dockTargetShot.shot_type.replace(/_/g, ' ')}`
    : 'Active Shot';

  const activeEpisodeRuntimeSeconds = activeEpisodeShots.reduce(
    (sum, s) =>
      sum +
      (Number.isFinite(s.duration_seconds)
        ? Math.max(0, s.duration_seconds)
        : 0),
    0
  );
  const safeRuntimeSeconds = Math.max(0, Math.round(activeEpisodeRuntimeSeconds));
  const activeEpisodeRuntimeMMSS = `${String(Math.floor(safeRuntimeSeconds / 60)).padStart(2, '0')}:${String(safeRuntimeSeconds % 60).padStart(2, '0')}`;

  const pilotPublisherCard = (
    <section
      aria-label="Publish Playable Storyboard Pilot"
      className="rounded-2xl border border-[#E2DFD7] bg-white px-4 py-3.5 sm:px-5 shadow-[0_4px_16px_rgba(25,24,23,0.04)] space-y-3 min-w-0"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between min-w-0">
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#A63A22] whitespace-nowrap">
              <Radio className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Zero-Video Pilot</span>
            </span>
            {activeEpisodePlan && (
              <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817] tabular-nums whitespace-nowrap">
                {formatEpisodeCode(activeEpisodePlan)} · {activeEpisodeShots.length}{' '}
                {activeEpisodeShots.length === 1 ? 'shot' : 'shots'}
              </span>
            )}
          </div>
          <p className="text-xs text-[#57534E] leading-relaxed">
            Compile your active episode&apos;s sequenced shot cards into a live playable Storyboard Pilot on your Series Theater — open to all Maker levels Lv. 1–5.
          </p>
        </div>

        <button
          type="button"
          disabled={publishingPilot || !activeEpisodePlan}
          onClick={() => void handlePublishStoryboardPilot()}
          className="inline-flex min-h-[44px] w-full sm:w-auto shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-55 transition-opacity shadow-sm"
        >
          {publishingPilot ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Radio className="h-4 w-4" aria-hidden="true" />
          )}
          <span>
            {publishingPilot
              ? 'Publishing Pilot...'
              : 'Publish Playable Storyboard Pilot'}
          </span>
        </button>
      </div>

      {pilotFeedback && (
        <div
          role={pilotFeedback.kind === 'error' ? 'alert' : 'status'}
          className={`flex flex-wrap items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium ${
            pilotFeedback.kind === 'success'
              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
              : pilotFeedback.kind === 'notice'
                ? 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                : 'border-[#C84B31]/35 bg-[#F9ECE8] text-[#A63A22]'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {pilotFeedback.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : pilotFeedback.kind === 'notice' ? (
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
            ) : (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0">{pilotFeedback.message}</span>
          </div>
          {pilotFeedback.watchPath && (
            <Link
              href={pilotFeedback.watchPath}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#191817] px-4 text-[11px] font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <span>Open Series Theater</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
          )}
        </div>
      )}
    </section>
  );

  return (
    <section
      aria-label={`Forge Desk — ${seriesTitle}`}
      data-forge-odin-host="true"
      className="space-y-1.5 md:space-y-4 min-w-0"
    >
      {/* Slim single-row mobile header + preserved desktop 2-row header */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white px-1.5 py-0.5 md:px-5 md:py-4 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-0.5 md:space-y-3 min-w-0">
        <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar md:flex-wrap md:overflow-visible md:gap-2 min-w-0">
          <div className="order-1 flex shrink-0 items-center gap-2 min-w-0 md:min-w-[160px] md:flex-1">
            <Link
              href="/"
              aria-label="FableForge Home"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl hover:bg-[#F6F4EF] transition-colors"
            >
              <FableForgeBrand variant="mark" tone="dark" size="sm" />
            </Link>
            <h2
              className={`font-serif font-medium tracking-[-0.02em] text-[#191817] leading-tight min-w-0 truncate ${
                allSeriesOptions && allSeriesOptions.length > 1 && onSwitchSeries
                  ? 'hidden md:block md:flex-1 md:text-2xl'
                  : 'max-w-[132px] text-base md:max-w-none md:flex-1 md:text-2xl'
              }`}
            >
              {seriesTitle}
            </h2>
          </div>

          <div className="order-4 md:order-2 flex shrink-0 items-center gap-1.5 md:gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setByokVaultOpen(true)}
              aria-label="Open The Bifrost · Engine & Key Bridge"
              title="The Bifrost · Engine & Key Bridge"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 md:px-3 text-[11px] font-semibold text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors whitespace-nowrap"
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
              <span>Keys</span>
              {connectedByokCount > 0 && (
                <span className="rounded-full bg-[#E6EFEA] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#3B6E5C]">
                  {connectedByokCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setComfyTargetShotId(
                  takeBinShotId ??
                    effectiveSelectedShotId ??
                    activeEpisodeShots[0]?.id ??
                    shotCards[0]?.id ??
                    null
                );
                setComfyBridgeOpen(true);
              }}
              aria-label="Open The Bifrost · Local ComfyUI GPU Bridge"
              title="The Bifrost · Local ComfyUI GPU Bridge"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 md:px-3 text-[11px] font-semibold text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors whitespace-nowrap"
            >
              <Cpu className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
              <span>GPU</span>
              {comfyTargetShot && (
                <span className="tabular-nums text-[10px] text-[#191817]">
                  S{String(comfyTargetShot.shot_number).padStart(2, '0')}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setBlueprintModalOpen(true)}
              aria-label="Import or Export Production Blueprint"
              title="Import or Export Production Blueprint (.ff.md / .json)"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3 md:px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors whitespace-nowrap"
            >
              <ArrowUpDown className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
              <span>Blueprint</span>
            </button>

            <button
              type="button"
              data-guide-anchor="forge-animatic"
              onClick={() => setAnimaticOpen(true)}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3 md:px-4 text-xs font-semibold text-[#191817] shadow-[0_2px_8px_rgba(25,24,23,0.05)] hover:bg-[#ECE9E1] transition-colors whitespace-nowrap"
            >
              <Play className="h-3.5 w-3.5 shrink-0 fill-current text-[#C84B31]" aria-hidden="true" />
              <span>Animatic</span>
            </button>
          </div>

          <div className="hidden md:block md:order-3 md:basis-full md:h-0 md:-my-1" aria-hidden="true" />

          {allSeriesOptions && allSeriesOptions.length > 1 && onSwitchSeries && (
            <label className="order-2 md:order-4 min-w-0 shrink-0">
              <span className="sr-only">Switch Active Series</span>
              <select
                value={seriesId}
                onChange={(e) => onSwitchSeries(e.target.value)}
                aria-label="Switch Active Series"
                className="min-h-[44px] md:min-h-[36px] max-w-[132px] md:max-w-[210px] rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 md:px-3 text-base md:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none truncate"
              >
                {allSeriesOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          {sortedPlans.length > 0 && (
            <label className="order-3 md:order-5 min-w-0 shrink-0">
              <span className="sr-only">Select Active Episode Plan</span>
              <select
                value={activeEpisodePlan?.id ?? ''}
                onChange={(e) => handleSelectEpisodePlan(e.target.value)}
                aria-label="Select Active Episode Plan"
                title={activeEpisodePlan?.title}
                className="min-h-[44px] md:min-h-[36px] rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-2.5 md:px-3 text-base md:text-xs font-semibold tabular-nums text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                {sortedPlans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {formatEpisodeCode(plan)}
                  </option>
                ))}
              </select>
            </label>
          )}

          <p className="order-5 md:order-6 inline-flex shrink-0 items-center gap-1.5 px-1 text-xs text-[#57534E] whitespace-nowrap tabular-nums">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                schema0005Applied ? 'bg-[#3B6E5C]' : 'bg-[#C84B31]'
              }`}
            />
            <span>
              {defaultAspectRatio} · {activeEpisodeRuntimeMMSS} ·{' '}
              {schema0005Applied ? 'Synced' : 'Local'}
            </span>
          </p>
        </div>

        {/* 5-Stage Single-Row Capsule Switcher */}
        <nav
          aria-label="Forge Desk Sections"
          data-guide-anchor="forge-rooms"
          className="bg-[#ECE9E1] p-0.5 md:p-1 rounded-full flex overflow-x-auto no-scrollbar gap-0.5 md:grid md:grid-cols-5 min-w-0"
        >
          {roomItems.map((room) => {
            const Icon = room.icon;
            const active = activeRoom === room.id;
            return (
              <button
                key={room.id}
                type="button"
                data-guide-anchor={
                  room.id === 'shot_sequencer' ? 'forge-shots' : undefined
                }
                onClick={() => setActiveRoom(room.id)}
                aria-current={active ? 'page' : undefined}
                className={`inline-flex min-h-[44px] min-w-[44px] flex-1 items-center justify-center gap-1 sm:gap-1.5 rounded-full px-2 sm:px-3 text-[11px] sm:text-xs font-semibold whitespace-nowrap shrink-0 transition-all ${
                  active
                    ? 'bg-[#191817] text-[#FAF9F6] shadow-xs'
                    : 'text-[#57534E] hover:text-[#191817]'
                }`}
              >
                <Icon
                  className={`hidden sm:block h-3.5 w-3.5 shrink-0 ${
                    active ? 'text-[#C84B31]' : 'text-[#57534E]'
                  }`}
                  aria-hidden="true"
                />
                <span>{room.label}</span>
                <span
                  className={`hidden md:inline-flex rounded-full px-1.5 py-0.5 text-[10px] tabular-nums shrink-0 ${
                    active
                      ? 'bg-white/15 text-[#FAF9F6]'
                      : 'bg-white text-[#191817]'
                  }`}
                >
                  {room.countLabel}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Stamp Notice Banner */}
      {stampNotice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 py-2.5 text-xs font-medium text-[#3B6E5C]"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words leading-snug">{stampNotice}</span>
        </div>
      )}

      {/* Sync Warning Banner */}
      {syncWarning && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C84B31]/30 bg-[#F9ECE8] px-4 py-3 text-xs text-[#191817]"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
            <span>{syncWarning}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadWorkspace()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry Sync</span>
          </button>
        </div>
      )}

      {/* 4-State Workspace Body + Phase 21 Desktop Split-Panel Odin Counsel Dock */}
      <div
        data-odin-docked={isOdinDockedDesktop ? 'true' : undefined}
        className={
          isOdinDockedDesktop
            ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_395px] lg:items-start lg:gap-4 min-w-0'
            : 'min-w-0'
        }
      >
        <div className="min-w-0">
          {loading ? (
        <div
          aria-label="Loading Forge Desk Sections"
          className="rounded-2xl border border-[#E2DFD7] bg-white p-6 space-y-5 animate-pulse"
        >
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="space-y-3">
              <div className="h-24 rounded-xl bg-[#ECE9E1]" />
              <div className="h-24 rounded-xl bg-[#ECE9E1]" />
              <div className="h-24 rounded-xl bg-[#ECE9E1]" />
            </div>
            <div className="lg:col-span-2 h-80 rounded-2xl bg-[#F1EFEA]" />
          </div>
        </div>
      ) : loadError ? (
        <div
          role="alert"
          className="rounded-2xl border border-[#C84B31]/35 bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4"
        >
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F9ECE8] text-[#A63A22]">
              <AlertCircle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="space-y-1">
              <h3 className="font-serif text-xl font-medium text-[#191817]">
                Unable to open Forge Desk workspace
              </h3>
              <p className="text-xs sm:text-sm text-[#57534E]">{loadError}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadWorkspace()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Retry Workspace</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
            >
              <ArrowLeft className="h-4 w-4 text-[#57534E]" aria-hidden="true" />
              <span>Back to Series Overview</span>
            </button>
          </div>
        </div>
      ) : activeRoom === 'writers_room' ? (
        <SeasonBeatBoard
          seriesId={seriesId}
          defaultAspectRatio={defaultAspectRatio}
          episodePlans={sortedPlans}
          shotCards={shotCards}
          worldAssets={worldAssets}
          selectedEpisodePlanId={activeEpisodePlan?.id ?? null}
          canUseAdvancedForge={resolvedCapabilities.canUseAdvancedForge}
          busyAction={busyAction}
          onSelectEpisodePlan={handleSelectEpisodePlan}
          onSaveEpisodePlan={handleSaveEpisodePlan}
          onDeleteEpisodePlan={handleDeleteEpisodePlan}
          onSeedSeasonArc={handleSeedSeasonArc}
          onGenerateShotsFromScript={handleGenerateShotsFromScript}
        />
      ) : activeRoom === 'world_vault' ? (
        <WorldVaultPanel
          seriesId={seriesId}
          seriesSlug={seriesSlug}
          seriesTitle={seriesTitle}
          defaultAspectRatio={defaultAspectRatio}
          worldAssets={worldAssets}
          canUseAdvancedForge={resolvedCapabilities.canUseAdvancedForge}
          canExportBountyKit={canExportBountyKit}
          busyAction={busyAction}
          onCreateWorldAsset={handleCreateWorldAsset}
          onUpdateWorldAsset={handleUpdateWorldAsset}
          onDeleteWorldAsset={handleDeleteWorldAsset}
          onExportBountyKit={handleExportBountyKit}
        />
      ) : activeRoom === 'shot_sequencer' ? (
        <ShotSequencerRoom {...shotSequencerExtendedProps} />
      ) : activeRoom === 'finishing_suite' ? (
        /* Finish — Finishing, Craft Slider & NLE */
        <div className="space-y-1.5 sm:space-y-5 min-w-0">
          <section
            aria-label="Finishing Suite and Craft Proof Switcher"
            className="sm:rounded-2xl border-0 sm:border sm:border-[#E2DFD7] bg-transparent sm:bg-white p-0 sm:p-5 shadow-none sm:shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-0 sm:space-y-4 min-w-0"
          >
            <div className="hidden sm:flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between border-b border-[#E2DFD7] pb-4 min-w-0">
              <div className="min-w-0 space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6E5C]">
                  Finish · Post-Production Finishing &amp; Visual Authorship
                </p>
                <h3 className="font-serif text-2xl font-medium text-[#191817]">
                  Finishing Suite, Craft Slider &amp; NLE Master
                </h3>
                <p className="text-sm text-[#57534E] max-w-2xl">
                  Harmonize multi-model AI clips with filmic LUTs, J/L-cut audio bridges,
                  continuous room tone, OpenTimelineIO / FCPXML / EDL exports, and
                  interactive Raw vs. Human Craft before/after proofs.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0 min-w-0">
                {sortedPlans.length > 0 && (
                  <label className="min-w-0 shrink-0">
                    <span className="sr-only">Select Episode Plan for Finishing</span>
                    <select
                      value={activeEpisodePlan?.id ?? ''}
                      onChange={(e) => handleSelectEpisodePlan(e.target.value)}
                      className="min-h-[44px] w-auto rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-4 text-base sm:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none truncate"
                    >
                      {sortedPlans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {formatEpisodeCode(plan)} — {plan.title}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {schema0008Applied ? (
                  <span className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 text-xs font-semibold text-[#3B6E5C]">
                    <CloudCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Finishing Sync</span>
                  </span>
                ) : (
                  <span className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-semibold text-[#191817]">
                    <HardDrive className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                    <span>Local Finishing Sync</span>
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-0 sm:gap-2 sm:flex-row sm:items-center sm:justify-between min-w-0">
              <div
                role="tablist"
                aria-label="Finishing Suite Workspaces"
                className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap items-center gap-1 sm:gap-2 min-w-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={finishingSubTab === 'timeline_nle'}
                  onClick={() => setFinishingSubTab('timeline_nle')}
                  className={`inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 sm:gap-2 rounded-full px-3 sm:px-4 text-xs font-semibold transition-all ${
                    finishingSubTab === 'timeline_nle'
                      ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                      : 'border border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E] hover:border-[#191817] hover:text-[#191817]'
                  }`}
                >
                  <Film
                    className={`h-3.5 w-3.5 shrink-0 ${
                      finishingSubTab === 'timeline_nle'
                        ? 'text-[#C84B31]'
                        : 'text-[#57534E]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="sm:hidden">Multi-Track &amp; LUT</span>
                  <span className="hidden sm:inline">Multi-Track J/L-Cut, LUT &amp; NLE Export</span>
                  <span
                    className={`hidden sm:inline-flex rounded-full px-2 py-0.5 text-[11px] tabular-nums ${
                      finishingSubTab === 'timeline_nle'
                        ? 'bg-white/15 text-[#FAF9F6]'
                        : 'bg-white text-[#191817]'
                    }`}
                  >
                    {activeFinishingProfile.fps}fps · {activeEpisodeShots.length} shots
                  </span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={finishingSubTab === 'craft_proof'}
                  onClick={() => setFinishingSubTab('craft_proof')}
                  className={`inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 sm:gap-2 rounded-full px-3 sm:px-4 text-xs font-semibold transition-all ${
                    finishingSubTab === 'craft_proof'
                      ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                      : 'border border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E] hover:border-[#191817] hover:text-[#191817]'
                  }`}
                >
                  <SlidersHorizontal
                    className={`h-3.5 w-3.5 shrink-0 ${
                      finishingSubTab === 'craft_proof'
                        ? 'text-[#C84B31]'
                        : 'text-[#57534E]'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="sm:hidden">Craft Proof</span>
                  <span className="hidden sm:inline">Raw vs. Human Craft Proof</span>
                  <span
                    className={`rounded-full px-1.5 sm:px-2 py-0.5 text-[11px] tabular-nums ${
                      finishingSubTab === 'craft_proof'
                        ? 'bg-white/15 text-[#FAF9F6]'
                        : 'bg-white text-[#191817]'
                    }`}
                  >
                    {craftComparisons.length}
                  </span>
                </button>
              </div>

              <span className="hidden sm:inline text-xs text-[#57534E] tabular-nums whitespace-nowrap">
                {activeLookPresetMeta.shortLabel} · {totalBlockedShotsCount} frame-blocked
              </span>
            </div>
          </section>

          {finishingSubTab === 'timeline_nle' ? (
            <FinishingTimelineRoom
              seriesId={seriesId}
              seriesTitle={seriesTitle}
              seriesSlug={seriesSlug}
              episodePlan={activeEpisodePlan}
              shots={activeEpisodeShots}
              takesByShotId={takesByShotId}
              finishingProfile={activeFinishingProfile}
              canExportNle={resolvedCapabilities.canUseAdvancedForge}
              isSavingProfile={savingFinishingProfile}
              onUpdateProfile={handleUpdateFinishingProfile}
              onPersistProfile={handlePersistFinishingProfile}
              onOpenShotKeyframeCanvas={handleOpenBlockingCanvas}
              isCurator={isCurator}
              activeRunes={activeRunes}
              mediumTag={effectiveMediumTag}
            />
          ) : (
            <CraftProofManager
              seriesId={seriesId}
              episodesCount={Math.max(sortedPlans.length, publishedEpisodes.length, 1)}
              activeEpisodeNumber={activeEpisodePlan?.episode_number ?? 1}
              shots={activeEpisodeShots}
              comparisons={craftComparisons}
              canManageCraftProof={resolvedCapabilities.canUseAdvancedForge}
              onComparisonsChange={handleCraftComparisonsChange}
              isCurator={isCurator}
            />
          )}
        </div>
      ) : !resolvedCapabilities.canUseAdvancedForge ? (
        /* Publish Locked for Lv. 1 Apprentice — Pilot Publisher still accessible above */
        <div className="space-y-5 min-w-0">
          {pilotPublisherCard}

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_6px_24px_rgba(25,24,23,0.04)] min-w-0">
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#57534E]">
                Season Episode Beats
              </p>
              <p className="font-serif text-2xl font-medium text-[#191817] tabular-nums">
                {compiledPreview.summary.episodeBeatCount}
              </p>
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-[#57534E]">
                Sequenced Shots
              </p>
              <p className="font-serif text-2xl font-medium text-[#191817] tabular-nums">
                {shotCards.length}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1 min-w-0">
              <p className="text-[11px] font-medium text-[#57534E]">
                Logged Craft Hours
              </p>
              <p className="font-serif text-2xl font-medium text-[#191817] tabular-nums">
                {compiledPreview.summary.estimatedCraftHours} hrs
              </p>
            </div>
          </div>

          <TierUnlockCard
            requiredLevel={2}
            requiredTitle="Artisan"
            featureName="Show Bible Auto-Compilation"
            description="Keep authoring your Episode Beat Matrix, starter character lock, and up to 6 storyboard shots in Guided Mode. Complete an Open-Canon Bounty (a 60-second canon scene trial hosted by a Lv. 4+ Director) to unlock full Show Bible & USCO dossier compilation."
            unlockBenefits={[
              'Auto-compile Arc, World & Shots into a public Show Bible',
              'Generate printable USCO SHA-256 human authorship dossier',
              'Publish interactive Raw vs. Human Craft proof sliders',
              'Emit live time-synced X-Ray cues inside Series Theater',
            ]}
            primaryHref="/bounties"
            primaryLabel="Enter Open-Canon Bounties"
            secondaryHref="/maker?tab=guild"
            secondaryLabel="View Guild Progress"
          />
        </div>
      ) : (
        /* Publish — Pilot Publisher + Show Bible & USCO Compiler */
        <div className="space-y-5 min-w-0">
          {pilotPublisherCard}

          {/* Compiler Header + 1-Click Publish CTA */}
          <section
            aria-label="Show Bible and USCO Compiler"
            className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5 min-w-0"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-[#E2DFD7] pb-4">
              <div className="space-y-1 min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3B6E5C]">
                  Publish · Automated Provenance &amp; Dossier Export
                </p>
                <h3 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
                  Show Bible &amp; USCO Compiler
                </h3>
                <p className="text-xs sm:text-sm text-[#57534E] max-w-2xl">
                  Synthesizes your Season Beat Matrix, World Vault locks, Sequencer Prompt
                  Ledger, Finishing NLE Masters, and Craft Proof Sliders directly into your
                  public Show Bible and SHA-256 Human Authorship certificate.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={compilingBible}
                  onClick={() => void handleCompileAndPublish()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-55 transition-opacity shadow-sm"
                >
                  {compilingBible ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Wand2 className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                  )}
                  <span>
                    {compilingBible
                      ? 'Compiling Show Bible...'
                      : 'Compile & Publish to Show Bible'}
                  </span>
                </button>
              </div>
            </div>

            {/* Live Compilation Summary Counters (Models, Characters, Shots, X-Ray Cues, Craft Proof Sliders, Finishing Look / NLE Master, Craft Hours, USCO) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 min-w-0">
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[#57534E]">
                  <span>Models &amp; Stack Tools</span>
                  <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </div>
                <p className="font-serif text-2xl font-medium text-[#191817] tabular-nums">
                  {compiledPreview.summary.generationStackCount}
                </p>
                <p className="text-[11px] text-[#57534E] tabular-nums">
                  {compiledPreview.summary.episodeBeatCount} episode beats synced
                </p>
              </div>

              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[#57534E]">
                  <span>Characters</span>
                  <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </div>
                <p className="font-serif text-2xl font-medium text-[#191817] tabular-nums">
                  {compiledPreview.summary.characterSheetCount}
                </p>
                <p className="text-[11px] text-[#57534E] tabular-nums">
                  {worldAssets.length} total World Vault locks
                </p>
              </div>

              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[#57534E]">
                  <span>Shots</span>
                  <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </div>
                <p className="font-serif text-2xl font-medium text-[#191817] tabular-nums">
                  {shotCards.length}
                </p>
                <p className="text-[11px] text-[#57534E] tabular-nums">
                  {compiledPreview.summary.promptLedgerCount} prompt ledger rows
                </p>
              </div>

              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[#57534E]">
                  <span>X-Ray Cues</span>
                  <Radio className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                </div>
                <p className="font-serif text-2xl font-medium text-[#191817] tabular-nums">
                  {compiledXRayCues.length}
                </p>
                <p className="text-[11px] text-[#57534E] tabular-nums">
                  {formatTimecode(totalXRayCueSeconds)} cumulative timeline
                </p>
              </div>

              <div
                className={`min-w-0 rounded-xl border p-3.5 space-y-1 ${
                  craftComparisons.length > 0
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/70'
                    : 'border-[#E2DFD7] bg-[#F6F4EF]'
                }`}
              >
                <div
                  className={`flex items-center justify-between gap-1 text-[11px] font-semibold ${
                    craftComparisons.length > 0 ? 'text-[#3B6E5C]' : 'text-[#57534E]'
                  }`}
                >
                  <span>Craft Proof Sliders</span>
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </div>
                <p className="font-serif text-2xl font-medium text-[#191817] tabular-nums">
                  {craftComparisons.length}
                </p>
                <p className="text-[11px] text-[#57534E] tabular-nums">
                  {craftComparisons.length > 0
                    ? `${totalCraftComparisonMinutes}m documented human delta`
                    : 'Add raw vs. craft proof in Finish'}
                </p>
              </div>

              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[#57534E]">
                  <span>Finishing Look / NLE Master</span>
                  <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                </div>
                <p className="font-serif text-lg font-medium text-[#191817] leading-snug">
                  {activeLookPresetMeta.shortLabel}
                </p>
                <p className="text-[11px] text-[#57534E] tabular-nums">
                  {allFinishingProfiles.length}{' '}
                  {allFinishingProfiles.length === 1 ? 'NLE master' : 'NLE masters'} ·{' '}
                  {activeFinishingProfile.fps}fps · {totalBlockedShotsCount} blocked
                </p>
              </div>

              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-1">
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-[#57534E]">
                  <span>Logged Human Craft Hours</span>
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </div>
                <p className="font-serif text-2xl font-medium text-[#191817] tabular-nums">
                  {compiledPreview.summary.estimatedCraftHours} hrs
                </p>
                <p className="text-[11px] text-[#57534E] tabular-nums">
                  {compiledPreview.summary.humanCraftNotesCount} logged craft signals
                </p>
              </div>

              <div
                className={`min-w-0 rounded-xl border p-3.5 space-y-1 ${
                  compiledPreview.summary.uscoReady
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]'
                    : 'border-[#E2DFD7] bg-[#F6F4EF]'
                }`}
              >
                <div
                  className={`flex items-center justify-between gap-1 text-[11px] font-semibold ${
                    compiledPreview.summary.uscoReady
                      ? 'text-[#3B6E5C]'
                      : 'text-[#57534E]'
                  }`}
                >
                  <span>USCO Verified Readiness</span>
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </div>
                <p
                  className={`font-serif text-2xl font-medium ${
                    compiledPreview.summary.uscoReady
                      ? 'text-[#3B6E5C]'
                      : 'text-[#191817]'
                  }`}
                >
                  {compiledPreview.summary.uscoReady ? 'Ready' : 'Pending'}
                </p>
                <p className="text-[11px] text-[#57534E]">
                  SHA-256 dossier &amp; Show Bible
                </p>
              </div>
            </div>

            {/* Active Finishing Look Summary Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-4 py-3 min-w-0">
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                  Active Episode NLE Master Grade &amp; Mix
                </p>
                <p className="text-xs font-medium text-[#191817] tabular-nums">
                  {buildFinishingLookSummaryText(activeFinishingProfile)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveRoom('finishing_suite')}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <SlidersHorizontal className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Adjust in Finish</span>
              </button>
            </div>

            {/* Live X-Ray Timeline Cue Count Ready for Theater Sync */}
            <div
              className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 ${
                compiledXRayCues.length > 0
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/70'
                  : 'border-[#E2DFD7] bg-[#F6F4EF]'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border ${
                    compiledXRayCues.length > 0
                      ? 'border-[#3B6E5C]/30 bg-white text-[#3B6E5C]'
                      : 'border-[#E2DFD7] bg-white text-[#57534E]'
                  }`}
                >
                  <Radio className="h-4 w-4" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#191817] tabular-nums">
                    {compiledXRayCues.length} Timed Shot X-Ray{' '}
                    {compiledXRayCues.length === 1 ? 'Cue' : 'Cues'} Ready for Theater Sync
                  </p>
                  <p className="text-[11px] text-[#57534E] tabular-nums">
                    {compiledXRayCues.length > 0
                      ? `Synced across ${sortedPlans.length} ${
                          sortedPlans.length === 1 ? 'episode plan' : 'episode plans'
                        } (${formatTimecode(totalXRayCueSeconds)} cumulative runtime) for /series/${seriesSlug}.`
                      : 'Add sequenced shots in Shots to emit live time-synced X-Ray cues in Series Theater.'}
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex shrink-0 items-center rounded-full border px-3 py-1 text-[11px] font-semibold tabular-nums ${
                  compiledXRayCues.length > 0
                    ? 'border-[#3B6E5C]/30 bg-white text-[#3B6E5C]'
                    : 'border-[#DCD9D0] bg-white text-[#57534E]'
                }`}
              >
                {compiledXRayCues.length} Cues
              </span>
            </div>

            {compileError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] p-3.5 text-xs font-medium text-[#A63A22]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{compileError}</span>
              </div>
            )}

            {compiledNotice && (
              <div
                role="status"
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-4"
              >
                <div className="flex items-center gap-2.5 text-xs font-semibold text-[#3B6E5C]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{compiledNotice}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/series/${encodeURIComponent(seriesSlug)}`}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
                  >
                    <span>View Series Theater</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                  <Link
                    href={`/series/${encodeURIComponent(seriesSlug)}/certificate`}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/35 bg-white px-4 text-xs font-semibold text-[#3B6E5C] hover:bg-[#F6F4EF]"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open USCO Certificate</span>
                  </Link>
                </div>
              </div>
            )}

            {/* Preview Tabs (Markdown vs JSON) */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="tablist"
                  aria-label="Compiled Show Bible Preview Formats"
                  className="inline-flex max-w-full flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar rounded-full border border-[#E2DFD7] bg-[#F6F4EF] p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={compilerTab === 'markdown'}
                    onClick={() => setCompilerTab('markdown')}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3.5 sm:px-4 text-xs font-semibold whitespace-nowrap transition-colors ${
                      compilerTab === 'markdown'
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'text-[#57534E] hover:text-[#191817]'
                    }`}
                  >
                    <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Compiled Markdown</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={compilerTab === 'json'}
                    onClick={() => setCompilerTab('json')}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full px-3.5 sm:px-4 text-xs font-semibold whitespace-nowrap transition-colors ${
                      compilerTab === 'json'
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'text-[#57534E] hover:text-[#191817]'
                    }`}
                  >
                    <Code2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Structured JSON</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyCompilerOutput()}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors whitespace-nowrap"
                  >
                    {copiedCompilerOutput ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                        <span>
                          {compilerTab === 'markdown' ? 'Copy Markdown' : 'Copy JSON'}
                        </span>
                      </>
                    )}
                  </button>

                  {existingShowBible && !compiledNotice && (
                    <>
                      <Link
                        href={`/series/${encodeURIComponent(seriesSlug)}`}
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] whitespace-nowrap"
                      >
                        <span>Theater</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                      <Link
                        href={`/series/${encodeURIComponent(seriesSlug)}/certificate`}
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 text-xs font-semibold text-[#3B6E5C] hover:bg-[#DCE9E2] whitespace-nowrap"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>USCO Certificate</span>
                      </Link>
                    </>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-[#DCD9D0] bg-[#ECEAE4] p-1">
                <pre className="max-h-[460px] overflow-y-auto whitespace-pre-wrap break-words rounded-xl bg-white p-4 sm:p-5 font-sans text-xs leading-relaxed text-[#191817] tabular-nums">
                  {compilerTab === 'markdown'
                    ? compiledMarkdownText
                    : compiledJsonText}
                </pre>
              </div>
            </div>
          </section>
        </div>
      )}
        </div>

        {/* Lazy Phase 6 Overlays: Eye of Odin (docked on lg+ or modal drawer sheet) */}
        {odinDrawerOpen && (
          <EyeOfOdinDrawer
            isOpen={odinDrawerOpen}
            seriesId={seriesId}
          seriesSlug={seriesSlug}
          seriesTitle={seriesTitle}
          defaultAspectRatio={defaultAspectRatio}
          episodePlans={sortedPlans}
          activeEpisodePlan={activeEpisodePlan}
          shotCards={shotCards}
          worldAssets={worldAssets}
          canUseAdvancedForge={resolvedCapabilities.canUseAdvancedForge}
          schema0005Applied={schema0005Applied}
          seriesGenres={effectiveSeriesGenres}
          activeRunes={activeRunes}
          motionBlueprints={cortexMotionBlueprints}
          matchedShotDna={cortexMatchedShotDna}
          onApplyMotionBlueprint={handleApplyMotionBlueprint}
          seriesRunes={seriesRunes}
          makerRunes={makerRunes}
          globalRunes={globalRunes}
          quarantinedRunes={quarantinedRunes}
          auditLog={odinAuditLog}
          schema0016Applied={schema0016Applied}
          initialOdinTab={odinInitialTab}
          displayMode={isOdinDockedDesktop ? 'docked' : 'drawer'}
          onToggleDockMode={handleToggleOdinDockMode}
          takes={shotTakes}
          finishingProfile={activeFinishingProfile}
          makerLevel={resolvedCapabilities.levelNumber ?? undefined}
          isCurator={isCurator}
          counselFocus={odinCounselFocus}
          onClearCounselFocus={() => setOdinCounselFocus(null)}
          onSelectCounselShot={handleSelectCounselShot}
          onExecuteCounselAction={handleExecuteCounselAction}
          onRefreshDirectory={refreshOdinDirectory}
          onRuneLearned={handleRuneLearned}
          onClose={() => setOdinDrawerOpen(false)}
          onAppendShots={async (epId, drafts) => {
            await handleGenerateShotsFromScript(epId, drafts, false);
          }}
          onApplyPlatformRouting={handleApplyPlatformRouting}
          onOpenByokVault={() => setByokVaultOpen(true)}
          onOpenShotDialect={(shotId, platform) => {
            setOdinDrawerOpen(false);
            handleOpenShotDialect(shotId, platform);
          }}
          onSplitShot={async (shotId) => {
            const targetShot = shotCards.find((s) => s.id === shotId);
            if (!targetShot) return;
            const epShots = shotCards
              .filter((s) => s.episode_plan_id === targetShot.episode_plan_id)
              .slice()
              .sort((a, b) => a.shot_number - b.shot_number);
            if (
              !resolvedCapabilities.canUseAdvancedForge &&
              epShots.length + 1 > 6
            ) {
              throw new Error(
                'Guided Mode is limited to 6 shots per episode. Unlock Lv. 2 Artisan or remove a shot before splitting.'
              );
            }
            const taggedCharacters = worldAssets.filter(
              (asset) =>
                asset.asset_type === 'character' &&
                targetShot.character_asset_ids.includes(asset.id)
            );
            const [draftA, draftB] = splitInternalCutShot(
              targetShot,
              taggedCharacters
            );
            const nowIso = new Date().toISOString();
            const shotA: ForgeShotCard = {
              ...draftA,
              id: buildRandomId(),
              episode_plan_id: targetShot.episode_plan_id,
              series_id: seriesId,
              created_at: nowIso,
              updated_at: nowIso,
            };
            const shotB: ForgeShotCard = {
              ...draftB,
              id: buildRandomId(),
              episode_plan_id: targetShot.episode_plan_id,
              series_id: seriesId,
              created_at: nowIso,
              updated_at: nowIso,
            };
            const targetIdx = epShots.findIndex((s) => s.id === shotId);
            if (targetIdx === -1) return;
            const spliced = epShots.slice();
            spliced.splice(targetIdx, 1, shotA, shotB);
            const nextEpShots: ForgeShotCard[] = spliced.map((s, idx) => ({
              ...s,
              shot_number: idx + 1,
              links_from_prev_end_frame:
                idx === 0 ? false : s.links_from_prev_end_frame,
              updated_at: nowIso,
            }));
            await handleSaveShotsForEpisode(
              targetShot.episode_plan_id,
              nextEpShots
            );
            setSelectedShotId(shotA.id);
          }}
          onPatchShot={handlePatchAndSaveSingleShot}
          onCleanGlobalLookClimax={async (lensAssetId) => {
            const lensAsset = worldAssets.find(
              (asset) => asset.id === lensAssetId
            );
            if (!lensAsset) return;
            const scrub = (text: string): string =>
              scrubPrematureClimaxFromLook(text, 'calm setup', '').cleanedLookText;
            const nextRules = {
              ...lensAsset.camera_lut_rules,
              ...(lensAsset.camera_lut_rules.lightingPalette !== undefined
                ? {
                    lightingPalette: scrub(
                      lensAsset.camera_lut_rules.lightingPalette
                    ),
                  }
                : {}),
              ...(lensAsset.camera_lut_rules.colorLut !== undefined
                ? { colorLut: scrub(lensAsset.camera_lut_rules.colorLut) }
                : {}),
              ...(lensAsset.camera_lut_rules.filmGrain !== undefined
                ? { filmGrain: scrub(lensAsset.camera_lut_rules.filmGrain) }
                : {}),
            };
            await handleUpdateWorldAsset({
              ...lensAsset,
              visual_prompt: scrub(lensAsset.visual_prompt),
              camera_lut_rules: nextRules,
              updated_at: new Date().toISOString(),
            });
          }}
          onCleanCharacterNegatives={async (shotId) => {
            const prevWorldAssets = worldAssets;
            const prevShotCards = shotCards;
            const cleaned = cleanCollidingNegativesAcrossWorkspace({
              shots: shotCards,
              worldAssets,
              targetShotId: shotId,
            });
            if (cleaned.modifiedWorldAssets.length > 0) {
              setWorldAssets(sortWorldAssets(cleaned.worldAssets));
            }
            if (cleaned.modifiedShots.length > 0) {
              setShotCards(cleaned.shots);
            }
            try {
              for (const asset of cleaned.modifiedWorldAssets) {
                await handleUpdateWorldAsset(asset);
              }
              const affectedEpisodeIds = Array.from(
                new Set(cleaned.modifiedShots.map((shot) => shot.episode_plan_id))
              );
              for (const epId of affectedEpisodeIds) {
                const nextEpShots = cleaned.shots
                  .filter((s) => s.episode_plan_id === epId)
                  .slice()
                  .sort((a, b) => a.shot_number - b.shot_number);
                await handleSaveShotsForEpisode(epId, nextEpShots);
              }
            } catch (err) {
              setWorldAssets(prevWorldAssets);
              setShotCards(prevShotCards);
              throw err;
            }
            return {
              removedClausesCount: cleaned.removedClausesCount,
              savedAssetsCount: cleaned.modifiedWorldAssets.length,
              savedShotsCount: cleaned.modifiedShots.length,
            };
          }}
          onJumpToShotKeyframe={(shotId) => {
            const targetShot = shotCards.find((s) => s.id === shotId);
            if (
              targetShot &&
              targetShot.episode_plan_id !== activeEpisodePlan?.id
            ) {
              setSelectedEpisodePlanId(targetShot.episode_plan_id);
            }
            setOdinDrawerOpen(false);
            setActiveRoom('shot_sequencer');
            setSelectedShotId(shotId);
            setRequestedMicroTab({
              shotId,
              tab: 'frame_dialect',
              token: Date.now(),
            });
          }}
        />
      )}
      </div>

      {Boolean(dialectTargetShot) && (
        <OdinDialectInspectorModal
          isOpen={Boolean(dialectTargetShot)}
          seriesId={seriesId}
          seriesSlug={seriesSlug}
          creatorHandle={creatorHandle}
          shot={dialectTargetShot}
          initialPlatform={dialectInspectorTarget?.platform}
          worldAssets={worldAssets}
          activeRunes={activeRunes}
          motionBlueprints={cortexMotionBlueprints}
          matchedShotDna={cortexMatchedShotDna}
          seriesGenres={effectiveSeriesGenres}
          onClose={() => setDialectInspectorTarget(null)}
          onAdoptTargetModel={(targetModelLabel) => {
            if (!dialectTargetShot) return;
            void handlePatchAndSaveSingleShot(dialectTargetShot.id, {
              target_model: targetModelLabel,
            }).catch((err: unknown) => {
              console.warn('[ForgeProductionWorkbench] Failed adopting target model:', err);
              setSyncWarning('Model updated locally — server sync failed.');
            });
          }}
          onUpdateShotPrompt={(positivePrompt, negativePrompt) => {
            if (!dialectTargetShot) return;
            void handlePatchAndSaveSingleShot(dialectTargetShot.id, {
              visual_prompt: positivePrompt,
              ...(negativePrompt ? { negative_prompt: negativePrompt } : {}),
            }).catch((err: unknown) => {
              console.warn('[ForgeProductionWorkbench] Failed updating shot prompt:', err);
              setSyncWarning('Prompt updated locally — server sync failed.');
            });
          }}
          onLogLaunchpadTake={async (packet) => {
            if (!dialectTargetShot) return;
            await handleQuickLogLaunchpadTake(dialectTargetShot.id, packet);
          }}
        />
      )}

      {Boolean(takeBinShot) && (
        <ShotTakeBinDrawer
          isOpen={Boolean(takeBinShot)}
          seriesId={seriesId}
          seriesSlug={seriesSlug}
          creatorHandle={creatorHandle}
          shot={takeBinShot}
          episodePlan={takeBinEpisodePlan}
          worldAssets={worldAssets}
          takes={shotTakes}
          canUseAdvancedForge={resolvedCapabilities.canUseAdvancedForge}
          canDispatchLocalComfy={canDispatchGpu}
          onClose={() => {
            setTakeBinShotId(null);
            setSurgicalEditPrefill(null);
          }}
          onTakesUpdated={handleTakesUpdatedFromBin}
          onOpenByokVault={() => setByokVaultOpen(true)}
          isCurator={isCurator}
          activeRunes={activeRunes}
          seriesGenres={effectiveSeriesGenres}
          onAskOdin={handleAskOdinFromWorkspace}
          initialSurgicalEditPrefill={surgicalEditPrefill}
          onPatchShot={async (shotId, patch) => {
            const target = shotCards.find((s) => s.id === shotId);
            if (!target) {
              throw new Error('Shot could not be found in this series.');
            }
            const nowIso = new Date().toISOString();
            const nextEpShots = shotCards
              .filter((s) => s.episode_plan_id === target.episode_plan_id)
              .map((s) =>
                s.id === shotId ? { ...s, ...patch, updated_at: nowIso } : s
              )
              .sort((a, b) => a.shot_number - b.shot_number);
            setShotCards((prev) =>
              prev.map((s) =>
                s.id === shotId ? { ...s, ...patch, updated_at: nowIso } : s
              )
            );
            await handleSaveShotsForEpisode(target.episode_plan_id, nextEpShots);
          }}
          onRuneLearned={handleRuneLearned}
          onOpenOdinDirectory={handleOpenOdinDirectory}
          autoPruneTakes={activeAutoPruneTakes}
          onToggleAutoPruneTakes={handleToggleAutoPruneTakes}
          onSingleTakeReplacedOrSynced={handleTakeVaultMutated}
          onOpenMaskRepairCanvas={handleOpenMaskRepairCanvas}
          onOpenComfyBridge={() => {
            if (takeBinShot) {
              setComfyTargetShotId(takeBinShot.id);
            }
            setComfyBridgeOpen(true);
          }}
        />
      )}

      {byokVaultOpen && (
        <ByokProviderVaultModal
          isOpen={byokVaultOpen}
          isCurator={isCurator}
          onClose={() => setByokVaultOpen(false)}
          onVaultChanged={syncByokCount}
        />
      )}

      {comfyBridgeOpen && (
        <ComfyBridgeModal
          isOpen={comfyBridgeOpen}
          onClose={() => setComfyBridgeOpen(false)}
          seriesId={seriesId}
          seriesTitle={seriesTitle}
          activeShot={comfyTargetShot}
          characters={comfyCharacters}
          location={comfyLocation}
          lensLut={comfyLensLut}
          defaultAspectRatio={comfyTargetShot?.aspect_ratio ?? defaultAspectRatio}
          canDispatchLocalGpu={canDispatchGpu}
          onLogComfyTakeToShot={handleLogLocalComfyTake}
        />
      )}

      {Boolean(canvasTargetShot) && (
        <KeyframeCanvasModal
          isOpen={Boolean(canvasTargetShot)}
          onClose={() => {
            setCanvasTargetShotId(null);
            setCanvasLayerMode('blocking');
            setCanvasMaskTargetTake(null);
          }}
          shot={canvasTargetShot}
          initialShapes={canvasInitialShapes}
          onApplyBlockingToShot={handleApplyBlockingToShot}
          seriesId={seriesId}
          characters={canvasCharacters}
          initialMotionVectors={canvasTargetShot?.keyframe_vectors_json ?? []}
          initialCanvasLayerMode={canvasLayerMode}
          maskTargetTake={canvasMaskTargetTake}
          onApplyMotionVectors={handleApplyMotionVectors}
          onMaskInpaintCreated={handleMaskInpaintCreated}
        />
      )}

      {animaticOpen && (
        <AnimaticPreviewModal
          isOpen={animaticOpen}
          episodePlan={activeEpisodePlan}
          shotCards={activeEpisodeShots}
          worldAssets={worldAssets}
          takesByShotId={takesByShotId}
          onClose={() => setAnimaticOpen(false)}
        />
      )}

      {toolkitDockOpen && (
        <ToolkitStampDock
          isOpen={toolkitDockOpen}
          onClose={() => {
            if (dockCloseTimerRef.current) {
              clearTimeout(dockCloseTimerRef.current);
              dockCloseTimerRef.current = null;
            }
            setToolkitDockOpen(false);
          }}
          activeShotLabel={dockShotLabel}
          items={toolkitItems}
          onStamp={(payload) => {
            void applyToolkitStampToShot(
              payload,
              toolkitDockShotId ?? effectiveSelectedShotId
            );
            if (dockCloseTimerRef.current) {
              clearTimeout(dockCloseTimerRef.current);
            }
            dockCloseTimerRef.current = setTimeout(() => {
              dockCloseTimerRef.current = null;
              setToolkitDockOpen(false);
            }, 450);
          }}
          onOpenFullToolkit={onOpenToolkitTab}
        />
      )}

      {blueprintModalOpen && (
        <ForgeBlueprintImportExportModal
          isOpen={blueprintModalOpen}
          initialTab={activeEpisodeShots.length > 0 ? 'export' : 'import'}
          activeSeries={{
            id: seriesId,
            slug: seriesSlug,
            title: seriesTitle,
            logline: seriesMeta?.logline,
            synopsis: seriesMeta?.synopsis ?? null,
            formatType: seriesMeta?.formatType,
            genreTags: effectiveSeriesGenres,
            primaryAspectRatio: seriesMeta?.primaryAspectRatio ?? defaultAspectRatio,
            coverPosterUrl: seriesMeta?.coverPosterUrl ?? null,
          }}
          activeEpisodePlan={activeEpisodePlan}
          worldAssets={worldAssets}
          shotCards={activeEpisodeShots}
          finishingProfile={activeFinishingProfile}
          armoryPresets={toolkitItems}
          onClose={() => setBlueprintModalOpen(false)}
          onImportSuccess={(result) => {
            setBlueprintModalOpen(false);
            if (result.seriesId && result.seriesId === seriesId) {
              setSyncWarning(null);
              const importedGenres =
                Array.isArray(result.series?.genre_tags) &&
                result.series.genre_tags.length > 0
                  ? result.series.genre_tags
                  : Array.isArray(
                        result.preflight?.normalizedBlueprint?.series?.genreTags
                      ) &&
                      result.preflight.normalizedBlueprint.series.genreTags.length > 0
                    ? result.preflight.normalizedBlueprint.series.genreTags
                    : null;
              if (importedGenres) {
                setImportedSeriesGenres(importedGenres);
              }
              if (result.episodePlanId) {
                setSelectedEpisodePlanId(result.episodePlanId);
                const importedFinishing =
                  result.preflight?.normalizedBlueprint?.finishing;
                if (importedFinishing) {
                  const baseProfile =
                    finishingProfilesByEpisodeId[result.episodePlanId] ??
                    createDefaultFinishingProfile(seriesId, result.episodePlanId);
                  const hydrated: ForgeFinishingProfile = {
                    ...baseProfile,
                    ...(importedFinishing.sequenceTopologyMode
                      ? {
                          sequence_topology_mode:
                            importedFinishing.sequenceTopologyMode,
                        }
                      : {}),
                    ...(importedFinishing.silenceWindows
                      ? { silence_windows_json: importedFinishing.silenceWindows }
                      : {}),
                    ...(importedFinishing.impactFlashMarkers
                      ? {
                          impact_flash_markers_json:
                            importedFinishing.impactFlashMarkers,
                        }
                      : {}),
                    ...(importedFinishing.spotFoleyCues
                      ? { spot_foley_cues_json: importedFinishing.spotFoleyCues }
                      : {}),
                    ...(importedFinishing.audioPolicy
                      ? { audio_policy: importedFinishing.audioPolicy }
                      : {}),
                    ...(typeof importedFinishing.staticPaperTextureEnabled === 'boolean'
                      ? {
                          static_paper_texture_enabled:
                            importedFinishing.staticPaperTextureEnabled,
                        }
                      : {}),
                    updated_at: new Date().toISOString(),
                  };
                  handleUpdateFinishingProfile(hydrated);
                }
              }
              setActiveRoom('shot_sequencer');
              setFinishingReloadNonce((n) => n + 1);
              if ((result.counts?.armoryPresets ?? 0) > 0 && onRefreshToolkit) {
                onRefreshToolkit();
              }
              const epLabel =
                result.seasonNumber && result.episodeNumber
                  ? ` (S${String(result.seasonNumber).padStart(2, '0')}E${String(result.episodeNumber).padStart(2, '0')})`
                  : '';
              const countsLabel = result.counts
                ? ` · ${result.counts.worldAssets} assets, ${result.counts.shots} shots`
                : '';
              setStampNotice(`Blueprint imported${epLabel}${countsLabel}.`);
              void loadWorkspace(result.episodePlanId ?? null);
              void refreshOdinDirectory();
            } else if (onBlueprintImported) {
              onBlueprintImported(result);
            }
          }}
        />
      )}
    </section>
  );
}
