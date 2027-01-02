'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
} from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Cloud,
  Copy,
  Crosshair,
  Film,
  Image as ImageIcon,
  Link2,
  Link2Off,
  Loader2,
  Lock,
  MapPin,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { parseComfyPngFile, type ParsedPngMetadata } from '@/lib/comfy-png-parser';
import {
  isValidByokProviderSlug,
  resolveEffectiveEngineConnections,
  resolvePreferredByokProviderForPlatform,
} from '@/lib/forge/bifrost-engines';
import {
  acquireGeminiMediaPreview,
  extractPosterDataUrlFromVideoUrl,
  getCachedShotPoster,
  persistTakePosterToServer,
  releaseGeminiMediaPreview,
  resolveTakeProxyRequest,
  selectPrimaryTakeForShot,
  setCachedShotPoster,
} from '@/lib/forge/gemini-media-preview-cache';
import { isValidPosterDataUrl } from '@/lib/forge/gemini-omni-protocol';
import type {
  OdinKnowledgeRune,
  OdinTakeAutopsyResult,
} from '@/lib/forge/odin-directory-guardrails';
import type { OdinMotionBlueprint } from '@/lib/forge/odin-motion-blueprints';
import {
  ECONOMY_TIER_BADGE_LABELS,
} from '@/lib/forge/nidavellir-contract';
import {
  evaluateEpisodeEconomyWaterfallSummary,
  platformSlugToTargetModelLabel,
} from '@/lib/forge/odin-platform-registry';
import {
  evaluateSpeechRateForShot,
  splitInternalCutShot,
  type SpeechRateCheckResult,
} from '@/lib/forge/odin-semantic-linter';
import {
  MAGI2_OMNI_CHAR_BUDGET_HARD_CAP,
  SEQUENCE_CHAR_BUDGET_HARD_CAP,
  SEQUENCE_CHAR_BUDGET_TARGET,
  applySequenceLintAutoFix,
  compileFilmstripToSequencePacket,
  evaluateSequenceLintRules,
  fitSequencePromptToCharBudget,
} from '@/lib/forge/odin-sequence-compiler';
import { assembleMasterShotPrompt } from '@/lib/forge/script-breakdown';
import {
  formatR2VaultMegabytes,
  isUnexpiredR2PresignedUrl,
} from '@/lib/forge/r2-vault-contract';
import {
  calculateSequenceSparkCost,
  formatSparkCredits,
} from '@/lib/forge/spark-credit-pricing';
import { dispatchSparkWalletUpdated } from '@/lib/forge/use-spark-wallet';
import {
  BYOK_UPDATED_EVENT,
  getByokHeaderForProvider,
  readBifrostRoutingPreference,
  readDeviceByokVault,
} from '@/lib/storage/byok-vault';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeEpisodePlan,
  ForgeRenderStatus,
  ForgeShotCard,
  ForgeShotType,
  ForgeWorldAsset,
  ShotSequencerRoomProps,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  BifrostRoutingPreference,
  ByokConnectionRecord,
  ByokProviderSlug,
  DeviceByokEntry,
  EconomyWaterfallEvaluation,
  ForgeShotTake,
  OdinDialectPacket,
  OdinPlatformSlug,
  OdinTakeStatus,
  RenderSubmitPayload,
  SequenceBeatTimecode,
  SequenceLintIssue,
  SequenceMacroShotTask,
  SequenceMacroWavePlan,
  SequenceTopologyMode,
  VideoPlatformSlug,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  ImpactFlashMarker,
  ShotSequencerRoomPhase8Extension,
  SilenceGateWindow,
} from '@/lib/types/phase8-finishing-nle.types';
import type { ShotInspectorMicroTab } from '@/lib/types/phase11-ultimate-forge-ui.types';
import type { OdinCounselFocusTarget } from '@/lib/types/phase21-odin-counsel.types';
import type { BifrostBillingMode } from '@/lib/types/spark-credits.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import { AtelierFilmstripBar } from '@/components/studio/forge/AtelierFilmstripBar';
import { FocusedShotInspector } from '@/components/studio/forge/FocusedShotInspector';
import { ShotPlatformBridgeBar } from '@/components/studio/forge/bridge/ShotPlatformBridgeBar';

export interface ShotSequencerRoomExtendedProps
  extends ShotSequencerRoomProps,
    ShotSequencerRoomPhase8Extension {
  seriesSlug?: string;
  creatorHandle?: string;
  takesByShotId?: Record<string, ForgeShotTake[]>;
  selectedShotId?: string | null;
  onSelectShotId?: (shotId: string | null) => void;
  onOpenToolkitDock?: (shotId: string) => void;
  hideHeaderAnimatic?: boolean;
  onGoToWritersRoom?: () => void;
  onOpenShotDialect?: (shotId: string, platform?: OdinPlatformSlug) => void;
  onOpenShotTakeBin?: (shotId: string) => void;
  onOpenByokVault?: () => void;
  onQuickLogLaunchpadTake?: (
    shotId: string,
    packet: OdinDialectPacket
  ) => Promise<void>;
  onCrownWinningTake?: (shotId: string, take: ForgeShotTake) => Promise<void>;
  requestedMicroTab?: {
    shotId: string;
    tab: ShotInspectorMicroTab;
    token: number;
  } | null;
  activeRunes?: OdinKnowledgeRune[];
  motionBlueprints?: OdinMotionBlueprint[];
  seriesGenres?: ReadonlyArray<string>;
  onRuneLearned?: (autopsy: OdinTakeAutopsyResult) => void;
  onOpenOdinDirectory?: () => void;
  onAskOdin?: (focus: OdinCounselFocusTarget) => void;
  sequenceTopologyMode?: SequenceTopologyMode;
  onSequenceTopologyModeChange?: (mode: SequenceTopologyMode) => void;
  onUpdateWorldAsset?: (asset: ForgeWorldAsset) => Promise<void> | void;
  onSequenceTakesUpdated?: (incomingTakes: ForgeShotTake[]) => void;
  onPersistFinishingHints?: (hints: {
    sequenceTopologyMode?: SequenceTopologyMode;
    silenceWindows?: SilenceGateWindow[];
    impactFlashMarkers?: ImpactFlashMarker[];
  }) => void;
  storyLogline?: string;
  episodePlanId?: string | null;
  autoPruneTakes?: boolean;
  onToggleAutoPruneTakes?: (enabled: boolean) => Promise<void> | void;
  onTakeVaultMutated?: (
    updatedTake: ForgeShotTake,
    prunedTakeIds?: string[]
  ) => void;
}

const ECONOMY_WATERFALL_STORAGE_KEY = 'fableforge_economy_waterfall_v1';

const MAGI2_SECTION_HEADERS = [
  'REFERENCE NOTES',
  'OVERVIEW & FORMAT MODE',
  'LIGHT LOGIC',
  'SEQUENCE',
  'PERSISTENT RULES',
] as const;

function parseMagi2FiveBlockSections(
  compiledPrompt: string
): Array<{ title: (typeof MAGI2_SECTION_HEADERS)[number]; body: string }> {
  const sections: Array<{
    title: (typeof MAGI2_SECTION_HEADERS)[number];
    body: string;
  }> = [];
  const lines = compiledPrompt.split('\n');
  let activeTitle: (typeof MAGI2_SECTION_HEADERS)[number] | null = null;
  let buffer: string[] = [];

  const flush = () => {
    if (!activeTitle) return;
    sections.push({
      title: activeTitle,
      body: buffer.join('\n').trim(),
    });
    buffer = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    const matchedHeader = MAGI2_SECTION_HEADERS.find((h) => h === trimmed);
    if (matchedHeader) {
      flush();
      activeTitle = matchedHeader;
      continue;
    }
    if (activeTitle) {
      buffer.push(rawLine);
    }
  }
  flush();
  return sections;
}

const SEQUENCE_TOPOLOGY_OPTIONS: ReadonlyArray<{
  mode: SequenceTopologyMode;
  label: string;
  shortHint: string;
}> = [
  { mode: 'atomic_shots', label: 'Atomic Shots', shortHint: '1 shot = 1 take' },
  { mode: 'single_pass_edl', label: 'One-Take EDL', shortHint: 'Seedance 15–30s' },
  { mode: 'magi2_omni_edl', label: 'MAGI-2 Omni (30s)', shortHint: '5-block LIGHT LOGIC' },
  { mode: 'kling_multi_prompt', label: 'Kling Multi-Shot', shortHint: 'Kling 15–45s' },
  { mode: 'auto_chain_macro', label: 'Auto-Chain Macro', shortHint: '2-slot waves' },
];

type MacroShotTaskState = {
  status: 'queued' | 'dispatching' | 'rendering' | 'succeeded' | 'failed';
  takeId?: string;
  error?: string;
};

interface SequenceRenderApiResponse {
  ok?: boolean;
  mode?: SequenceTopologyMode;
  takeId?: string | null;
  providerJobId?: string | null;
  take?: ForgeShotTake | null;
  billingMode?: BifrostBillingMode;
  beatTimecodes?: SequenceBeatTimecode[];
  macroWavePlan?: SequenceMacroWavePlan | null;
  wavePlan?: SequenceMacroWavePlan | null;
  silenceWindows?: SilenceGateWindow[];
  impactFlashMarkers?: ImpactFlashMarker[];
  migration0021Required?: boolean;
  error?: string;
}

interface AtomicRenderApiResponse {
  ok?: boolean;
  take?: ForgeShotTake | null;
  takeId?: string | null;
  error?: string;
}

interface RenderStatusApiResponse {
  ok?: boolean;
  take?: ForgeShotTake | null;
  status?: OdinTakeStatus;
  preview_video_url?: string | null;
  preview_expires_at?: string | null;
  error_message?: string | null;
  updated_at?: string;
  error?: string;
}

const GUIDED_MODE_MAX_SHOTS = 6;
const SPROCKET_SLOTS = [0, 1, 2, 3, 4, 5, 6] as const;

const SHOT_TYPE_OPTIONS: ReadonlyArray<{ value: ForgeShotType; label: string }> = [
  { value: 'establishing', label: 'Establishing' },
  { value: 'wide', label: 'Wide' },
  { value: 'medium', label: 'Medium' },
  { value: 'two_shot', label: 'Two-Shot' },
  { value: 'medium_close_up', label: 'Medium Close-Up' },
  { value: 'close_up', label: 'Close-Up' },
  { value: 'extreme_close_up', label: 'Extreme Close-Up' },
  { value: 'insert', label: 'Insert' },
  { value: 'over_shoulder', label: 'Over-the-Shoulder' },
  { value: 'pov', label: 'POV' },
];

const CAMERA_MOTION_OPTIONS: ReadonlyArray<{ value: ForgeCameraMotion; label: string }> = [
  { value: 'static', label: 'Static' },
  { value: 'slow_push_in', label: 'Slow Push In' },
  { value: 'pull_back', label: 'Pull Back' },
  { value: 'pan_left', label: 'Pan Left' },
  { value: 'pan_right', label: 'Pan Right' },
  { value: 'tracking_dolly', label: 'Tracking Dolly' },
  { value: 'handheld', label: 'Handheld' },
  { value: 'crane_up', label: 'Crane Up' },
  { value: 'whip_pan', label: 'Whip Pan' },
];

const ASPECT_RATIO_OPTIONS: ReadonlyArray<AspectRatio> = [
  '2.35:1',
  '16:9',
  '4:3',
  '9:16',
  '1:1',
];

const RENDER_STATUS_OPTIONS: ReadonlyArray<{ value: ForgeRenderStatus; label: string }> = [
  { value: 'planned', label: 'Planned' },
  { value: 'keyframed', label: 'Keyframed' },
  { value: 'rendered', label: 'Rendered' },
  { value: 'locked', label: 'Locked' },
];

const TARGET_ENGINES: ReadonlyArray<string> = [
  'Kling',
  'Higgsfield',
  'Veo',
  'Runway',
  'Luma',
  'ComfyUI / Flux',
  'Midjourney',
  'ElevenLabs',
];

function isExternalEmbedTake(
  take: Pick<ForgeShotTake, 'embed_provider' | 'embed_external_id'>
): boolean {
  return Boolean(take.embed_provider && take.embed_external_id);
}

function createShotUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `shot-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function formatEpisodePlanCode(plan: ForgeEpisodePlan): string {
  return `S${String(plan.season_number).padStart(2, '0')}E${String(plan.episode_number).padStart(2, '0')}`;
}

function clampDurationSeconds(raw: string): number {
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return 4;
  const clamped = Math.min(120, Math.max(0.5, parsed));
  return Math.round(clamped * 2) / 2;
}

function buildShotsSignature(shots: ReadonlyArray<ForgeShotCard>): string {
  return JSON.stringify(
    shots.map((s) => ({
      id: s.id,
      episode_plan_id: s.episode_plan_id,
      shot_number: s.shot_number,
      scene_slugline: s.scene_slugline,
      shot_type: s.shot_type,
      camera_motion: s.camera_motion,
      aspect_ratio: s.aspect_ratio,
      duration_seconds: s.duration_seconds,
      target_model: s.target_model,
      visual_prompt: s.visual_prompt,
      negative_prompt: s.negative_prompt,
      seed_used: s.seed_used,
      sampler_cfg: s.sampler_cfg,
      dialogue_line: s.dialogue_line,
      speaker_name: s.speaker_name,
      sfx_ambient_note: s.sfx_ambient_note,
      first_frame_url: s.first_frame_url,
      last_frame_url: s.last_frame_url,
      links_from_prev_end_frame: s.links_from_prev_end_frame,
      character_asset_ids: s.character_asset_ids,
      wardrobe_variant_label: s.wardrobe_variant_label,
      character_state_map: s.character_state_map ?? {},
      dialogue_delivery_mode: s.dialogue_delivery_mode ?? 'lip_sync',
      prompt_density_mode: s.prompt_density_mode ?? 'auto',
      motion_blueprint_slug: s.motion_blueprint_slug ?? null,
      tempo_pacing: s.tempo_pacing ?? 'balanced',
      beat_role: s.beat_role ?? 'standard',
      cut_rhythm_seconds: s.cut_rhythm_seconds ?? null,
      extreme_angle_preset: s.extreme_angle_preset ?? null,
      lock_snapback_end_frame: Boolean(s.lock_snapback_end_frame),
      location_asset_id: s.location_asset_id,
      lens_asset_id: s.lens_asset_id,
      human_craft_note: s.human_craft_note,
      render_status: s.render_status,
    }))
  );
}

function matchTargetModelFromPng(
  parsed: ParsedPngMetadata,
  fallbackModel: string
): string {
  const modelText = (parsed.model ?? '').toLowerCase();
  if (modelText.includes('kling')) return 'Kling';
  if (modelText.includes('higgs')) return 'Higgsfield';
  if (modelText.includes('veo')) return 'Veo';
  if (modelText.includes('runway')) return 'Runway';
  if (modelText.includes('luma')) return 'Luma';
  if (modelText.includes('midjourney')) return 'Midjourney';
  if (modelText.includes('eleven')) return 'ElevenLabs';
  if (
    modelText.includes('flux') ||
    modelText.includes('comfy') ||
    modelText.includes('sdxl') ||
    modelText.includes('sd3') ||
    modelText.includes('pony') ||
    modelText.includes('illustrious') ||
    modelText.includes('safetensors') ||
    modelText.includes('ckpt') ||
    parsed.source === 'comfyui' ||
    parsed.source === 'automatic1111'
  ) {
    return 'ComfyUI / Flux';
  }
  return fallbackModel || 'ComfyUI / Flux';
}

function formatSamplerCfgFromPng(parsed: ParsedPngMetadata): string | null {
  const tokens = [
    parsed.sampler?.trim() ?? '',
    typeof parsed.steps === 'number' ? `${parsed.steps} steps` : '',
    typeof parsed.cfg === 'number' ? `CFG ${parsed.cfg}` : '',
  ].filter(Boolean);
  return tokens.length > 0 ? tokens.join(' · ') : null;
}

function getRenderStatusBadgeClass(status: ForgeRenderStatus): string {
  switch (status) {
    case 'locked':
      return 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]';
    case 'rendered':
      return 'border-[#191817] bg-[#191817] text-[#FAF9F6]';
    case 'keyframed':
      return 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]';
    case 'planned':
    default:
      return 'border-[#DCD9D0] bg-[#F1EFEA] text-[#57534E]';
  }
}

const CONNECTED_ENGINE_PRIORITY: ReadonlyArray<VideoPlatformSlug> = [
  'seedance',
  'veo',
  'kling',
  'runway',
  'luma',
  'higgsfield',
  'hailuo',
  'comfyui',
];

function createNewShotCard(
  seriesId: string,
  plan: ForgeEpisodePlan,
  shotNumber: number,
  prevShot: ForgeShotCard | undefined,
  defaultLensAssetId: string | null,
  connectedOdinModelLabel: string | null
): ForgeShotCard {
  const now = new Date().toISOString();
  return {
    id: createShotUuid(),
    episode_plan_id: plan.id,
    series_id: seriesId,
    shot_number: shotNumber,
    scene_slugline: prevShot?.scene_slugline || 'INT. SCENE 01 — NIGHT',
    shot_type: shotNumber === 1 ? 'establishing' : 'medium',
    camera_motion: shotNumber === 1 ? 'slow_push_in' : 'static',
    aspect_ratio: prevShot?.aspect_ratio ?? plan.target_aspect_ratio,
    duration_seconds: prevShot?.duration_seconds ?? 5,
    target_model: prevShot?.target_model || connectedOdinModelLabel || 'Kling',
    visual_prompt: '',
    negative_prompt:
      prevShot?.negative_prompt ||
      'blurry, low contrast, watermark, frame border, extra limbs',
    seed_used: prevShot?.seed_used ?? null,
    sampler_cfg: null,
    dialogue_line: '',
    speaker_name: '',
    sfx_ambient_note: '',
    first_frame_url: null,
    last_frame_url: null,
    links_from_prev_end_frame: false,
    character_asset_ids: [],
    wardrobe_variant_label: null,
    character_state_map: {},
    dialogue_delivery_mode: prevShot?.dialogue_delivery_mode ?? 'lip_sync',
    prompt_density_mode: prevShot?.prompt_density_mode ?? 'auto',
    motion_blueprint_slug: null,
    tempo_pacing: prevShot?.tempo_pacing ?? 'balanced',
    location_asset_id: prevShot?.location_asset_id ?? null,
    lens_asset_id: prevShot?.lens_asset_id ?? defaultLensAssetId,
    human_craft_note: '',
    render_status: 'planned',
    created_at: now,
    updated_at: now,
  };
}

interface FramePreviewBoxProps {
  label: string;
  url: string | null;
  alt: string;
  emptyCaption: string;
  onChange: (nextUrl: string | null) => void;
}

function FramePreviewBox({
  label,
  url,
  alt,
  emptyCaption,
  onChange,
}: FramePreviewBoxProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const trimmed = url?.trim() ?? '';
  const validUrl = isSafeExternalHttpUrl(trimmed) ? trimmed : null;
  const hasInvalidNonEmptyUrl = trimmed.length > 0 && !validUrl;
  const showImage = Boolean(validUrl && failedUrl !== validUrl);

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
          {label}
        </span>
        {trimmed.length > 0 && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-full px-2.5 text-[11px] font-medium text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors"
            aria-label={`Clear ${label}`}
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        )}
      </div>

      <div className="rounded-xl bg-[#ECEAE4] p-1">
        <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-[#161514] flex items-center justify-center">
          {showImage && validUrl ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={validUrl}
              alt={alt}
              loading="lazy"
              onError={() => setFailedUrl(validUrl)}
              className="h-full w-full object-contain"
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-1.5 px-4 text-center">
              <ImageIcon className="h-5 w-5 text-[#FAF9F6]/45" aria-hidden="true" />
              <span className="text-[11px] font-medium text-[#FAF9F6]/70">
                {validUrl && failedUrl === validUrl
                  ? 'External frame failed to load'
                  : emptyCaption}
              </span>
            </div>
          )}
        </div>
      </div>

      <label className="block">
        <span className="sr-only">{label} URL</span>
        <input
          type="url"
          value={url ?? ''}
          onChange={(e) => {
            const val = e.target.value;
            setFailedUrl(null);
            onChange(val.trim() === '' ? null : val);
          }}
          placeholder="https://... external keyframe URL"
          className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
        />
      </label>

      {hasInvalidNonEmptyUrl && (
        <p className="text-[11px] font-medium text-[#A63A22]">
          Enter a valid http:// or https:// image URL.
        </p>
      )}
    </div>
  );
}

interface ShotCardItemProps {
  shot: ForgeShotCard;
  seriesSlug: string;
  creatorHandle: string;
  index: number;
  totalShots: number;
  characters: ForgeWorldAsset[];
  locations: ForgeWorldAsset[];
  lenses: ForgeWorldAsset[];
  takesForShot: ForgeShotTake[];
  blockedAnnotationCount: number;
  canDuplicate: boolean;
  waterfallEvaluation?: EconomyWaterfallEvaluation | null;
  speechRateCheck?: SpeechRateCheckResult | null;
  onAutoFitDuration?: (recommendedDurationSeconds: number) => void;
  onUpdate: (updated: ForgeShotCard) => void;
  onMove: (direction: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onOpenKeyframeCanvas?: () => void;
  onOpenDialectInspector: (platform?: OdinPlatformSlug) => void;
  onQuickLogLaunchpadTake: (packet: OdinDialectPacket) => Promise<void>;
  onOpenTakeBin: () => void;
}

function ShotCardItem({
  shot,
  seriesSlug,
  creatorHandle,
  index,
  totalShots,
  characters,
  locations,
  lenses,
  takesForShot,
  blockedAnnotationCount,
  canDuplicate,
  waterfallEvaluation = null,
  speechRateCheck = null,
  onAutoFitDuration,
  onUpdate,
  onMove,
  onDuplicate,
  onDelete,
  onOpenKeyframeCanvas,
  onOpenDialectInspector,
  onQuickLogLaunchpadTake,
  onOpenTakeBin,
}: ShotCardItemProps) {
  const [durationDraft, setDurationDraft] = useState<string>(
    String(shot.duration_seconds)
  );
  const [dropActive, setDropActive] = useState(false);
  const [parsingPng, setParsingPng] = useState(false);
  const [pngFeedback, setPngFeedback] = useState<{
    tone: 'sage' | 'error';
    message: string;
  } | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [appliedPrompt, setAppliedPrompt] = useState(false);
  const pngInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDurationDraft(String(shot.duration_seconds));
  }, [shot.duration_seconds]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      if (applyTimerRef.current) {
        clearTimeout(applyTimerRef.current);
      }
    };
  }, []);

  const patchShot = (patch: Partial<ForgeShotCard>) => {
    onUpdate({
      ...shot,
      ...patch,
      updated_at: new Date().toISOString(),
    });
  };

  const selectedCharacters = useMemo(
    () => characters.filter((c) => shot.character_asset_ids.includes(c.id)),
    [characters, shot.character_asset_ids]
  );

  const selectedLocation = useMemo(
    () => locations.find((l) => l.id === shot.location_asset_id) ?? null,
    [locations, shot.location_asset_id]
  );

  const selectedLens = useMemo(
    () => lenses.find((l) => l.id === shot.lens_asset_id) ?? null,
    [lenses, shot.lens_asset_id]
  );

  const wardrobeOptions = useMemo(() => {
    const items: Array<{ label: string; hint: string }> = [];
    const seen = new Set<string>();
    for (const char of selectedCharacters) {
      for (const variant of char.state_variants) {
        const cleanLabel = variant.label.trim();
        if (!cleanLabel) continue;
        const key = cleanLabel.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        items.push({
          label: cleanLabel,
          hint: variant.episodeRange
            ? `${char.name} · ${variant.episodeRange}`
            : char.name,
        });
      }
    }
    return items;
  }, [selectedCharacters]);

  const assembledPrompt = useMemo(
    () =>
      assembleMasterShotPrompt({
        shot,
        characters: selectedCharacters,
        location: selectedLocation,
        lensLut: selectedLens,
      }),
    [shot, selectedCharacters, selectedLocation, selectedLens]
  );

  const engineOptions = useMemo(() => {
    if (
      shot.target_model &&
      !TARGET_ENGINES.includes(shot.target_model)
    ) {
      return [...TARGET_ENGINES, shot.target_model];
    }
    return TARGET_ENGINES;
  }, [shot.target_model]);

  const handleToggleCharacter = (charId: string) => {
    const exists = shot.character_asset_ids.includes(charId);
    const nextIds = exists
      ? shot.character_asset_ids.filter((id) => id !== charId)
      : [...shot.character_asset_ids, charId];
    patchShot({ character_asset_ids: nextIds });
  };

  const handlePngIntakeFile = async (file: File) => {
    setPngFeedback(null);
    if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') {
      setPngFeedback({
        tone: 'error',
        message: 'Choose a .png image exported from ComfyUI or Automatic1111.',
      });
      return;
    }

    setParsingPng(true);
    try {
      const parsed = await parseComfyPngFile(file);
      if (!parsed) {
        setPngFeedback({
          tone: 'error',
          message: `No ComfyUI or A1111 prompt metadata found inside "${file.name}".`,
        });
        return;
      }

      const samplerCfg = formatSamplerCfgFromPng(parsed);
      const matchedModel = matchTargetModelFromPng(parsed, shot.target_model);

      patchShot({
        visual_prompt: parsed.positivePrompt.trim() || shot.visual_prompt,
        negative_prompt: parsed.negativePrompt?.trim() || shot.negative_prompt,
        seed_used: parsed.seed?.trim() || shot.seed_used,
        sampler_cfg: samplerCfg ?? shot.sampler_cfg,
        target_model: matchedModel,
      });

      const summaryParts = [
        parsed.source === 'comfyui'
          ? 'ComfyUI'
          : parsed.source === 'automatic1111'
            ? 'A1111'
            : 'PNG',
        parsed.seed ? `Seed ${parsed.seed}` : null,
        samplerCfg,
        `Engine -> ${matchedModel}`,
      ].filter(Boolean);

      setPngFeedback({
        tone: 'sage',
        message: `Auto-filled from "${file.name}" (${summaryParts.join(' · ')}).`,
      });
    } catch (err) {
      console.warn('[ShotSequencerRoom] PNG parse error:', err);
      setPngFeedback({
        tone: 'error',
        message: `Could not read metadata from "${file.name}".`,
      });
    } finally {
      setParsingPng(false);
    }
  };

  const handleDropPng = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDropActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      await handlePngIntakeFile(file);
    }
  };

  const handleCopyPrompt = async () => {
    const payload = assembledPrompt.negativePrompt
      ? `${assembledPrompt.positivePrompt}\n\nNegative: ${assembledPrompt.negativePrompt}`
      : assembledPrompt.positivePrompt;

    try {
      await navigator.clipboard.writeText(payload);
      setCopiedPrompt(true);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = setTimeout(() => setCopiedPrompt(false), 2000);
    } catch (err) {
      console.warn('[ShotSequencerRoom] Clipboard copy failed:', err);
    }
  };

  const handleApplyAssembledPrompt = () => {
    patchShot({
      visual_prompt: assembledPrompt.positivePrompt,
      negative_prompt:
        assembledPrompt.negativePrompt || shot.negative_prompt,
    });
    setAppliedPrompt(true);
    if (applyTimerRef.current) {
      clearTimeout(applyTimerRef.current);
    }
    applyTimerRef.current = setTimeout(() => setAppliedPrompt(false), 2000);
  };

  const shotLabel = `Sh. ${String(index + 1).padStart(2, '0')}`;

  return (
    <article
      aria-label={`Shot ${index + 1}`}
      className="rounded-2xl border border-[#E2DFD7] bg-white overflow-hidden shadow-[0_6px_24px_rgba(25,24,23,0.05)]"
    >
      {/* 35mm Filmstrip Header Band */}
      <div className="border-b border-[#E2DFD7] bg-[#ECE9E1] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:gap-3">
          {/* 7 Sprocket Cutouts */}
          <div className="hidden sm:flex items-center gap-1" aria-hidden="true">
            {SPROCKET_SLOTS.map((slot) => (
              <span
                key={slot}
                className="h-[5px] w-[4px] rounded-[1px] bg-[#DCD9D0] ring-1 ring-[#191817]/10"
              />
            ))}
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#191817] px-3 py-1 text-xs font-semibold tabular-nums text-[#FAF9F6]">
            <Film className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
            {shotLabel}
          </span>

          <span
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold capitalize ${getRenderStatusBadgeClass(shot.render_status)}`}
          >
            {shot.render_status}
          </span>

          {blockedAnnotationCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
              <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>Blocked ({blockedAnnotationCount})</span>
            </span>
          )}

          <span className="min-w-0 break-words text-xs font-medium tabular-nums text-[#6E6A63]">
            {shot.duration_seconds}s · {shot.aspect_ratio} · {shot.target_model}
          </span>

          {waterfallEvaluation && (
            <span
              title={waterfallEvaluation.rationale}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                waterfallEvaluation.tier === 0 || waterfallEvaluation.tier === 1
                  ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'bg-[#FBF1EE] text-[#A63A22]'
              }`}
            >
              <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>
                {ECONOMY_TIER_BADGE_LABELS[waterfallEvaluation.tier] ??
                  waterfallEvaluation.badgeLabel}
              </span>
            </span>
          )}

          {speechRateCheck && speechRateCheck.severity !== 'ok' && onAutoFitDuration && (
            <button
              type="button"
              onClick={() =>
                onAutoFitDuration(speechRateCheck.recommendedDurationSeconds)
              }
              className="inline-flex min-h-[44px] items-center gap-1 whitespace-nowrap rounded-full border border-[#C84B31]/35 bg-[#F9ECE8] px-3 text-[11px] font-semibold tabular-nums text-[#A63A22] hover:bg-[#F3DDD6] transition-colors"
            >
              <span>
                Auto-Fit Duration ({speechRateCheck.recommendedDurationSeconds}s)
              </span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenKeyframeCanvas?.()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/35 bg-white px-3.5 text-xs font-semibold text-[#191817] hover:border-[#C84B31] hover:bg-[#F9ECE8] transition-colors"
          >
            <Crosshair className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
            <span>Frame &amp; Block</span>
          </button>

          <button
            type="button"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            aria-label={`Move ${shotLabel} up`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#F1EFEA] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ArrowUp className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={index === totalShots - 1}
            onClick={() => onMove(1)}
            aria-label={`Move ${shotLabel} down`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#F1EFEA] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <ArrowDown className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            disabled={!canDuplicate}
            onClick={onDuplicate}
            title={
              canDuplicate
                ? `Duplicate ${shotLabel}`
                : 'Guided Mode is limited to 6 shots per episode'
            }
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#F1EFEA] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Duplicate</span>
          </button>

          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete ${shotLabel}`}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-white text-[#A63A22] hover:bg-[#F9ECE8] transition-colors"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="p-4 sm:p-5 space-y-5">
        {/* Core Shot Specification Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 min-w-0">
          <label className="sm:col-span-2 block min-w-0 space-y-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              Scene Slugline
            </span>
            <input
              type="text"
              value={shot.scene_slugline}
              onChange={(e) => patchShot({ scene_slugline: e.target.value })}
              placeholder="INT. RAINY ALLEY — NIGHT"
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-medium text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
            />
          </label>

          <label className="block min-w-0 space-y-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              Shot Type
            </span>
            <select
              value={shot.shot_type}
              onChange={(e) =>
                patchShot({ shot_type: e.target.value as ForgeShotType })
              }
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
            >
              {SHOT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block min-w-0 space-y-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              Camera Motion
            </span>
            <select
              value={shot.camera_motion}
              onChange={(e) =>
                patchShot({ camera_motion: e.target.value as ForgeCameraMotion })
              }
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
            >
              {CAMERA_MOTION_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2 min-w-0">
            <label className="block min-w-0 space-y-1">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Ratio
              </span>
              <select
                value={shot.aspect_ratio}
                onChange={(e) =>
                  patchShot({ aspect_ratio: e.target.value as AspectRatio })
                }
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-2.5 text-base sm:text-sm font-medium tabular-nums text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                {ASPECT_RATIO_OPTIONS.map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio}
                  </option>
                ))}
              </select>
            </label>

            <label className="block min-w-0 space-y-1">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Duration (s)
              </span>
              <input
                type="number"
                min={0.5}
                max={120}
                step={0.5}
                value={durationDraft}
                onChange={(e) => {
                  const val = e.target.value;
                  setDurationDraft(val);
                  const parsed = Number.parseFloat(val);
                  if (Number.isFinite(parsed) && parsed >= 0.5 && parsed <= 120) {
                    patchShot({ duration_seconds: Math.round(parsed * 2) / 2 });
                  }
                }}
                onBlur={() => {
                  const nextDuration = clampDurationSeconds(durationDraft);
                  setDurationDraft(String(nextDuration));
                  if (nextDuration !== shot.duration_seconds) {
                    patchShot({ duration_seconds: nextDuration });
                  }
                }}
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-2.5 text-base sm:text-sm font-semibold tabular-nums text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          <label className="block min-w-0 space-y-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              Render Status
            </span>
            <select
              value={shot.render_status}
              onChange={(e) =>
                patchShot({ render_status: e.target.value as ForgeRenderStatus })
              }
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
            >
              {RENDER_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Target Engine Pill Selector */}
        <div className="space-y-1.5">
          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
            Target Generation Engine
          </span>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Target engine for ${shotLabel}`}>
            {engineOptions.map((engine) => {
              const isSelected = shot.target_model === engine;
              return (
                <button
                  key={engine}
                  type="button"
                  onClick={() => patchShot({ target_model: engine })}
                  className={`inline-flex min-h-[44px] items-center rounded-full px-3.5 text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'bg-[#191817] text-[#FAF9F6]'
                      : 'border border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                  }`}
                >
                  {engine}
                </button>
              );
            })}
          </div>
        </div>

        {/* Frame-First Preview Strip & Per-Shot ComfyUI PNG Dropzone */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-1">
          <FramePreviewBox
            label="First Frame Keyframe"
            url={shot.first_frame_url}
            alt={`${shotLabel} first frame preview`}
            emptyCaption="No First Frame URL (storyboard slate active in animatic)"
            onChange={(nextUrl) => patchShot({ first_frame_url: nextUrl })}
          />

          <FramePreviewBox
            label="Last Frame Keyframe"
            url={shot.last_frame_url}
            alt={`${shotLabel} last frame preview`}
            emptyCaption="Add end-frame URL to anchor match-cut continuity"
            onChange={(nextUrl) => patchShot({ last_frame_url: nextUrl })}
          />

          {/* Per-Shot ComfyUI / A1111 PNG Intake Dropzone */}
          <div className="space-y-2">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              ComfyUI / A1111 PNG Dropzone
            </span>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDropActive(true);
              }}
              onDragLeave={() => setDropActive(false)}
              onDrop={handleDropPng}
              className={`flex min-h-[164px] flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed p-4 text-center transition-colors ${
                dropActive
                  ? 'border-[#C84B31] bg-[#F9ECE8]'
                  : 'border-[#DCD9D0] bg-[#F1EFEA] hover:border-[#191817]/40'
              }`}
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white border border-[#E2DFD7] text-[#191817]">
                <Upload className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-[#191817]">
                  {parsingPng ? 'Reading PNG workflow chunks...' : 'Drop rendered .png frame'}
                </p>
                <p className="text-[11px] text-[#6E6A63] leading-relaxed">
                  Extracts positive/negative prompt, seed, sampler/CFG &amp; engine locally
                </p>
              </div>
              <input
                ref={pngInputRef}
                type="file"
                accept="image/png"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) {
                    await handlePngIntakeFile(file);
                  }
                }}
                className="hidden"
              />
              <button
                type="button"
                disabled={parsingPng}
                onClick={() => pngInputRef.current?.click()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Select ComfyUI / A1111 PNG</span>
              </button>
            </div>

            {pngFeedback && (
              <div
                role={pngFeedback.tone === 'error' ? 'alert' : 'status'}
                className={`flex items-start gap-2 rounded-xl border p-2.5 text-[11px] ${
                  pngFeedback.tone === 'sage'
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                }`}
              >
                {pngFeedback.tone === 'sage' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{pngFeedback.message}</span>
              </div>
            )}
          </div>
        </div>

        {/* World Vault Taggers */}
        <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 sm:p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#191817]">
              <Users className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
              World Vault Continuity Taggers
            </span>
            <span className="text-[11px] text-[#6E6A63] tabular-nums">
              {selectedCharacters.length} character(s) ·{' '}
              {selectedLocation ? selectedLocation.name : 'No location plate'} ·{' '}
              {selectedLens ? selectedLens.name : 'Default optics'}
            </span>
          </div>

          {/* Multi-select Character Chips */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[#6E6A63]">
              Characters in Frame
            </span>
            {characters.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {characters.map((char) => {
                  const active = shot.character_asset_ids.includes(char.id);
                  return (
                    <button
                      key={char.id}
                      type="button"
                      onClick={() => handleToggleCharacter(char.id)}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                        active
                          ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                          : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      {active && <Check className="h-3.5 w-3.5 text-[#FAF9F6]" aria-hidden="true" />}
                      <span>{char.name}</span>
                      {char.role_tag && (
                        <span className={active ? 'text-[#FAF9F6]/70' : 'text-[#57534E]'}>
                          ({char.role_tag})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#6E6A63]">
                No character assets in World Vault yet. Add characters in World to lock seeds across shots.
              </p>
            )}
          </div>

          {/* Wardrobe Variant, Location Plate & Virtual Lens Dropdowns */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
            <label className="block min-w-0 space-y-1">
              <span className="block text-[11px] font-medium text-[#6E6A63]">
                Character State / Wardrobe Variant
              </span>
              <select
                value={shot.wardrobe_variant_label ?? ''}
                onChange={(e) =>
                  patchShot({
                    wardrobe_variant_label: e.target.value ? e.target.value : null,
                  })
                }
                disabled={selectedCharacters.length === 0 && !shot.wardrobe_variant_label}
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:outline-none disabled:opacity-60"
              >
                <option value="">
                  {selectedCharacters.length === 0
                    ? 'Select a character first...'
                    : wardrobeOptions.length === 0
                      ? 'Base Look (no variants defined)'
                      : 'Base Look (default appearance)'}
                </option>
                {wardrobeOptions.map((opt) => (
                  <option key={opt.label} value={opt.label}>
                    {opt.label} — {opt.hint}
                  </option>
                ))}
                {shot.wardrobe_variant_label &&
                  !wardrobeOptions.some(
                    (v) =>
                      v.label.toLowerCase() ===
                      shot.wardrobe_variant_label?.toLowerCase()
                  ) && (
                    <option value={shot.wardrobe_variant_label}>
                      {shot.wardrobe_variant_label} (Saved Variant)
                    </option>
                  )}
              </select>
            </label>

            <label className="block min-w-0 space-y-1">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6A63]">
                <MapPin className="h-3 w-3" aria-hidden="true" />
                Location Plate
              </span>
              <select
                value={shot.location_asset_id ?? ''}
                onChange={(e) =>
                  patchShot({
                    location_asset_id: e.target.value ? e.target.value : null,
                  })
                }
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:outline-none"
              >
                <option value="">Unassigned / Freeform Setting</option>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name}
                    {loc.role_tag ? ` (${loc.role_tag})` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="block min-w-0 space-y-1">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6A63]">
                <Camera className="h-3 w-3" aria-hidden="true" />
                Virtual Lens &amp; Color LUT
              </span>
              <select
                value={shot.lens_asset_id ?? ''}
                onChange={(e) =>
                  patchShot({
                    lens_asset_id: e.target.value ? e.target.value : null,
                  })
                }
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:outline-none"
              >
                <option value="">Default Optics / Unassigned</option>
                {lenses.map((lens) => (
                  <option key={lens.id} value={lens.id}>
                    {lens.name}
                    {lens.camera_lut_rules.lensStock
                      ? ` · ${lens.camera_lut_rules.lensStock}`
                      : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>

        {/* Visual Prompt, Negative Prompt, Seed & Sampler */}
        <div className="space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 min-w-0">
            <label className="lg:col-span-2 block min-w-0 space-y-1">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Shot Visual Prompt / Blocking Action
              </span>
              <textarea
                rows={3}
                value={shot.visual_prompt}
                onChange={(e) => patchShot({ visual_prompt: e.target.value })}
                placeholder="Describe subject action, lighting beat, and spatial composition for this shot..."
                className="w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] p-3 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </label>

            <div className="space-y-3 min-w-0">
              <label className="block min-w-0 space-y-1">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  Seed Used
                </span>
                <input
                  type="text"
                  value={shot.seed_used ?? ''}
                  onChange={(e) =>
                    patchShot({
                      seed_used: e.target.value.trim() ? e.target.value : null,
                    })
                  }
                  placeholder="e.g. 384920194"
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <label className="block min-w-0 space-y-1">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  Sampler / Steps / CFG
                </span>
                <input
                  type="text"
                  value={shot.sampler_cfg ?? ''}
                  onChange={(e) =>
                    patchShot({
                      sampler_cfg: e.target.value.trim() ? e.target.value : null,
                    })
                  }
                  placeholder="e.g. euler · 24 steps · CFG 5.5"
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>
            </div>
          </div>

          <label className="block min-w-0 space-y-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              Negative Prompt
            </span>
            <input
              type="text"
              value={shot.negative_prompt}
              onChange={(e) => patchShot({ negative_prompt: e.target.value })}
              placeholder="blurry, low contrast, watermark, frame border, extra limbs"
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#57534E] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:text-[#191817] focus:outline-none"
            />
          </label>
        </div>

        {/* 1-Click Master Prompt Assembler */}
        <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Wand2 className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
              <span className="font-serif text-sm font-medium text-[#191817]">
                1-Click Master Prompt Assembler
              </span>
            </div>
            <span className="rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-[#6E6A63]">
              {assembledPrompt.continuityHeader}
            </span>
          </div>

          <div className="rounded-xl border border-[#E2DFD7] bg-white p-3 space-y-2">
            <p className="text-xs leading-relaxed text-[#191817]">
              {assembledPrompt.positivePrompt}
            </p>
            {assembledPrompt.negativePrompt && (
              <p className="border-t border-[#E2DFD7] pt-2 text-[11px] leading-relaxed text-[#6E6A63]">
                <span className="font-semibold text-[#191817]">Negative: </span>
                {assembledPrompt.negativePrompt}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              {copiedPrompt ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#FAF9F6]" aria-hidden="true" />
                  <span>Copied for {shot.target_model}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copy Prompt for {shot.target_model}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleApplyAssembledPrompt}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              {appliedPrompt ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                  <span>Applied to Shot Prompt</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  <span>Apply Assembled Text to Shot Prompt</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Dialogue, SFX & USCO Craft Provenance */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 min-w-0">
          <label className="block min-w-0 space-y-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              Speaker Name
            </span>
            <input
              type="text"
              value={shot.speaker_name}
              onChange={(e) => patchShot({ speaker_name: e.target.value })}
              placeholder="e.g. KAI"
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-medium text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
            />
          </label>

          <label className="sm:col-span-2 block min-w-0 space-y-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              Dialogue Line
            </span>
            <input
              type="text"
              value={shot.dialogue_line}
              onChange={(e) => patchShot({ dialogue_line: e.target.value })}
              placeholder="Spoken line rendered in Animatic subtitle overlay..."
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 min-w-0">
          <label className="block min-w-0 space-y-1">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              SFX &amp; Ambient Audio Cue
            </span>
            <input
              type="text"
              value={shot.sfx_ambient_note}
              onChange={(e) => patchShot({ sfx_ambient_note: e.target.value })}
              placeholder="e.g. Sub-bass hum, rain hiss on glass"
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
            />
          </label>

          <label className="block min-w-0 space-y-1">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#3B6E5C]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Human Craft &amp; Edit Decision Note for USCO Provenance
            </span>
            <input
              type="text"
              value={shot.human_craft_note}
              onChange={(e) => patchShot({ human_craft_note: e.target.value })}
              placeholder="Document manual keyframe paint-over, timing trim, or compositing choice..."
              className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/50 px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#3B6E5C] focus:bg-white focus:outline-none"
            />
          </label>
        </div>

        {/* Phase 6: Eye of Odin Platform Bridge Bar & Take Bin Trigger */}
        <ShotPlatformBridgeBar
          shot={shot}
          seriesSlug={seriesSlug}
          creatorHandle={creatorHandle}
          characters={selectedCharacters}
          location={selectedLocation}
          lensLut={selectedLens}
          takesForShot={takesForShot}
          onAdoptTargetModel={(targetModelLabel) =>
            patchShot({ target_model: targetModelLabel })
          }
          onOpenDialectInspector={onOpenDialectInspector}
          onQuickLogLaunchpadTake={onQuickLogLaunchpadTake}
          onOpenTakeBin={onOpenTakeBin}
        />
      </div>
    </article>
  );
}

export function ShotSequencerRoom({
  seriesId,
  seriesSlug = '',
  creatorHandle = '',
  episodePlans,
  selectedEpisodePlanId,
  shotCards,
  worldAssets,
  takesByShotId = {},
  editDecisionsByShotId,
  selectedShotId,
  onSelectShotId,
  onOpenToolkitDock,
  hideHeaderAnimatic = false,
  onGoToWritersRoom,
  canUseAdvancedForge,
  busyAction,
  onSaveShotsForEpisode,
  onOpenAnimatic,
  onOpenKeyframeCanvas,
  onOpenShotDialect,
  onOpenShotTakeBin,
  onOpenByokVault,
  onQuickLogLaunchpadTake,
  onCrownWinningTake,
  requestedMicroTab = null,
  activeRunes,
  motionBlueprints,
  seriesGenres,
  onRuneLearned,
  onOpenOdinDirectory,
  onAskOdin,
  sequenceTopologyMode,
  onSequenceTopologyModeChange,
  onUpdateWorldAsset,
  onSequenceTakesUpdated,
  onPersistFinishingHints,
  storyLogline,
  episodePlanId,
  autoPruneTakes,
  onToggleAutoPruneTakes,
  onTakeVaultMutated,
}: ShotSequencerRoomExtendedProps) {
  const orderedPlans = useMemo(
    () =>
      episodePlans
        .slice()
        .sort(
          (a, b) =>
            a.season_number - b.season_number ||
            a.episode_number - b.episode_number
        ),
    [episodePlans]
  );

  const activePlan = useMemo(
    () =>
      orderedPlans.find((p) => p.id === selectedEpisodePlanId) ??
      orderedPlans[0] ??
      null,
    [orderedPlans, selectedEpisodePlanId]
  );

  const upstreamEpisodeShots = useMemo(() => {
    if (!activePlan) return [];
    return shotCards
      .filter((s) => s.episode_plan_id === activePlan.id)
      .slice()
      .sort((a, b) => a.shot_number - b.shot_number);
  }, [activePlan, shotCards]);

  const upstreamSignature = useMemo(
    () => buildShotsSignature(upstreamEpisodeShots),
    [upstreamEpisodeShots]
  );

  const [shots, setShots] = useState<ForgeShotCard[]>(upstreamEpisodeShots);
  const [viewMode, setViewMode] = useState<'focus' | 'all'>('focus');
  const [activeMicroTab, setActiveMicroTab] =
    useState<ShotInspectorMicroTab>('prompt_cast');
  const [localSelectedShotId, setLocalSelectedShotId] = useState<string | null>(
    selectedShotId ?? upstreamEpisodeShots[0]?.id ?? null
  );
  const [isDirty, setIsDirty] = useState(false);
  const [pendingUpstreamRefresh, setPendingUpstreamRefresh] = useState(false);
  const [savingLocal, setSavingLocal] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [bridgeNoticeByShotId, setBridgeNoticeByShotId] = useState<
    Record<string, string>
  >({});
  const [deviceKeys, setDeviceKeys] = useState<DeviceByokEntry[]>([]);
  const [cloudConnections, setCloudConnections] = useState<ByokConnectionRecord[]>([]);
  const [routingPref, setRoutingPref] = useState<BifrostRoutingPreference>(
    'odin_auto_connected'
  );
  const [localTopologyMode, setLocalTopologyMode] =
    useState<SequenceTopologyMode>(sequenceTopologyMode ?? 'atomic_shots');
  const [economyWaterfallEnabled, setEconomyWaterfallEnabled] = useState(false);
  const [packetPreviewOpen, setPacketPreviewOpen] = useState(false);
  const [compilerMobileOpen, setCompilerMobileOpen] = useState(false);
  const [copiedPacket, setCopiedPacket] = useState(false);
  const [dispatchingSequence, setDispatchingSequence] = useState(false);
  const [sequenceError, setSequenceError] = useState<string | null>(null);
  const [sequenceNotice, setSequenceNotice] = useState<string | null>(null);
  const [macroPlan, setMacroPlan] = useState<SequenceMacroWavePlan | null>(null);
  const [macroWaveIndex, setMacroWaveIndex] = useState(0);
  const [macroPaused, setMacroPaused] = useState(false);
  const [macroRunning, setMacroRunning] = useState(false);
  const [macroShotStates, setMacroShotStates] = useState<
    Record<string, MacroShotTaskState>
  >({});
  const [pollingMasterTakeId, setPollingMasterTakeId] = useState<string | null>(null);
  const [vaultSyncState, setVaultSyncState] = useState<{
    running: boolean;
    done: number;
    total: number;
    errorSummary: string | null;
    notice: string | null;
  }>({
    running: false,
    done: 0,
    total: 0,
    errorSummary: null,
    notice: null,
  });

  const syncedPlanIdRef = useRef<string | null>(activePlan?.id ?? null);
  const syncedSignatureRef = useRef<string>(upstreamSignature);
  const warmedTakeIdsRef = useRef<Set<string>>(new Set());
  const lastMicroTabTokenRef = useRef<number | null>(null);
  const mountedRef = useRef(true);
  const macroPausedRef = useRef(false);
  const macroRunIdRef = useRef(0);
  const masterPollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const packetCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeTopologyMode: SequenceTopologyMode =
    sequenceTopologyMode ?? localTopologyMode;

  useEffect(() => {
    if (sequenceTopologyMode !== undefined) {
      setLocalTopologyMode(sequenceTopologyMode);
    }
  }, [sequenceTopologyMode]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const saved = window.localStorage.getItem(ECONOMY_WATERFALL_STORAGE_KEY);
      if (saved === 'true') {
        setEconomyWaterfallEnabled(true);
      }
    } catch (err) {
      console.warn('[ShotSequencerRoom] Failed reading economy waterfall toggle:', err);
    }
  }, []);

  const handleToggleEconomyWaterfall = useCallback(() => {
    setEconomyWaterfallEnabled((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(ECONOMY_WATERFALL_STORAGE_KEY, String(next));
        } catch (err) {
          console.warn('[ShotSequencerRoom] Failed saving economy waterfall toggle:', err);
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    return () => {
      macroRunIdRef.current += 1;
      if (masterPollTimerRef.current) {
        clearInterval(masterPollTimerRef.current);
        masterPollTimerRef.current = null;
      }
      if (packetCopyTimerRef.current) {
        clearTimeout(packetCopyTimerRef.current);
        packetCopyTimerRef.current = null;
      }
    };
  }, []);

  const syncBifrostConnections = useCallback(async () => {
    if (mountedRef.current) {
      setDeviceKeys(readDeviceByokVault());
      setRoutingPref(readBifrostRoutingPreference());
    }
    try {
      const response = await fetch('/api/maker/byok', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok || !mountedRef.current) return;
      const data = (await response.json()) as {
        connections?: ByokConnectionRecord[];
      };
      if (mountedRef.current && Array.isArray(data?.connections)) {
        setCloudConnections(data.connections);
      }
    } catch (err) {
      console.warn('[ShotSequencerRoom] Non-fatal Bifrost connection sync:', err);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const handleVaultSync = () => {
      void syncBifrostConnections();
    };
    void syncBifrostConnections();
    window.addEventListener(BYOK_UPDATED_EVENT, handleVaultSync);
    window.addEventListener('focus', handleVaultSync);
    return () => {
      mountedRef.current = false;
      window.removeEventListener(BYOK_UPDATED_EVENT, handleVaultSync);
      window.removeEventListener('focus', handleVaultSync);
    };
  }, [syncBifrostConnections]);

  const connectedOdinModelLabel = useMemo<string | null>(() => {
    const states = resolveEffectiveEngineConnections({
      connections: cloudConnections,
      deviceEntries: deviceKeys,
    });
    if (
      routingPref !== 'odin_auto_connected' &&
      states[routingPref]?.isReady
    ) {
      return platformSlugToTargetModelLabel(routingPref);
    }
    for (const slug of CONNECTED_ENGINE_PRIORITY) {
      if (states[slug]?.isReady) {
        return platformSlugToTargetModelLabel(slug);
      }
    }
    return null;
  }, [cloudConnections, deviceKeys, routingPref]);

  useEffect(() => {
    if (!requestedMicroTab) return;
    if (lastMicroTabTokenRef.current === requestedMicroTab.token) return;
    lastMicroTabTokenRef.current = requestedMicroTab.token;
    setLocalSelectedShotId(requestedMicroTab.shotId);
    onSelectShotId?.(requestedMicroTab.shotId);
    setActiveMicroTab(requestedMicroTab.tab);
    setViewMode('focus');
  }, [requestedMicroTab, onSelectShotId]);

  // Sequential Episode Filmstrip Background Warmer (max 1 concurrent fetch)
  useEffect(() => {
    let cancelled = false;

    const warmFilmstripPosters = async () => {
      for (const shot of shots) {
        if (cancelled) return;
        const shotTakes = takesByShotId[shot.id] ?? [];
        const primary = selectPrimaryTakeForShot(shotTakes);
        if (!primary) continue;
        if (warmedTakeIdsRef.current.has(primary.id)) continue;

        const hasCachedPoster =
          Boolean(getCachedShotPoster(shot.id)) ||
          Boolean(getCachedShotPoster(primary.id)) ||
          isValidPosterDataUrl(primary.dialect_payload?.posterDataUrl);
        if (hasCachedPoster) {
          warmedTakeIdsRef.current.add(primary.id);
          continue;
        }

        const proxyReq = resolveTakeProxyRequest(primary);
        if (!proxyReq) {
          warmedTakeIdsRef.current.add(primary.id);
          continue;
        }

        warmedTakeIdsRef.current.add(primary.id);
        let acquired = false;
        try {
          const entry = await acquireGeminiMediaPreview({
            cacheKey: proxyReq.cacheKey,
            mediaUri: proxyReq.mediaUri,
            interactionId: proxyReq.interactionId,
          });
          acquired = true;
          if (cancelled) return;

          const dataUrl = await extractPosterDataUrlFromVideoUrl(entry.objectUrl, 280);
          if (cancelled) return;
          if (dataUrl) {
            setCachedShotPoster(shot.id, dataUrl);
            setCachedShotPoster(primary.id, dataUrl);
            void persistTakePosterToServer({
              seriesId,
              takeId: primary.id,
              dataUrl,
            });
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : '';
          console.warn('[ShotSequencerRoom] Filmstrip poster warm skipped:', message);
          if (/(key|auth|connect|vault|api|401|403)/i.test(message)) {
            break;
          }
        } finally {
          if (acquired) {
            releaseGeminiMediaPreview(proxyReq.cacheKey);
          }
        }
      }
    };

    void warmFilmstripPosters();

    return () => {
      cancelled = true;
    };
  }, [seriesId, shots, takesByShotId]);

  const selectShot = (nextShotId: string | null) => {
    setLocalSelectedShotId(nextShotId);
    onSelectShotId?.(nextShotId);
  };

  useEffect(() => {
    if (selectedShotId !== undefined) {
      setLocalSelectedShotId(selectedShotId);
    }
  }, [selectedShotId]);

  useEffect(() => {
    const nextPlanId = activePlan?.id ?? null;
    if (syncedPlanIdRef.current !== nextPlanId) {
      syncedPlanIdRef.current = nextPlanId;
      syncedSignatureRef.current = upstreamSignature;
      setShots(upstreamEpisodeShots);
      const nextPreferred =
        selectedShotId && upstreamEpisodeShots.some((s) => s.id === selectedShotId)
          ? selectedShotId
          : upstreamEpisodeShots[0]?.id ?? null;
      setLocalSelectedShotId(nextPreferred);
      setIsDirty(false);
      setPendingUpstreamRefresh(false);
      setSaveError(null);
      setSaveSuccess(null);
      setBridgeNoticeByShotId({});
      return;
    }

    if (syncedSignatureRef.current !== upstreamSignature) {
      if (!isDirty) {
        syncedSignatureRef.current = upstreamSignature;
        setShots(upstreamEpisodeShots);
        setPendingUpstreamRefresh(false);
      } else {
        setPendingUpstreamRefresh(true);
      }
    }
  }, [activePlan?.id, upstreamEpisodeShots, upstreamSignature, isDirty, selectedShotId]);

  const focusedShotIndex = useMemo(() => {
    if (shots.length === 0) return -1;
    const candidateId =
      selectedShotId !== undefined ? selectedShotId ?? localSelectedShotId : localSelectedShotId;
    if (candidateId) {
      const matchIndex = shots.findIndex((s) => s.id === candidateId);
      if (matchIndex !== -1) return matchIndex;
    }
    return 0;
  }, [shots, selectedShotId, localSelectedShotId]);

  const focusedShot = focusedShotIndex >= 0 ? shots[focusedShotIndex] ?? null : null;
  const effectiveSelectedShotId = focusedShot?.id ?? null;

  useEffect(() => {
    if (shots.length === 0) {
      if (localSelectedShotId !== null) {
        setLocalSelectedShotId(null);
      }
      return;
    }
    if (
      effectiveSelectedShotId &&
      effectiveSelectedShotId !== localSelectedShotId
    ) {
      setLocalSelectedShotId(effectiveSelectedShotId);
    }
  }, [shots.length, effectiveSelectedShotId, localSelectedShotId]);

  const characters = useMemo(
    () => worldAssets.filter((a) => a.asset_type === 'character'),
    [worldAssets]
  );
  const locations = useMemo(
    () => worldAssets.filter((a) => a.asset_type === 'location'),
    [worldAssets]
  );
  const lenses = useMemo(
    () => worldAssets.filter((a) => a.asset_type === 'lens_lut'),
    [worldAssets]
  );

  const isAtGuidedLimit =
    !canUseAdvancedForge && shots.length >= GUIDED_MODE_MAX_SHOTS;
  const isBusy = Boolean(busyAction) || savingLocal;

  const updateShotsDraft = (
    updater: (prev: ForgeShotCard[]) => ForgeShotCard[]
  ) => {
    setSaveError(null);
    setSaveSuccess(null);
    setShots((prev) =>
      updater(prev).map((s, idx) => ({
        ...s,
        shot_number: idx + 1,
        links_from_prev_end_frame:
          idx === 0 ? false : s.links_from_prev_end_frame,
      }))
    );
    setIsDirty(true);
  };

  const handleAddShot = () => {
    if (!activePlan || isAtGuidedLimit) return;
    const prevShot = shots[shots.length - 1];
    const newShot = createNewShotCard(
      seriesId,
      activePlan,
      shots.length + 1,
      prevShot,
      lenses[0]?.id ?? null,
      connectedOdinModelLabel
    );
    updateShotsDraft((prev) => [...prev, newShot]);
    selectShot(newShot.id);
  };

  const handleSplitShot = (shotId: string) => {
    if (!activePlan) return;
    const idx = shots.findIndex((s) => s.id === shotId);
    if (idx === -1) return;
    if (!canUseAdvancedForge && shots.length + 1 > GUIDED_MODE_MAX_SHOTS) {
      setSaveError(
        `Guided Mode is limited to ${GUIDED_MODE_MAX_SHOTS} shots per episode. Unlock Lv. 2 Artisan or remove a shot before splitting.`
      );
      return;
    }
    const targetShot = shots[idx];
    const taggedCharacters = characters.filter((c) =>
      targetShot.character_asset_ids.includes(c.id)
    );
    const [draftA, draftB] = splitInternalCutShot(targetShot, taggedCharacters);
    const now = new Date().toISOString();
    const shotA: ForgeShotCard = {
      ...draftA,
      id: createShotUuid(),
      episode_plan_id: targetShot.episode_plan_id,
      series_id: seriesId,
      created_at: now,
      updated_at: now,
    };
    const shotB: ForgeShotCard = {
      ...draftB,
      id: createShotUuid(),
      episode_plan_id: targetShot.episode_plan_id,
      series_id: seriesId,
      created_at: now,
      updated_at: now,
    };
    updateShotsDraft((prev) => {
      const next = prev.slice();
      const liveIdx = next.findIndex((s) => s.id === shotId);
      if (liveIdx === -1) return prev;
      next.splice(liveIdx, 1, shotA, shotB);
      return next;
    });
    selectShot(shotA.id);
    setBridgeNoticeByShotId((prev) => ({
      ...prev,
      [shotA.id]: `Split into Sh. ${String(idx + 1).padStart(2, '0')}A and Sh. ${String(idx + 2).padStart(2, '0')}B. Review and save when ready.`,
    }));
  };

  const handleMoveShot = (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= shots.length) return;
    updateShotsDraft((prev) => {
      const next = prev.slice();
      const [item] = next.splice(index, 1);
      next.splice(targetIndex, 0, item);
      return next;
    });
  };

  const handleDuplicateShot = (index: number) => {
    if (!activePlan || isAtGuidedLimit) return;
    const source = shots[index];
    if (!source) return;
    const now = new Date().toISOString();
    const copy: ForgeShotCard = {
      ...source,
      id: createShotUuid(),
      motion_blueprint_slug: source.motion_blueprint_slug ?? null,
      tempo_pacing: source.tempo_pacing ?? 'balanced',
      beat_role: source.beat_role ?? 'standard',
      cut_rhythm_seconds: source.cut_rhythm_seconds ?? null,
      extreme_angle_preset: source.extreme_angle_preset ?? null,
      lock_snapback_end_frame: Boolean(source.lock_snapback_end_frame),
      links_from_prev_end_frame: false,
      created_at: now,
      updated_at: now,
    };
    updateShotsDraft((prev) => {
      const next = prev.slice();
      next.splice(index + 1, 0, copy);
      return next;
    });
    selectShot(copy.id);
  };

  const handleDeleteShot = (index: number) => {
    const deletingShot = shots[index];
    const remainingShots = shots.filter((_, i) => i !== index);
    updateShotsDraft((prev) => prev.filter((_, i) => i !== index));
    if (deletingShot && effectiveSelectedShotId === deletingShot.id) {
      const fallback =
        remainingShots[Math.min(index, remainingShots.length - 1)]?.id ?? null;
      selectShot(fallback);
    }
  };

  const handleToggleMatchCut = (index: number) => {
    if (index <= 0) return;
    const prevShot = shots[index - 1];
    const currentShot = shots[index];
    if (!prevShot || !currentShot) return;

    const nextLinked = !currentShot.links_from_prev_end_frame;
    const prevLastUrl = prevShot.last_frame_url?.trim() ?? '';

    updateShotsDraft((prev) =>
      prev.map((s, i) => {
        if (i !== index) return s;
        return {
          ...s,
          links_from_prev_end_frame: nextLinked,
          first_frame_url:
            nextLinked && prevLastUrl ? prevLastUrl : s.first_frame_url,
          updated_at: new Date().toISOString(),
        };
      })
    );

    if (nextLinked) {
      setBridgeNoticeByShotId((prev) => ({
        ...prev,
        [currentShot.id]: prevLastUrl
          ? `Copied Sh. ${String(index).padStart(2, '0')} end frame into First Frame.`
          : `Match-cut linked. Add a Last Frame URL on Sh. ${String(index).padStart(2, '0')} to pull it forward.`,
      }));
    } else {
      setBridgeNoticeByShotId((prev) => {
        const next = { ...prev };
        delete next[currentShot.id];
        return next;
      });
    }
  };

  const handlePullPrevLastFrame = (index: number) => {
    if (index <= 0) return;
    const prevShot = shots[index - 1];
    const currentShot = shots[index];
    if (!prevShot || !currentShot) return;

    const prevLastUrl = prevShot.last_frame_url?.trim() ?? '';
    if (!prevLastUrl) {
      setBridgeNoticeByShotId((prev) => ({
        ...prev,
        [currentShot.id]: `Sh. ${String(index).padStart(2, '0')} has no Last Frame URL yet.`,
      }));
      return;
    }

    updateShotsDraft((prev) =>
      prev.map((s, i) =>
        i === index
          ? {
              ...s,
              first_frame_url: prevLastUrl,
              updated_at: new Date().toISOString(),
            }
          : s
      )
    );

    setBridgeNoticeByShotId((prev) => ({
      ...prev,
      [currentShot.id]: `Pulled Sh. ${String(index).padStart(2, '0')} last frame into First Frame.`,
    }));
  };

  const handleSaveSequence = async () => {
    if (!activePlan || isBusy) return;
    setSaveError(null);
    setSaveSuccess(null);
    setSavingLocal(true);

    const now = new Date().toISOString();
    const renumberedShots: ForgeShotCard[] = shots.map((s, idx) => ({
      ...s,
      episode_plan_id: activePlan.id,
      series_id: seriesId,
      shot_number: idx + 1,
      links_from_prev_end_frame:
        idx === 0 ? false : s.links_from_prev_end_frame,
      updated_at: now,
    }));

    try {
      await onSaveShotsForEpisode(activePlan.id, renumberedShots);
      syncedSignatureRef.current = buildShotsSignature(renumberedShots);
      setShots(renumberedShots);
      setIsDirty(false);
      setPendingUpstreamRefresh(false);
      setSaveSuccess(
        `Saved ${renumberedShots.length} shot${renumberedShots.length === 1 ? '' : 's'} for ${formatEpisodePlanCode(activePlan)}.`
      );
    } catch (err) {
      console.error('[ShotSequencerRoom] Failed saving shot sequence:', err);
      const message =
        err instanceof Error && err.message
          ? err.message
          : 'Could not save shot sequence. Please try again.';
      setSaveError(message);
    } finally {
      setSavingLocal(false);
    }
  };

  const handleSyncFromUpstream = () => {
    syncedSignatureRef.current = upstreamSignature;
    setShots(upstreamEpisodeShots);
    setIsDirty(false);
    setPendingUpstreamRefresh(false);
    setSaveError(null);
    setSaveSuccess(null);
    setBridgeNoticeByShotId({});
    const nextSelected =
      effectiveSelectedShotId &&
      upstreamEpisodeShots.some((s) => s.id === effectiveSelectedShotId)
        ? effectiveSelectedShotId
        : upstreamEpisodeShots[0]?.id ?? null;
    selectShot(nextSelected);
  };

  const handleQuickLogForShot = async (
    shotId: string,
    packet: OdinDialectPacket
  ) => {
    if (
      activePlan &&
      !upstreamEpisodeShots.some((s) => s.id === shotId)
    ) {
      await handleSaveSequence();
    }
    if (onQuickLogLaunchpadTake) {
      await onQuickLogLaunchpadTake(shotId, packet);
    }
  };

  const handleOpenTakeBinForShot = (shotId: string) => {
    if (
      activePlan &&
      !upstreamEpisodeShots.some((s) => s.id === shotId)
    ) {
      void handleSaveSequence().then(() => {
        onOpenShotTakeBin?.(shotId);
      });
      return;
    }
    onOpenShotTakeBin?.(shotId);
  };

  const primaryEngineSlug = useMemo<OdinPlatformSlug>(() => {
    const firstModel = shots[0]?.target_model ?? '';
    if (/kling/i.test(firstModel)) return 'kling';
    if (/veo|gemini/i.test(firstModel)) return 'veo';
    if (/runway/i.test(firstModel)) return 'runway';
    if (/luma/i.test(firstModel)) return 'luma';
    if (/higgs/i.test(firstModel)) return 'higgsfield';
    if (/hailuo|wan/i.test(firstModel)) return 'hailuo';
    if (/comfy/i.test(firstModel)) return 'comfyui';
    return 'seedance';
  }, [shots]);

  const sequenceEngineSlug = useMemo<OdinPlatformSlug>(() => {
    if (activeTopologyMode === 'single_pass_edl') return 'seedance';
    if (activeTopologyMode === 'kling_multi_prompt') return 'kling';
    return primaryEngineSlug;
  }, [activeTopologyMode, primaryEngineSlug]);

  const sequencePacket = useMemo(
    () =>
      compileFilmstripToSequencePacket({
        topologyMode: activeTopologyMode,
        engineSlug: sequenceEngineSlug,
        aspectRatio: activePlan?.target_aspect_ratio ?? shots[0]?.aspect_ratio ?? '16:9',
        shots,
        worldAssets,
        storyLogline: storyLogline || activePlan?.logline_beat || '',
      }),
    [activeTopologyMode, sequenceEngineSlug, activePlan?.target_aspect_ratio, activePlan?.logline_beat, shots, worldAssets, storyLogline]
  );

  const sequenceCharHardCap =
    activeTopologyMode === 'magi2_omni_edl'
      ? MAGI2_OMNI_CHAR_BUDGET_HARD_CAP
      : SEQUENCE_CHAR_BUDGET_HARD_CAP;
  const sequenceCharTarget =
    activeTopologyMode === 'magi2_omni_edl' ? 12_000 : SEQUENCE_CHAR_BUDGET_TARGET;

  const fittedPromptCheck = useMemo(
    () =>
      fitSequencePromptToCharBudget(sequencePacket.compiledPrompt, {
        targetChars: sequenceCharTarget,
        hardCap: sequenceCharHardCap,
      }),
    [sequenceCharHardCap, sequenceCharTarget, sequencePacket.compiledPrompt]
  );

  const magi2Sections = useMemo(
    () =>
      activeTopologyMode === 'magi2_omni_edl'
        ? parseMagi2FiveBlockSections(fittedPromptCheck.prompt)
        : [],
    [activeTopologyMode, fittedPromptCheck.prompt]
  );

  const hasVertexVeoConnected = useMemo(
    () =>
      deviceKeys.some((e) => e.provider === 'vertex_veo' && e.apiKey.trim().length > 0) ||
      cloudConnections.some((c) => c.provider === 'vertex_veo' && c.is_active),
    [cloudConnections, deviceKeys]
  );

  const hasGeminiAiStudioConnected = useMemo(
    () =>
      deviceKeys.some((e) => e.provider === 'gemini_veo' && e.apiKey.trim().length > 0) ||
      cloudConnections.some((c) => c.provider === 'gemini_veo' && c.is_active),
    [cloudConnections, deviceKeys]
  );

  const waterfallSummary = useMemo(
    () =>
      evaluateEpisodeEconomyWaterfallSummary(shots, worldAssets, {
        hasVertexVeoConnected,
        hasGeminiAiStudioConnected,
      }),
    [hasGeminiAiStudioConnected, hasVertexVeoConnected, shots, worldAssets]
  );

  const speechRateByShotId = useMemo(() => {
    const map: Record<string, SpeechRateCheckResult> = {};
    for (const shot of shots) {
      map[shot.id] = evaluateSpeechRateForShot({
        dialogueLine: shot.dialogue_line,
        durationSeconds: shot.duration_seconds,
      });
    }
    return map;
  }, [shots]);

  const handleAutoFitShotDuration = (
    shotId: string,
    recommendedDurationSeconds: number
  ) => {
    const clamped = Math.min(
      120,
      Math.max(0.5, Math.round(recommendedDurationSeconds * 2) / 2)
    );
    updateShotsDraft((prev) =>
      prev.map((item) =>
        item.id === shotId
          ? {
              ...item,
              duration_seconds: clamped,
              updated_at: new Date().toISOString(),
            }
          : item
      )
    );
    setSequenceNotice(
      `Auto-fitted dialogue shot duration to ${clamped}s. Save to persist.`
    );
  };

  const sequenceLintIssues = useMemo(
    () =>
      evaluateSequenceLintRules({
        topologyMode: activeTopologyMode,
        shots,
        worldAssets,
        totalDurationSeconds: sequencePacket.totalDurationSeconds,
        compiledPrompt: fittedPromptCheck.prompt,
      }),
    [activeTopologyMode, shots, worldAssets, sequencePacket.totalDurationSeconds, fittedPromptCheck.prompt]
  );

  const sequenceCost = useMemo(() => {
    const hasNativeAudio = shots.some(
      (s) =>
        s.dialogue_line.trim().length > 0 &&
        (s.dialogue_audio_mode ?? 'native_video') === 'native_video'
    );
    return calculateSequenceSparkCost({
      mode: activeTopologyMode,
      engineSlug: sequenceEngineSlug,
      totalDurationSeconds: sequencePacket.totalDurationSeconds,
      shotDurations: sequencePacket.beatTimecodes.map((tc) => tc.durationSec),
      hasNativeAudio,
    });
  }, [activeTopologyMode, sequenceEngineSlug, sequencePacket.totalDurationSeconds, sequencePacket.beatTimecodes, shots]);

  const handleSelectTopologyMode = useCallback(
    (nextMode: SequenceTopologyMode) => {
      setLocalTopologyMode(nextMode);
      setSequenceError(null);
      setSequenceNotice(null);
      onSequenceTopologyModeChange?.(nextMode);
    },
    [onSequenceTopologyModeChange]
  );

  const handleApplySequenceLintFix = (issue: SequenceLintIssue) => {
    setSequenceError(null);
    if (issue.autoFixKind === 'compact_sequence_prompt') {
      setPacketPreviewOpen(true);
      setSequenceNotice(
        `Compacted sequence preview to ${fittedPromptCheck.prompt.length.toLocaleString('en-US')} chars (hard cap ${sequenceCharHardCap.toLocaleString('en-US')}).`
      );
      return;
    }

    const fixed = applySequenceLintAutoFix({
      issue,
      topologyMode: activeTopologyMode,
      shots,
      worldAssets,
    });

    if (fixed.topologyMode !== activeTopologyMode) {
      handleSelectTopologyMode(fixed.topologyMode);
    }

    if (issue.shotId) {
      updateShotsDraft(() => fixed.shots);
      setSequenceNotice(`Applied "${issue.autoFixLabel}" to Beat ${issue.shotNumber ?? ''}. Save to persist.`);
      return;
    }

    if (issue.assetId) {
      const updatedAsset = fixed.worldAssets.find((a) => a.id === issue.assetId);
      if (updatedAsset && onUpdateWorldAsset) {
        void Promise.resolve(onUpdateWorldAsset(updatedAsset))
          .then(() => {
            if (mountedRef.current) {
              setSequenceNotice(
                `Updated "${updatedAsset.name}" binding mode to ${updatedAsset.reference_binding_mode ?? 'text_only'}.`
              );
            }
          })
          .catch((err: unknown) => {
            console.warn('[ShotSequencerRoom] Failed updating world asset binding:', err);
            if (mountedRef.current) {
              setSequenceError('Could not update character binding mode. Open World Vault to save manually.');
            }
          });
      } else {
        setSequenceNotice('Open World Vault to switch this character to a Stylized Sheet or Text Only binding.');
      }
      return;
    }

    setSequenceNotice(`Applied "${issue.autoFixLabel}".`);
  };

  const resolveDispatchAuthForEngine = useCallback(
    (engineSlug: OdinPlatformSlug): {
      billingMode: BifrostBillingMode;
      byokProvider: ByokProviderSlug | null;
      byokHeaders: Record<string, string>;
    } => {
      const states = resolveEffectiveEngineConnections({
        connections: cloudConnections,
        deviceEntries: deviceKeys,
      });
      const activeProviders = new Set<ByokProviderSlug>(
        deviceKeys.filter((k) => k.apiKey.trim().length > 0).map((k) => k.provider)
      );
      for (const conn of cloudConnections) {
        if (conn.is_active) activeProviders.add(conn.provider);
      }
      const videoSlug: VideoPlatformSlug =
        engineSlug === 'elevenlabs' ? 'seedance' : engineSlug;
      const preferredProvider = resolvePreferredByokProviderForPlatform(
        videoSlug,
        activeProviders
      );
      const isEngineReady = states[videoSlug]?.isReady ?? false;
      const byokHeaders = preferredProvider
        ? getByokHeaderForProvider(preferredProvider)
        : {};
      const hasLocalKey = Boolean(byokHeaders['x-ff-byok-key']);
      const billingMode: BifrostBillingMode =
        canUseAdvancedForge && (hasLocalKey || isEngineReady)
          ? 'byok'
          : 'spark_credits';
      return {
        billingMode,
        byokProvider: preferredProvider,
        byokHeaders,
      };
    },
    [canUseAdvancedForge, cloudConnections, deviceKeys]
  );

  const startMasterTakePolling = useCallback(
    (params: {
      takeId: string;
      platformSlug: OdinPlatformSlug;
      byokProvider: ByokProviderSlug;
      providerJobId: string | null;
      billingMode: BifrostBillingMode;
      byokHeaders: Record<string, string>;
      existingTake?: ForgeShotTake | null;
    }) => {
      if (masterPollTimerRef.current) {
        clearInterval(masterPollTimerRef.current);
        masterPollTimerRef.current = null;
      }
      setPollingMasterTakeId(params.takeId);
      let attempts = 0;
      const maxAttempts = 40;

      const tick = async () => {
        attempts += 1;
        if (!mountedRef.current || attempts > maxAttempts) {
          if (masterPollTimerRef.current) {
            clearInterval(masterPollTimerRef.current);
            masterPollTimerRef.current = null;
          }
          if (mountedRef.current) {
            setPollingMasterTakeId(null);
            if (attempts > maxAttempts) {
              setSequenceNotice('Sequence master take is still rendering upstream. Check Shot 01 Take Bin shortly.');
            }
          }
          return;
        }

        try {
          const res = await fetch('/api/forge/render/status', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...params.byokHeaders,
            },
            body: JSON.stringify({
              seriesId,
              takeId: params.takeId,
              byokProvider: params.byokProvider,
              providerJobId: params.providerJobId,
              platformSlug: params.platformSlug,
              billingMode: params.billingMode,
            }),
          });
          if (!mountedRef.current) return;
          if (res.status === 401) {
            if (masterPollTimerRef.current) {
              clearInterval(masterPollTimerRef.current);
              masterPollTimerRef.current = null;
            }
            setPollingMasterTakeId(null);
            setSequenceError('Session expired while polling sequence render. Sign in again to refresh status.');
            return;
          }
          const data = (await res.json().catch((err: unknown) => {
            console.warn('[ShotSequencerRoom] Invalid render/status JSON:', err);
            return null;
          })) as RenderStatusApiResponse | null;
          if (!res.ok || !data) return;

          const nextTake = data.take
            ? data.take
            : params.existingTake && data.status
              ? {
                  ...params.existingTake,
                  status: data.status,
                  preview_video_url:
                    data.preview_video_url !== undefined
                      ? data.preview_video_url
                      : params.existingTake.preview_video_url,
                  preview_expires_at:
                    data.preview_expires_at !== undefined
                      ? data.preview_expires_at
                      : params.existingTake.preview_expires_at,
                  error_message:
                    data.error_message !== undefined
                      ? data.error_message
                      : params.existingTake.error_message,
                  updated_at: data.updated_at || new Date().toISOString(),
                }
              : null;

          if (nextTake && onSequenceTakesUpdated) {
            onSequenceTakesUpdated([nextTake]);
          }

          const finalStatus = nextTake?.status ?? data.status;
          if (finalStatus === 'succeeded' || finalStatus === 'failed') {
            if (masterPollTimerRef.current) {
              clearInterval(masterPollTimerRef.current);
              masterPollTimerRef.current = null;
            }
            setPollingMasterTakeId(null);
            dispatchSparkWalletUpdated();
            if (finalStatus === 'succeeded') {
              setSequenceNotice('Sequence Master Spine take finished! Open Shot 01 Take Bin or Room 4 Finishing.');
            } else {
              setSequenceError(
                nextTake?.error_message ||
                  data.error_message ||
                  'Sequence master take failed upstream.'
              );
            }
          }
        } catch (err) {
          console.warn('[ShotSequencerRoom] Sequence master poll error:', err);
        }
      };

      void tick();
      masterPollTimerRef.current = setInterval(() => {
        void tick();
      }, 6000);
    },
    [onSequenceTakesUpdated, seriesId]
  );

  const dispatchSingleMacroTask = useCallback(
    async (task: SequenceMacroShotTask): Promise<boolean> => {
      if (!activePlan) return false;
      const auth = resolveDispatchAuthForEngine(task.engineSlug);
      setMacroShotStates((prev) => ({
        ...prev,
        [task.shotId]: { status: 'dispatching' },
      }));

      const shotMatch = shots.find((s) => s.id === task.shotId);
      const payload: RenderSubmitPayload = {
        seriesId,
        shotCardId: task.shotId,
        episodePlanId: activePlan.id,
        platformSlug: task.engineSlug,
        ...(auth.byokProvider ? { byokProvider: auth.byokProvider } : {}),
        compiledPrompt: task.compiledPrompt,
        negativePrompt: shotMatch?.negative_prompt ?? '',
        aspectRatio: shotMatch?.aspect_ratio ?? activePlan.target_aspect_ratio,
        durationSeconds: Math.min(15, Math.max(3, Math.round(task.durationSeconds))),
        firstFrameUrl: task.startFrameUrl,
        lastFrameUrl: task.endFrameUrl,
        referenceImageUrls: task.sharedElementSheetUrls,
        billingMode: auth.billingMode,
      };

      try {
        const res = await fetch('/api/forge/render', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...auth.byokHeaders,
          },
          body: JSON.stringify(payload),
        });
        const data = (await res.json().catch((err: unknown) => {
          console.warn('[ShotSequencerRoom] Macro task JSON parse failed:', err);
          return null;
        })) as AtomicRenderApiResponse | null;

        if (!mountedRef.current) return false;

        if (res.status === 401) {
          macroPausedRef.current = true;
          setMacroPaused(true);
          setSequenceError('Sign in required to run Auto-Chain Macro waves. Pump paused.');
          setMacroShotStates((prev) => ({
            ...prev,
            [task.shotId]: { status: 'failed', error: 'Sign in required (401).' },
          }));
          return false;
        }

        if (!res.ok || data?.ok === false) {
          const message =
            data?.error ||
            (res.status === 402
              ? 'Insufficient Spark credits for this beat.'
              : `Wave task failed (HTTP ${res.status}).`);
          setMacroShotStates((prev) => ({
            ...prev,
            [task.shotId]: { status: 'failed', error: message },
          }));
          return false;
        }

        if (data?.take && onSequenceTakesUpdated) {
          onSequenceTakesUpdated([data.take]);
        }
        dispatchSparkWalletUpdated();
        const takeStatus = data?.take?.status;
        setMacroShotStates((prev) => ({
          ...prev,
          [task.shotId]: {
            status:
              takeStatus === 'succeeded'
                ? 'succeeded'
                : takeStatus === 'failed'
                  ? 'failed'
                  : 'rendering',
            takeId: data?.take?.id ?? data?.takeId ?? undefined,
            error:
              takeStatus === 'failed'
                ? data?.take?.error_message ?? 'Render failed upstream.'
                : undefined,
          },
        }));
        return takeStatus !== 'failed';
      } catch (err) {
        console.warn('[ShotSequencerRoom] Macro wave task network error:', err);
        if (mountedRef.current) {
          setMacroShotStates((prev) => ({
            ...prev,
            [task.shotId]: {
              status: 'failed',
              error: err instanceof Error ? err.message : 'Network error.',
            },
          }));
        }
        return false;
      }
    },
    [activePlan, onSequenceTakesUpdated, resolveDispatchAuthForEngine, seriesId, shots]
  );

  const runMacroWavePump = useCallback(
    async (plan: SequenceMacroWavePlan, startWaveIndex: number) => {
      const runId = macroRunIdRef.current + 1;
      macroRunIdRef.current = runId;
      setMacroRunning(true);

      for (let wIdx = startWaveIndex; wIdx < plan.waves.length; wIdx += 1) {
        if (!mountedRef.current || macroRunIdRef.current !== runId) return;
        if (macroPausedRef.current) {
          setMacroWaveIndex(wIdx);
          setMacroRunning(false);
          return;
        }

        setMacroWaveIndex(wIdx);
        const wave = plan.waves[wIdx];
        const maxSlots = Math.min(2, wave.maxConcurrency || 2);

        for (let offset = 0; offset < wave.tasks.length; offset += maxSlots) {
          if (!mountedRef.current || macroRunIdRef.current !== runId) return;
          if (macroPausedRef.current) {
            setMacroWaveIndex(wIdx);
            setMacroRunning(false);
            return;
          }
          const batch = wave.tasks.slice(offset, offset + maxSlots);
          await Promise.allSettled(
            batch.map((task) => dispatchSingleMacroTask(task))
          );
        }
      }

      if (mountedRef.current && macroRunIdRef.current === runId) {
        setMacroRunning(false);
        setSequenceNotice(
          `Dispatched all ${plan.waves.length} Auto-Chain Macro wave${plan.waves.length === 1 ? '' : 's'} (maxConcurrency=2). Poll Take Bins or Room 4 as clips finalize.`
        );
      }
    },
    [dispatchSingleMacroTask]
  );

  const handleTogglePauseMacro = () => {
    if (!macroPlan) return;
    if (macroPaused) {
      macroPausedRef.current = false;
      setMacroPaused(false);
      void runMacroWavePump(macroPlan, macroWaveIndex);
    } else {
      macroPausedRef.current = true;
      setMacroPaused(true);
      setSequenceNotice(`Paused at Wave ${macroWaveIndex + 1}/${macroPlan.waves.length}.`);
    }
  };

  const handleRetryMacroTask = (task: SequenceMacroShotTask) => {
    void dispatchSingleMacroTask(task);
  };

  const handleDispatchSequence = async () => {
    if (!activePlan || shots.length === 0 || dispatchingSequence) return;
    if (activeTopologyMode === 'atomic_shots') return;

    setSequenceError(null);
    setSequenceNotice(null);

    if (isDirty) {
      await handleSaveSequence();
    }

    const auth = resolveDispatchAuthForEngine(sequenceEngineSlug);
    setDispatchingSequence(true);

    try {
      const response = await fetch('/api/forge/render/sequence', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...auth.byokHeaders,
        },
        body: JSON.stringify({
          seriesId,
          episodePlanId: activePlan.id,
          mode: activeTopologyMode,
          engineSlug: sequenceEngineSlug,
          aspectRatio: activePlan.target_aspect_ratio,
          billingMode: auth.billingMode,
          ...(auth.byokProvider ? { byokProvider: auth.byokProvider } : {}),
        }),
      });

      const data = (await response.json().catch((err: unknown) => {
        console.warn('[ShotSequencerRoom] render/sequence JSON parse failed:', err);
        return null;
      })) as SequenceRenderApiResponse | null;

      if (!mountedRef.current) return;

      if (response.status === 401) {
        setSequenceError(
          'Sign in required to dispatch sequence renders. Please sign in and retry.'
        );
        return;
      }

      if (!response.ok || data?.ok === false) {
        if (response.status === 402) {
          setSequenceError(
            data?.error ||
              `Insufficient Spark credits (estimated ${formatSparkCredits(sequenceCost.credits)} ⚡). Top up Sparks or connect a BYOK key.`
          );
          return;
        }
        setSequenceError(
          data?.error ||
            `Sequence dispatch failed (HTTP ${response.status}). Check your Bifrost key or Spark balance.`
        );
        return;
      }

      if (data?.silenceWindows || data?.impactFlashMarkers) {
        onPersistFinishingHints?.({
          sequenceTopologyMode: activeTopologyMode,
          silenceWindows: data.silenceWindows,
          impactFlashMarkers: data.impactFlashMarkers,
        });
      }

      if (activeTopologyMode === 'auto_chain_macro') {
        const plan =
          data?.macroWavePlan ?? data?.wavePlan ?? sequencePacket.macroWavePlan;
        if (!plan || plan.waves.length === 0) {
          setSequenceError('No Auto-Chain Macro wave plan could be built from the current shots.');
          return;
        }
        const initStates: Record<string, MacroShotTaskState> = {};
        for (const w of plan.waves) {
          for (const t of w.tasks) {
            initStates[t.shotId] = { status: 'queued' };
          }
        }
        setMacroPlan(plan);
        setMacroWaveIndex(0);
        setMacroPaused(false);
        macroPausedRef.current = false;
        setMacroShotStates(initStates);
        setSequenceNotice(
          `Running Auto-Chain Macro: ${plan.waves.length} wave${plan.waves.length === 1 ? '' : 's'} · max 2 concurrent slots.`
        );
        void runMacroWavePump(plan, 0);
        return;
      }

      // single_pass_edl / kling_multi_prompt async master spine take
      dispatchSparkWalletUpdated();
      if (data?.take && onSequenceTakesUpdated) {
        onSequenceTakesUpdated([data.take]);
      }
      const takeId = data?.takeId ?? data?.take?.id ?? null;
      const rawPollProvider = data?.take?.dialect_payload?.byokProvider;
      const pollProviderCandidate: ByokProviderSlug | null =
        typeof rawPollProvider === 'string' && isValidByokProviderSlug(rawPollProvider)
          ? rawPollProvider
          : auth.byokProvider;
      if (takeId && pollProviderCandidate) {
        startMasterTakePolling({
          takeId,
          platformSlug: sequenceEngineSlug,
          byokProvider: pollProviderCandidate,
          providerJobId: data?.providerJobId ?? data?.take?.provider_job_id ?? null,
          billingMode: data?.billingMode ?? auth.billingMode,
          byokHeaders: auth.byokHeaders,
          existingTake: data?.take ?? null,
        });
      }
      setSequenceNotice(
        data?.migration0021Required
          ? 'Sequence master take queued (apply Migration 0021 to persist spine metadata in Postgres).'
          : `Dispatched ${
              activeTopologyMode === 'kling_multi_prompt'
                ? 'Kling Multi-Shot'
                : activeTopologyMode === 'magi2_omni_edl'
                  ? 'MAGI-2 Omni (30s)'
                  : 'One-Take EDL'
            } master spine take. Polling status automatically.`
      );
    } catch (err) {
      console.warn('[ShotSequencerRoom] Dispatch sequence failed:', err);
      if (mountedRef.current) {
        setSequenceError(
          err instanceof Error
            ? err.message
            : 'Network error while dispatching sequence render.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setDispatchingSequence(false);
      }
    }
  };

  const handleCopySequencePacket = async () => {
    try {
      await navigator.clipboard.writeText(fittedPromptCheck.prompt);
      setCopiedPacket(true);
      if (packetCopyTimerRef.current) {
        clearTimeout(packetCopyTimerRef.current);
      }
      packetCopyTimerRef.current = setTimeout(() => setCopiedPacket(false), 2000);
    } catch (err) {
      console.warn('[ShotSequencerRoom] Copy sequence packet failed:', err);
    }
  };

  const effectiveAutoPruneTakes =
    autoPruneTakes ?? activePlan?.auto_prune_takes ?? true;

  const episodeVaultSummary = useMemo(() => {
    let totalSucceededCount = 0;
    let vaultedCount = 0;
    let storedAwaitingUrlCount = 0;
    let totalVaultedBytes = 0;
    const unvaultedTakes: Array<{ shotId: string; take: ForgeShotTake }> = [];

    for (const shot of shots) {
      const primary = selectPrimaryTakeForShot(takesByShotId[shot.id] ?? []);
      if (!primary || primary.status !== 'succeeded' || isExternalEmbedTake(primary)) {
        continue;
      }
      totalSucceededCount += 1;
      const isVaulted =
        primary.storage_status === 'r2_synced' &&
        isUnexpiredR2PresignedUrl(primary.r2PlaybackUrl);
      const hasStoredR2Object =
        primary.storage_status === 'r2_synced' &&
        Boolean(primary.r2_object_key);
      if (isVaulted) {
        vaultedCount += 1;
        if (
          typeof primary.r2_size_bytes === 'number' &&
          Number.isFinite(primary.r2_size_bytes) &&
          primary.r2_size_bytes > 0
        ) {
          totalVaultedBytes += primary.r2_size_bytes;
        }
      } else if (hasStoredR2Object) {
        storedAwaitingUrlCount += 1;
        if (
          typeof primary.r2_size_bytes === 'number' &&
          Number.isFinite(primary.r2_size_bytes) &&
          primary.r2_size_bytes > 0
        ) {
          totalVaultedBytes += primary.r2_size_bytes;
        }
      } else if (primary.storage_status !== 'r2_deleted') {
        unvaultedTakes.push({ shotId: shot.id, take: primary });
      }
    }

    return {
      totalSucceededCount,
      vaultedCount,
      storedAwaitingUrlCount,
      totalVaultedBytes,
      unvaultedTakes,
    };
  }, [shots, takesByShotId]);

  const handleSyncEpisodeTakesToR2 = useCallback(async () => {
    const queue = episodeVaultSummary.unvaultedTakes;
    if (queue.length === 0 || vaultSyncState.running) return;

    const total = queue.length;
    setVaultSyncState({
      running: true,
      done: 0,
      total,
      errorSummary: null,
      notice: null,
    });

    const byokHeaders = getByokHeaderForProvider('gemini_veo');
    const maxConcurrency = Math.min(2, total);
    let cursor = 0;
    let done = 0;
    let succeeded = 0;
    let failed = 0;
    let lastError = '';

    const runWorker = async () => {
      while (mountedRef.current) {
        const currentIndex = cursor;
        cursor += 1;
        if (currentIndex >= total) return;
        const item = queue[currentIndex];
        try {
          const response = await fetch('/api/forge/r2-vault', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...byokHeaders,
            },
            body: JSON.stringify({
              action: 'sync_existing_take',
              seriesId,
              takeId: item.take.id,
              shotId: item.shotId,
            }),
          });
          const data = (await response.json().catch((err: unknown) => {
            console.warn('[ShotSequencerRoom] r2-vault sync JSON parse warning:', err);
            return null;
          })) as {
            ok?: boolean;
            take?: ForgeShotTake;
            prunedTakeIds?: string[];
            error?: string;
          } | null;

          if (!response.ok || !data?.ok || !data.take) {
            failed += 1;
            const rawMsg =
              typeof data?.error === 'string' && data.error.trim().length > 0
                ? data.error.trim()
                : `HTTP ${response.status}`;
            lastError = rawMsg.replace(
              /\b[A-Z0-9_]*(?:API_KEY|SERVICE_ROLE_KEY|SECRET_KEY|ACCESS_TOKEN|WEBHOOK_SECRET|R2_VAULT_[A-Z0-9_]*)\b/g,
              'cloud vault settings'
            );
          } else {
            succeeded += 1;
            if (onTakeVaultMutated) {
              onTakeVaultMutated(data.take, data.prunedTakeIds);
            } else if (onSequenceTakesUpdated) {
              onSequenceTakesUpdated([data.take]);
            }
          }
        } catch (err) {
          failed += 1;
          console.warn('[ShotSequencerRoom] r2-vault sync error:', err);
          lastError = 'Network error while syncing take.';
        } finally {
          done += 1;
          if (mountedRef.current) {
            setVaultSyncState((prev) => ({
              ...prev,
              done,
              total,
            }));
          }
        }
      }
    };

    await Promise.all(
      Array.from({ length: maxConcurrency }, () => runWorker())
    );

    if (!mountedRef.current) return;

    setVaultSyncState({
      running: false,
      done,
      total,
      errorSummary:
        failed > 0
          ? `${failed} of ${total} take${total === 1 ? '' : 's'} failed to sync${lastError ? ` (${lastError})` : ''}.`
          : null,
      notice:
        succeeded > 0
          ? `Synced ${succeeded} take${succeeded === 1 ? '' : 's'} to Cloudflare R2 Vault.`
          : null,
    });
  }, [
    episodeVaultSummary.unvaultedTakes,
    onSequenceTakesUpdated,
    onTakeVaultMutated,
    seriesId,
    vaultSyncState.running,
  ]);

  if (!activePlan) {
    return (
      <section
        aria-label="Shot Sequencer Room"
        className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-3"
      >
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
          <Clapperboard className="h-5 w-5" aria-hidden="true" />
        </span>
        <h2 className="font-serif text-xl font-medium text-[#191817]">
          No Episode Plans Ready Yet
        </h2>
        <p className="mx-auto max-w-md text-xs sm:text-sm text-[#6E6A63] leading-relaxed">
          Create or seed an Episode Plan in the Season Beat Board first, then open this room to sequence 35mm shot cards, match-cut continuity, and screen the animatic.
        </p>
        {onGoToWritersRoom && (
          <div className="pt-1">
            <button
              type="button"
              onClick={onGoToWritersRoom}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <span>Go to Arc</span>
            </button>
          </div>
        )}
      </section>
    );
  }

  return (
    <section aria-label="Shot Sequencer Room" className="flex flex-col gap-1.5 sm:gap-4 min-w-0">
      {/* Single-Row Slim Mobile Shot Toolbar (Compiler expands on tap or md:+) */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white px-2 py-1 sm:px-3 shadow-[0_4px_16px_rgba(25,24,23,0.04)] min-w-0">
        <div className="flex min-h-[44px] flex-nowrap md:flex-wrap items-center justify-between gap-1.5 sm:gap-2 overflow-x-auto md:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden min-w-0">
          {/* Left: [Focus | All] */}
          <div
            role="group"
            aria-label="Shot sequencer view mode"
            className="inline-flex shrink-0 items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] p-0.5"
          >
            <button
              type="button"
              aria-pressed={viewMode === 'focus'}
              onClick={() => setViewMode('focus')}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors ${
                viewMode === 'focus'
                  ? 'bg-[#191817] text-[#FAF9F6]'
                  : 'text-[#57534E] hover:text-[#191817]'
              }`}
            >
              Focus
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'all'}
              onClick={() => setViewMode('all')}
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors ${
                viewMode === 'all'
                  ? 'bg-[#191817] text-[#FAF9F6]'
                  : 'text-[#57534E] hover:text-[#191817]'
              }`}
            >
              All
            </button>
          </div>

          {/* Right: Compiler (mobile toggle) · Discard (dirty only) · Animatic (optional) · + Shot · Save */}
          <div className="flex shrink-0 items-center gap-1.5 min-w-0">
            <button
              type="button"
              aria-expanded={compilerMobileOpen}
              onClick={() => setCompilerMobileOpen((prev) => !prev)}
              className={`md:hidden inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-xs font-semibold transition-colors ${
                compilerMobileOpen
                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                  : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
              }`}
            >
              {isAtGuidedLimit && (
                <Lock
                  className={`h-3 w-3 shrink-0 ${
                    compilerMobileOpen ? 'text-[#FAF9F6]' : 'text-[#A63A22]'
                  }`}
                  aria-hidden="true"
                />
              )}
              <span>Seq</span>
              {sequenceLintIssues.length > 0 || sequenceError ? (
                <span
                  aria-label="Sequence alerts available"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                />
              ) : null}
              {compilerMobileOpen ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
            </button>

            {isDirty && (
              <button
                type="button"
                disabled={isBusy}
                onClick={handleSyncFromUpstream}
                aria-label="Discard unsaved tweaks"
                title="Discard unsaved tweaks"
                className="inline-flex min-h-[44px] min-w-[44px] sm:w-auto shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-0 sm:px-3.5 text-xs font-semibold text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] disabled:opacity-50 transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Discard</span>
              </button>
            )}

            {!hideHeaderAnimatic && (
              <button
                type="button"
                onClick={onOpenAnimatic}
                aria-label="Preview animatic"
                title="Preview animatic"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
              >
                <Play className="h-3.5 w-3.5 text-[#C84B31] fill-current shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">Animatic</span>
              </button>
            )}

            <button
              type="button"
              disabled={isAtGuidedLimit}
              onClick={handleAddShot}
              title={
                isAtGuidedLimit
                  ? `Guided Mode limit (${GUIDED_MODE_MAX_SHOTS}/${GUIDED_MODE_MAX_SHOTS} shots) reached`
                  : 'Add shot'
              }
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 sm:px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Shot</span>
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={handleSaveSequence}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#191817] px-3 sm:px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              {isDirty && (
                <span
                  aria-label="Unsaved changes"
                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                />
              )}
              <Save className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {savingLocal || busyAction === 'save-shots'
                  ? 'Saving…'
                  : 'Save'}
              </span>
            </button>
          </div>
        </div>

        {/* Episode R2 Vault Bar (Phase 25) */}
        <div
          aria-label="Episode R2 Vault controls"
          className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DFD7] pt-2 min-w-0"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {vaultSyncState.running ? (
              <span
                role="status"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold tabular-nums text-[#191817]"
              >
                <Loader2
                  className="h-3.5 w-3.5 shrink-0 animate-spin text-[#C84B31]"
                  aria-hidden="true"
                />
                <span>
                  Syncing {vaultSyncState.done}/{vaultSyncState.total}...
                </span>
              </span>
            ) : episodeVaultSummary.unvaultedTakes.length > 0 ? (
              <button
                type="button"
                onClick={() => void handleSyncEpisodeTakesToR2()}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <Cloud className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <span className="tabular-nums">
                  Sync {episodeVaultSummary.unvaultedTakes.length}{' '}
                  {episodeVaultSummary.unvaultedTakes.length === 1 ? 'Take' : 'Takes'} to R2
                </span>
              </button>
            ) : episodeVaultSummary.storedAwaitingUrlCount > 0 ? (
              <span className="inline-flex min-h-[44px] max-w-full flex-wrap items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 py-1.5 text-xs font-semibold tabular-nums text-[#57534E]">
                <Cloud className="h-3.5 w-3.5 shrink-0 text-[#6E6A63]" aria-hidden="true" />
                <span>
                  {episodeVaultSummary.vaultedCount}/{episodeVaultSummary.totalSucceededCount} on R2 ·{' '}
                  {episodeVaultSummary.storedAwaitingUrlCount}{' '}
                  {episodeVaultSummary.storedAwaitingUrlCount === 1 ? 'link' : 'links'} pending refresh
                  {episodeVaultSummary.totalVaultedBytes > 0
                    ? ` · ${formatR2VaultMegabytes(episodeVaultSummary.totalVaultedBytes)}`
                    : ''}
                </span>
              </span>
            ) : episodeVaultSummary.totalSucceededCount > 0 &&
              episodeVaultSummary.vaultedCount > 0 ? (
              <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 text-xs font-semibold tabular-nums text-[#3B6E5C]">
                <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {episodeVaultSummary.vaultedCount}/{episodeVaultSummary.totalSucceededCount} on R2 ·{' '}
                  {formatR2VaultMegabytes(episodeVaultSummary.totalVaultedBytes)}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-1 text-xs font-medium text-[#57534E]">
                <Cloud className="h-3.5 w-3.5 shrink-0 text-[#6E6A63]" aria-hidden="true" />
                <span>R2 Vault ready</span>
              </span>
            )}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={effectiveAutoPruneTakes}
            disabled={!onToggleAutoPruneTakes}
            onClick={() => void onToggleAutoPruneTakes?.(!effectiveAutoPruneTakes)}
            className="inline-flex min-h-[44px] max-w-full shrink-0 items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-60 transition-colors"
          >
            <span
              aria-hidden="true"
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                effectiveAutoPruneTakes ? 'bg-[#3B6E5C]' : 'bg-[#DCD9D0]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform ${
                  effectiveAutoPruneTakes ? 'translate-x-[18px]' : 'translate-x-[3px]'
                }`}
              />
            </span>
            <span className="sm:hidden">Auto-Prune</span>
            <span className="hidden sm:inline">Auto-Prune Old R2 Takes</span>
          </button>
        </div>

        {(vaultSyncState.errorSummary || vaultSyncState.notice) && (
          <div
            role={vaultSyncState.errorSummary ? 'alert' : 'status'}
            className={`mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-xs ${
              vaultSyncState.errorSummary
                ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
            }`}
          >
            <div className="flex min-w-0 items-start gap-2">
              {vaultSyncState.errorSummary ? (
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0 break-words">
                {vaultSyncState.errorSummary ?? vaultSyncState.notice}
              </span>
            </div>
            <button
              type="button"
              aria-label="Dismiss R2 sync status"
              onClick={() =>
                setVaultSyncState((prev) => ({
                  ...prev,
                  errorSummary: null,
                  notice: null,
                }))
              }
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full hover:bg-black/5"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Guided Mode Limit Message (desktop inline; mobile shows below monitor/filmstrip so stage stays above fold) */}
        {isAtGuidedLimit && (
          <div
            role="status"
            className="hidden md:flex mt-2 items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1 text-xs text-[#57534E]"
          >
            <Lock className="h-3.5 w-3.5 shrink-0 text-[#A63A22]" aria-hidden="true" />
            <span>
              Guided Mode limit ({shots.length}/{GUIDED_MODE_MAX_SHOTS} shots).{' '}
              <Link
                href="/maker?tab=guild"
                className="inline-flex min-h-[44px] items-center font-semibold text-[#191817] underline decoration-[#C84B31]/60 underline-offset-2 hover:text-[#A63A22]"
              >
                Unlock unlimited shots at Lv. 2 Artisan →
              </Link>
            </span>
          </div>
        )}

        {/* Upstream Refresh Banner if dirty while upstream changed */}
        {pendingUpstreamRefresh && (
          <div
            role="status"
            className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-3 py-2 text-xs text-[#191817]"
          >
            <span>
              Episode shots updated in another Forge room while you have unsaved edits.
            </span>
            <button
              type="button"
              onClick={handleSyncFromUpstream}
              className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6]"
            >
              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Load Updated Sequence</span>
            </button>
          </div>
        )}

        {saveError && (
          <div
            role="alert"
            className="mt-2 flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-3 py-2 text-xs text-[#A63A22]"
          >
            <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{saveError}</span>
          </div>
        )}

        {saveSuccess && (
          <div
            role="status"
            className="mt-2 flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-2 text-xs text-[#3B6E5C]"
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{saveSuccess}</span>
          </div>
        )}

        {/* 4-Mode Sequence Topology Bar & Budget Gauge (collapsed on < md until toggled, always visible on md:+) */}
        <div
          className={`${
            compilerMobileOpen || Boolean(macroPlan) || Boolean(sequenceError)
              ? 'block'
              : 'hidden md:block'
          } mt-2 border-t border-[#E2DFD7] pt-2.5 space-y-2.5 min-w-0`}
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div
              role="group"
              aria-label="Sequence Topology Mode"
              className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
            >
              {SEQUENCE_TOPOLOGY_OPTIONS.map((opt) => {
                const isSelected = activeTopologyMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    aria-pressed={isSelected}
                    title={opt.shortHint}
                    onClick={() => handleSelectTopologyMode(opt.mode)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                      isSelected
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`hidden sm:inline text-[10px] font-medium ${
                        isSelected ? 'text-[#FAF9F6]/70' : 'text-[#57534E]'
                      }`}
                    >
                      {opt.shortHint}
                    </span>
                  </button>
                );
              })}
            </div>

            {shots.length > 0 && (
              <button
                type="button"
                aria-pressed={economyWaterfallEnabled}
                onClick={handleToggleEconomyWaterfall}
                className={`inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border px-3.5 text-left text-xs font-semibold leading-snug tabular-nums transition-colors ${
                  economyWaterfallEnabled
                    ? 'border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                <Zap
                  className={`h-3.5 w-3.5 shrink-0 ${
                    economyWaterfallEnabled ? 'text-[#3B6E5C]' : 'text-[#C84B31]'
                  }`}
                  aria-hidden="true"
                />
                {economyWaterfallEnabled ? (
                  <>
                    <span className="sm:hidden">
                      Waterfall · Est. ${waterfallSummary.totalEstimatedCostUsd.toFixed(2)} (Save {waterfallSummary.savingsPercent}%)
                    </span>
                    <span className="hidden sm:inline">
                      Waterfall On · Est. ${waterfallSummary.totalEstimatedCostUsd.toFixed(2)} vs ${waterfallSummary.allHdBaselineCostUsd.toFixed(2)} All-HD · Save {waterfallSummary.savingsPercent}%
                    </span>
                  </>
                ) : (
                  <span>
                    Economy Waterfall · Est. ${waterfallSummary.totalEstimatedCostUsd.toFixed(2)}
                  </span>
                )}
              </button>
            )}
          </div>

          {shots.length > 0 && (() => {
            const charCount = fittedPromptCheck.prompt.length;
            const charPct = Math.min(
              100,
              Math.round((charCount / sequenceCharHardCap) * 100)
            );
            const isOverCap =
              charCount > sequenceCharHardCap ||
              fittedPromptCheck.truncatedAfterAbbreviation;
            const isWarmTarget =
              !isOverCap && charCount > sequenceCharTarget;
            const barColor = isOverCap
              ? 'bg-[#C84B31]'
              : isWarmTarget
                ? 'bg-[#191817]'
                : 'bg-[#3B6E5C]';
            const dispatchLabel =
              activeTopologyMode === 'single_pass_edl'
                ? 'Dispatch One-Take EDL'
                : activeTopologyMode === 'magi2_omni_edl'
                  ? 'Dispatch MAGI-2 Omni'
                  : activeTopologyMode === 'kling_multi_prompt'
                    ? 'Dispatch Kling Multi-Shot'
                    : 'Run Auto-Chain Waves';

            return (
              <div className="space-y-2.5 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5 text-xs">
                    <div className="min-w-[160px] flex-1 max-w-[260px] space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                        <span className="font-semibold text-[#57534E]">
                          Prompt Budget
                        </span>
                        <span
                          className={`font-semibold ${
                            isOverCap ? 'text-[#A63A22]' : 'text-[#191817]'
                          }`}
                        >
                          {charCount.toLocaleString('en-US')} /{' '}
                          {sequenceCharHardCap.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div className="h-[3px] w-full overflow-hidden rounded-full bg-[#ECE9E1]">
                        <div
                          className={`h-full rounded-full transition-all ${barColor}`}
                          style={{ width: `${Math.max(4, charPct)}%` }}
                        />
                      </div>
                    </div>

                    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#191817]">
                      <Zap className="h-3 w-3 shrink-0 text-[#C84B31]" aria-hidden="true" />
                      <span>{formatSparkCredits(sequenceCost.credits)} ⚡</span>
                      <span className="font-medium text-[#57534E]">
                        · ~${sequenceCost.estimatedWholesaleUsd.toFixed(2)}
                      </span>
                    </span>

                    <span className="whitespace-nowrap text-[11px] font-medium tabular-nums text-[#57534E]">
                      {sequencePacket.totalDurationSeconds.toFixed(1)}s · {shots.length} beat
                      {shots.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-expanded={packetPreviewOpen}
                      onClick={() => setPacketPreviewOpen((prev) => !prev)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors whitespace-nowrap"
                    >
                      {packetPreviewOpen ? (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <span>Preview Sequence Packet</span>
                    </button>

                    {activeTopologyMode !== 'atomic_shots' && (
                      <button
                        type="button"
                        disabled={dispatchingSequence || isBusy || Boolean(pollingMasterTakeId)}
                        onClick={() => void handleDispatchSequence()}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity whitespace-nowrap"
                      >
                        {dispatchingSequence || Boolean(pollingMasterTakeId) ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C84B31]" aria-hidden="true" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                        )}
                        <span>
                          {dispatchingSequence
                            ? 'Dispatching…'
                            : pollingMasterTakeId
                              ? 'Rendering Master…'
                              : dispatchLabel}
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Economy Waterfall Shot Tier Strip & Speech-Rate Auto-Fit Pills */}
                {economyWaterfallEnabled && (
                  <div
                    role="region"
                    aria-label="Economy Waterfall shot tiers"
                    className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/45 p-3 space-y-2 min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#191817]">
                        5-Tier Economy Waterfall Breakdown
                      </span>
                      <span className="tabular-nums text-[11px] font-semibold text-[#3B6E5C]">
                        Est. ${waterfallSummary.totalEstimatedCostUsd.toFixed(2)} vs $
                        {waterfallSummary.allHdBaselineCostUsd.toFixed(2)} All-HD (Saving $
                        {waterfallSummary.estimatedSavingsUsd.toFixed(2)} ·{' '}
                        {waterfallSummary.savingsPercent}%)
                      </span>
                    </div>
                    <div className="flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5 min-w-0">
                      {shots.map((shot) => {
                        const evalItem = waterfallSummary.byShotId[shot.id];
                        const speechCheck = speechRateByShotId[shot.id];
                        const tierBadge = evalItem
                          ? ECONOMY_TIER_BADGE_LABELS[evalItem.tier] ?? evalItem.badgeLabel
                          : '$0.03/s Veo Lite';
                        const isFreeTier =
                          evalItem?.tier === 0 || evalItem?.tier === 1;
                        return (
                          <div
                            key={`wf-${shot.id}`}
                            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-1 text-[11px] min-w-0"
                          >
                            <span className="font-semibold tabular-nums text-[#191817]">
                              Sh. {String(shot.shot_number).padStart(2, '0')}
                            </span>
                            <span
                              title={evalItem?.rationale}
                              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                                isFreeTier
                                  ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                                  : 'bg-[#FBF1EE] text-[#A63A22]'
                              }`}
                            >
                              {tierBadge}
                            </span>
                            {speechCheck && speechCheck.severity !== 'ok' && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleAutoFitShotDuration(
                                    shot.id,
                                    speechCheck.recommendedDurationSeconds
                                  )
                                }
                                className="inline-flex min-h-[44px] items-center whitespace-nowrap rounded-full border border-[#C84B31]/35 bg-[#F9ECE8] px-2.5 text-[10px] font-semibold tabular-nums text-[#A63A22] hover:bg-[#F3DDD6] transition-colors"
                              >
                                Auto-Fit Duration ({speechCheck.recommendedDurationSeconds}s)
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* MAGI-2 Omni (30s) LIGHT LOGIC 5-Block Preview Readout */}
                {activeTopologyMode === 'magi2_omni_edl' && magi2Sections.length > 0 && (
                  <div
                    role="region"
                    aria-label="MAGI-2 Omni 5-block LIGHT LOGIC preview"
                    className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2.5 min-w-0"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#191817]">
                        MAGI-2 Omni (30s) · LIGHT LOGIC 5-Block Structure
                      </span>
                      <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#57534E]">
                        {magi2Sections.length} / 5 blocks
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 min-w-0">
                      {magi2Sections.map((sec) => {
                        const isLightLogic = sec.title === 'LIGHT LOGIC';
                        return (
                          <div
                            key={sec.title}
                            className={`rounded-xl border p-2.5 space-y-1 min-w-0 ${
                              isLightLogic
                                ? 'border-[#3B6E5C]/35 bg-[#E6EFEA]/65 md:col-span-2'
                                : 'border-[#E2DFD7] bg-[#FFFFFF]'
                            }`}
                          >
                            <p
                              className={`text-[10px] font-semibold uppercase tracking-[0.06em] ${
                                isLightLogic ? 'text-[#3B6E5C]' : 'text-[#57534E]'
                              }`}
                            >
                              {sec.title}
                            </p>
                            <p className="line-clamp-4 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-[#191817]">
                              {sec.body}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Sequence Linter Auto-Fix Chips */}
                {sequenceLintIssues.length > 0 && (
                  <div
                    role="region"
                    aria-label="Sequence linter auto-fixes"
                    className="flex flex-wrap items-center gap-2 min-w-0"
                  >
                    {sequenceLintIssues.map((issue) => (
                      <div
                        key={issue.id}
                        className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-2xl border border-[#C84B31]/30 bg-[#F9ECE8] px-3 py-1.5 text-xs text-[#191817]"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-[#C84B31]"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 break-words font-medium leading-snug">
                          {issue.title}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleApplySequenceLintFix(issue)}
                          className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full bg-[#191817] px-3 text-[11px] font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity whitespace-nowrap"
                        >
                          <Wand2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{issue.autoFixLabel}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {sequenceError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-3 py-2 text-xs text-[#A63A22]"
                  >
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="min-w-0 break-words">{sequenceError}</span>
                  </div>
                )}

                {sequenceNotice && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-2 text-xs text-[#3B6E5C]"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                    <span className="min-w-0 break-words">{sequenceNotice}</span>
                  </div>
                )}

                {/* Non-blocking 2-Slot Auto-Chain Macro Wave Pump Status */}
                {macroPlan && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2.5 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-[#191817] px-3 py-1 text-[11px] font-semibold tabular-nums text-[#FAF9F6]">
                          {macroRunning && (
                            <Loader2 className="h-3 w-3 animate-spin text-[#C84B31]" aria-hidden="true" />
                          )}
                          <span>
                            Wave {Math.min(macroWaveIndex + 1, macroPlan.waves.length)}/
                            {macroPlan.waves.length}
                          </span>
                        </span>
                        <span className="text-[11px] font-medium text-[#57534E] tabular-nums">
                          maxConcurrency = 2 · {macroPlan.totalShots} shots ·{' '}
                          {macroPlan.totalDurationSeconds.toFixed(1)}s
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={handleTogglePauseMacro}
                        className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                      >
                        {macroPaused ? (
                          <>
                            <Play className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                            <span>Resume</span>
                          </>
                        ) : (
                          <>
                            <Pause className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                            <span>Pause</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 min-w-0">
                      {macroPlan.waves.flatMap((wave) =>
                        wave.tasks.map((task) => {
                          const st = macroShotStates[task.shotId] ?? { status: 'queued' };
                          const badgeTone =
                            st.status === 'succeeded'
                              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                              : st.status === 'failed'
                                ? 'border-[#C84B31]/35 bg-[#F9ECE8] text-[#A63A22]'
                                : st.status === 'dispatching' || st.status === 'rendering'
                                  ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
                                  : 'border-[#DCD9D0] bg-white text-[#57534E]';
                          return (
                            <div
                              key={task.shotId}
                              className="flex items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-white px-3 py-2 text-xs min-w-0"
                            >
                              <div className="min-w-0">
                                <p className="font-semibold text-[#191817] tabular-nums truncate">
                                  W{wave.waveIndex + 1} · Sh. {String(task.shotNumber).padStart(2, '0')} · {task.durationSeconds.toFixed(1)}s
                                </p>
                                {st.error && (
                                  <p className="text-[11px] text-[#A63A22] truncate">
                                    {st.error}
                                  </p>
                                )}
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5">
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold capitalize ${badgeTone}`}
                                >
                                  {st.status}
                                </span>
                                {st.status === 'failed' && (
                                  <button
                                    type="button"
                                    onClick={() => handleRetryMacroTask(task)}
                                    className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#191817] px-3 text-[11px] font-semibold text-[#FAF9F6] hover:opacity-90"
                                  >
                                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                                    <span>Retry</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}

                {/* Compiled Sequence Packet Preview */}
                {packetPreviewOpen && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-3 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <p className="text-xs font-semibold text-[#191817]">
                          Compiled Sequence Packet ({sequencePacket.wireAspectRatio} · {activeTopologyMode.replace(/_/g, ' ')})
                        </p>
                        <p className="text-[11px] text-[#6E6A63] tabular-nums">
                          {fittedPromptCheck.prompt.length.toLocaleString('en-US')} chars · target{' '}
                          {sequenceCharTarget.toLocaleString('en-US')} / cap{' '}
                          {sequenceCharHardCap.toLocaleString('en-US')}
                          {sequencePacket.elementRefs.length > 0
                            ? ` · ${sequencePacket.elementRefs.join(', ')}`
                            : ''}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleCopySequencePacket()}
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                      >
                        {copiedPacket ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Copy Packet</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-[#E2DFD7] bg-white p-3 text-xs leading-relaxed text-[#191817]">
                      {fittedPromptCheck.prompt}
                    </div>

                    {activeTopologyMode === 'kling_multi_prompt' &&
                      sequencePacket.klingMultiPrompt.length > 0 && (
                        <div className="space-y-2 min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                            Kling multi_prompt[] ({sequencePacket.klingMultiPrompt.length} connected cuts)
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                            {sequencePacket.klingMultiPrompt.map((seg) => (
                              <div
                                key={seg.index}
                                className="rounded-xl border border-[#E2DFD7] bg-white p-2.5 text-xs space-y-1 min-w-0"
                              >
                                <span className="inline-flex rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#191817]">
                                  SUB {seg.index} · {seg.durationSeconds}s
                                </span>
                                <p className="text-[#191817] leading-relaxed break-words">
                                  {seg.prompt}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {/* Empty Shots State */}
      {shots.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-white p-8 sm:p-10 text-center space-y-4">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
            <Film className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-1">
            <h3 className="font-serif text-xl font-medium text-[#191817]">
              {formatEpisodePlanCode(activePlan)} Has No Shots Sequenced Yet
            </h3>
            <p className="mx-auto max-w-lg text-xs sm:text-sm text-[#6E6A63] leading-relaxed">
              Add your first 35mm shot card below, drop a ComfyUI / A1111 PNG to auto-fill prompts &amp; seeds, or generate shots directly from your screenplay in the Season Beat Board.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              disabled={isAtGuidedLimit}
              onClick={handleAddShot}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-45"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add First Shot</span>
            </button>
          </div>
        </div>
      ) : viewMode === 'focus' && focusedShot ? (
        <div className="flex flex-col gap-1.5 sm:gap-4 min-w-0">
          <div className="order-3 md:order-2 min-w-0">
            <AtelierFilmstripBar
              shots={shots}
              selectedShotId={effectiveSelectedShotId}
              takesByShotId={takesByShotId}
              maxShots={canUseAdvancedForge ? null : GUIDED_MODE_MAX_SHOTS}
              onSelectShot={(shotId) => selectShot(shotId)}
              onToggleMatchCut={handleToggleMatchCut}
              onAddShot={handleAddShot}
            />
          </div>

          {bridgeNoticeByShotId[focusedShot.id] && (
            <div
              role="status"
              className="order-4 md:order-3 flex items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F1EFEA] px-3.5 py-2 text-xs text-[#57534E]"
            >
              <span className="min-w-0">{bridgeNoticeByShotId[focusedShot.id]}</span>
              <button
                type="button"
                aria-label="Dismiss match-cut notice"
                onClick={() =>
                  setBridgeNoticeByShotId((prev) => {
                    const next = { ...prev };
                    delete next[focusedShot.id];
                    return next;
                  })
                }
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="order-2 md:order-4 min-w-0">
            <FocusedShotInspector
            key={focusedShot.id}
            shot={focusedShot}
            shotIndex={focusedShotIndex}
            totalShots={shots.length}
            previousShot={
              focusedShotIndex > 0 ? shots[focusedShotIndex - 1] ?? null : null
            }
            worldAssets={worldAssets}
            takes={takesByShotId[focusedShot.id] ?? []}
            blockingShapesCount={
              editDecisionsByShotId?.[focusedShot.id]?.canvasAnnotations?.length ?? 0
            }
            seriesId={seriesId}
            seriesSlug={seriesSlug}
            creatorHandle={creatorHandle}
            episodePlanId={episodePlanId ?? selectedEpisodePlanId ?? activePlan?.id ?? null}
            autoPruneTakes={effectiveAutoPruneTakes}
            onToggleAutoPruneTakes={onToggleAutoPruneTakes}
            onTakeVaultMutated={onTakeVaultMutated}
            canUseAdvancedForge={canUseAdvancedForge}
            isAtGuidedLimit={isAtGuidedLimit}
            activeMicroTab={activeMicroTab}
            onMicroTabChange={setActiveMicroTab}
            onUpdateShot={(shotId, patch) => {
              updateShotsDraft((prev) =>
                prev.map((item) =>
                  item.id === shotId
                    ? {
                        ...item,
                        ...patch,
                        updated_at: new Date().toISOString(),
                      }
                    : item
                )
              );
            }}
            onMoveShot={handleMoveShot}
            onDuplicateShot={(shotId) => {
              const idx = shots.findIndex((s) => s.id === shotId);
              if (idx !== -1) {
                handleDuplicateShot(idx);
              }
            }}
            onDeleteShot={(shotId) => {
              const idx = shots.findIndex((s) => s.id === shotId);
              if (idx !== -1) {
                handleDeleteShot(idx);
              }
            }}
            onToggleMatchCut={handleToggleMatchCut}
            onOpenToolkitDock={(shotId) => onOpenToolkitDock?.(shotId)}
            onOpenKeyframeCanvas={onOpenKeyframeCanvas}
            onOpenShotDialect={onOpenShotDialect}
            onOpenShotTakeBin={handleOpenTakeBinForShot}
            onOpenByokVault={onOpenByokVault}
            onQuickLogLaunchpadTake={handleQuickLogForShot}
            onCrownWinningTake={onCrownWinningTake}
            onSplitShot={handleSplitShot}
            onFirstFrameGenerated={(shotId, imageUrl) => {
              updateShotsDraft((prev) =>
                prev.map((item) =>
                  item.id === shotId
                    ? {
                        ...item,
                        first_frame_url: imageUrl,
                        updated_at: new Date().toISOString(),
                      }
                    : item
                )
              );
            }}
            activeRunes={activeRunes}
            motionBlueprints={motionBlueprints}
            seriesGenres={seriesGenres}
            onRuneLearned={onRuneLearned}
            onOpenOdinDirectory={onOpenOdinDirectory}
            onAskOdin={onAskOdin}
          />
          </div>
        </div>
      ) : (
        <div className="space-y-0">
          {shots.map((shot, index) => {
            const prevShot = index > 0 ? shots[index - 1] : null;
            const bridgeNotice = bridgeNoticeByShotId[shot.id];

            return (
              <div key={shot.id}>
                {/* Match-Cut Continuity Connector between Shot i-1 and Shot i */}
                {index > 0 && prevShot && (
                  <div className="flex flex-col items-center py-1">
                    <div
                      className={`h-3 w-0.5 transition-colors ${
                        shot.links_from_prev_end_frame
                          ? 'bg-[#C84B31]'
                          : 'bg-[#DCD9D0]'
                      }`}
                      aria-hidden="true"
                    />

                    <div className="flex flex-wrap items-center justify-center gap-2 px-2">
                      <button
                        type="button"
                        onClick={() => handleToggleMatchCut(index)}
                        aria-pressed={shot.links_from_prev_end_frame}
                        className={`inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-full border px-4 py-1.5 text-center text-xs font-semibold transition-colors ${
                          shot.links_from_prev_end_frame
                            ? 'border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'border-[#E2DFD7] bg-white text-[#6E6A63] hover:border-[#DCD9D0] hover:text-[#191817]'
                        }`}
                      >
                        {shot.links_from_prev_end_frame ? (
                          <>
                            <span
                              className="h-2 w-2 rounded-full bg-[#C84B31]"
                              aria-hidden="true"
                            />
                            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              Match-Cut Linked · Prev End Frame -&gt; First Frame
                            </span>
                          </>
                        ) : (
                          <>
                            <Link2Off className="h-3.5 w-3.5" aria-hidden="true" />
                            <span className="tabular-nums">
                              Link Match-Cut from Sh. {String(index).padStart(2, '0')} End Frame
                            </span>
                          </>
                        )}
                      </button>

                      {shot.links_from_prev_end_frame && (
                        <button
                          type="button"
                          onClick={() => handlePullPrevLastFrame(index)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#C84B31]/35 bg-[#F9ECE8] px-3.5 text-xs font-semibold text-[#A63A22] hover:bg-[#C84B31]/15 transition-colors"
                        >
                          <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Pull Prev Last Frame</span>
                        </button>
                      )}
                    </div>

                    {bridgeNotice && (
                      <p className="mt-1 text-center text-[11px] font-medium text-[#6E6A63]">
                        {bridgeNotice}
                      </p>
                    )}

                    <div
                      className={`h-3 w-0.5 transition-colors ${
                        shot.links_from_prev_end_frame
                          ? 'bg-[#3B6E5C]'
                          : 'bg-[#DCD9D0]'
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                )}

                <ShotCardItem
                  shot={shot}
                  seriesSlug={seriesSlug}
                  creatorHandle={creatorHandle}
                  index={index}
                  totalShots={shots.length}
                  characters={characters}
                  locations={locations}
                  lenses={lenses}
                  takesForShot={takesByShotId[shot.id] ?? []}
                  blockedAnnotationCount={
                    editDecisionsByShotId?.[shot.id]?.canvasAnnotations?.length ?? 0
                  }
                  canDuplicate={!isAtGuidedLimit}
                  waterfallEvaluation={
                    economyWaterfallEnabled ? waterfallSummary.byShotId[shot.id] ?? null : null
                  }
                  speechRateCheck={speechRateByShotId[shot.id] ?? null}
                  onAutoFitDuration={(recommendedDurationSeconds) =>
                    handleAutoFitShotDuration(shot.id, recommendedDurationSeconds)
                  }
                  onUpdate={(updated) => {
                    updateShotsDraft((prev) =>
                      prev.map((item, idx) => (idx === index ? updated : item))
                    );
                  }}
                  onMove={(dir) => handleMoveShot(index, dir)}
                  onDuplicate={() => handleDuplicateShot(index)}
                  onDelete={() => handleDeleteShot(index)}
                  onOpenKeyframeCanvas={() => onOpenKeyframeCanvas?.(shot.id)}
                  onOpenDialectInspector={(platform) => {
                    onOpenShotDialect?.(shot.id, platform);
                  }}
                  onQuickLogLaunchpadTake={async (packet) => {
                    await handleQuickLogForShot(shot.id, packet);
                  }}
                  onOpenTakeBin={() => {
                    handleOpenTakeBinForShot(shot.id);
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Mobile Guided Mode Limit Banner (placed below filmstrip/monitor so primary work stage stays above fold) */}
      {isAtGuidedLimit && (
        <div
          role="status"
          className="flex md:hidden items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1 text-xs text-[#57534E]"
        >
          <Lock className="h-3.5 w-3.5 shrink-0 text-[#A63A22]" aria-hidden="true" />
          <span>
            Guided Mode limit ({shots.length}/{GUIDED_MODE_MAX_SHOTS} shots).{' '}
            <Link
              href="/maker?tab=guild"
              className="inline-flex min-h-[44px] items-center font-semibold text-[#191817] underline decoration-[#C84B31]/60 underline-offset-2 hover:text-[#A63A22]"
            >
              Unlock unlimited shots at Lv. 2 Artisan →
            </Link>
          </span>
        </div>
      )}
    </section>
  );
}
