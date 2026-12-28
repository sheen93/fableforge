'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  Clapperboard,
  Database,
  Download,
  FileJson,
  FileText,
  Film,
  Loader2,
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
  ODIN_PACK_SCHEMA_VERSION,
  validateAndSanitizeOdinCartridge,
  type ValidatedOdinCartridgeResult,
} from '@/lib/forge/odin-foundry-cartridge';
import {
  BUILTIN_ODIN_MOTION_BLUEPRINTS,
  type OdinMotionBlueprint,
} from '@/lib/forge/odin-motion-blueprints';

export interface OdinFoundryDeskPanelProps {
  schema0017Applied: boolean;
  initialShotDna: OdinShotDnaEntry[];
  initialCustomBlueprints: OdinMotionBlueprint[];
  preferencePairsCount: number;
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

const MAX_VIDEO_BYTES = 16 * 1024 * 1024;
const MAX_CARTRIDGE_BYTES = 512 * 1024;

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
  const [cartridgeFileName, setCartridgeFileName] = useState<string>('');
  const [isImportingCartridge, setIsImportingCartridge] = useState<boolean>(false);
  const [exportingKind, setExportingKind] = useState<'odin_pack' | 'preference_jsonl' | null>(
    null
  );
  const [cartridgeBanner, setCartridgeBanner] = useState<ActionBanner | null>(null);
  const cartridgeInputRef = useRef<HTMLInputElement | null>(null);

  // Tab 4: Ledger filters
  const [ledgerMediumFilter, setLedgerMediumFilter] = useState<string>('all');
  const [ledgerSearch, setLedgerSearch] = useState<string>('');
  const [blueprintFilter, setBlueprintFilter] = useState<BlueprintLedgerFilter>('all');

  // Cleanup refs for Blob downloads
  const pendingObjectUrlsRef = useRef<string[]>([]);
  const pendingRevokeTimersRef = useRef<number[]>([]);

  useEffect(() => {
    const urlsRef = pendingObjectUrlsRef;
    const timersRef = pendingRevokeTimersRef;
    return () => {
      for (const timerId of timersRef.current) {
        window.clearTimeout(timerId);
      }
      timersRef.current = [];
      for (const objectUrl of urlsRef.current) {
        URL.revokeObjectURL(objectUrl);
      }
      urlsRef.current = [];
    };
  }, []);

  const cartridgePreflight: ValidatedOdinCartridgeResult | null = useMemo(() => {
    if (!cartridgeText.trim()) return null;
    return validateAndSanitizeOdinCartridge(cartridgeText);
  }, [cartridgeText]);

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

  function handleCartridgeFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.size > MAX_CARTRIDGE_BYTES) {
      setCartridgeBanner({
        tone: 'error',
        message: 'Cartridge file exceeds the 512 KB size limit.',
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setCartridgeBanner({
          tone: 'error',
          message: 'Could not read the selected cartridge file.',
        });
        return;
      }
      setCartridgeText(reader.result);
      setCartridgeFileName(file.name);
      setCartridgeBanner(null);
    };
    reader.onerror = () => {
      setCartridgeBanner({
        tone: 'error',
        message: 'Browser failed reading the cartridge file.',
      });
    };
    reader.readAsText(file);
  }

  async function handleIngestCartridge() {
    if (isImportingCartridge || !cartridgeText.trim()) return;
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
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                summary.fiveGatePassed
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
              }`}
            >
              {summary.fiveGatePassed ? (
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{summary.fiveGatePassed ? '5-Gate Passed' : 'Gate Warnings'}</span>
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
              <Database className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{summary.vectorStatusLabel}</span>
            </span>
            {summary.modelUsed && (
              <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
                {summary.modelUsed}
              </span>
            )}
          </div>
        </div>

        {summary.warnings.length > 0 && (
          <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 text-xs text-[#6E6A63]">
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
          <div className="rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] p-3 text-xs text-[#C84B31]">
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
          <p className="text-xs text-[#6E6A63]">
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
                  <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                    {formatMediumLabel(entry.mediumTag)}
                  </span>
                  <span className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                    {formatTokenLabel(entry.shotType)} · {formatTokenLabel(entry.cameraMotion)} ·{' '}
                    {formatTokenLabel(entry.tempoPacing)}
                  </span>
                </div>
                <h4 className="text-sm font-semibold text-[#191817] break-words">
                  {entry.title}
                </h4>
                <p className="text-xs leading-relaxed text-[#6E6A63] break-words">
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
                        className="inline-flex max-w-full items-center rounded-full border border-[#C84B31]/25 bg-[#FBF1EE] px-2.5 py-0.5 text-[11px] text-[#C84B31] break-words"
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
    <div className="min-w-0 space-y-6">
      {/* Header & Summary Strip */}
      <section className="min-w-0 space-y-4 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-5 shadow-[0_1px_2px_rgba(25,24,23,0.03)] sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
              <Brain className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
              <span>Global Cortex Training Console</span>
            </div>
            <h1 className="font-serif text-2xl font-medium text-[#191817] sm:text-3xl">
              Odin Foundry · Global Cortex Trainer
            </h1>
            <p className="max-w-3xl text-sm leading-relaxed text-[#6E6A63]">
              Train FableForge&apos;s shared Shot DNA memory, extract camera choreography into
              Motion Blueprint rigs, validate portable .odin-pack.json cartridges, and inspect
              empirical win/loss telemetry.
            </p>
          </div>

          <span
            className={`inline-flex shrink-0 self-start items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold ${
              liveSchema0017Applied
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                liveSchema0017Applied ? 'bg-[#3B6E5C]' : 'bg-[#C84B31]'
              }`}
              aria-hidden="true"
            />
            <span>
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
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full border border-[#C84B31]/35 bg-[#FFFFFF] px-4 text-xs font-semibold text-[#C84B31] transition hover:bg-[#F9ECE8]"
            >
              Open Migration Ledger
            </Link>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 min-w-0">
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              Built-In Motion Rigs
            </p>
            <p className="mt-1.5 text-2xl font-semibold text-[#191817] tabular-nums">
              {BUILTIN_ODIN_MOTION_BLUEPRINTS.length} Built-In Rigs
            </p>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              6 Anime Sakuga · 6 Cinema DoP
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              Custom Blueprints
            </p>
            <p className="mt-1.5 text-2xl font-semibold text-[#191817] tabular-nums">
              {customBlueprints.length} Custom Rigs
            </p>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              Synced from Foundry ingests
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              Shot DNA Memory
            </p>
            <p className="mt-1.5 text-2xl font-semibold text-[#191817] tabular-nums">
              {shotDnaList.length} Shot DNA
            </p>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              Active blocking &amp; camera rules
            </p>
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              Empirical Outcomes
            </p>
            <p className="mt-1.5 text-2xl font-semibold text-[#191817] tabular-nums">
              {livePreferencePairsCount} Preference Pairs
            </p>
            <p className="mt-0.5 text-xs text-[#6E6A63]">
              Crowned win vs. rejected takes
            </p>
          </div>
        </div>

        {/* 4-Tab Bar */}
        <div
          role="tablist"
          aria-label="Odin Foundry training modes"
          className="flex flex-wrap items-center gap-2 pt-1"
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
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
                  isSelected
                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                    : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#FAF9F6]'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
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
          className="min-w-0 space-y-5 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-5 sm:p-6"
        >
          <div className="space-y-1">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              Video &amp; YouTube Deconstructor
            </h2>
            <p className="text-xs leading-relaxed text-[#6E6A63]">
              Upload a short reference clip (.mp4 or .webm, ≤ 16 MB) or paste a public YouTube
              URL to reverse-engineer Shot DNA blocking rules and reusable Motion Blueprints.
            </p>
          </div>

          <form onSubmit={handleDeconstructVideo} className="space-y-4 min-w-0">
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 min-w-0">
              <div className="min-w-0 space-y-2 rounded-xl border border-dashed border-[#D8D3C8] bg-[#FAF9F6] p-4">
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
                  className="block min-h-[44px] w-full text-xs text-[#6E6A63] file:mr-3 file:min-h-[44px] file:cursor-pointer file:rounded-full file:border-0 file:bg-[#ECE9E1] file:px-4 file:text-xs file:font-semibold file:text-[#191817] hover:file:bg-[#E2DFD7]"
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
                  <p className="text-[11px] text-[#6E6A63]">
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
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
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
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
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
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-sm text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                >
                  {MEDIUM_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-end min-w-0">
                <label className="flex min-h-[44px] w-full cursor-pointer items-center gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 text-xs font-semibold text-[#191817]">
                  <input
                    type="checkbox"
                    checked={alsoSaveBlueprints}
                    onChange={(e) => setAlsoSaveBlueprints(e.target.checked)}
                    disabled={isDeconstructing}
                    className="h-4 w-4 accent-[#191817]"
                  />
                  <span>Also save extracted Motion Blueprints</span>
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3">
              <button
                type="submit"
                disabled={isDeconstructing}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-6 py-2.5 text-center text-xs font-semibold text-[#FAF9F6] transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45 sm:w-auto"
              >
                {isDeconstructing ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {isDeconstructing
                    ? 'Deconstructing Video...'
                    : 'Deconstruct Video into Shot DNA & Motion Rigs'}
                </span>
              </button>
            </div>
          </form>

          {videoBanner && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs sm:text-sm ${
                videoBanner.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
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
          className="min-w-0 space-y-5 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-5 sm:p-6"
        >
          <div className="space-y-1">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              Engine Docs &amp; Guide Trainer
            </h2>
            <p className="text-xs leading-relaxed text-[#6E6A63]">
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
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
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
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-sm text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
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
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-sm text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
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
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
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
                className="w-full rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 text-sm leading-relaxed text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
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
                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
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
          className="min-w-0 space-y-5 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-5 sm:p-6"
        >
          <div className="space-y-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <div className="space-y-1">
              <h2 className="font-serif text-xl font-medium text-[#191817]">
                Export Global Cortex &amp; Training Datasets
              </h2>
              <p className="text-xs text-[#6E6A63]">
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

          <div className="space-y-4 min-w-0">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#191817]">
                Import .odin-pack.json Cartridge
              </h3>
              <p className="text-xs text-[#6E6A63]">
                Upload a file or paste raw JSON to run live client Gate 1–3 preflight checks
                before persisting into Odin Cortex.
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-dashed border-[#D8D3C8] bg-[#FAF9F6] p-4">
              <label
                htmlFor="foundry-cartridge-file"
                className="flex items-center gap-2 text-xs font-semibold text-[#191817]"
              >
                <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Load .json / .odin-pack.json file (max 512 KB)</span>
              </label>
              <input
                ref={cartridgeInputRef}
                id="foundry-cartridge-file"
                type="file"
                accept=".json,.odin-pack.json,application/json"
                onChange={handleCartridgeFileChange}
                disabled={isImportingCartridge}
                className="block min-h-[44px] w-full text-xs text-[#6E6A63] file:mr-3 file:min-h-[44px] file:cursor-pointer file:rounded-full file:border-0 file:bg-[#ECE9E1] file:px-4 file:text-xs file:font-semibold file:text-[#191817] hover:file:bg-[#E2DFD7]"
              />
              {cartridgeFileName && (
                <p className="text-[11px] font-medium text-[#3B6E5C] break-all">
                  Loaded file: {cartridgeFileName}
                </p>
              )}
            </div>

            <div className="space-y-1.5 min-w-0">
              <label
                htmlFor="foundry-cartridge-json"
                className="block text-xs font-semibold text-[#191817]"
              >
                Raw Cartridge JSON
              </label>
              <textarea
                id="foundry-cartridge-json"
                rows={9}
                value={cartridgeText}
                onChange={(e) => setCartridgeText(e.target.value)}
                placeholder={`{\n  "schemaVersion": "${ODIN_PACK_SCHEMA_VERSION}",\n  "packTitle": "Studio Sakuga Pack",\n  "shotDnaEntries": []\n}`}
                disabled={isImportingCartridge}
                className="w-full rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 text-xs leading-relaxed text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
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
                    className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      cartridgePreflight.ok
                        ? 'border-[#3B6E5C]/30 bg-[#FFFFFF] text-[#3B6E5C]'
                        : 'border-[#C84B31]/30 bg-[#FFFFFF] text-[#C84B31]'
                    }`}
                  >
                    {cartridgePreflight.ok ? 'Gate 1–3 Passed' : 'Validation Issues'}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 min-w-0">
                  <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                    <p className="text-[11px] font-medium text-[#6E6A63]">Shot DNA</p>
                    <p className="text-lg font-semibold text-[#191817] tabular-nums">
                      {cartridgePreflight.shotDnaEntries.length}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                    <p className="text-[11px] font-medium text-[#6E6A63]">Motion Rigs</p>
                    <p className="text-lg font-semibold text-[#191817] tabular-nums">
                      {cartridgePreflight.motionBlueprints.length}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2">
                    <p className="text-[11px] font-medium text-[#6E6A63]">Global Runes</p>
                    <p className="text-lg font-semibold text-[#191817] tabular-nums">
                      {cartridgePreflight.validatedRunes.length}
                    </p>
                  </div>
                </div>

                {cartridgePreflight.rejectedReasons.length > 0 && (
                  <div className="rounded-lg border border-[#C84B31]/25 bg-[#FFFFFF] p-3 text-xs text-[#C84B31]">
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
                disabled={isImportingCartridge || !cartridgePreflight?.ok}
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
                    : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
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
          className="min-w-0 space-y-6 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-5 sm:p-6"
        >
          <div className="space-y-3 border-b border-[#E2DFD7] pb-4 min-w-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  Cortex Memory &amp; Motion Rig Ledger
                </h2>
                <p className="text-xs text-[#6E6A63]">
                  Inspect active Shot DNA memory with empirical Wins / Uses counters alongside all{' '}
                  {mergedBlueprints.length} Motion Blueprint rigs.
                </p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Filter rigs or Shot DNA..."
                  aria-label="Filter Cortex memory and Motion Rigs"
                  className="min-h-[44px] w-full rounded-full border border-[#E2DFD7] bg-[#ECE9E1] pl-9 pr-4 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {[{ value: 'all', label: 'All Mediums' }, ...MEDIUM_OPTIONS].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setLedgerMediumFilter(opt.value)}
                  className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 text-xs font-semibold transition ${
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
              <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 py-8 text-center text-xs text-[#6E6A63]">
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
                            <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                              {formatMediumLabel(entry.mediumTag)}
                            </span>
                            <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
                              {formatSourceKind(entry.sourceKind)}
                            </span>
                          </div>
                          <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                            {entry.winCount} / {entry.sampleCount} Wins
                            {entry.sampleCount > 0 ? ` (${winPct}%)` : ''}
                          </span>
                        </div>
                        <h4 className="text-sm font-semibold text-[#191817] break-words">
                          {entry.title}
                        </h4>
                        <p className="text-xs leading-relaxed text-[#6E6A63] break-words">
                          {entry.dnaSummary}
                        </p>
                        <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2 text-xs text-[#191817] break-words">
                          <span className="font-semibold">Blocking Rule: </span>
                          {entry.cameraBlockingRule}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6A63]">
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
                    className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 text-xs font-semibold transition ${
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
              <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 py-8 text-center text-xs text-[#6E6A63]">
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
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              bp.isBuiltin
                                ? 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]'
                                : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            }`}
                          >
                            {bp.isBuiltin ? 'Built-In' : 'Custom'}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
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

                      <div className="space-y-1.5 rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] p-3 text-xs leading-relaxed text-[#6E6A63]">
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

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6E6A63]">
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
