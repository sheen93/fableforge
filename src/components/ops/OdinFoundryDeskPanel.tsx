'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Brain,
  Check,
  CheckCircle2,
  Clapperboard,
  Database,
  Download,
  FileJson,
  FileText,
  Film,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type { OdinShotDnaEntry } from '@/lib/forge/odin-cortex-adapters';
import { validateOdinBenchmarkYoutubeUrl } from '@/lib/forge/odin-directory-guardrails';
import {
  MAX_CARTRIDGE_BYTES,
  ODIN_PACK_SCHEMA_VERSION,
  validateAndSanitizeOdinCartridge,
  type ValidatedOdinCartridgeResult,
} from '@/lib/forge/odin-foundry-cartridge';
import {
  BUILTIN_ODIN_MOTION_BLUEPRINTS,
  type OdinMotionBlueprint,
} from '@/lib/forge/odin-motion-blueprints';
import {
  ODIN_PLATFORM_KB_SCHEMA_VERSION,
  validateAndSanitizeOdinPlatformKbAtlas,
} from '@/lib/odin/app-operations-registry';
import type { OdinPlatformKbSyncApiResponse } from '@/lib/types/phase21-odin-counsel.types';

export interface OdinFoundryDeskPanelProps {
  schema0017Applied: boolean;
  initialShotDna: OdinShotDnaEntry[];
  initialCustomBlueprints: OdinMotionBlueprint[];
  preferencePairsCount: number;
  onDirectoryChanged?: () => void;
}

type FoundryTabId = 'video' | 'docs' | 'cartridge' | 'ledger';
type BlueprintLedgerFilter = 'all' | 'anime_sakuga' | 'cinema_dop' | 'custom';

interface ActionBanner {
  tone: 'success' | 'error';
  message: string;
}

interface ExtractionSummary {
  mode: 'video' | 'docs';
  shotDna: OdinShotDnaEntry[];
  blueprints: OdinMotionBlueprint[];
  acceptedShotDnaCount: number;
  acceptedBlueprintsCount: number;
  dialectRulesCount: number;
  persistedCount: number;
  embeddingsGenerated: number;
  modelUsed: string | null;
  fiveGatePassed: boolean;
  vectorStatusLabel: string;
  warnings: string[];
  rejectedReasons: string[];
}

type QueuedCartridgeStatus = 'queued' | 'ingesting' | 'succeeded' | 'failed';

interface QueuedCartridgePersistedCounts {
  shotDna: number;
  blueprints: number;
  runes: number;
  embeddingsGenerated: number;
}

interface QueuedCartridgeItem {
  id: string;
  fileName: string;
  fileSizeBytes: number;
  packTitle: string;
  rawJson: string;
  shotDnaCount: number;
  blueprintCount: number;
  runeCount: number;
  rejectedReasons: string[];
  warnings: string[];
  isValid: boolean;
  status: QueuedCartridgeStatus;
  persistedCounts: QueuedCartridgePersistedCounts | null;
  error: string | null;
}

interface QueueProgressState {
  currentIndex: number;
  total: number;
  currentFileName: string;
}

const MAX_VIDEO_BYTES = 16 * 1024 * 1024;
const MAX_PLATFORM_KB_BYTES = 5_000_000;
const MAX_CARTRIDGE_MB_LABEL = `${(MAX_CARTRIDGE_BYTES / 1_000_000).toFixed(1)} MB`;

function parsePlatformKbResponse(
  parsed: Record<string, unknown>
): OdinPlatformKbSyncApiResponse {
  const byScopeRaw = isRecord(parsed.byScope) ? parsed.byScope : null;
  const syncSummaryRaw = isRecord(parsed.syncSummary) ? parsed.syncSummary : null;
  const toNonNegInt = (val: unknown): number =>
    typeof val === 'number' && Number.isFinite(val) ? Math.max(0, Math.round(val)) : 0;

  return {
    ok: parsed.ok === true,
    schema0020Applied: parsed.schema0020Applied === true,
    totalChunks:
      typeof parsed.totalChunks === 'number' ? toNonNegInt(parsed.totalChunks) : undefined,
    byScope: byScopeRaw
      ? {
          public: toNonNegInt(byScopeRaw.public),
          maker: toNonNegInt(byScopeRaw.maker),
          staff_ops: toNonNegInt(byScopeRaw.staff_ops),
        }
      : undefined,
    docSlugs: Array.isArray(parsed.docSlugs)
      ? parsed.docSlugs.filter((item): item is string => typeof item === 'string')
      : undefined,
    latestVersionTag:
      typeof parsed.latestVersionTag === 'string' && parsed.latestVersionTag.trim().length > 0
        ? parsed.latestVersionTag.trim()
        : null,
    localArmoryAvailable:
      typeof parsed.localArmoryAvailable === 'boolean'
        ? parsed.localArmoryAvailable
        : undefined,
    syncSummary: syncSummaryRaw
      ? {
          inserted: toNonNegInt(syncSummaryRaw.inserted),
          updated: toNonNegInt(syncSummaryRaw.updated),
          skippedUnchanged: toNonNegInt(syncSummaryRaw.skippedUnchanged),
          pruned: toNonNegInt(syncSummaryRaw.pruned),
          embedded: toNonNegInt(syncSummaryRaw.embedded),
        }
      : undefined,
    message: typeof parsed.message === 'string' ? parsed.message : undefined,
    error: typeof parsed.error === 'string' ? parsed.error : undefined,
  };
}

function formatFileSizeLabel(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(2)} MB`;
}

function isSupportedCartridgeFile(file: File): boolean {
  const lower = file.name.toLowerCase();
  return (
    lower.endsWith('.odin-pack.json') ||
    lower.endsWith('.json') ||
    file.type === 'application/json'
  );
}

function sortFilesNaturally(files: File[]): File[] {
  return files.slice().sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  );
}

function sortQueueNaturally(items: QueuedCartridgeItem[]): QueuedCartridgeItem[] {
  return items.slice().sort((a, b) =>
    a.fileName.localeCompare(b.fileName, undefined, { numeric: true, sensitivity: 'base' })
  );
}

async function buildQueuedCartridgeItem(file: File): Promise<QueuedCartridgeItem> {
  const id = `${file.name.toLowerCase()}::${file.size}::${file.lastModified}`;
  if (!isSupportedCartridgeFile(file)) {
    const msg = 'Unsupported file type. Expected a .json or .odin-pack.json cartridge.';
    return {
      id,
      fileName: file.name,
      fileSizeBytes: file.size,
      packTitle: '',
      rawJson: '',
      shotDnaCount: 0,
      blueprintCount: 0,
      runeCount: 0,
      rejectedReasons: [msg],
      warnings: [],
      isValid: false,
      status: 'failed',
      persistedCounts: null,
      error: msg,
    };
  }

  if (file.size > MAX_CARTRIDGE_BYTES) {
    const msg = `Cartridge exceeds the ${MAX_CARTRIDGE_MB_LABEL} size limit (${formatFileSizeLabel(file.size)}).`;
    return {
      id,
      fileName: file.name,
      fileSizeBytes: file.size,
      packTitle: '',
      rawJson: '',
      shotDnaCount: 0,
      blueprintCount: 0,
      runeCount: 0,
      rejectedReasons: [msg],
      warnings: [],
      isValid: false,
      status: 'failed',
      persistedCounts: null,
      error: msg,
    };
  }

  let rawJson = '';
  try {
    rawJson = await file.text();
  } catch (err) {
    console.warn('[OdinFoundryDeskPanel] Browser failed reading cartridge file:', err);
    const msg = 'Browser failed reading the cartridge file.';
    return {
      id,
      fileName: file.name,
      fileSizeBytes: file.size,
      packTitle: '',
      rawJson: '',
      shotDnaCount: 0,
      blueprintCount: 0,
      runeCount: 0,
      rejectedReasons: [msg],
      warnings: [],
      isValid: false,
      status: 'failed',
      persistedCounts: null,
      error: msg,
    };
  }

  const validation = validateAndSanitizeOdinCartridge(rawJson);
  const isValid = validation.ok;

  return {
    id,
    fileName: file.name,
    fileSizeBytes: file.size,
    packTitle: validation.packTitle,
    rawJson,
    shotDnaCount: validation.shotDnaEntries.length,
    blueprintCount: validation.motionBlueprints.length,
    runeCount: validation.validatedRunes.length,
    rejectedReasons: validation.rejectedReasons,
    warnings: [],
    isValid,
    status: isValid ? 'queued' : 'failed',
    persistedCounts: null,
    error: isValid
      ? null
      : validation.rejectedReasons[0] ?? 'Cartridge failed Gate 1–3 validation.',
  };
}

const MEDIUM_OPTIONS = [
  { value: '2d_anime', label: '2D Anime' },
  { value: 'live_action_cinema', label: 'Live-Action Cinema' },
  { value: '2_5d_illustrated', label: '2.5D Illustrated' },
  { value: '3d_cgi', label: '3D CGI' },
  { value: 'archival_documentary', label: 'Archival Documentary' },
] as const;

const ENGINE_OPTIONS = [
  { value: 'veo', label: 'Veo / Gemini Omni' },
  { value: 'kling', label: 'Kling' },
  { value: 'seedance', label: 'Seedance' },
  { value: 'higgsfield', label: 'Higgsfield' },
  { value: 'runway', label: 'Runway' },
  { value: 'comfyui', label: 'ComfyUI' },
  { value: 'all', label: 'All Engines' },
] as const;

function isValidStandardYoutubeUrl(raw: string): boolean {
  return Boolean(validateOdinBenchmarkYoutubeUrl(raw));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatMediumLabel(tag: string): string {
  switch (tag) {
    case '2d_anime':
      return '2D Anime';
    case 'live_action_cinema':
      return 'Live-Action Cinema';
    case '2_5d_illustrated':
      return '2.5D Illustrated';
    case '3d_cgi':
      return '3D CGI';
    case 'archival_documentary':
      return 'Archival Documentary';
    case 'all':
      return 'All Mediums';
    default:
      return tag.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
  }
}

function formatTokenLabel(raw: string): string {
  return raw.replace(/[_-]+/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatSourceKind(kind: OdinShotDnaEntry['sourceKind']): string {
  switch (kind) {
    case 'video_ingest':
      return 'Video Deconstruct';
    case 'doc_ingest':
      return 'Engine Doc';
    case 'chat_cartridge':
      return 'Cartridge Pack';
    case 'curated_seed':
      return 'Curated Seed';
  }
}

function formatCategoryLabel(cat: OdinMotionBlueprint['category']): string {
  switch (cat) {
    case 'anime_sakuga':
      return 'Anime Sakuga';
    case 'cinema_dop':
      return 'Cinema DoP';
    case 'action_choreography':
      return 'Action Rig';
    case 'commercial_product':
      return 'Commercial Rig';
  }
}

function parseJsonRecord(text: string): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : null;
  } catch (err) {
    console.warn('[OdinFoundryDeskPanel] Failed to parse JSON response:', err);
    return null;
  }
}

function readShotDnaArray(raw: unknown): OdinShotDnaEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: OdinShotDnaEntry[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const title = typeof item.title === 'string' ? item.title : '';
    const slug = typeof item.slug === 'string' ? item.slug : '';
    const dnaSummary = typeof item.dnaSummary === 'string' ? item.dnaSummary : '';
    const cameraBlockingRule =
      typeof item.cameraBlockingRule === 'string' ? item.cameraBlockingRule : '';
    if (!title || !slug || !dnaSummary) continue;
    const sk = item.sourceKind;
    const sourceKind: OdinShotDnaEntry['sourceKind'] =
      sk === 'video_ingest' ||
      sk === 'doc_ingest' ||
      sk === 'chat_cartridge' ||
      sk === 'curated_seed'
        ? sk
        : 'curated_seed';
    const tp = item.tempoPacing;
    const tempoPacing: OdinShotDnaEntry['tempoPacing'] =
      tp === 'snappy_sakuga' ||
      tp === 'balanced' ||
      tp === 'measured_cinema' ||
      tp === 'slow_burn'
        ? tp
        : 'balanced';
    const statusRaw = item.status;
    const status: OdinShotDnaEntry['status'] =
      statusRaw === 'quarantined' || statusRaw === 'archived'
        ? statusRaw
        : 'active';

    entries.push({
      id: typeof item.id === 'string' ? item.id : undefined,
      slug,
      title,
      sourceKind,
      sourceLabel: typeof item.sourceLabel === 'string' ? item.sourceLabel : null,
      sourceUrl: typeof item.sourceUrl === 'string' ? item.sourceUrl : null,
      mediumTag: typeof item.mediumTag === 'string' ? item.mediumTag : 'all',
      aspectRatio: typeof item.aspectRatio === 'string' ? item.aspectRatio : 'all',
      shotType: typeof item.shotType === 'string' ? item.shotType : 'medium',
      cameraMotion:
        typeof item.cameraMotion === 'string' ? item.cameraMotion : 'static',
      tempoPacing,
      dnaSummary,
      cameraBlockingRule,
      lightingGradeRule:
        typeof item.lightingGradeRule === 'string' ? item.lightingGradeRule : null,
      audioLayeringRule:
        typeof item.audioLayeringRule === 'string' ? item.audioLayeringRule : null,
      antiFailureGuardrails: Array.isArray(item.antiFailureGuardrails)
        ? item.antiFailureGuardrails.filter((g): g is string => typeof g === 'string')
        : [],
      enginePayloadTemplates: isRecord(item.enginePayloadTemplates)
        ? item.enginePayloadTemplates
        : {},
      motionBlueprintSlug:
        typeof item.motionBlueprintSlug === 'string'
          ? item.motionBlueprintSlug
          : null,
      winCount:
        typeof item.winCount === 'number' && Number.isFinite(item.winCount)
          ? item.winCount
          : 0,
      sampleCount:
        typeof item.sampleCount === 'number' && Number.isFinite(item.sampleCount)
          ? item.sampleCount
          : 0,
      status,
      sha256Hash: typeof item.sha256Hash === 'string' ? item.sha256Hash : '',
    });
  }
  return entries;
}

function readBlueprintArray(raw: unknown): OdinMotionBlueprint[] {
  if (!Array.isArray(raw)) return [];
  const list: OdinMotionBlueprint[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const slug = typeof item.slug === 'string' ? item.slug : '';
    const title = typeof item.title === 'string' ? item.title : '';
    if (!slug || !title) continue;
    const cat = item.category;
    const category: OdinMotionBlueprint['category'] =
      cat === 'anime_sakuga' ||
      cat === 'action_choreography' ||
      cat === 'commercial_product'
        ? cat
        : 'cinema_dop';
    const tp = item.recommendedTempo;
    const recommendedTempo: OdinMotionBlueprint['recommendedTempo'] =
      tp === 'snappy_sakuga' ||
      tp === 'balanced' ||
      tp === 'measured_cinema' ||
      tp === 'slow_burn'
        ? tp
        : 'balanced';

    list.push({
      id: typeof item.id === 'string' ? item.id : undefined,
      slug,
      title,
      category,
      mediumTags: Array.isArray(item.mediumTags)
        ? item.mediumTags.filter((m): m is string => typeof m === 'string')
        : ['all'],
      recommendedEngines: Array.isArray(item.recommendedEngines)
        ? item.recommendedEngines.filter((e): e is string => typeof e === 'string')
        : ['veo', 'kling'],
      previewClipUrl:
        typeof item.previewClipUrl === 'string' ? item.previewClipUrl : null,
      startPoseDirective:
        typeof item.startPoseDirective === 'string' ? item.startPoseDirective : '',
      endPoseDirective:
        typeof item.endPoseDirective === 'string' ? item.endPoseDirective : '',
      trajectoryDirective:
        typeof item.trajectoryDirective === 'string' ? item.trajectoryDirective : '',
      secondaryPhysicsRule:
        typeof item.secondaryPhysicsRule === 'string'
          ? item.secondaryPhysicsRule
          : '',
      defaultDurationSeconds:
        typeof item.defaultDurationSeconds === 'number' &&
        Number.isFinite(item.defaultDurationSeconds)
          ? item.defaultDurationSeconds
          : 4.5,
      recommendedTempo,
      engineOverridesJson: isRecord(item.engineOverridesJson)
        ? item.engineOverridesJson
        : {},
      isActive: item.isActive !== false,
      isBuiltin: Boolean(item.isBuiltin),
      sha256Hash: typeof item.sha256Hash === 'string' ? item.sha256Hash : '',
    });
  }
  return list;
}

function mergeBySlug<T extends { slug: string }>(
  existing: ReadonlyArray<T>,
  incoming: ReadonlyArray<T>
): T[] {
  if (incoming.length === 0) return existing.slice();
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const item of [...incoming, ...existing]) {
    const key = item.slug.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

function deriveVectorStatusLabel(parsed: Record<string, unknown>): string {
  if (typeof parsed.embeddingsGenerated === 'number') {
    return parsed.embeddingsGenerated > 0
      ? `768-dim Vector Indexed (${parsed.embeddingsGenerated})`
      : 'Lexical Search Fallback (0 vectors)';
  }
  if (typeof parsed.vectorStatus === 'string' && parsed.vectorStatus.trim()) {
    return parsed.vectorStatus.trim();
  }
  if (typeof parsed.embeddingStatus === 'string' && parsed.embeddingStatus.trim()) {
    return parsed.embeddingStatus.trim();
  }
  if (typeof parsed.vectorizedCount === 'number') {
    return parsed.vectorizedCount > 0
      ? `768-dim Vector Indexed (${parsed.vectorizedCount})`
      : 'Lexical Search Fallback';
  }
  return 'Lexical Search Ready';
}

export function OdinFoundryDeskPanel({
  schema0017Applied,
  initialShotDna,
  initialCustomBlueprints,
  preferencePairsCount,
  onDirectoryChanged,
}: OdinFoundryDeskPanelProps) {
  const [activeTab, setActiveTab] = useState<FoundryTabId>('video');
  const [liveSchema0017Applied, setLiveSchema0017Applied] =
    useState<boolean>(schema0017Applied);
  const [shotDnaList, setShotDnaList] = useState<OdinShotDnaEntry[]>(initialShotDna);
  const [customBlueprints, setCustomBlueprints] = useState<OdinMotionBlueprint[]>(
    initialCustomBlueprints
  );
  const [livePreferencePairsCount, setLivePreferencePairsCount] =
    useState<number>(preferencePairsCount);

  // Tab 1: Video & YouTube Deconstructor
  const [videoFileName, setVideoFileName] = useState<string>('');
  const [videoFileSizeBytes, setVideoFileSizeBytes] = useState<number>(0);
  const [videoMimeType, setVideoMimeType] = useState<string>('');
  const [videoBase64, setVideoBase64] = useState<string | null>(null);
  const [youtubeUrl, setYoutubeUrl] = useState<string>('');
  const [videoTitle, setVideoTitle] = useState<string>('');
  const [videoMedium, setVideoMedium] = useState<string>('2d_anime');
  const [alsoSaveBlueprints, setAlsoSaveBlueprints] = useState<boolean>(true);
  const [isDeconstructing, setIsDeconstructing] = useState<boolean>(false);
  const [videoBanner, setVideoBanner] = useState<ActionBanner | null>(null);
  const [videoExtraction, setVideoExtraction] = useState<ExtractionSummary | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 2: Engine Docs & Guide Trainer
  const [docTitle, setDocTitle] = useState<string>('');
  const [docEngine, setDocEngine] = useState<string>('veo');
  const [docMedium, setDocMedium] = useState<string>('live_action_cinema');
  const [docSourceUrl, setDocSourceUrl] = useState<string>('');
  const [docText, setDocText] = useState<string>('');
  const [isIngestingDoc, setIsIngestingDoc] = useState<boolean>(false);
  const [docBanner, setDocBanner] = useState<ActionBanner | null>(null);
  const [docExtraction, setDocExtraction] = useState<ExtractionSummary | null>(null);

  // Tab 3: Cartridge Import / Export
  const [cartridgeText, setCartridgeText] = useState<string>('');
  const [cartridgeQueue, setCartridgeQueue] = useState<QueuedCartridgeItem[]>([]);
  const [isDraggingCartridge, setIsDraggingCartridge] = useState<boolean>(false);
  const [isReadingQueueFiles, setIsReadingQueueFiles] = useState<boolean>(false);
  const [queueProgress, setQueueProgress] = useState<QueueProgressState | null>(null);
  const [isImportingCartridge, setIsImportingCartridge] = useState<boolean>(false);
  const [exportingKind, setExportingKind] = useState<'odin_pack' | 'preference_jsonl' | null>(
    null
  );
  const [cartridgeBanner, setCartridgeBanner] = useState<ActionBanner | null>(null);
  const cartridgeInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 3: Platform App KB Sync (.odin-kb.json)
  const [platformKbStatus, setPlatformKbStatus] =
    useState<OdinPlatformKbSyncApiResponse | null>(null);
  const [isLoadingPlatformKb, setIsLoadingPlatformKb] = useState<boolean>(false);
  const [isSyncingPlatformKb, setIsSyncingPlatformKb] = useState<boolean>(false);
  const [isDraggingPlatformKb, setIsDraggingPlatformKb] = useState<boolean>(false);
  const [platformKbBanner, setPlatformKbBanner] = useState<ActionBanner | null>(null);
  const [platformKbSyncSummary, setPlatformKbSyncSummary] = useState<
    NonNullable<OdinPlatformKbSyncApiResponse['syncSummary']> | null
  >(null);
  const platformKbInputRef = useRef<HTMLInputElement | null>(null);
  const platformKbAbortRef = useRef<AbortController | null>(null);
  const platformKbBannerTimerRef = useRef<number | null>(null);

  // Tab 4: Ledger filters
  const [ledgerMediumFilter, setLedgerMediumFilter] = useState<string>('all');
  const [ledgerSearch, setLedgerSearch] = useState<string>('');
  const [blueprintFilter, setBlueprintFilter] = useState<BlueprintLedgerFilter>('all');

  // Cleanup refs for Blob downloads & mounted guard for sequential queue ingests
  const isMountedRef = useRef<boolean>(true);
  const pendingObjectUrlsRef = useRef<string[]>([]);
  const pendingRevokeTimersRef = useRef<number[]>([]);

  const clearPlatformKbBannerTimer = useCallback(() => {
    if (platformKbBannerTimerRef.current !== null) {
      window.clearTimeout(platformKbBannerTimerRef.current);
      platformKbBannerTimerRef.current = null;
    }
  }, []);

  const showPlatformKbBanner = useCallback(
    (banner: ActionBanner, autoClearMs?: number) => {
      clearPlatformKbBannerTimer();
      setPlatformKbBanner(banner);
      if (autoClearMs && autoClearMs > 0) {
        platformKbBannerTimerRef.current = window.setTimeout(() => {
          platformKbBannerTimerRef.current = null;
          if (isMountedRef.current) {
            setPlatformKbBanner(null);
          }
        }, autoClearMs);
      }
    },
    [clearPlatformKbBannerTimer]
  );

  const fetchPlatformKbStatus = useCallback(async () => {
    if (platformKbAbortRef.current) {
      platformKbAbortRef.current.abort();
    }
    const controller = new AbortController();
    platformKbAbortRef.current = controller;
    setIsLoadingPlatformKb(true);

    try {
      const res = await fetch('/api/curator/odin-platform-kb', {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      const rawText = await res.text();
      if (!isMountedRef.current || controller.signal.aborted) return;

      const parsed = parseJsonRecord(rawText);
      if (!parsed) {
        showPlatformKbBanner({
          tone: 'error',
          message: 'Received an unexpected non-JSON response while loading Platform App KB status.',
        });
        return;
      }

      const typed = parsePlatformKbResponse(parsed);
      if (!res.ok || !typed.ok) {
        setPlatformKbStatus(typed);
        showPlatformKbBanner({
          tone: 'error',
          message:
            typed.error ?? 'Unable to load Platform App KB status. Check staff permissions.',
        });
        return;
      }

      setPlatformKbStatus(typed);
    } catch (err) {
      if (controller.signal.aborted) return;
      console.warn('[OdinFoundryDeskPanel] Platform KB status fetch warning:', err);
      if (isMountedRef.current) {
        showPlatformKbBanner({
          tone: 'error',
          message: 'Network error while fetching Platform App KB status.',
        });
      }
    } finally {
      if (platformKbAbortRef.current === controller) {
        platformKbAbortRef.current = null;
      }
      if (isMountedRef.current && !controller.signal.aborted) {
        setIsLoadingPlatformKb(false);
      }
    }
  }, [showPlatformKbBanner]);

  useEffect(() => {
    isMountedRef.current = true;
    const urlsRef = pendingObjectUrlsRef;
    const timersRef = pendingRevokeTimersRef;
    return () => {
      isMountedRef.current = false;
      if (platformKbAbortRef.current) {
        platformKbAbortRef.current.abort();
        platformKbAbortRef.current = null;
      }
      clearPlatformKbBannerTimer();
      for (const timerId of timersRef.current) {
        window.clearTimeout(timerId);
      }
      timersRef.current = [];
      for (const objectUrl of urlsRef.current) {
        URL.revokeObjectURL(objectUrl);
      }
      urlsRef.current = [];
    };
  }, [clearPlatformKbBannerTimer]);

  const hasFetchedPlatformKbOnMountRef = useRef<boolean>(false);

  useEffect(() => {
    if (!hasFetchedPlatformKbOnMountRef.current || activeTab === 'cartridge') {
      hasFetchedPlatformKbOnMountRef.current = true;
      void fetchPlatformKbStatus();
    }
  }, [activeTab, fetchPlatformKbStatus]);

  async function runPlatformKbSync(body: {
    syncFromLocalArmory?: boolean;
    packJson?: unknown;
  }) {
    if (isSyncingPlatformKb) return;
    setIsSyncingPlatformKb(true);
    clearPlatformKbBannerTimer();
    setPlatformKbBanner(null);

    try {
      const res = await fetch('/api/curator/odin-platform-kb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(body),
      });
      const rawText = await res.text();
      if (!isMountedRef.current) return;

      const parsed = parseJsonRecord(rawText);
      if (!parsed) {
        showPlatformKbBanner({
          tone: 'error',
          message: 'Received an unexpected non-JSON response from Platform App KB sync.',
        });
        return;
      }

      const typed = parsePlatformKbResponse(parsed);
      if (!res.ok || !typed.ok) {
        setPlatformKbStatus((prev) => ({
          ...(prev ?? typed),
          schema0020Applied: typed.schema0020Applied,
          localArmoryAvailable: typed.localArmoryAvailable ?? prev?.localArmoryAvailable,
        }));
        showPlatformKbBanner({
          tone: 'error',
          message:
            typed.error ??
            typed.message ??
            'Platform App KB sync failed. Verify migration 0020 and payload validity.',
        });
        return;
      }

      setPlatformKbStatus((prev) => ({
        ok: typed.ok,
        schema0020Applied: typed.schema0020Applied,
        totalChunks: typed.totalChunks ?? prev?.totalChunks,
        byScope: typed.byScope ?? prev?.byScope,
        docSlugs: typed.docSlugs ?? prev?.docSlugs,
        latestVersionTag: typed.latestVersionTag ?? prev?.latestVersionTag,
        localArmoryAvailable: typed.localArmoryAvailable ?? prev?.localArmoryAvailable,
        syncSummary: typed.syncSummary ?? prev?.syncSummary,
        message: typed.message,
      }));
      if (typed.syncSummary) {
        setPlatformKbSyncSummary(typed.syncSummary);
      }

      const summary = typed.syncSummary;
      const summaryLabel = summary
        ? `Inserted ${summary.inserted} · Updated ${summary.updated} · Skipped ${summary.skippedUnchanged} · Pruned ${summary.pruned} · Embedded ${summary.embedded}.`
        : typed.message ?? 'Platform App KB synced.';

      showPlatformKbBanner({ tone: 'success', message: summaryLabel }, 9000);
      await fetchPlatformKbStatus();
    } catch (err) {
      console.error('[OdinFoundryDeskPanel] Platform KB sync error:', err);
      if (isMountedRef.current) {
        showPlatformKbBanner({
          tone: 'error',
          message: 'Network error while syncing Platform App KB.',
        });
      }
    } finally {
      if (isMountedRef.current) {
        setIsSyncingPlatformKb(false);
      }
    }
  }

  const isPlatformKbDropDisabled =
    isSyncingPlatformKb || platformKbStatus?.schema0020Applied === false;

  async function processPlatformKbFile(file: File) {
    if (isPlatformKbDropDisabled) return;

    const lowerName = file.name.toLowerCase();
    if (
      !lowerName.endsWith('.odin-kb.json') &&
      !lowerName.endsWith('.json') &&
      file.type !== 'application/json'
    ) {
      showPlatformKbBanner({
        tone: 'error',
        message: 'Select a valid .odin-kb.json or .json atlas pack.',
      });
      return;
    }

    if (file.size > MAX_PLATFORM_KB_BYTES) {
      showPlatformKbBanner({
        tone: 'error',
        message: `Atlas file exceeds 5 MB (${formatFileSizeLabel(file.size)}).`,
      });
      return;
    }

    let rawText = '';
    try {
      rawText = await file.text();
    } catch (readErr) {
      console.warn('[OdinFoundryDeskPanel] Failed reading .odin-kb.json file:', readErr);
      showPlatformKbBanner({
        tone: 'error',
        message: 'Browser failed reading the selected .odin-kb.json file.',
      });
      return;
    }

    let parsedPack: unknown;
    try {
      parsedPack = JSON.parse(rawText);
    } catch (parseErr) {
      console.warn('[OdinFoundryDeskPanel] Invalid .odin-kb.json JSON:', parseErr);
      showPlatformKbBanner({
        tone: 'error',
        message: 'Invalid JSON syntax inside the selected .odin-kb.json file.',
      });
      return;
    }

    const validation = validateAndSanitizeOdinPlatformKbAtlas(parsedPack);
    if (!validation.passed) {
      showPlatformKbBanner({
        tone: 'error',
        message:
          validation.errors.slice(0, 2).join(' · ') ||
          `Atlas failed ${ODIN_PLATFORM_KB_SCHEMA_VERSION} Gate 1 validation.`,
      });
      return;
    }

    await runPlatformKbSync({ packJson: parsedPack });
  }

  async function handlePlatformKbFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      await processPlatformKbFile(file);
    } finally {
      event.target.value = '';
    }
  }

  function handlePlatformKbDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (isPlatformKbDropDisabled) {
      event.dataTransfer.dropEffect = 'none';
      return;
    }
    event.dataTransfer.dropEffect = 'copy';
    if (!isDraggingPlatformKb) {
      setIsDraggingPlatformKb(true);
    }
  }

  function handlePlatformKbDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    const related = event.relatedTarget;
    if (!(related instanceof Node) || !event.currentTarget.contains(related)) {
      setIsDraggingPlatformKb(false);
    }
  }

  function handlePlatformKbDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingPlatformKb(false);
    if (isPlatformKbDropDisabled) return;
    const droppedFile = event.dataTransfer.files?.[0];
    if (droppedFile) {
      void processPlatformKbFile(droppedFile);
    }
  }

  const cartridgePreflight: ValidatedOdinCartridgeResult | null = useMemo(() => {
    if (!cartridgeText.trim()) return null;
    return validateAndSanitizeOdinCartridge(cartridgeText);
  }, [cartridgeText]);

  const queueStats = useMemo(() => {
    let validPendingCount = 0;
    let retryableFailedCount = 0;
    let succeededCount = 0;
    let failedCount = 0;
    let queuedShotDna = 0;
    let queuedBlueprints = 0;
    let queuedRunes = 0;
    let persistedShotDna = 0;
    let persistedBlueprints = 0;
    let persistedRunes = 0;
    let persistedEmbeddings = 0;

    for (const item of cartridgeQueue) {
      if (item.isValid && item.status === 'queued') {
        validPendingCount += 1;
        queuedShotDna += item.shotDnaCount;
        queuedBlueprints += item.blueprintCount;
        queuedRunes += item.runeCount;
      } else if (item.isValid && item.status === 'ingesting') {
        queuedShotDna += item.shotDnaCount;
        queuedBlueprints += item.blueprintCount;
        queuedRunes += item.runeCount;
      } else if (item.isValid && item.status === 'failed') {
        retryableFailedCount += 1;
        failedCount += 1;
      } else if (item.status === 'failed') {
        failedCount += 1;
      } else if (item.status === 'succeeded') {
        succeededCount += 1;
        if (item.persistedCounts) {
          persistedShotDna += item.persistedCounts.shotDna;
          persistedBlueprints += item.persistedCounts.blueprints;
          persistedRunes += item.persistedCounts.runes;
          persistedEmbeddings += item.persistedCounts.embeddingsGenerated;
        }
      }
    }

    return {
      totalFiles: cartridgeQueue.length,
      validPendingCount,
      retryableFailedCount,
      succeededCount,
      failedCount,
      queuedShotDna,
      queuedBlueprints,
      queuedRunes,
      persistedShotDna,
      persistedBlueprints,
      persistedRunes,
      persistedEmbeddings,
      totalPersistedPrimitives:
        persistedShotDna + persistedBlueprints + persistedRunes,
    };
  }, [cartridgeQueue]);

  const mergedBlueprints = useMemo(() => {
    const customSlugs = new Set(customBlueprints.map((bp) => bp.slug.toLowerCase()));
    const builtins = BUILTIN_ODIN_MOTION_BLUEPRINTS.filter(
      (bp) => !customSlugs.has(bp.slug.toLowerCase())
    );
    return [...customBlueprints, ...builtins];
  }, [customBlueprints]);

  const filteredShotDna = useMemo(() => {
    const query = ledgerSearch.trim().toLowerCase();
    return shotDnaList.filter((entry) => {
      if (ledgerMediumFilter !== 'all' && entry.mediumTag !== ledgerMediumFilter) {
        return false;
      }
      if (!query) return true;
      const hay = [
        entry.title,
        entry.slug,
        entry.dnaSummary,
        entry.cameraBlockingRule,
        entry.mediumTag,
        entry.shotType,
        entry.cameraMotion,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(query);
    });
  }, [ledgerMediumFilter, ledgerSearch, shotDnaList]);

  const filteredBlueprints = useMemo(() => {
    const query = ledgerSearch.trim().toLowerCase();
    return mergedBlueprints.filter((bp) => {
      if (blueprintFilter === 'custom' && bp.isBuiltin) return false;
      if (
        (blueprintFilter === 'anime_sakuga' || blueprintFilter === 'cinema_dop') &&
        bp.category !== blueprintFilter
      ) {
        return false;
      }
      if (
        ledgerMediumFilter !== 'all' &&
        !bp.mediumTags.includes('all') &&
        !bp.mediumTags.includes(ledgerMediumFilter)
      ) {
        return false;
      }
      if (!query) return true;
      const hay = [
        bp.title,
        bp.slug,
        bp.startPoseDirective,
        bp.endPoseDirective,
        bp.trajectoryDirective,
        bp.secondaryPhysicsRule,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(query);
    });
  }, [blueprintFilter, ledgerMediumFilter, ledgerSearch, mergedBlueprints]);

  function clearSelectedVideo() {
    setVideoBase64(null);
    setVideoFileName('');
    setVideoFileSizeBytes(0);
    setVideoMimeType('');
    if (videoInputRef.current) {
      videoInputRef.current.value = '';
    }
  }

  function handleVideoFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    const isValidExt =
      lowerName.endsWith('.mp4') ||
      lowerName.endsWith('.webm') ||
      file.type === 'video/mp4' ||
      file.type === 'video/webm';
    if (!isValidExt) {
      clearSelectedVideo();
      setVideoBanner({
        tone: 'error',
        message: 'Select a valid .mp4 or .webm reference clip.',
      });
      return;
    }

    if (file.size > MAX_VIDEO_BYTES) {
      clearSelectedVideo();
      setVideoBanner({
        tone: 'error',
        message: `Reference video exceeds 16 MB (${(file.size / (1024 * 1024)).toFixed(1)} MB). Trim the clip or paste a public YouTube URL.`,
      });
      return;
    }

    setVideoBanner(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setVideoBanner({
          tone: 'error',
          message: 'Could not read the selected video file.',
        });
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      const encoded = commaIdx >= 0 ? reader.result.slice(commaIdx + 1) : reader.result;
      setVideoBase64(encoded);
      setVideoFileName(file.name);
      setVideoFileSizeBytes(file.size);
      setVideoMimeType(file.type || (lowerName.endsWith('.webm') ? 'video/webm' : 'video/mp4'));
      setYoutubeUrl('');
    };
    reader.onerror = () => {
      clearSelectedVideo();
      setVideoBanner({
        tone: 'error',
        message: 'Browser failed reading the reference video file.',
      });
    };
    reader.readAsDataURL(file);
  }

  async function refreshFoundryState(): Promise<{
    shotDna: OdinShotDnaEntry[];
    blueprints: OdinMotionBlueprint[];
  } | null> {
    try {
      const res = await fetch('/api/curator/odin-foundry', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);
      if (!parsed || parsed.ok !== true) return null;

      const freshDna = readShotDnaArray(parsed.shotDnaMemory);
      const freshBps = readBlueprintArray(parsed.customMotionBlueprints);
      setShotDnaList(freshDna);
      setCustomBlueprints(freshBps);
      if (typeof parsed.preferencePairsCount === 'number') {
        setLivePreferencePairsCount(Math.max(0, parsed.preferencePairsCount));
      }
      if (typeof parsed.schema0017Applied === 'boolean') {
        setLiveSchema0017Applied(parsed.schema0017Applied);
      }
      return { shotDna: freshDna, blueprints: freshBps };
    } catch (err) {
      console.warn('[OdinFoundryDeskPanel] Post-ingest refresh warning:', err);
      return null;
    }
  }

  async function handleDeconstructVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isDeconstructing) return;

    const trimmedUrl = youtubeUrl.trim();
    if (!videoBase64 && !trimmedUrl) {
      setVideoBanner({
        tone: 'error',
        message: 'Upload a reference .mp4 / .webm clip (≤ 16 MB) or enter a public YouTube URL.',
      });
      return;
    }

    if (!videoBase64 && !isValidStandardYoutubeUrl(trimmedUrl)) {
      setVideoBanner({
        tone: 'error',
        message: 'Enter a standard public https://youtube.com/watch?v=... or https://youtu.be/... URL.',
      });
      return;
    }

    setIsDeconstructing(true);
    setVideoBanner(null);
    setVideoExtraction(null);

    try {
      const payload: Record<string, unknown> = {
        mode: 'deconstruct_video',
        mediumTag: videoMedium,
        saveMotionBlueprints: alsoSaveBlueprints,
      };
      if (videoTitle.trim()) {
        payload.sourceLabel = videoTitle.trim();
      }
      if (videoBase64) {
        payload.videoBase64 = videoBase64;
        payload.mimeType = videoMimeType || 'video/mp4';
        payload.fileName = videoFileName;
      } else {
        payload.youtubeUrl = trimmedUrl;
      }

      const res = await fetch('/api/curator/odin-foundry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(payload),
      });

      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);

      if (!res.ok || parsed?.ok === false) {
        const message =
          typeof parsed?.error === 'string' && parsed.error.trim().length > 0
            ? parsed.error
            : 'Unable to deconstruct reference video right now.';
        setVideoBanner({ tone: 'error', message });
        return;
      }

      const prevDnaSlugs = new Set(shotDnaList.map((entry) => entry.slug.toLowerCase()));
      const prevBpSlugs = new Set(customBlueprints.map((bp) => bp.slug.toLowerCase()));

      const acceptedShotDnaCount =
        typeof parsed?.acceptedShotDnaCount === 'number'
          ? parsed.acceptedShotDnaCount
          : 0;
      const acceptedBlueprintsCount =
        typeof parsed?.acceptedBlueprintsCount === 'number'
          ? parsed.acceptedBlueprintsCount
          : 0;
      const persistedShotDnaCount =
        typeof parsed?.persistedShotDnaCount === 'number'
          ? parsed.persistedShotDnaCount
          : 0;
      const persistedBlueprintsCount =
        typeof parsed?.persistedBlueprintsCount === 'number'
          ? parsed.persistedBlueprintsCount
          : 0;
      const embeddingsGenerated =
        typeof parsed?.embeddingsGenerated === 'number'
          ? parsed.embeddingsGenerated
          : 0;
      const modelUsed =
        typeof parsed?.modelUsed === 'string' && parsed.modelUsed.trim()
          ? parsed.modelUsed.trim()
          : null;
      const warnings = Array.isArray(parsed?.warnings)
        ? parsed.warnings.filter((w): w is string => typeof w === 'string')
        : [];
      const rejectedReasons = Array.isArray(parsed?.rejectedReasons)
        ? parsed.rejectedReasons.filter((r): r is string => typeof r === 'string')
        : [];
      const vectorStatusLabel = parsed ? deriveVectorStatusLabel(parsed) : 'Ready';

      const inlineDna = readShotDnaArray(
        parsed?.shotDnaEntries ?? parsed?.createdShotDna ?? parsed?.shotDna
      );
      const inlineBps = readBlueprintArray(
        parsed?.motionBlueprints ?? parsed?.createdBlueprints
      );

      let displayDna = inlineDna;
      let displayBps = inlineBps;

      if (inlineDna.length > 0) {
        setShotDnaList((prev) => mergeBySlug(prev, inlineDna));
      }
      if (inlineBps.length > 0) {
        setCustomBlueprints((prev) => mergeBySlug(prev, inlineBps));
      }

      const refreshed = await refreshFoundryState();
      if (refreshed) {
        if (displayDna.length === 0 && acceptedShotDnaCount > 0) {
          const newlyAdded = refreshed.shotDna.filter(
            (item) => !prevDnaSlugs.has(item.slug.toLowerCase())
          );
          displayDna =
            newlyAdded.length > 0
              ? newlyAdded
              : refreshed.shotDna.slice(0, acceptedShotDnaCount);
        }
        if (displayBps.length === 0 && acceptedBlueprintsCount > 0) {
          const newlyAddedBps = refreshed.blueprints.filter(
            (item) => !prevBpSlugs.has(item.slug.toLowerCase())
          );
          displayBps =
            newlyAddedBps.length > 0
              ? newlyAddedBps
              : refreshed.blueprints.slice(0, acceptedBlueprintsCount);
        }
      }

      setVideoExtraction({
        mode: 'video',
        shotDna: displayDna,
        blueprints: displayBps,
        acceptedShotDnaCount: Math.max(acceptedShotDnaCount, displayDna.length),
        acceptedBlueprintsCount: Math.max(acceptedBlueprintsCount, displayBps.length),
        dialectRulesCount: 0,
        persistedCount: persistedShotDnaCount + persistedBlueprintsCount,
        embeddingsGenerated,
        modelUsed,
        fiveGatePassed: rejectedReasons.length === 0,
        vectorStatusLabel,
        warnings,
        rejectedReasons,
      });

      setVideoBanner({
        tone: 'success',
        message: `Deconstructed video: ${acceptedShotDnaCount} Shot DNA accepted (${persistedShotDnaCount} saved)${acceptedBlueprintsCount > 0 ? ` · ${acceptedBlueprintsCount} Motion ${acceptedBlueprintsCount === 1 ? 'Rig' : 'Rigs'} (${persistedBlueprintsCount} saved)` : ''}${embeddingsGenerated > 0 ? ` · ${embeddingsGenerated} vectors indexed` : ''}.`,
      });
    } catch (err) {
      console.error('[OdinFoundryDeskPanel] Video deconstruction error:', err);
      setVideoBanner({
        tone: 'error',
        message: 'Network error while deconstructing the reference video.',
      });
    } finally {
      setIsDeconstructing(false);
    }
  }

  async function handleIngestDocument(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isIngestingDoc) return;

    const cleanTitle = docTitle.trim();
    const cleanText = docText.trim();
    if (cleanTitle.length < 3 || cleanText.length < 20) {
      setDocBanner({
        tone: 'error',
        message: 'Provide a descriptive title (≥ 3 chars) and raw guide text (≥ 20 chars).',
      });
      return;
    }

    setIsIngestingDoc(true);
    setDocBanner(null);
    setDocExtraction(null);

    try {
      const payload: Record<string, unknown> = {
        mode: 'ingest_document',
        title: cleanTitle,
        targetEngine: docEngine,
        mediumTag: docMedium,
        rawDocumentText: cleanText,
      };
      if (docSourceUrl.trim()) {
        payload.sourceUrl = docSourceUrl.trim();
      }

      const res = await fetch('/api/curator/odin-foundry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify(payload),
      });

      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);

      if (!res.ok || parsed?.ok === false) {
        const message =
          typeof parsed?.error === 'string' && parsed.error.trim().length > 0
            ? parsed.error
            : 'Unable to extract Shot DNA and dialect rules from this document.';
        setDocBanner({ tone: 'error', message });
        return;
      }

      const prevDnaSlugs = new Set(shotDnaList.map((entry) => entry.slug.toLowerCase()));

      const acceptedShotDnaCount =
        typeof parsed?.acceptedShotDnaCount === 'number'
          ? parsed.acceptedShotDnaCount
          : 0;
      const acceptedRunesCount =
        typeof parsed?.acceptedRunesCount === 'number'
          ? parsed.acceptedRunesCount
          : 0;
      const persistedShotDnaCount =
        typeof parsed?.persistedShotDnaCount === 'number'
          ? parsed.persistedShotDnaCount
          : 0;
      const persistedRunesCount =
        typeof parsed?.persistedRunesCount === 'number'
          ? parsed.persistedRunesCount
          : 0;
      const embeddingsGenerated =
        typeof parsed?.embeddingsGenerated === 'number'
          ? parsed.embeddingsGenerated
          : 0;
      const modelUsed =
        typeof parsed?.modelUsed === 'string' && parsed.modelUsed.trim()
          ? parsed.modelUsed.trim()
          : null;
      const warnings = Array.isArray(parsed?.warnings)
        ? parsed.warnings.filter((w): w is string => typeof w === 'string')
        : [];
      const rejectedReasons = Array.isArray(parsed?.rejectedReasons)
        ? parsed.rejectedReasons.filter((r): r is string => typeof r === 'string')
        : [];
      const vectorStatusLabel = parsed ? deriveVectorStatusLabel(parsed) : 'Ready';

      const inlineDna = readShotDnaArray(
        parsed?.shotDnaEntries ?? parsed?.createdShotDna ?? parsed?.shotDna
      );
      let displayDna = inlineDna;
      if (inlineDna.length > 0) {
        setShotDnaList((prev) => mergeBySlug(prev, inlineDna));
      }

      const refreshed = await refreshFoundryState();
      if (refreshed && displayDna.length === 0 && acceptedShotDnaCount > 0) {
        const newlyAdded = refreshed.shotDna.filter(
          (item) => !prevDnaSlugs.has(item.slug.toLowerCase())
        );
        displayDna =
          newlyAdded.length > 0
            ? newlyAdded
            : refreshed.shotDna.slice(0, acceptedShotDnaCount);
      }

      setDocExtraction({
        mode: 'docs',
        shotDna: displayDna,
        blueprints: [],
        acceptedShotDnaCount: Math.max(acceptedShotDnaCount, displayDna.length),
        acceptedBlueprintsCount: 0,
        dialectRulesCount: acceptedRunesCount,
        persistedCount: persistedShotDnaCount + persistedRunesCount,
        embeddingsGenerated,
        modelUsed,
        fiveGatePassed: rejectedReasons.length === 0,
        vectorStatusLabel,
        warnings,
        rejectedReasons,
      });

      setDocBanner({
        tone: 'success',
        message: `Extracted ${acceptedShotDnaCount} Shot DNA (${persistedShotDnaCount} saved) and ${acceptedRunesCount} dialect ${acceptedRunesCount === 1 ? 'rule' : 'rules'} (${persistedRunesCount} saved).`,
      });
    } catch (err) {
      console.error('[OdinFoundryDeskPanel] Document ingest error:', err);
      setDocBanner({
        tone: 'error',
        message: 'Network error while extracting Shot DNA and dialect rules.',
      });
    } finally {
      setIsIngestingDoc(false);
    }
  }

  async function enqueueCartridgeFiles(fileList: FileList | File[]) {
    if (isImportingCartridge || isReadingQueueFiles) return;
    const incomingFiles = sortFilesNaturally(Array.from(fileList));
    if (incomingFiles.length === 0) return;

    setIsReadingQueueFiles(true);
    setCartridgeBanner(null);

    try {
      const validatedItems = await Promise.all(
        incomingFiles.map((file) => buildQueuedCartridgeItem(file))
      );
      if (!isMountedRef.current) return;

      setCartridgeQueue((prev) => {
        const byFileName = new Map<string, QueuedCartridgeItem>();
        for (const existing of prev) {
          byFileName.set(existing.fileName.toLowerCase(), existing);
        }
        for (const next of validatedItems) {
          byFileName.set(next.fileName.toLowerCase(), next);
        }
        return sortQueueNaturally(Array.from(byFileName.values()));
      });

      const invalidCount = validatedItems.filter((item) => !item.isValid).length;
      if (invalidCount > 0) {
        setCartridgeBanner({
          tone: 'error',
          message: `${invalidCount} of ${validatedItems.length} selected ${validatedItems.length === 1 ? 'file' : 'files'} failed Gate 1–3 preflight checks. Review the flagged rows below.`,
        });
      }
    } finally {
      if (isMountedRef.current) {
        setIsReadingQueueFiles(false);
      }
    }
  }

  function handleCartridgeFileChange(event: ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    void enqueueCartridgeFiles(files);
    event.target.value = '';
  }

  function handleCartridgeDragOver(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (isImportingCartridge || isReadingQueueFiles) {
      event.dataTransfer.dropEffect = 'none';
      return;
    }
    event.dataTransfer.dropEffect = 'copy';
    if (!isDraggingCartridge) {
      setIsDraggingCartridge(true);
    }
  }

  function handleCartridgeDragLeave(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    const related = event.relatedTarget;
    if (!(related instanceof Node) || !event.currentTarget.contains(related)) {
      setIsDraggingCartridge(false);
    }
  }

  function handleCartridgeDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingCartridge(false);
    if (isImportingCartridge || isReadingQueueFiles) return;
    if (event.dataTransfer.files.length > 0) {
      void enqueueCartridgeFiles(event.dataTransfer.files);
    }
  }

  function handleClearCartridgeQueue() {
    if (isImportingCartridge || isReadingQueueFiles) return;
    setCartridgeQueue([]);
    setQueueProgress(null);
    setCartridgeBanner(null);
    if (cartridgeInputRef.current) {
      cartridgeInputRef.current.value = '';
    }
  }

  function handleRemoveQueuedCartridge(id: string) {
    if (isImportingCartridge || isReadingQueueFiles) return;
    setCartridgeQueue((prev) => prev.filter((item) => item.id !== id));
  }

  async function handleIngestCartridgeQueue(includeRetryFailed = false) {
    if (isImportingCartridge || isReadingQueueFiles) return;

    const targets = cartridgeQueue.filter(
      (item) =>
        item.isValid &&
        (item.status === 'queued' ||
          (includeRetryFailed && item.status === 'failed'))
    );
    if (targets.length === 0) return;

    setIsImportingCartridge(true);
    setCartridgeBanner(null);
    setQueueProgress({
      currentIndex: 1,
      total: targets.length,
      currentFileName: targets[0].fileName,
    });

    let succeededCount = 0;
    let failedCount = 0;
    let cumulativeShotDna = 0;
    let cumulativeBlueprints = 0;
    let cumulativeRunes = 0;
    let cumulativeEmbeddings = 0;
    const succeededRawJsons: string[] = [];

    try {
      for (let i = 0; i < targets.length; i += 1) {
        const target = targets[i];
        if (!isMountedRef.current) break;

        setQueueProgress({
          currentIndex: i + 1,
          total: targets.length,
          currentFileName: target.fileName,
        });
        setCartridgeQueue((prev) =>
          prev.map((row) =>
            row.id === target.id
              ? { ...row, status: 'ingesting', error: null, warnings: [] }
              : row
          )
        );

        try {
          const res = await fetch('/api/curator/odin-foundry', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
            body: JSON.stringify({
              mode: 'import_cartridge',
              rawJson: target.rawJson,
            }),
          });
          const rawText = await res.text();
          const parsed = parseJsonRecord(rawText);

          if (!res.ok || parsed?.ok === false) {
            const message =
              typeof parsed?.error === 'string' && parsed.error.trim().length > 0
                ? parsed.error
                : `Unable to ingest cartridge (HTTP ${res.status}).`;
            const serverRejections = Array.isArray(parsed?.rejectedReasons)
              ? parsed.rejectedReasons.filter(
                  (reason): reason is string => typeof reason === 'string'
                )
              : [];
            failedCount += 1;
            if (isMountedRef.current) {
              setCartridgeQueue((prev) =>
                prev.map((row) =>
                  row.id === target.id
                    ? {
                        ...row,
                        status: 'failed',
                        error: message,
                        rejectedReasons:
                          serverRejections.length > 0
                            ? serverRejections
                            : row.rejectedReasons,
                      }
                    : row
                )
              );
            }
            continue;
          }

          const persistedDna =
            typeof parsed?.persistedShotDnaCount === 'number'
              ? parsed.persistedShotDnaCount
              : target.shotDnaCount;
          const persistedBps =
            typeof parsed?.persistedBlueprintsCount === 'number'
              ? parsed.persistedBlueprintsCount
              : target.blueprintCount;
          const persistedRunes =
            typeof parsed?.persistedRunesCount === 'number'
              ? parsed.persistedRunesCount
              : target.runeCount;
          const embeddingsGenerated =
            typeof parsed?.embeddingsGenerated === 'number'
              ? parsed.embeddingsGenerated
              : 0;
          const serverWarnings = Array.isArray(parsed?.warnings)
            ? parsed.warnings.filter((w): w is string => typeof w === 'string')
            : [];

          succeededCount += 1;
          cumulativeShotDna += persistedDna;
          cumulativeBlueprints += persistedBps;
          cumulativeRunes += persistedRunes;
          cumulativeEmbeddings += embeddingsGenerated;
          succeededRawJsons.push(target.rawJson);

          if (isMountedRef.current) {
            setCartridgeQueue((prev) =>
              prev.map((row) =>
                row.id === target.id
                  ? {
                      ...row,
                      status: 'succeeded',
                      error: null,
                      warnings: serverWarnings,
                      persistedCounts: {
                        shotDna: persistedDna,
                        blueprints: persistedBps,
                        runes: persistedRunes,
                        embeddingsGenerated,
                      },
                    }
                  : row
              )
            );
          }
        } catch (err) {
          console.error(
            `[OdinFoundryDeskPanel] Queued cartridge import error (${target.fileName}):`,
            err
          );
          failedCount += 1;
          if (isMountedRef.current) {
            setCartridgeQueue((prev) =>
              prev.map((row) =>
                row.id === target.id
                  ? {
                      ...row,
                      status: 'failed',
                      error:
                        'Network error while ingesting cartridge into Odin Cortex.',
                    }
                  : row
              )
            );
          }
        }
      }

      if (succeededCount > 0) {
        const refreshed = await refreshFoundryState();
        if (!refreshed && isMountedRef.current) {
          const fallbackDna: OdinShotDnaEntry[] = [];
          const fallbackBps: OdinMotionBlueprint[] = [];
          for (const json of succeededRawJsons) {
            const check = validateAndSanitizeOdinCartridge(json);
            fallbackDna.push(...check.shotDnaEntries);
            fallbackBps.push(...check.motionBlueprints);
          }
          if (fallbackDna.length > 0) {
            setShotDnaList((prev) => mergeBySlug(prev, fallbackDna));
          }
          if (fallbackBps.length > 0) {
            setCustomBlueprints((prev) => mergeBySlug(prev, fallbackBps));
          }
        }
        onDirectoryChanged?.();
      }

      if (isMountedRef.current) {
        const totalPrimitives =
          cumulativeShotDna + cumulativeBlueprints + cumulativeRunes;
        if (failedCount === 0) {
          setCartridgeBanner({
            tone: 'success',
            message: `Ingested ${succeededCount} ${succeededCount === 1 ? 'cartridge' : 'cartridges'}: ${totalPrimitives} Cortex primitives indexed (${cumulativeShotDna} Shot DNA, ${cumulativeBlueprints} Motion Blueprints, ${cumulativeRunes} Runes${cumulativeEmbeddings > 0 ? ` · ${cumulativeEmbeddings} embeddings` : ''}).`,
          });
        } else if (succeededCount > 0) {
          setCartridgeBanner({
            tone: 'error',
            message: `Ingested ${succeededCount} of ${targets.length} cartridges (${totalPrimitives} primitives indexed); ${failedCount} failed. Review the flagged rows below.`,
          });
        } else {
          setCartridgeBanner({
            tone: 'error',
            message: `All ${failedCount} queued ${failedCount === 1 ? 'cartridge' : 'cartridges'} failed to ingest. Review the errors below.`,
          });
        }
      }
    } finally {
      if (isMountedRef.current) {
        setQueueProgress(null);
        setIsImportingCartridge(false);
      }
    }
  }

  async function handleIngestCartridge() {
    if (isImportingCartridge || isReadingQueueFiles || !cartridgeText.trim()) return;
    if (!cartridgePreflight?.ok) {
      setCartridgeBanner({
        tone: 'error',
        message: 'Resolve all Gate 1–3 preflight issues before ingesting the cartridge.',
      });
      return;
    }

    setIsImportingCartridge(true);
    setCartridgeBanner(null);

    try {
      const res = await fetch('/api/curator/odin-foundry', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({
          mode: 'import_cartridge',
          rawJson: cartridgeText,
        }),
      });
      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);

      if (!res.ok || parsed?.ok === false) {
        const message =
          typeof parsed?.error === 'string' && parsed.error.trim().length > 0
            ? parsed.error
            : 'Unable to ingest cartridge into Odin Cortex.';
        setCartridgeBanner({ tone: 'error', message });
        return;
      }

      const persistedDna =
        typeof parsed?.persistedShotDnaCount === 'number'
          ? parsed.persistedShotDnaCount
          : cartridgePreflight.shotDnaEntries.length;
      const persistedBps =
        typeof parsed?.persistedBlueprintsCount === 'number'
          ? parsed.persistedBlueprintsCount
          : cartridgePreflight.motionBlueprints.length;
      const persistedRunes =
        typeof parsed?.persistedRunesCount === 'number'
          ? parsed.persistedRunesCount
          : cartridgePreflight.validatedRunes.length;
      const embeddingsGenerated =
        typeof parsed?.embeddingsGenerated === 'number'
          ? parsed.embeddingsGenerated
          : 0;

      const refreshed = await refreshFoundryState();
      if (!refreshed) {
        setShotDnaList((prev) =>
          mergeBySlug(prev, cartridgePreflight.shotDnaEntries)
        );
        setCustomBlueprints((prev) =>
          mergeBySlug(prev, cartridgePreflight.motionBlueprints)
        );
      }
      onDirectoryChanged?.();

      setCartridgeBanner({
        tone: 'success',
        message: `Ingested "${cartridgePreflight.packTitle}" (${persistedDna} Shot DNA, ${persistedBps} Motion Rigs, ${persistedRunes} Global Runes saved${embeddingsGenerated > 0 ? ` · ${embeddingsGenerated} vectors indexed` : ''}).`,
      });
    } catch (err) {
      console.error('[OdinFoundryDeskPanel] Cartridge import error:', err);
      setCartridgeBanner({
        tone: 'error',
        message: 'Network error while ingesting cartridge into Odin Cortex.',
      });
    } finally {
      setIsImportingCartridge(false);
    }
  }

  async function handleExport(kind: 'odin_pack' | 'preference_jsonl') {
    if (exportingKind) return;
    setExportingKind(kind);
    setCartridgeBanner(null);

    try {
      const res = await fetch(`/api/curator/odin-foundry?export=${kind}`, {
        method: 'GET',
        cache: 'no-store',
      });
      if (!res.ok) {
        const errText = await res.text();
        const errRecord = parseJsonRecord(errText);
        const message =
          typeof errRecord?.error === 'string' && errRecord.error.trim().length > 0
            ? errRecord.error
            : `Export failed with status ${res.status}.`;
        setCartridgeBanner({ tone: 'error', message });
        return;
      }

      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      pendingObjectUrlsRef.current.push(objectUrl);

      const fallbackFilename =
        kind === 'odin_pack'
          ? 'fableforge-odin-cortex.odin-pack.json'
          : 'fableforge-odin-preferences.jsonl';
      const contentDisposition = res.headers.get('content-disposition') ?? '';
      const filenameMatch = contentDisposition.match(/filename="?([^";]+)"?/i);
      const downloadName = filenameMatch?.[1]?.trim() || fallbackFilename;

      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = downloadName;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);

      const timerId = window.setTimeout(() => {
        URL.revokeObjectURL(objectUrl);
        pendingObjectUrlsRef.current = pendingObjectUrlsRef.current.filter(
          (u) => u !== objectUrl
        );
        pendingRevokeTimersRef.current = pendingRevokeTimersRef.current.filter(
          (id) => id !== timerId
        );
      }, 1500);
      pendingRevokeTimersRef.current.push(timerId);

      setCartridgeBanner({
        tone: 'success',
        message:
          kind === 'odin_pack'
            ? `Exported full cortex cartridge (${downloadName}).`
            : `Exported win/loss preference dataset (${downloadName}).`,
      });
    } catch (err) {
      console.error('[OdinFoundryDeskPanel] Export failed:', err);
      setCartridgeBanner({
        tone: 'error',
        message: 'Network error while exporting dataset.',
      });
    } finally {
      setExportingKind(null);
    }
  }

  function renderExtractionResults(summary: ExtractionSummary) {
    return (
      <div className="space-y-4 rounded-2xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 sm:p-5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[#191817]">
            Extraction Output ({summary.acceptedShotDnaCount} Shot DNA
            {summary.acceptedBlueprintsCount > 0
              ? ` · ${summary.acceptedBlueprintsCount} Rigs`
              : ''}
            {summary.dialectRulesCount > 0 ? ` · ${summary.dialectRulesCount} Runes` : ''}
            {summary.persistedCount > 0 ? ` · ${summary.persistedCount} Saved` : ''})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                summary.fiveGatePassed
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
              }`}
            >
              {summary.fiveGatePassed ? (
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{summary.fiveGatePassed ? '5-Gate Passed' : 'Gate Warnings'}</span>
            </span>
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
              <Database className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{summary.vectorStatusLabel}</span>
            </span>
            {summary.modelUsed && (
              <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                {summary.modelUsed}
              </span>
            )}
          </div>
        </div>

        {summary.warnings.length > 0 && (
          <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 text-xs text-[#57534E]">
            <p className="font-semibold text-[#191817]">Notes:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {summary.warnings.map((note, idx) => (
                <li key={`${idx}-${note}`} className="break-words">
                  {note}
                </li>
              ))}
            </ul>
          </div>
        )}

        {summary.rejectedReasons.length > 0 && (
          <div className="rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] p-3 text-xs text-[#A63A22]">
            <p className="font-semibold">Quarantined / Rejected Items:</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {summary.rejectedReasons.map((reason, idx) => (
                <li key={`${idx}-${reason}`} className="break-words">
                  {reason}
                </li>
              ))}
            </ul>
          </div>
        )}

        {summary.shotDna.length === 0 ? (
          <p className="text-xs text-[#57534E]">
            No new Shot DNA cards were returned in this pass.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 min-w-0">
            {summary.shotDna.map((entry) => (
              <article
                key={entry.slug}
                className="min-w-0 space-y-2 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                    {formatMediumLabel(entry.mediumTag)}
                  </span>
                  <span className="text-[11px] font-medium text-[#57534E] tabular-nums">
                    {formatTokenLabel(entry.shotType)} · {formatTokenLabel(entry.cameraMotion)} ·{' '}
                    {formatTokenLabel(entry.tempoPacing)}
                  </span>
                </div>
                <h4 className="text-sm font-semibold text-[#191817] break-words">
                  {entry.title}
                </h4>
                <p className="text-xs leading-relaxed text-[#57534E] break-words">
                  {entry.dnaSummary}
                </p>
                <div className="rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] px-3 py-2 text-xs text-[#191817] break-words">
                  <span className="font-semibold">Blocking Rule: </span>
                  {entry.cameraBlockingRule}
                </div>
                {entry.antiFailureGuardrails.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {entry.antiFailureGuardrails.map((guard, idx) => (
                      <span
                        key={`${entry.slug}-g-${idx}`}
                        className="inline-flex max-w-full items-center rounded-full border border-[#C84B31]/25 bg-[#FBF1EE] px-2.5 py-0.5 text-[11px] text-[#A63A22] break-words"
                      >
                        {guard}
                      </span>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-3 sm:space-y-6">
      {/* Header & Summary Strip */}
      <section
        data-primary-work-stage="true"
        className="min-w-0 space-y-2.5 sm:space-y-4 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 shadow-[0_1px_2px_rgba(25,24,23,0.03)] sm:p-6"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#57534E]">
              <Brain className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
              <span>Global Cortex Training Console</span>
            </div>
            <h1 className="font-serif text-xl font-medium text-[#191817] sm:text-3xl">
              Odin Foundry · Global Cortex Trainer
            </h1>
            <p className="hidden max-w-3xl text-sm leading-relaxed text-[#57534E] sm:block">
              Train FableForge&apos;s shared Shot DNA memory, extract camera choreography into
              Motion Blueprint rigs, validate portable .odin-pack.json cartridges, and inspect
              empirical win/loss telemetry.
            </p>
          </div>

          <span
            className={`inline-flex shrink-0 self-start items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-semibold leading-none ${
              liveSchema0017Applied
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                liveSchema0017Applied ? 'bg-[#3B6E5C]' : 'bg-[#C84B31]'
              }`}
              aria-hidden="true"
            />
            <span className="whitespace-nowrap leading-none">
              {liveSchema0017Applied ? 'Schema 0017 Active' : 'Pre-0017 Built-In Mode'}
            </span>
          </span>
        </div>

        {!liveSchema0017Applied && (
          <div className="flex flex-col gap-2 rounded-xl border border-[#C84B31]/25 bg-[#FBF1EE] px-4 py-3 text-xs leading-relaxed text-[#191817] sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]"
                aria-hidden="true"
              />
              <span className="min-w-0">
                Migration 0017 is pending. Built-in Motion Rigs remain live, while persistent
                vector Shot DNA memory and preference pairs unlock once 0017 is applied.
              </span>
            </div>
            <Link
              href="/curator/system"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-[#C84B31]/35 bg-[#FFFFFF] px-4 text-xs font-semibold leading-none text-[#A63A22] transition hover:bg-[#F9ECE8]"
            >
              Open Migration Ledger
            </Link>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4 min-w-0">
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-2.5 sm:p-4">
            <p className="text-[10px] leading-tight sm:text-[11px] font-semibold uppercase tracking-[0.06em] sm:tracking-[0.08em] text-[#57534E]">
              Built-In Motion Rigs
            </p>
            <p className="mt-1 sm:mt-1.5 text-base leading-tight sm:text-2xl font-semibold text-[#191817] tabular-nums">
              {BUILTIN_ODIN_MOTION_BLUEPRINTS.length} Built-In Rigs
            </p>
            <p className="hidden sm:block mt-0.5 text-xs text-[#57534E]">
              6 Anime Sakuga · 6 Cinema DoP
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-2.5 sm:p-4">
            <p className="text-[10px] leading-tight sm:text-[11px] font-semibold uppercase tracking-[0.06em] sm:tracking-[0.08em] text-[#57534E]">
              Custom Blueprints
            </p>
            <p className="mt-1 sm:mt-1.5 text-base leading-tight sm:text-2xl font-semibold text-[#191817] tabular-nums">
              {customBlueprints.length} Custom Rigs
            </p>
            <p className="hidden sm:block mt-0.5 text-xs text-[#57534E]">
              Synced from Foundry ingests
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-2.5 sm:p-4">
            <p className="text-[10px] leading-tight sm:text-[11px] font-semibold uppercase tracking-[0.06em] sm:tracking-[0.08em] text-[#57534E]">
              Shot DNA Memory
            </p>
            <p className="mt-1 sm:mt-1.5 text-base leading-tight sm:text-2xl font-semibold text-[#191817] tabular-nums">
              {shotDnaList.length} Shot DNA
            </p>
            <p className="hidden sm:block mt-0.5 text-xs text-[#57534E]">
              Active blocking &amp; camera rules
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-2.5 sm:p-4">
            <p className="text-[10px] leading-tight sm:text-[11px] font-semibold uppercase tracking-[0.06em] sm:tracking-[0.08em] text-[#57534E]">
              Empirical Outcomes
            </p>
            <p className="mt-1 sm:mt-1.5 text-base leading-tight sm:text-2xl font-semibold text-[#191817] tabular-nums">
              {livePreferencePairsCount} Preference Pairs
            </p>
            <p className="hidden sm:block mt-0.5 text-xs text-[#57534E]">
              Crowned win vs. rejected takes
            </p>
          </div>
        </div>

        {/* 4-Tab Bar */}
        <div
          role="tablist"
          aria-label="Odin Foundry training modes"
          className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-0.5 pt-1"
        >
          {(
            [
              { id: 'video', label: 'Video & YouTube Deconstructor', icon: Film },
              { id: 'docs', label: 'Engine Docs & Guide Trainer', icon: FileText },
              { id: 'cartridge', label: '.odin-pack.json Import / Export', icon: FileJson },
              { id: 'ledger', label: 'Cortex Memory & Motion Rig Ledger', icon: Clapperboard },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-xs font-semibold leading-none transition-colors ${
                  isSelected
                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                    : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#FAF9F6]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="whitespace-nowrap leading-none">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Tab 1: Video & YouTube Deconstructor */}
      {activeTab === 'video' && (
        <section
          role="tabpanel"
          aria-label="Video and YouTube Deconstructor"
          className="min-w-0 space-y-5 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-6"
        >
          <div className="space-y-1">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              Video &amp; YouTube Deconstructor
            </h2>
            <p className="text-xs leading-relaxed text-[#57534E]">
              Upload a short reference clip (.mp4 or .webm, ≤ 16 MB) or paste a public YouTube
              URL to reverse-engineer Shot DNA blocking rules and reusable Motion Blueprints.
            </p>
          </div>

          <form onSubmit={handleDeconstructVideo} className="space-y-4 min-w-0">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 min-w-0">
              <div className="min-w-0 space-y-2 overflow-hidden rounded-xl border border-dashed border-[#D8D3C8] bg-[#FAF9F6] p-4">
                <label
                  htmlFor="foundry-video-file"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Reference Clip (.mp4 / .webm, max 16 MB)
                </label>
                <input
                  ref={videoInputRef}
                  id="foundry-video-file"
                  type="file"
                  accept="video/mp4,video/webm,.mp4,.webm"
                  onChange={handleVideoFileChange}
                  disabled={isDeconstructing}
                  className="block min-h-[44px] w-full min-w-0 max-w-full overflow-hidden text-base text-[#57534E] file:mr-3 file:min-h-[44px] file:max-w-full file:cursor-pointer file:rounded-full file:border-0 file:bg-[#ECE9E1] file:px-4 file:text-xs file:font-semibold file:text-[#191817] hover:file:bg-[#E2DFD7] sm:text-xs"
                />
                {videoFileName ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-2 text-xs text-[#3B6E5C]">
                    <span className="min-w-0 break-all font-medium">
                      {videoFileName} ({(videoFileSizeBytes / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                    <button
                      type="button"
                      onClick={clearSelectedVideo}
                      aria-label="Remove selected reference video"
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#3B6E5C]/30 bg-[#FFFFFF] text-[#3B6E5C] hover:bg-[#F6F4EF]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <p className="text-[11px] text-[#57534E]">
                    Processed transiently for multimodal breakdown — raw video files are never stored.
                  </p>
                )}
              </div>

              <div className="min-w-0 space-y-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="foundry-youtube-url"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    OR Public YouTube URL
                  </label>
                  <input
                    id="foundry-youtube-url"
                    type="url"
                    value={youtubeUrl}
                    onChange={(e) => {
                      setYoutubeUrl(e.target.value);
                      if (e.target.value.trim() && videoBase64) {
                        clearSelectedVideo();
                      }
                    }}
                    placeholder="https://www.youtube.com/watch?v=..."
                    disabled={isDeconstructing}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                  />
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="foundry-video-label"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Source Label (optional)
                  </label>
                  <input
                    id="foundry-video-label"
                    type="text"
                    maxLength={120}
                    value={videoTitle}
                    onChange={(e) => setVideoTitle(e.target.value)}
                    placeholder="e.g., Sakuga barrier clash breakdown"
                    disabled={isDeconstructing}
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-w-0">
              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="foundry-video-medium"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Target Medium
                </label>
                <select
                  id="foundry-video-medium"
                  value={videoMedium}
                  onChange={(e) => setVideoMedium(e.target.value)}
                  disabled={isDeconstructing}
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                >
                  {MEDIUM_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end min-w-0">
                <label className="flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-2 text-xs font-semibold text-[#191817]">
                  <span className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center">
                    <input
                      type="checkbox"
                      checked={alsoSaveBlueprints}
                      onChange={(e) => setAlsoSaveBlueprints(e.target.checked)}
                      disabled={isDeconstructing}
                      className="peer h-11 w-11 min-h-[44px] min-w-[44px] cursor-pointer appearance-none rounded-lg text-base focus:outline-none focus-visible:ring-2 focus-visible:ring-[#191817] focus-visible:ring-offset-1 disabled:cursor-not-allowed sm:text-sm"
                    />
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute flex h-4 w-4 items-center justify-center rounded border border-[#57534E] bg-[#FFFFFF] transition peer-checked:border-[#191817] peer-checked:bg-[#191817] peer-disabled:opacity-50"
                    >
                      {alsoSaveBlueprints && (
                        <Check className="h-3 w-3 text-[#FAF9F6]" strokeWidth={3} />
                      )}
                    </span>
                  </span>
                  <span>Also save extracted Motion Blueprints</span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="submit"
                disabled={isDeconstructing}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-6 py-2.5 text-center text-xs font-semibold text-[#FAF9F6] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
              >
                {isDeconstructing ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                {isDeconstructing ? (
                  <span>Deconstructing Video...</span>
                ) : (
                  <>
                    <span className="sm:hidden">Deconstruct Video into Shot DNA</span>
                    <span className="hidden sm:inline">
                      Deconstruct Video into Shot DNA &amp; Motion Rigs
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>

          {videoBanner && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
                videoBanner.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
              }`}
            >
              {videoBanner.tone === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 break-words">{videoBanner.message}</span>
            </div>
          )}

          {videoExtraction && renderExtractionResults(videoExtraction)}
        </section>
      )}

      {/* Tab 2: Engine Docs & Guide Trainer */}
      {activeTab === 'docs' && (
        <section
          role="tabpanel"
          aria-label="Engine Docs and Guide Trainer"
          className="min-w-0 space-y-5 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-6"
        >
          <div className="space-y-1">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              Engine Docs &amp; Guide Trainer
            </h2>
            <p className="text-xs leading-relaxed text-[#57534E]">
              Paste official prompt manuals, camera choreography notes, or engine release docs to
              distill clean Shot DNA cards and 5-Gate validated dialect rules.
            </p>
          </div>

          <form onSubmit={handleIngestDocument} className="space-y-4 min-w-0">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 min-w-0">
              <div className="space-y-1.5 min-w-0 lg:col-span-1">
                <label
                  htmlFor="foundry-doc-title"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Document Title
                </label>
                <input
                  id="foundry-doc-title"
                  type="text"
                  required
                  maxLength={140}
                  value={docTitle}
                  onChange={(e) => setDocTitle(e.target.value)}
                  placeholder="e.g., Kling @Element Camera Guide"
                  disabled={isIngestingDoc}
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="foundry-doc-engine"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Target Engine
                </label>
                <select
                  id="foundry-doc-engine"
                  value={docEngine}
                  onChange={(e) => setDocEngine(e.target.value)}
                  disabled={isIngestingDoc}
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                >
                  {ENGINE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5 min-w-0">
                <label
                  htmlFor="foundry-doc-medium"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Target Medium
                </label>
                <select
                  id="foundry-doc-medium"
                  value={docMedium}
                  onChange={(e) => setDocMedium(e.target.value)}
                  disabled={isIngestingDoc}
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                >
                  {MEDIUM_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5 min-w-0">
              <label
                htmlFor="foundry-doc-url"
                className="block text-xs font-semibold text-[#191817]"
              >
                Source Citation URL (optional, https://)
              </label>
              <input
                id="foundry-doc-url"
                type="url"
                value={docSourceUrl}
                onChange={(e) => setDocSourceUrl(e.target.value)}
                placeholder="https://docs.example.com/camera-controls"
                disabled={isIngestingDoc}
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5 min-w-0">
              <label
                htmlFor="foundry-doc-text"
                className="block text-xs font-semibold text-[#191817]"
              >
                Raw Documentation / Guide Text
              </label>
              <textarea
                id="foundry-doc-text"
                required
                rows={8}
                value={docText}
                onChange={(e) => setDocText(e.target.value)}
                placeholder="Paste camera motion guidelines, negative prompt guardrails, start+end keyframe patterns, or timing advice..."
                disabled={isIngestingDoc}
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="submit"
                disabled={isIngestingDoc}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-6 py-2.5 text-center text-xs font-semibold text-[#FAF9F6] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
              >
                {isIngestingDoc ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {isIngestingDoc
                    ? 'Extracting Rules...'
                    : 'Extract Shot DNA & Dialect Rules'}
                </span>
              </button>
            </div>
          </form>

          {docBanner && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
                docBanner.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
              }`}
            >
              {docBanner.tone === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 break-words">{docBanner.message}</span>
            </div>
          )}

          {docExtraction && renderExtractionResults(docExtraction)}
        </section>
      )}

      {/* Tab 3: .odin-pack.json Cartridge Import / Export */}
      {activeTab === 'cartridge' && (
        <section
          role="tabpanel"
          aria-label="Cartridge Import and Export"
          className="min-w-0 space-y-5 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-6"
        >
          <div
            data-testid="platform-kb-sync-card"
            className="min-w-0 space-y-4 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4"
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between min-w-0">
              <div className="min-w-0 space-y-1">
                <h2 className="font-serif text-xl font-medium text-[#191817] break-words">
                  Platform App KB Sync (.odin-kb.json)
                </h2>
                <p className="text-xs leading-relaxed text-[#57534E]">
                  Sync the global role-firewalled App Operations Atlas ({ODIN_PLATFORM_KB_SCHEMA_VERSION}) using SHA-256 delta indexing so unchanged chunks skip embedding calls.
                </p>
              </div>
              <button
                type="button"
                disabled={isLoadingPlatformKb || isSyncingPlatformKb}
                onClick={() => {
                  void fetchPlatformKbStatus();
                }}
                className="inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold leading-none text-[#191817] transition hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 shrink-0 ${isLoadingPlatformKb ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{isLoadingPlatformKb ? 'Refreshing...' : 'Refresh Status'}</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                  platformKbStatus?.schema0020Applied
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
                }`}
              >
                {platformKbStatus?.schema0020Applied ? (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0 break-words">
                  {platformKbStatus === null
                    ? 'Checking Migration 0020...'
                    : platformKbStatus.schema0020Applied
                      ? 'Migration 0020 Applied'
                      : 'Migration 0020 Pending'}
                </span>
              </span>

              <span
                className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                  platformKbStatus?.localArmoryAvailable
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#57534E]'
                }`}
              >
                <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  {platformKbStatus === null
                    ? 'Checking Local Armory...'
                    : platformKbStatus.localArmoryAvailable
                      ? 'Local Armory Available'
                      : 'Local Armory Unavailable'}
                </span>
              </span>

              <span className="inline-flex max-w-full items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#191817] tabular-nums">
                <span className="min-w-0 break-words">
                  Version: {platformKbStatus?.latestVersionTag ?? '—'}
                </span>
              </span>
            </div>

            {platformKbStatus && !platformKbStatus.schema0020Applied && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C84B31]/25 bg-[#FBF1EE] px-3.5 py-2.5 text-xs text-[#191817]">
                <span className="min-w-0 break-words">
                  Apply Migration 0020 to enable persistent Platform App KB storage and hybrid pgvector recall.
                </span>
                <Link
                  href="/curator/system"
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-[#C84B31]/35 bg-[#FFFFFF] px-3.5 text-xs font-semibold leading-none text-[#A63A22] transition hover:bg-[#F9ECE8]"
                >
                  Open Migration 0020 SQL
                </Link>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 min-w-0">
              <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                <p className="text-[11px] font-medium text-[#57534E]">Total Chunks</p>
                <p className="text-lg font-semibold text-[#191817] tabular-nums">
                  {platformKbStatus?.totalChunks ?? 0}
                </p>
              </div>
              <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                <p className="text-[11px] font-medium text-[#57534E]">Public</p>
                <p className="text-lg font-semibold text-[#191817] tabular-nums">
                  {platformKbStatus?.byScope?.public ?? 0}
                </p>
              </div>
              <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                <p className="text-[11px] font-medium text-[#57534E]">Maker</p>
                <p className="text-lg font-semibold text-[#191817] tabular-nums">
                  {platformKbStatus?.byScope?.maker ?? 0}
                </p>
              </div>
              <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                <p className="text-[11px] font-medium text-[#57534E]">Staff Ops</p>
                <p className="text-lg font-semibold text-[#191817] tabular-nums">
                  {platformKbStatus?.byScope?.staff_ops ?? 0}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between min-w-0">
              <button
                type="button"
                disabled={
                  isSyncingPlatformKb ||
                  isLoadingPlatformKb ||
                  platformKbStatus?.schema0020Applied === false ||
                  platformKbStatus?.localArmoryAvailable === false
                }
                onClick={() => {
                  void runPlatformKbSync({ syncFromLocalArmory: true });
                }}
                className="inline-flex min-h-[44px] w-full max-w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 py-2.5 text-center text-xs font-semibold text-[#FAF9F6] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
              >
                {isSyncingPlatformKb ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <Database className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0 break-words">
                  {isSyncingPlatformKb
                    ? 'Syncing Platform KB...'
                    : 'Sync Local armory/odin-platform-kb'}
                </span>
              </button>
              {platformKbStatus?.localArmoryAvailable === false && (
                <p className="text-[11px] text-[#57534E] break-words">
                  Local armory folder not mounted on this host — upload a compiled .odin-kb.json file below.
                </p>
              )}
            </div>

            <div
              onDragOver={handlePlatformKbDragOver}
              onDragLeave={handlePlatformKbDragLeave}
              onDrop={handlePlatformKbDrop}
              className={`min-w-0 space-y-2 overflow-hidden rounded-xl border border-dashed p-3.5 transition-colors ${
                isDraggingPlatformKb
                  ? 'border-[#191817] bg-[#ECE9E1]'
                  : 'border-[#D8D3C8] bg-[#FFFFFF]'
              }`}
            >
              <label
                htmlFor="foundry-platform-kb-file"
                className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-semibold text-[#191817]"
              >
                <Upload className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  Drop or select compiled .odin-kb.json atlas pack
                </span>
              </label>
              <input
                ref={platformKbInputRef}
                id="foundry-platform-kb-file"
                type="file"
                accept=".json,.odin-kb.json"
                disabled={isPlatformKbDropDisabled}
                onChange={(e) => {
                  void handlePlatformKbFileChange(e);
                }}
                className="block min-h-[44px] w-full min-w-0 max-w-full overflow-hidden text-base text-[#57534E] file:mr-3 file:min-h-[44px] file:max-w-full file:cursor-pointer file:rounded-full file:border-0 file:bg-[#ECE9E1] file:px-4 file:text-xs file:font-semibold file:text-[#191817] hover:file:bg-[#E2DFD7] sm:text-xs"
              />
            </div>

            {platformKbSyncSummary && (
              <div
                aria-label="SHA-256 Delta Sync Summary"
                className="min-w-0 space-y-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/70 p-3.5"
              >
                <p className="text-xs font-semibold text-[#191817]">
                  Last SHA-256 Delta Sync Summary
                </p>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5 min-w-0">
                  <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-2">
                    <p className="text-[11px] font-medium text-[#57534E]">Inserted</p>
                    <p className="text-base font-semibold text-[#191817] tabular-nums">
                      {platformKbSyncSummary.inserted}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-2">
                    <p className="text-[11px] font-medium text-[#57534E]">Updated</p>
                    <p className="text-base font-semibold text-[#191817] tabular-nums">
                      {platformKbSyncSummary.updated}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-2">
                    <p className="text-[11px] font-medium text-[#57534E]">Skipped</p>
                    <p className="text-base font-semibold text-[#191817] tabular-nums">
                      {platformKbSyncSummary.skippedUnchanged}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-2">
                    <p className="text-[11px] font-medium text-[#57534E]">Pruned</p>
                    <p className="text-base font-semibold text-[#191817] tabular-nums">
                      {platformKbSyncSummary.pruned}
                    </p>
                  </div>
                  <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-2 col-span-2 sm:col-span-1">
                    <p className="text-[11px] font-medium text-[#57534E]">Embedded</p>
                    <p className="text-base font-semibold text-[#191817] tabular-nums">
                      {platformKbSyncSummary.embedded}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {platformKbBanner && (
              <div
                role="status"
                className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
                  platformKbBanner.tone === 'success'
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                }`}
              >
                {platformKbBanner.tone === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0 break-words">{platformKbBanner.message}</span>
              </div>
            )}
          </div>

          <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <div className="space-y-1">
              <h2 className="font-serif text-xl font-medium text-[#191817]">
                Export Global Cortex &amp; Training Datasets
              </h2>
              <p className="text-xs text-[#57534E]">
                Download a signed portable {ODIN_PACK_SCHEMA_VERSION} cartridge or export
                crowning preference pairs for offline fine-tuning evaluation.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
              <button
                type="button"
                disabled={exportingKind !== null}
                onClick={() => {
                  void handleExport('odin_pack');
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#191817] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#191817] transition hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {exportingKind === 'odin_pack' ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>Export Full Cortex (.odin-pack.json)</span>
              </button>

              <button
                type="button"
                disabled={exportingKind !== null}
                onClick={() => {
                  void handleExport('preference_jsonl');
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold text-[#191817] transition hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {exportingKind === 'preference_jsonl' ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>Export Win/Loss Preference Dataset (.jsonl)</span>
              </button>
            </div>
          </div>

          <div className="space-y-5 min-w-0">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#191817]">
                Import .odin-pack.json Cartridges
              </h3>
              <p className="text-xs text-[#57534E]">
                Drop one or more cartridge files (sorted naturally by filename) to run Gate 1–3
                preflight checks and ingest sequentially into Odin Cortex, or paste a single pack
                below.
              </p>
            </div>

            <div
              onDragOver={handleCartridgeDragOver}
              onDragLeave={handleCartridgeDragLeave}
              onDrop={handleCartridgeDrop}
              className={`min-w-0 space-y-2.5 overflow-hidden rounded-xl border border-dashed p-4 transition-colors ${
                isDraggingCartridge
                  ? 'border-[#191817] bg-[#ECE9E1]'
                  : 'border-[#D8D3C8] bg-[#FAF9F6]'
              }`}
            >
              <label
                htmlFor="foundry-cartridge-file"
                className="flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-semibold text-[#191817]"
              >
                <Upload className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <span className="min-w-0 break-words">
                  Drop or select .json / .odin-pack.json files (max {MAX_CARTRIDGE_MB_LABEL} each)
                </span>
              </label>
              <input
                ref={cartridgeInputRef}
                id="foundry-cartridge-file"
                type="file"
                multiple
                accept=".json,.odin-pack.json,application/json"
                onChange={handleCartridgeFileChange}
                disabled={isImportingCartridge || isReadingQueueFiles}
                className="block min-h-[44px] w-full min-w-0 max-w-full overflow-hidden text-base text-[#57534E] file:mr-3 file:min-h-[44px] file:max-w-full file:cursor-pointer file:rounded-full file:border-0 file:bg-[#ECE9E1] file:px-4 file:text-xs file:font-semibold file:text-[#191817] hover:file:bg-[#E2DFD7] sm:text-xs"
              />
              <p className="text-[11px] leading-relaxed text-[#57534E]">
                {isReadingQueueFiles
                  ? 'Validating queued cartridge files with Gate 1–3 checks...'
                  : 'Multi-file 1-drop queue supported — files sort naturally (e.g., golden-pack-01 through golden-pack-06) and ingest sequentially.'}
              </p>
            </div>

            {cartridgeQueue.length > 0 && (
              <div className="min-w-0 space-y-4 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
                {/* Preflight Queue Summary Banner */}
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between min-w-0">
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[#191817] break-words">
                        {queueStats.validPendingCount > 0
                          ? `${queueStats.validPendingCount} ${queueStats.validPendingCount === 1 ? 'Cartridge' : 'Cartridges'} Queued · ${queueStats.queuedShotDna} Shot DNA · ${queueStats.queuedBlueprints} Motion Blueprints · ${queueStats.queuedRunes} Runes`
                          : queueStats.succeededCount === queueStats.totalFiles
                            ? `${queueStats.succeededCount} of ${queueStats.totalFiles} ${queueStats.totalFiles === 1 ? 'Cartridge' : 'Cartridges'} Ingested`
                            : `${queueStats.succeededCount} Ingested · ${queueStats.failedCount} Failed (${queueStats.totalFiles} total)`}
                      </span>
                      {queueStats.failedCount > 0 && (
                        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-[#C84B31]/30 bg-[#FBF1EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22] tabular-nums">
                          {queueStats.failedCount} Failed
                        </span>
                      )}
                      {queueStats.succeededCount > 0 && queueStats.validPendingCount > 0 && (
                        <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                          {queueStats.succeededCount} Passed
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#57534E] tabular-nums">
                      {queueStats.totalFiles} {queueStats.totalFiles === 1 ? 'file' : 'files'} in
                      queue · sorted naturally by filename
                    </p>
                  </div>
                </div>

                {/* Live Sequential Progress Bar */}
                {queueProgress && (
                  <div className="min-w-0 space-y-2 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="flex min-w-0 items-center gap-2 font-semibold text-[#191817]">
                        <Loader2
                          className="h-4 w-4 shrink-0 animate-spin text-[#C84B31]"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 break-all">
                          Ingesting {queueProgress.currentIndex} / {queueProgress.total}:{' '}
                          {queueProgress.currentFileName}…
                        </span>
                      </span>
                      <span className="shrink-0 text-[11px] font-semibold text-[#57534E] tabular-nums">
                        {Math.round(
                          (queueProgress.currentIndex / Math.max(1, queueProgress.total)) * 100
                        )}
                        %
                      </span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label="Cartridge queue ingestion progress"
                      aria-valuenow={queueProgress.currentIndex}
                      aria-valuemin={0}
                      aria-valuemax={queueProgress.total}
                      className="h-2.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]"
                    >
                      <div
                        className="h-full rounded-full bg-[#191817] transition-all duration-300"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (queueProgress.currentIndex / Math.max(1, queueProgress.total)) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                )}

                {/* Cumulative Imported Totals Card */}
                {queueStats.succeededCount > 0 && (
                  <div className="min-w-0 space-y-3 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/75 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2
                          className="h-4 w-4 shrink-0 text-[#3B6E5C]"
                          aria-hidden="true"
                        />
                        <h4 className="text-sm font-semibold text-[#191817] tabular-nums">
                          {queueStats.totalPersistedPrimitives} Cortex Primitives Indexed
                        </h4>
                      </div>
                      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-[#3B6E5C]/30 bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                        {queueStats.succeededCount} / {queueStats.totalFiles} Passed
                      </span>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4 min-w-0">
                      <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                        <p className="text-[11px] font-medium text-[#57534E]">Shot DNA</p>
                        <p className="text-lg font-semibold text-[#191817] tabular-nums">
                          {queueStats.persistedShotDna}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                        <p className="text-[11px] font-medium text-[#57534E]">
                          Motion Blueprints
                        </p>
                        <p className="text-lg font-semibold text-[#191817] tabular-nums">
                          {queueStats.persistedBlueprints}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                        <p className="text-[11px] font-medium text-[#57534E]">Runes</p>
                        <p className="text-lg font-semibold text-[#191817] tabular-nums">
                          {queueStats.persistedRunes}
                        </p>
                      </div>
                      <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                        <p className="text-[11px] font-medium text-[#57534E]">
                          Embeddings Generated
                        </p>
                        <p className="text-lg font-semibold text-[#191817] tabular-nums">
                          {queueStats.persistedEmbeddings}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Per-File Status Rows */}
                <ul className="space-y-2 min-w-0" aria-label="Queued cartridge files">
                  {cartridgeQueue.map((item) => {
                    const rowBorderClass =
                      item.status === 'succeeded'
                        ? 'border-[#3B6E5C]/30 bg-[#FFFFFF]'
                        : item.status === 'failed'
                          ? 'border-[#C84B31]/30 bg-[#FBF1EE]/60'
                          : item.status === 'ingesting'
                            ? 'border-[#191817]/40 bg-[#FFFFFF]'
                            : 'border-[#E2DFD7] bg-[#FFFFFF]';

                    return (
                      <li
                        key={item.id}
                        className={`min-w-0 space-y-2 rounded-xl border p-3.5 ${rowBorderClass}`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="text-xs font-semibold text-[#191817] break-all">
                              {item.fileName}
                            </p>
                            <p className="text-[11px] text-[#57534E] break-words tabular-nums">
                              {item.packTitle ? `${item.packTitle} · ` : ''}
                              {formatFileSizeLabel(item.fileSizeBytes)} · {item.shotDnaCount} Shot
                              DNA · {item.blueprintCount} Motion Blueprints · {item.runeCount}{' '}
                              Runes
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {item.status === 'succeeded' && (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Ingested</span>
                              </span>
                            )}
                            {item.status === 'ingesting' && (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#191817]/25 bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-semibold text-[#191817]">
                                <Loader2
                                  className="h-3.5 w-3.5 shrink-0 animate-spin"
                                  aria-hidden="true"
                                />
                                <span>Ingesting</span>
                              </span>
                            )}
                            {item.status === 'queued' && (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-semibold text-[#191817]">
                                <ShieldCheck
                                  className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                                  aria-hidden="true"
                                />
                                <span>Queued</span>
                              </span>
                            )}
                            {item.status === 'failed' && (
                              <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#C84B31]/30 bg-[#FFFFFF] px-2.5 py-1 text-[11px] font-semibold text-[#A63A22]">
                                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Failed</span>
                              </span>
                            )}
                            {!isImportingCartridge && !isReadingQueueFiles && (
                              <button
                                type="button"
                                onClick={() => handleRemoveQueuedCartridge(item.id)}
                                aria-label={`Remove ${item.fileName} from queue`}
                                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] text-[#57534E] transition hover:bg-[#ECE9E1] hover:text-[#191817]"
                              >
                                <Trash2 className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>

                        {item.status === 'succeeded' && item.persistedCounts && (
                          <p className="text-[11px] font-medium text-[#3B6E5C] tabular-nums break-words">
                            Saved {item.persistedCounts.shotDna} Shot DNA ·{' '}
                            {item.persistedCounts.blueprints} Motion Blueprints ·{' '}
                            {item.persistedCounts.runes} Runes
                            {item.persistedCounts.embeddingsGenerated > 0
                              ? ` · ${item.persistedCounts.embeddingsGenerated} embeddings`
                              : ''}
                          </p>
                        )}

                        {item.warnings.length > 0 && (
                          <p className="text-[11px] text-[#57534E] break-words">
                            Notes: {item.warnings.slice(0, 2).join(' · ')}
                            {item.warnings.length > 2 ? ` (+${item.warnings.length - 2} more)` : ''}
                          </p>
                        )}

                        {item.status === 'failed' && item.error && (
                          <div className="space-y-1 rounded-lg border border-[#C84B31]/25 bg-[#FFFFFF] p-2.5 text-[11px] text-[#A63A22]">
                            <p className="font-semibold break-words">{item.error}</p>
                            {item.rejectedReasons.length > 1 && (
                              <ul className="list-disc space-y-0.5 pl-4">
                                {item.rejectedReasons.slice(0, 3).map((reason, idx) => (
                                  <li key={`${item.id}-err-${idx}`} className="break-words">
                                    {reason}
                                  </li>
                                ))}
                                {item.rejectedReasons.length > 3 && (
                                  <li>
                                    +{item.rejectedReasons.length - 3} more validation issues
                                  </li>
                                )}
                              </ul>
                            )}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>

                {/* Queue Actions */}
                <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
                  <button
                    type="button"
                    disabled={isImportingCartridge || isReadingQueueFiles}
                    onClick={handleClearCartridgeQueue}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-4 py-2 text-xs font-semibold leading-none text-[#191817] transition hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
                  >
                    <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Clear Queue</span>
                  </button>

                  {queueStats.retryableFailedCount > 0 && (
                    <button
                      type="button"
                      disabled={isImportingCartridge || isReadingQueueFiles}
                      onClick={() => {
                        void handleIngestCartridgeQueue(true);
                      }}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#191817] bg-[#FFFFFF] px-5 py-2 text-xs font-semibold leading-none text-[#191817] transition hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
                    >
                      <FileJson className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="tabular-nums">
                        Retry Failed ({queueStats.retryableFailedCount})
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={
                      isImportingCartridge ||
                      isReadingQueueFiles ||
                      queueStats.validPendingCount === 0
                    }
                    onClick={() => {
                      void handleIngestCartridgeQueue(false);
                    }}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-6 py-2.5 text-center text-xs font-semibold text-[#FAF9F6] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
                  >
                    {isImportingCartridge ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                    ) : (
                      <FileJson className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="tabular-nums">
                      {isImportingCartridge
                        ? 'Ingesting Queue...'
                        : `Ingest All Queued Cartridges (${queueStats.validPendingCount})`}
                    </span>
                  </button>
                </div>
              </div>
            )}

            <div className="space-y-1.5 min-w-0 border-t border-[#E2DFD7] pt-4">
              <label
                htmlFor="foundry-cartridge-json"
                className="block text-xs font-semibold text-[#191817]"
              >
                Or Paste Single Cartridge Raw JSON
              </label>
              <textarea
                id="foundry-cartridge-json"
                rows={9}
                value={cartridgeText}
                onChange={(e) => setCartridgeText(e.target.value)}
                placeholder={`{\n  "schemaVersion": "${ODIN_PACK_SCHEMA_VERSION}",\n  "packTitle": "Studio Sakuga Pack",\n  "shotDnaEntries": []\n}`}
                disabled={isImportingCartridge}
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            {cartridgePreflight && (
              <div
                className={`space-y-3 rounded-xl border p-4 min-w-0 ${
                  cartridgePreflight.ok
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/60'
                    : 'border-[#C84B31]/30 bg-[#FBF1EE]'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    {cartridgePreflight.ok ? (
                      <ShieldCheck className="h-4 w-4 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                    )}
                    <span className="truncate text-xs font-semibold text-[#191817]">
                      Preflight Preview
                      {cartridgePreflight.packTitle ? ` · ${cartridgePreflight.packTitle}` : ''}
                    </span>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      cartridgePreflight.ok
                        ? 'border-[#3B6E5C]/30 bg-[#FFFFFF] text-[#3B6E5C]'
                        : 'border-[#C84B31]/30 bg-[#FFFFFF] text-[#A63A22]'
                    }`}
                  >
                    {cartridgePreflight.ok ? 'Gate 1–3 Passed' : 'Validation Issues'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 min-w-0">
                  <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                    <p className="text-[11px] font-medium text-[#57534E]">Shot DNA</p>
                    <p className="text-lg font-semibold text-[#191817] tabular-nums">
                      {cartridgePreflight.shotDnaEntries.length}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                    <p className="text-[11px] font-medium text-[#57534E]">Motion Rigs</p>
                    <p className="text-lg font-semibold text-[#191817] tabular-nums">
                      {cartridgePreflight.motionBlueprints.length}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                    <p className="text-[11px] font-medium text-[#57534E]">Global Runes</p>
                    <p className="text-lg font-semibold text-[#191817] tabular-nums">
                      {cartridgePreflight.validatedRunes.length}
                    </p>
                  </div>
                </div>

                {cartridgePreflight.rejectedReasons.length > 0 && (
                  <div className="rounded-lg border border-[#C84B31]/25 bg-[#FFFFFF] p-3 text-xs text-[#A63A22]">
                    <p className="font-semibold">Gate 1–3 Rejection Reasons:</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-4">
                      {cartridgePreflight.rejectedReasons.map((reason, idx) => (
                        <li key={`${idx}-${reason}`} className="break-words">
                          {reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                disabled={isImportingCartridge || isReadingQueueFiles || !cartridgePreflight?.ok}
                onClick={() => {
                  void handleIngestCartridge();
                }}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-6 py-2.5 text-center text-xs font-semibold text-[#FAF9F6] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
              >
                {isImportingCartridge ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <FileJson className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {isImportingCartridge
                    ? 'Ingesting Cartridge...'
                    : 'Ingest Cartridge into Odin Cortex'}
                </span>
              </button>
            </div>

            {cartridgeBanner && (
              <div
                role="status"
                className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
                  cartridgeBanner.tone === 'success'
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                }`}
              >
                {cartridgeBanner.tone === 'success' ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0 break-words">{cartridgeBanner.message}</span>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Tab 4: Cortex Memory & Motion Rig Ledger */}
      {activeTab === 'ledger' && (
        <section
          role="tabpanel"
          aria-label="Cortex Memory and Motion Rig Ledger"
          className="min-w-0 space-y-6 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-6"
        >
          <div className="space-y-3 border-b border-[#E2DFD7] pb-4 min-w-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  Cortex Memory &amp; Motion Rig Ledger
                </h2>
                <p className="text-xs text-[#57534E]">
                  Inspect active Shot DNA memory with empirical Wins / Uses counters alongside all{' '}
                  {mergedBlueprints.length} Motion Blueprint rigs.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                  placeholder="Filter rigs or Shot DNA..."
                  aria-label="Filter Cortex memory and Motion Rigs"
                  className="min-h-[44px] w-full rounded-full border border-[#E2DFD7] bg-[#ECE9E1] pl-9 pr-4 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {[{ value: 'all', label: 'All Mediums' }, ...MEDIUM_OPTIONS].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setLedgerMediumFilter(opt.value)}
                  className={`inline-flex min-h-[44px] items-center whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold leading-none transition ${
                    ledgerMediumFilter === opt.value
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#FAF9F6] text-[#191817] hover:bg-[#ECE9E1]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Shot DNA Entries */}
          <div className="space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#191817]">
                Active Shot DNA Memory ({filteredShotDna.length})
              </h3>
            </div>

            {filteredShotDna.length === 0 ? (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 py-8 text-center text-xs text-[#57534E]">
                {shotDnaList.length === 0
                  ? 'No Shot DNA memory rows stored yet. Deconstruct a video, ingest engine docs, or import a .odin-pack.json cartridge to populate global memory.'
                  : 'No Shot DNA entries match the current filter.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 min-w-0">
                {filteredShotDna.map((entry) => {
                  const winPct =
                    entry.sampleCount > 0
                      ? Math.round((entry.winCount / entry.sampleCount) * 100)
                      : 0;
                  return (
                    <article
                      key={entry.id ?? entry.slug}
                      className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4"
                    >
                      <div className="space-y-2 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                              {formatMediumLabel(entry.mediumTag)}
                            </span>
                            <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                              {formatSourceKind(entry.sourceKind)}
                            </span>
                          </div>
                          <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                            {entry.winCount} / {entry.sampleCount} Wins
                            {entry.sampleCount > 0 ? ` (${winPct}%)` : ''}
                          </span>
                        </div>
                        <h4 className="text-sm font-semibold text-[#191817] break-words">
                          {entry.title}
                        </h4>
                        <p className="text-xs leading-relaxed text-[#57534E] break-words">
                          {entry.dnaSummary}
                        </p>
                        <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 text-xs text-[#191817] break-words">
                          <span className="font-semibold">Blocking Rule: </span>
                          {entry.cameraBlockingRule}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#57534E]">
                        <span>
                          {formatTokenLabel(entry.shotType)} ·{' '}
                          {formatTokenLabel(entry.cameraMotion)} ·{' '}
                          {formatTokenLabel(entry.tempoPacing)}
                        </span>
                        {entry.motionBlueprintSlug && (
                          <span className="rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2 py-0.5 text-[#191817] break-all">
                            Rig: {entry.motionBlueprintSlug}
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          {/* Merged Motion Blueprints */}
          <div className="space-y-3 border-t border-[#E2DFD7] pt-5 min-w-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h3 className="text-sm font-semibold text-[#191817]">
                Motion Blueprint Rigs ({filteredBlueprints.length} of {mergedBlueprints.length})
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All Rigs' },
                    { id: 'anime_sakuga', label: 'Anime Sakuga' },
                    { id: 'cinema_dop', label: 'Cinema DoP' },
                    { id: 'custom', label: 'Custom Only' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBlueprintFilter(opt.id)}
                    className={`inline-flex min-h-[44px] items-center whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold leading-none transition ${
                      blueprintFilter === opt.id
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#E2DFD7] bg-[#FAF9F6] text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredBlueprints.length === 0 ? (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 py-8 text-center text-xs text-[#57534E]">
                No Motion Blueprint rigs match this filter.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 min-w-0">
                {filteredBlueprints.map((bp) => (
                  <article
                    key={bp.slug}
                    className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4"
                  >
                    <div className="space-y-2 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              bp.isBuiltin
                                ? 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]'
                                : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            }`}
                          >
                            {bp.isBuiltin ? 'Built-In' : 'Custom'}
                          </span>
                          <span className="inline-flex items-center whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                            {formatCategoryLabel(bp.category)}
                          </span>
                        </div>
                        <span className="text-[11px] font-semibold text-[#191817] tabular-nums">
                          {bp.defaultDurationSeconds}s · {formatTokenLabel(bp.recommendedTempo)}
                        </span>
                      </div>

                      <h4 className="text-sm font-semibold text-[#191817] break-words">
                        {bp.title}
                      </h4>

                      <div className="space-y-1.5 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] p-3 text-xs leading-relaxed text-[#57534E]">
                        <p className="break-words">
                          <span className="font-semibold text-[#191817]">Start Pose: </span>
                          {bp.startPoseDirective}
                        </p>
                        <p className="break-words">
                          <span className="font-semibold text-[#191817]">End Pose: </span>
                          {bp.endPoseDirective}
                        </p>
                        <p className="break-words">
                          <span className="font-semibold text-[#191817]">Trajectory: </span>
                          {bp.trajectoryDirective}
                        </p>
                        <p className="break-words">
                          <span className="font-semibold text-[#191817]">Live Tail: </span>
                          {bp.secondaryPhysicsRule}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#57534E]">
                      {bp.mediumTags.map((tag) => (
                        <span
                          key={`${bp.slug}-m-${tag}`}
                          className="rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2 py-0.5"
                        >
                          {formatMediumLabel(tag)}
                        </span>
                      ))}
                      {bp.recommendedEngines.length > 0 && (
                        <span className="ml-auto font-medium text-[#191817]">
                          {bp.recommendedEngines.map(formatTokenLabel).join(' · ')}
                        </span>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
