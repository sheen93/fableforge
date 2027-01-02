'use client';

import dynamic from 'next/dynamic';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FocusEvent,
} from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeftRight,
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
  Download,
  Eye,
  KeyRound,
  Link2,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  Mic,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { parseComfyPngFile, type ParsedPngMetadata } from '@/lib/comfy-png-parser';
import {
  capturePosterFromVideoElement,
  findRecoverableGeminiTake,
  invalidateTakePosterCache,
  persistTakePosterToServer,
  selectPrimaryTakeForShot,
  setCachedShotPoster,
} from '@/lib/forge/gemini-media-preview-cache';
import {
  R2_VAULT_MAX_VIDEO_BYTES,
  formatR2VaultMegabytes,
  isAllowedR2VideoContentType,
  isUnexpiredR2PresignedUrl,
} from '@/lib/forge/r2-vault-contract';
import {
  ODIN_TTS_SPARK_COST,
  normalizeOdinVoiceName,
} from '@/lib/forge/odin-audio-studio';
import {
  ODIN_WATCH_SPARK_COST,
  validateOdinBenchmarkYoutubeUrl,
  type OdinAutopsyVerdict,
  type OdinSuggestedShotPatch,
  type OdinTakeAutopsyResult,
  type OdinWatchApiResponse,
} from '@/lib/forge/odin-directory-guardrails';
import {
  BUILTIN_ODIN_MOTION_BLUEPRINTS,
  TEMPO_PACING_OPTIONS,
  getMotionBlueprintBySlug,
  getOrderedMotionBlueprintsForMedium,
  isAnimeMediumFromGenres,
  type OdinMotionBlueprint,
  type OdinMotionBlueprintCategory,
} from '@/lib/forge/odin-motion-blueprints';
import {
  ODIN_PLATFORM_SPECS,
  evaluateEconomyWaterfallForShot,
} from '@/lib/forge/odin-platform-registry';
import {
  BEAT_ROLE_VFX_ENVELOPES,
  BEAT_ROLE_VFX_MAP,
  EXTREME_ACTION_ANGLE_MAP,
  EXTREME_ACTION_ANGLE_PRESETS,
} from '@/lib/forge/odin-sequence-compiler';
import { detectInternalEditorialCut } from '@/lib/forge/odin-semantic-linter';
import { assembleMasterShotPrompt } from '@/lib/forge/script-breakdown';
import {
  useForgeTakeMedia,
  useShotPosterUrl,
} from '@/lib/forge/use-forge-take-media';
import {
  dispatchSparkWalletUpdated,
  useSparkWallet,
} from '@/lib/forge/use-spark-wallet';
import {
  BYOK_UPDATED_EVENT,
  getByokHeaderForProvider,
  readDeviceByokVault,
} from '@/lib/storage/byok-vault';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ExtremeActionAngleSlug,
  ForgeBeatRole,
  ForgeCameraMotion,
  ForgeDialogueAudioMode,
  ForgeDialogueDeliveryMode,
  ForgePromptDensityMode,
  ForgeRenderStatus,
  ForgeShotCard,
  ForgeShotType,
  ForgeTempoPacing,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ByokProviderSlug,
  DeviceByokEntry,
  EconomyTierOverride,
  ForgeShotTake,
  OdinTakeStatus,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  FocusedShotInspectorProps,
  ShotInspectorMicroTab,
} from '@/lib/types/phase11-ultimate-forge-ui.types';
import type { BifrostBillingMode } from '@/lib/types/spark-credits.types';
import {
  getPreviewEmbedUrl,
  isSafeExternalHttpUrl,
} from '@/lib/video/providers';
import { ShotPlatformBridgeBar } from '@/components/studio/forge/bridge/ShotPlatformBridgeBar';
import { DrivingMotionSlot } from '@/components/studio/forge/DrivingMotionSlot';

const CodeCanvasPlateModal = dynamic(
  () => import('@/components/studio/forge/CodeCanvasPlateModal'),
  { ssr: false }
);

const ECONOMY_OVERRIDE_OPTIONS: ReadonlyArray<{
  value: EconomyTierOverride;
  label: string;
}> = [
  { value: 'auto', label: 'Auto' },
  { value: 'code_canvas_plate', label: '$0 Canvas' },
  { value: 'parallax_2_5d', label: '$0 2.5D' },
  { value: 'vertex_veo_lite', label: 'Veo Lite' },
  { value: 'wholesale_hub', label: 'Runware Flash' },
];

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
  'Seedance',
  'Kling',
  'Higgsfield',
  'Veo',
  'Runway',
  'Luma',
  'Hailuo / Wan',
  'ComfyUI / Flux',
  'Midjourney',
  'ElevenLabs',
];

const DIALOGUE_DELIVERY_OPTIONS: ReadonlyArray<{
  value: ForgeDialogueDeliveryMode;
  label: string;
}> = [
  { value: 'lip_sync', label: 'Lip-Sync' },
  { value: 'telepathy_closed_mouth', label: 'Telepathy (Mouth Closed)' },
  { value: 'offscreen_vo', label: 'Off-Screen VO' },
];

const DIALOGUE_AUDIO_MODES: ReadonlyArray<{
  value: ForgeDialogueAudioMode;
  label: string;
  hint?: string;
}> = [
  { value: 'native_video', label: 'Native Video Speech' },
  {
    value: 'tts_overlay_keep_sfx',
    label: 'Locked TTS + Clip SFX',
    hint: 'Best for Telepathy',
  },
  { value: 'tts_replace_audio', label: 'Locked TTS Only (ADR)' },
];

const PROMPT_DENSITY_OPTIONS: ReadonlyArray<{
  value: ForgePromptDensityMode;
  label: string;
}> = [
  { value: 'auto', label: 'Auto' },
  { value: 'full_t2v', label: 'Full T2V' },
  { value: 'compact_i2v', label: 'Compact I2V' },
];

function getKeyframeAspectClass(ratio: AspectRatio): string {
  switch (ratio) {
    case '9:16':
      return 'aspect-[9/16] max-w-[180px]';
    case '4:3':
      return 'aspect-[4/3] max-w-[320px]';
    case '1:1':
      return 'aspect-square max-w-[240px]';
    case '2.35:1':
      return 'aspect-[235/100] max-w-[420px]';
    case '16:9':
    default:
      return 'aspect-video max-w-[360px]';
  }
}

const SAFE_AUDIO_DATA_URL_RE =
  /^data:audio\/(?:wav|x-wav|mpeg|mp3|ogg);base64,[A-Za-z0-9+/=]+$/;
const MAX_AUDIO_DATA_URL_CHARS = 22_000_000;

function isValidHttpsKeyframeUrl(raw: string): boolean {
  return /^https:\/\//i.test(raw) && isSafeExternalHttpUrl(raw);
}

function isValidSafeAudioDataUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    trimmed.length > 0 &&
    trimmed.length <= MAX_AUDIO_DATA_URL_CHARS &&
    SAFE_AUDIO_DATA_URL_RE.test(trimmed)
  );
}

function sanitizeClientErrorCopy(raw: string, fallback: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return fallback;
  const redacted = cleaned.replace(
    /\b[A-Z0-9_]*(?:API_KEY|SERVICE_ROLE_KEY|SECRET_KEY|ACCESS_TOKEN|WEBHOOK_SECRET)\b/g,
    'provider configuration'
  );
  return redacted || fallback;
}

const VALID_AUTOPSY_CAMERA_MOTIONS = new Set<ForgeCameraMotion>([
  'static',
  'slow_push_in',
  'pull_back',
  'pan_left',
  'pan_right',
  'tracking_dolly',
  'handheld',
  'crane_up',
  'whip_pan',
]);

const VALID_AUTOPSY_DIALOGUE_MODES = new Set<ForgeDialogueDeliveryMode>([
  'lip_sync',
  'telepathy_closed_mouth',
  'offscreen_vo',
]);

const AUTOPSY_VERDICT_META: Record<
  OdinAutopsyVerdict,
  { label: string; className: string }
> = {
  pass: {
    label: 'Pass',
    className: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
  },
  needs_tweak: {
    label: 'Needs Tweak',
    className: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
  },
  reshoot_recommended: {
    label: 'Reshoot Recommended',
    className: 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]',
  },
};

function mapOdinSuggestedShotPatch(
  patch: OdinSuggestedShotPatch | null | undefined
): Partial<ForgeShotCard> {
  const out: Partial<ForgeShotCard> = {};
  if (!patch) return out;
  if (typeof patch.visualPrompt === 'string' && patch.visualPrompt.trim().length > 0) {
    out.visual_prompt = patch.visualPrompt.trim();
  }
  if (typeof patch.negativePrompt === 'string' && patch.negativePrompt.trim().length > 0) {
    out.negative_prompt = patch.negativePrompt.trim();
  }
  if (patch.cameraMotion && VALID_AUTOPSY_CAMERA_MOTIONS.has(patch.cameraMotion)) {
    out.camera_motion = patch.cameraMotion;
  }
  if (
    patch.dialogueDeliveryMode &&
    VALID_AUTOPSY_DIALOGUE_MODES.has(patch.dialogueDeliveryMode)
  ) {
    out.dialogue_delivery_mode = patch.dialogueDeliveryMode;
  }
  if (
    typeof patch.durationSeconds === 'number' &&
    Number.isFinite(patch.durationSeconds) &&
    patch.durationSeconds >= 0.5 &&
    patch.durationSeconds <= 120
  ) {
    out.duration_seconds = Math.round(patch.durationSeconds * 2) / 2;
  }
  return out;
}

function hasNonEmptyOdinPatch(patch: Partial<ForgeShotCard>): boolean {
  return Object.keys(patch).length > 0;
}

type BlueprintFilterTab =
  | 'recommended'
  | 'sakuga'
  | 'action'
  | 'cinema_dop'
  | 'product'
  | 'all';

const BLUEPRINT_FILTER_TABS: ReadonlyArray<{
  id: BlueprintFilterTab;
  label: string;
}> = [
  { id: 'recommended', label: 'Recommended' },
  { id: 'sakuga', label: 'Sakuga' },
  { id: 'action', label: 'Action' },
  { id: 'cinema_dop', label: 'Cinema DoP' },
  { id: 'product', label: 'Product' },
  { id: 'all', label: 'All' },
];

function matchesBlueprintFilterTab(
  bp: OdinMotionBlueprint,
  tab: BlueprintFilterTab,
  isAnime: boolean
): boolean {
  switch (tab) {
    case 'recommended':
      if (isAnime) {
        return (
          bp.category === 'anime_sakuga' ||
          bp.mediumTags.some(
            (tag) =>
              tag === '2d_anime' || tag === '2_5d_illustrated' || tag === 'all'
          )
        );
      }
      return (
        bp.category === 'cinema_dop' ||
        bp.category === 'commercial_product' ||
        bp.category === 'action_choreography' ||
        bp.mediumTags.some(
          (tag) =>
            tag === 'live_action_cinema' ||
            tag === '3d_cgi' ||
            tag === 'archival_documentary' ||
            tag === 'all'
        )
      );
    case 'sakuga':
      return bp.category === 'anime_sakuga';
    case 'action':
      return bp.category === 'action_choreography';
    case 'cinema_dop':
      return bp.category === 'cinema_dop';
    case 'product':
      return bp.category === 'commercial_product';
    case 'all':
      return true;
  }
}

const BLUEPRINT_GROUP_LABELS: Record<OdinMotionBlueprintCategory, string> = {
  anime_sakuga: 'Anime Sakuga',
  action_choreography: 'Action Choreography',
  cinema_dop: 'Cinema DoP',
  commercial_product: 'Commercial & Product',
};

function getShotTypeLabel(shotType: ForgeShotType): string {
  return SHOT_TYPE_OPTIONS.find((opt) => opt.value === shotType)?.label ?? shotType;
}

function getCameraMotionLabel(motion: ForgeCameraMotion): string {
  return CAMERA_MOTION_OPTIONS.find((opt) => opt.value === motion)?.label ?? motion;
}

function clampDurationSeconds(raw: string): number {
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return 4;
  const clamped = Math.min(120, Math.max(0.5, parsed));
  return Math.round(clamped * 2) / 2;
}

function formatSamplerCfgFromPng(parsed: ParsedPngMetadata): string | null {
  const tokens = [
    parsed.sampler?.trim() ?? '',
    typeof parsed.steps === 'number' ? `${parsed.steps} steps` : '',
    typeof parsed.cfg === 'number' ? `CFG ${parsed.cfg}` : '',
  ].filter(Boolean);
  return tokens.length > 0 ? tokens.join(' · ') : null;
}

function matchTargetModelFromPng(
  parsed: ParsedPngMetadata,
  fallbackModel: string
): string {
  const modelText = (parsed.model ?? '').toLowerCase();
  if (modelText.includes('seedance') || modelText.includes('bytedance')) {
    return 'Seedance';
  }
  if (modelText.includes('hailuo') || modelText.includes('wan')) {
    return 'Hailuo / Wan';
  }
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

function getStatusPillProps(status: ForgeRenderStatus): {
  label: string;
  className: string;
  showStar: boolean;
} {
  switch (status) {
    case 'locked':
      return {
        label: 'Locked',
        className: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
        showStar: true,
      };
    case 'rendered':
      return {
        label: 'Rendered',
        className: 'border-[#191817] bg-[#191817] text-[#FAF9F6]',
        showStar: false,
      };
    case 'keyframed':
      return {
        label: 'Keyframed',
        className: 'border-[#C84B31]/25 bg-[#FBF1EE] text-[#A63A22]',
        showStar: false,
      };
    case 'planned':
    default:
      return {
        label: 'Planned',
        className: 'border-[#DCD9D0] bg-[#F1EFEA] text-[#57534E]',
        showStar: false,
      };
  }
}

function getTakeStatusMeta(status: OdinTakeStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'succeeded':
      return {
        label: 'Succeeded',
        className: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
      };
    case 'rendering':
      return {
        label: 'Rendering',
        className: 'border-[#C84B31]/25 bg-[#FBF1EE] text-[#A63A22]',
      };
    case 'queued':
      return {
        label: 'Queued',
        className: 'border-[#C84B31]/25 bg-[#FBF1EE] text-[#A63A22]',
      };
    case 'failed':
      return {
        label: 'Failed',
        className: 'border-[#C84B31]/40 bg-[#FBF1EE] text-[#A63A22]',
      };
    case 'awaiting_external':
    default:
      return {
        label: 'Awaiting',
        className: 'border-[#DCD9D0] bg-[#F1EFEA] text-[#57534E]',
      };
  }
}

function getExecutionModeLabel(mode: ForgeShotTake['execution_mode']): string {
  switch (mode) {
    case 'byok_api':
      return 'BYOK API';
    case 'manual_embed':
      return 'Embed';
    case 'launchpad':
    default:
      return 'Launchpad';
  }
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      console.warn('[FocusedShotInspector] Clipboard write failed, trying fallback:', err);
    }
  }

  if (typeof document === 'undefined') return false;

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', 'true');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch (err) {
    console.warn('[FocusedShotInspector] Fallback clipboard copy failed:', err);
    return false;
  }
}

const VAULT_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeVaultErrorMessage(raw: string, fallback: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return fallback;
  const redacted = cleaned.replace(
    /\b[A-Z0-9_]*(?:API_KEY|SERVICE_ROLE_KEY|SECRET_KEY|ACCESS_TOKEN|WEBHOOK_SECRET|R2_[A-Z0-9_]+)\b/g,
    'storage configuration'
  );
  return redacted || fallback;
}

function isExternalEmbedTake(
  take: Pick<ForgeShotTake, 'embed_provider' | 'embed_external_id'>
): boolean {
  return Boolean(take.embed_provider && take.embed_external_id);
}

function resolveR2VideoContentType(file: File): string {
  const declared = (file.type || '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (declared) return declared;
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.webm')) return 'video/webm';
  if (lowerName.endsWith('.mov')) return 'video/quicktime';
  if (lowerName.endsWith('.mp4')) return 'video/mp4';
  return 'video/mp4';
}

function startR2PresignedPutUpload(params: {
  uploadUrl: string;
  file: File;
  contentType: string;
  onProgress: (pct: number) => void;
}): { promise: Promise<void>; abort: () => void } {
  const normalizedContentType = params.contentType.trim().toLowerCase();
  const xhr = new XMLHttpRequest();
  const promise = new Promise<void>((resolve, reject) => {
    xhr.open('PUT', params.uploadUrl, true);
    xhr.setRequestHeader('Content-Type', normalizedContentType);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.max(0, Math.min(100, Math.round((event.loaded / event.total) * 100)));
        params.onProgress(pct);
      }
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress(100);
        resolve();
      } else {
        reject(new Error(`Direct R2 upload failed (${xhr.status}).`));
      }
    };
    xhr.onerror = () => {
      reject(new Error('Network error during direct R2 upload. Check connection and try again.'));
    };
    xhr.onabort = () => {
      reject(new Error('Video upload cancelled.'));
    };
    xhr.send(params.file);
  });

  return {
    promise,
    abort: () => {
      try {
        xhr.abort();
      } catch (err) {
        console.warn('[FocusedShotInspector] XHR abort warning:', err);
      }
    },
  };
}

export interface FocusedShotInspectorExtendedProps
  extends FocusedShotInspectorProps {
  motionBlueprints?: OdinMotionBlueprint[];
}

export function FocusedShotInspector({
  shot,
  shotIndex,
  totalShots,
  previousShot,
  worldAssets,
  takes,
  blockingShapesCount,
  seriesId,
  seriesSlug = '',
  creatorHandle = '',
  autoPruneTakes = true,
  onTakeVaultMutated,
  canUseAdvancedForge,
  isAtGuidedLimit = false,
  activeMicroTab,
  onMicroTabChange,
  onUpdateShot,
  onMoveShot,
  onDuplicateShot,
  onDeleteShot,
  onToggleMatchCut,
  onOpenToolkitDock,
  onOpenKeyframeCanvas,
  onOpenShotDialect,
  onOpenShotTakeBin,
  onOpenByokVault,
  onQuickLogLaunchpadTake,
  onCrownWinningTake,
  onSplitShot,
  onFirstFrameGenerated,
  activeRunes,
  motionBlueprints,
  seriesGenres,
  onRuneLearned,
  onOpenOdinDirectory,
  onAskOdin,
}: FocusedShotInspectorExtendedProps) {
  const [durationDraft, setDurationDraft] = useState<string>(
    String(shot.duration_seconds)
  );
  const [cutRhythmDraft, setCutRhythmDraft] = useState<string>(
    typeof shot.cut_rhythm_seconds === 'number'
      ? String(shot.cut_rhythm_seconds)
      : ''
  );
  const [detailsOpen, setDetailsOpen] = useState<boolean>(false);
  const [advancedAiOpen, setAdvancedAiOpen] = useState<boolean>(canUseAdvancedForge);
  const [dropActive, setDropActive] = useState<boolean>(false);
  const [parsingPng, setParsingPng] = useState<boolean>(false);
  const [pngFeedback, setPngFeedback] = useState<{
    tone: 'sage' | 'error';
    message: string;
  } | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [failedPreviewUrls, setFailedPreviewUrls] = useState<Record<string, boolean>>({});
  const [crowningTakeId, setCrowningTakeId] = useState<string | null>(null);
  const [crownError, setCrownError] = useState<string | null>(null);
  const [syncingR2TakeId, setSyncingR2TakeId] = useState<string | null>(null);
  const [replacingVideoTakeId, setReplacingVideoTakeId] = useState<string | null>(null);
  const [replaceUploadPct, setReplaceUploadPct] = useState<number>(0);
  const [replacePhase, setReplacePhase] = useState<
    'presigning' | 'uploading' | 'committing' | null
  >(null);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [vaultFeedback, setVaultFeedback] = useState<string | null>(null);
  const [inlineVideoError, setInlineVideoError] = useState<boolean>(false);
  const [monitorCollapsed, setMonitorCollapsed] = useState<boolean>(false);
  const [isPromptFocused, setIsPromptFocused] = useState<boolean>(false);
  const promptFieldGroupRef = useRef<HTMLDivElement | null>(null);
  const focusScrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const replaceVideoInputRef = useRef<HTMLInputElement | null>(null);
  const replaceXhrAbortRef = useRef<(() => void) | null>(null);
  const [deviceKeys, setDeviceKeys] = useState<DeviceByokEntry[]>([]);
  const [generatingKeyframe, setGeneratingKeyframe] = useState<boolean>(false);
  const [keyframeError, setKeyframeError] = useState<string | null>(null);
  const [generatingRigPair, setGeneratingRigPair] = useState<boolean>(false);
  const [rigPairError, setRigPairError] = useState<string | null>(null);
  const [rigPairSuccess, setRigPairSuccess] = useState<string | null>(null);
  const [blueprintFilter, setBlueprintFilter] =
    useState<BlueprintFilterTab>('recommended');
  const [blueprintSearch, setBlueprintSearch] = useState<string>('');
  const [autopsyByTakeId, setAutopsyByTakeId] = useState<
    Record<string, OdinTakeAutopsyResult>
  >({});
  const [watchCacheMetaByTakeId, setWatchCacheMetaByTakeId] = useState<
    Record<string, { cacheHit: boolean; creditsCharged?: number; message?: string }>
  >({});
  const [watchingTakeId, setWatchingTakeId] = useState<string | null>(null);
  const [watchError, setWatchError] = useState<string | null>(null);
  const [benchmarkOpen, setBenchmarkOpen] = useState<boolean>(false);
  const [benchmarkUrlDraft, setBenchmarkUrlDraft] = useState<string>('');
  const [benchmarkUrlError, setBenchmarkUrlError] = useState<string | null>(null);
  const [appliedAutopsyIds, setAppliedAutopsyIds] = useState<Record<string, boolean>>(
    {}
  );
  const [selectedSpeakerAssetId, setSelectedSpeakerAssetId] = useState<string>('');
  const [synthesizingTts, setSynthesizingTts] = useState<boolean>(false);
  const [ephemeralTtsDataUrl, setEphemeralTtsDataUrl] = useState<string | null>(null);
  const [ttsFeedback, setTtsFeedback] = useState<{
    tone: 'sage' | 'error';
    message: string;
  } | null>(null);
  const [codeCanvasOpen, setCodeCanvasOpen] = useState<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const capturedPosterTakeIdsRef = useRef<Set<string>>(new Set());
  const { wallet } = useSparkWallet();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (focusScrollTimerRef.current) {
        clearTimeout(focusScrollTimerRef.current);
        focusScrollTimerRef.current = null;
      }
      if (replaceXhrAbortRef.current) {
        replaceXhrAbortRef.current();
        replaceXhrAbortRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const syncVault = () => {
      setDeviceKeys(readDeviceByokVault());
    };
    syncVault();
    window.addEventListener(BYOK_UPDATED_EVENT, syncVault);
    window.addEventListener('focus', syncVault);
    return () => {
      window.removeEventListener(BYOK_UPDATED_EVENT, syncVault);
      window.removeEventListener('focus', syncVault);
    };
  }, []);

  useEffect(() => {
    setKeyframeError(null);
    setRigPairError(null);
    setRigPairSuccess(null);
    setBlueprintSearch('');
    setWatchError(null);
    setBenchmarkOpen(false);
    setBenchmarkUrlDraft('');
    setBenchmarkUrlError(null);
    setAppliedAutopsyIds({});
    setSelectedSpeakerAssetId('');
    setEphemeralTtsDataUrl(null);
    setTtsFeedback(null);
    setVaultError(null);
    setVaultFeedback(null);
    setCodeCanvasOpen(false);
  }, [shot.id]);

  const primaryTake = useMemo(
    () => selectPrimaryTakeForShot(takes) ?? findRecoverableGeminiTake(takes),
    [takes]
  );
  const shotPosterUrl = useShotPosterUrl(
    shot.id,
    shot.first_frame_url,
    primaryTake?.id ?? null,
    primaryTake?.dialect_payload?.posterDataUrl ?? null
  );
  const primaryMedia = useForgeTakeMedia({
    shotKey: shot.id,
    take: primaryTake,
    seriesId,
    autoLoad: Boolean(primaryTake),
  });

  const handleCaptureMonitorPoster = (videoEl: HTMLVideoElement) => {
    if (!primaryTake) return;
    if (capturedPosterTakeIdsRef.current.has(primaryTake.id)) return;
    const dataUrl = capturePosterFromVideoElement(videoEl, 280);
    if (!dataUrl) return;
    capturedPosterTakeIdsRef.current.add(primaryTake.id);
    setCachedShotPoster(shot.id, dataUrl);
    setCachedShotPoster(primaryTake.id, dataUrl);
    void persistTakePosterToServer({
      seriesId,
      takeId: primaryTake.id,
      dataUrl,
    });
  };

  const handleSyncPrimaryToR2 = async (targetTake: ForgeShotTake) => {
    if (!seriesId || syncingR2TakeId || replacingVideoTakeId) return;
    setVaultError(null);
    setVaultFeedback(null);
    setSyncingR2TakeId(targetTake.id);
    try {
      const response = await fetch('/api/forge/r2-vault', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getByokHeaderForProvider('gemini_veo'),
        },
        body: JSON.stringify({
          action: 'sync_existing_take',
          seriesId,
          takeId: targetTake.id,
          shotId: shot.id,
        }),
      });
      const data = (await response.json().catch((err) => {
        console.warn('[FocusedShotInspector] R2 sync JSON parse warning:', err);
        return null;
      })) as {
        ok?: boolean;
        take?: ForgeShotTake;
        prunedTakeIds?: string[];
        error?: string;
      } | null;

      if (!response.ok || !data?.take) {
        throw new Error(
          sanitizeVaultErrorMessage(
            data?.error ?? '',
            `Unable to save take to R2 (${response.status}).`
          )
        );
      }

      if (mountedRef.current) {
        setInlineVideoError(false);
        setVaultFeedback(
          `Saved T${data.take.take_number} to R2${
            typeof data.take.r2_size_bytes === 'number' && data.take.r2_size_bytes > 0
              ? ` · ${formatR2VaultMegabytes(data.take.r2_size_bytes)}`
              : ''
          }.`
        );
        onTakeVaultMutated?.(data.take, data.prunedTakeIds);
      }
    } catch (err) {
      console.warn('[FocusedShotInspector] Save to R2 failed:', err);
      if (mountedRef.current) {
        setVaultError(
          sanitizeVaultErrorMessage(
            err instanceof Error ? err.message : '',
            'Unable to save take to R2.'
          )
        );
      }
    } finally {
      if (mountedRef.current) {
        setSyncingR2TakeId(null);
      }
    }
  };

  const handleReplacePrimaryVideoFile = async (
    file: File,
    targetTake: ForgeShotTake | null
  ) => {
    if (!seriesId || replacingVideoTakeId || syncingR2TakeId) return;
    setVaultError(null);
    setVaultFeedback(null);

    const contentType = resolveR2VideoContentType(file);
    if (!isAllowedR2VideoContentType(contentType)) {
      setVaultError('Select an MP4, WebM, or QuickTime (.mov) video file.');
      return;
    }
    if (file.size <= 0) {
      setVaultError('Selected video file is empty.');
      return;
    }
    if (file.size > R2_VAULT_MAX_VIDEO_BYTES) {
      setVaultError(
        `Video must be 150 MB or smaller (selected ${formatR2VaultMegabytes(file.size)}).`
      );
      return;
    }

    const activeId = targetTake?.id ?? 'new-upload';
    setReplacingVideoTakeId(activeId);
    setReplaceUploadPct(0);
    setReplacePhase('presigning');

    try {
      const presignRes = await fetch('/api/forge/r2-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'presign_replace_upload',
          seriesId,
          shotId: shot.id,
          ...(targetTake?.id && VAULT_UUID_RE.test(targetTake.id)
            ? { takeId: targetTake.id }
            : {}),
          fileSizeBytes: file.size,
          contentType,
          autoPrune: autoPruneTakes ?? true,
        }),
      });
      const presignData = (await presignRes.json().catch((err) => {
        console.warn('[FocusedShotInspector] R2 presign JSON parse warning:', err);
        return null;
      })) as {
        ok?: boolean;
        takeId?: string;
        uploadUrl?: string;
        objectKey?: string;
        contentType?: string;
        error?: string;
      } | null;

      const uploadUrl = presignData?.uploadUrl?.trim() ?? '';
      const presignedTakeId = presignData?.takeId?.trim() ?? '';
      const objectKey = presignData?.objectKey?.trim() ?? '';
      const uploadContentType =
        presignData?.contentType?.trim().toLowerCase() || contentType;

      if (
        !presignRes.ok ||
        !uploadUrl ||
        !presignedTakeId ||
        !objectKey ||
        !isUnexpiredR2PresignedUrl(uploadUrl)
      ) {
        throw new Error(
          sanitizeVaultErrorMessage(
            presignData?.error ?? '',
            `Unable to prepare R2 upload (${presignRes.status}).`
          )
        );
      }

      if (!mountedRef.current) return;
      setReplacePhase('uploading');
      const uploadTask = startR2PresignedPutUpload({
        uploadUrl,
        file,
        contentType: uploadContentType,
        onProgress: (pct) => {
          if (mountedRef.current) {
            setReplaceUploadPct(pct);
          }
        },
      });
      replaceXhrAbortRef.current = uploadTask.abort;
      await uploadTask.promise;
      replaceXhrAbortRef.current = null;

      if (!mountedRef.current) return;
      setReplacePhase('committing');
      const commitRes = await fetch('/api/forge/r2-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'commit_replace_upload',
          seriesId,
          shotId: shot.id,
          takeId: presignedTakeId,
          objectKey,
          contentType: uploadContentType,
          autoPrune: autoPruneTakes ?? true,
        }),
      });
      const commitData = (await commitRes.json().catch((err) => {
        console.warn('[FocusedShotInspector] R2 commit JSON parse warning:', err);
        return null;
      })) as {
        ok?: boolean;
        take?: ForgeShotTake;
        prunedTakeIds?: string[];
        error?: string;
      } | null;

      if (!commitRes.ok || !commitData?.take) {
        throw new Error(
          sanitizeVaultErrorMessage(
            commitData?.error ?? '',
            `Unable to finalize replaced video (${commitRes.status}).`
          )
        );
      }

      invalidateTakePosterCache(commitData.take.id, shot.id);
      capturedPosterTakeIdsRef.current.delete(commitData.take.id);

      if (mountedRef.current) {
        setInlineVideoError(false);
        const prunedCount = Array.isArray(commitData.prunedTakeIds)
          ? commitData.prunedTakeIds.length
          : 0;
        setVaultFeedback(
          `Replaced T${commitData.take.take_number} on R2${
            typeof commitData.take.r2_size_bytes === 'number' &&
            commitData.take.r2_size_bytes > 0
              ? ` · ${formatR2VaultMegabytes(commitData.take.r2_size_bytes)}`
              : ''
          }${prunedCount > 0 ? ` · Pruned ${prunedCount} draft${prunedCount === 1 ? '' : 's'}` : ''}.`
        );
        onTakeVaultMutated?.(commitData.take, commitData.prunedTakeIds);
      }
    } catch (err) {
      console.warn('[FocusedShotInspector] Replace video failed:', err);
      if (mountedRef.current) {
        setVaultError(
          sanitizeVaultErrorMessage(
            err instanceof Error ? err.message : '',
            'Unable to replace video in R2.'
          )
        );
      }
    } finally {
      replaceXhrAbortRef.current = null;
      if (replaceVideoInputRef.current) {
        replaceVideoInputRef.current.value = '';
      }
      if (mountedRef.current) {
        setReplacingVideoTakeId(null);
        setReplacePhase(null);
        setReplaceUploadPct(0);
      }
    }
  };

  useEffect(() => {
    setInlineVideoError(false);
    setCrownError(null);
    setWatchError(null);
    setBenchmarkOpen(false);
    setBenchmarkUrlDraft('');
    setBenchmarkUrlError(null);
  }, [primaryTake?.id]);

  const pngInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDurationDraft(String(shot.duration_seconds));
  }, [shot.id, shot.duration_seconds]);

  useEffect(() => {
    setCutRhythmDraft(
      typeof shot.cut_rhythm_seconds === 'number'
        ? String(shot.cut_rhythm_seconds)
        : ''
    );
  }, [shot.id, shot.cut_rhythm_seconds]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const characters = useMemo(
    () => worldAssets.filter((asset) => asset.asset_type === 'character'),
    [worldAssets]
  );
  const locations = useMemo(
    () => worldAssets.filter((asset) => asset.asset_type === 'location'),
    [worldAssets]
  );
  const lenses = useMemo(
    () => worldAssets.filter((asset) => asset.asset_type === 'lens_lut'),
    [worldAssets]
  );

  const selectedCharacters = useMemo(
    () => characters.filter((char) => shot.character_asset_ids.includes(char.id)),
    [characters, shot.character_asset_ids]
  );
  const selectedLocation = useMemo(
    () => locations.find((loc) => loc.id === shot.location_asset_id) ?? null,
    [locations, shot.location_asset_id]
  );
  const selectedLens = useMemo(
    () => lenses.find((lens) => lens.id === shot.lens_asset_id) ?? null,
    [lenses, shot.lens_asset_id]
  );

  const charactersWithVariants = useMemo(
    () => selectedCharacters.filter((char) => char.state_variants.length > 0),
    [selectedCharacters]
  );

  const defaultSpeakerCharacter = useMemo(() => {
    const firstLocked = selectedCharacters.find((char) =>
      Boolean(
        char.voice_profile_json?.customVoiceId?.trim() ||
          char.voice_profile_json?.voiceName?.trim()
      )
    );
    return firstLocked ?? selectedCharacters[0] ?? null;
  }, [selectedCharacters]);

  const activeSpeakerCharacter = useMemo(() => {
    if (selectedSpeakerAssetId) {
      const matched = selectedCharacters.find(
        (char) => char.id === selectedSpeakerAssetId
      );
      if (matched) return matched;
    }
    return defaultSpeakerCharacter;
  }, [defaultSpeakerCharacter, selectedCharacters, selectedSpeakerAssetId]);

  const internalCutCheck = useMemo(
    () =>
      detectInternalEditorialCut({
        visual_prompt: shot.visual_prompt,
        dialogue_line: shot.dialogue_line,
        duration_seconds: shot.duration_seconds,
      }),
    [shot.visual_prompt, shot.dialogue_line, shot.duration_seconds]
  );

  const keyframeByokEntry = useMemo<DeviceByokEntry | null>(() => {
    const gemini = deviceKeys.find(
      (entry) =>
        entry.provider === 'gemini_veo' && entry.apiKey.trim().length > 0
    );
    if (gemini) return gemini;
    const fal = deviceKeys.find(
      (entry) => entry.provider === 'fal_ai' && entry.apiKey.trim().length > 0
    );
    return fal ?? null;
  }, [deviceKeys]);

  const hasGeminiByokKey = useMemo(
    () =>
      deviceKeys.some(
        (entry) =>
          entry.provider === 'gemini_veo' && entry.apiKey.trim().length > 0
      ),
    [deviceKeys]
  );
  const odinWatchRailLabel = hasGeminiByokKey
    ? 'My Key · $0'
    : `${ODIN_WATCH_SPARK_COST} ⚡`;

  const keyframeBillingMode: BifrostBillingMode = keyframeByokEntry
    ? 'byok'
    : 'spark_credits';
  const keyframeRailBadge = keyframeByokEntry ? 'My Key · $0' : '1 ⚡';
  const availableSparkCredits = wallet?.availableCredits ?? 0;

  const isAnimeMedium = useMemo(
    () => isAnimeMediumFromGenres(seriesGenres, worldAssets),
    [seriesGenres, worldAssets]
  );

  const blueprintCatalog = useMemo<ReadonlyArray<OdinMotionBlueprint>>(
    () =>
      motionBlueprints && motionBlueprints.length > 0
        ? motionBlueprints
        : BUILTIN_ODIN_MOTION_BLUEPRINTS,
    [motionBlueprints]
  );

  const orderedBlueprints = useMemo(
    () => getOrderedMotionBlueprintsForMedium(blueprintCatalog, isAnimeMedium),
    [blueprintCatalog, isAnimeMedium]
  );

  const selectedBlueprint = useMemo(
    () => getMotionBlueprintBySlug(shot.motion_blueprint_slug, blueprintCatalog),
    [shot.motion_blueprint_slug, blueprintCatalog]
  );

  const blueprintFilterCounts = useMemo<Record<BlueprintFilterTab, number>>(() => {
    const counts: Record<BlueprintFilterTab, number> = {
      recommended: 0,
      sakuga: 0,
      action: 0,
      cinema_dop: 0,
      product: 0,
      all: orderedBlueprints.length,
    };
    for (const bp of orderedBlueprints) {
      if (matchesBlueprintFilterTab(bp, 'recommended', isAnimeMedium)) {
        counts.recommended += 1;
      }
      if (bp.category === 'anime_sakuga') counts.sakuga += 1;
      if (bp.category === 'action_choreography') counts.action += 1;
      if (bp.category === 'cinema_dop') counts.cinema_dop += 1;
      if (bp.category === 'commercial_product') counts.product += 1;
    }
    return counts;
  }, [orderedBlueprints, isAnimeMedium]);

  const normalizedBlueprintQuery = blueprintSearch.trim().toLowerCase();

  const matchingBlueprints = useMemo(() => {
    return orderedBlueprints.filter((bp) => {
      if (!matchesBlueprintFilterTab(bp, blueprintFilter, isAnimeMedium)) {
        return false;
      }
      if (!normalizedBlueprintQuery) return true;
      const haystack = [
        bp.title,
        bp.slug,
        bp.trajectoryDirective,
        bp.category,
        bp.category.replace(/_/g, ' '),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedBlueprintQuery);
    });
  }, [
    orderedBlueprints,
    blueprintFilter,
    isAnimeMedium,
    normalizedBlueprintQuery,
  ]);

  const blueprintGroups = useMemo(() => {
    const visibleBlueprints = [...matchingBlueprints];
    if (
      selectedBlueprint &&
      !visibleBlueprints.some(
        (bp) => bp.slug.toLowerCase() === selectedBlueprint.slug.toLowerCase()
      )
    ) {
      visibleBlueprints.unshift(selectedBlueprint);
    }

    const buckets = new Map<OdinMotionBlueprintCategory, OdinMotionBlueprint[]>([
      ['anime_sakuga', []],
      ['action_choreography', []],
      ['cinema_dop', []],
      ['commercial_product', []],
    ]);
    const extraRigs: OdinMotionBlueprint[] = [];

    for (const bp of visibleBlueprints) {
      const bucket = buckets.get(bp.category);
      if (bucket) {
        bucket.push(bp);
      } else {
        extraRigs.push(bp);
      }
    }

    const categoryOrder: ReadonlyArray<OdinMotionBlueprintCategory> = isAnimeMedium
      ? ['anime_sakuga', 'action_choreography', 'cinema_dop', 'commercial_product']
      : ['cinema_dop', 'action_choreography', 'commercial_product', 'anime_sakuga'];

    const groups: Array<{ label: string; items: OdinMotionBlueprint[] }> = [];
    for (const category of categoryOrder) {
      const items = buckets.get(category) ?? [];
      if (items.length > 0) {
        groups.push({ label: BLUEPRINT_GROUP_LABELS[category], items });
      }
    }
    if (extraRigs.length > 0) {
      groups.push({ label: 'Additional Motion Rigs', items: extraRigs });
    }
    return groups;
  }, [matchingBlueprints, selectedBlueprint, isAnimeMedium]);

  const activeTempoPacing: ForgeTempoPacing =
    shot.tempo_pacing ?? selectedBlueprint?.recommendedTempo ?? 'balanced';

  const assembledPrompt = useMemo(
    () =>
      assembleMasterShotPrompt({
        shot,
        characters: selectedCharacters,
        location: selectedLocation,
        lensLut: selectedLens,
        activeRunes,
        seriesGenres,
      }),
    [
      shot,
      selectedCharacters,
      selectedLocation,
      selectedLens,
      activeRunes,
      seriesGenres,
    ]
  );
  const appliedRunes = assembledPrompt.appliedRunes ?? [];

  const engineOptions = useMemo(() => {
    if (shot.target_model && !TARGET_ENGINES.includes(shot.target_model)) {
      return [...TARGET_ENGINES, shot.target_model];
    }
    return TARGET_ENGINES;
  }, [shot.target_model]);

  const economyEval = useMemo(() => {
    const hasVertexVeoConnected = deviceKeys.some(
      (e) => e.provider === 'vertex_veo' && e.apiKey.trim().length > 0
    );
    const hasGeminiAiStudioConnected = deviceKeys.some(
      (e) => e.provider === 'gemini_veo' && e.apiKey.trim().length > 0
    );
    const hasRunwareConnected = deviceKeys.some(
      (e) => e.provider === 'runware' && e.apiKey.trim().length > 0
    );
    return evaluateEconomyWaterfallForShot(shot, {
      hasVertexVeoConnected,
      hasGeminiAiStudioConnected,
      hasRunwareConnected,
    });
  }, [deviceKeys, shot]);

  const motionVectorCount = Array.isArray(shot.keyframe_vectors_json)
    ? shot.keyframe_vectors_json.length
    : 0;

  const winningTake = useMemo(
    () => takes.find((take) => take.is_winning_take) ?? null,
    [takes]
  );

  const recentTakes = useMemo(
    () =>
      takes
        .slice()
        .sort(
          (a, b) =>
            b.take_number - a.take_number ||
            b.created_at.localeCompare(a.created_at)
        )
        .slice(0, 5),
    [takes]
  );

  const patchShot = (patch: Partial<ForgeShotCard>) => {
    onUpdateShot(shot.id, patch);
  };

  const handleToggleCharacter = (charId: string) => {
    const exists = shot.character_asset_ids.includes(charId);
    const nextIds = exists
      ? shot.character_asset_ids.filter((id) => id !== charId)
      : [...shot.character_asset_ids, charId];
    const nextStateMap: Record<string, string> = {
      ...(shot.character_state_map ?? {}),
    };
    if (exists) {
      delete nextStateMap[charId];
    }
    const firstCharId = nextIds[0] ?? '';
    const syncedFirstLabel = firstCharId ? (nextStateMap[firstCharId] ?? '') : '';
    patchShot({
      character_asset_ids: nextIds,
      character_state_map: nextStateMap,
      wardrobe_variant_label:
        Object.keys(nextStateMap).length > 0
          ? syncedFirstLabel || null
          : exists && firstCharId === ''
            ? null
            : shot.wardrobe_variant_label,
    });
  };

  const handleSetCharacterState = (charId: string, variantLabel: string) => {
    const nextStateMap: Record<string, string> = {
      ...(shot.character_state_map ?? {}),
    };
    if (variantLabel) {
      nextStateMap[charId] = variantLabel;
    } else {
      delete nextStateMap[charId];
    }
    const firstCharId = shot.character_asset_ids[0] ?? '';
    const syncedFirstLabel = firstCharId ? (nextStateMap[firstCharId] ?? '') : '';
    patchShot({
      character_state_map: nextStateMap,
      wardrobe_variant_label: syncedFirstLabel || null,
    });
  };

  const handleGenerateStartKeyframe = async () => {
    if (generatingKeyframe) return;
    if (!seriesId) {
      setKeyframeError('Save this series first before generating a start keyframe.');
      return;
    }

    setKeyframeError(null);
    setGeneratingKeyframe(true);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (keyframeByokEntry) {
        const provider: ByokProviderSlug = keyframeByokEntry.provider;
        headers['x-ff-byok-provider'] = provider;
        headers['x-ff-byok-key'] = keyframeByokEntry.apiKey.trim();
      }

      const response = await fetch('/api/forge/keyframe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          seriesId,
          shotId: shot.id,
          aspectRatio: shot.aspect_ratio,
          ...(keyframeByokEntry ? { billingMode: 'byok' as const } : {}),
          shot,
          characters: selectedCharacters.map((char) => {
            const desiredLabel =
              shot.character_state_map?.[char.id]?.trim() ||
              (char.id === selectedCharacters[0]?.id
                ? shot.wardrobe_variant_label?.trim() ?? ''
                : '');
            const matchedVariant = desiredLabel
              ? char.state_variants.find(
                  (v) => v.label.trim().toLowerCase() === desiredLabel.toLowerCase()
                )
              : undefined;
            return {
              ...char,
              stateDelta: matchedVariant?.promptDelta?.trim() ?? '',
            };
          }),
          location: selectedLocation,
          lensLut: selectedLens,
        }),
      });

      const data = (await response.json().catch((err: unknown) => {
        console.warn('[FocusedShotInspector] Unable to parse keyframe response JSON:', err);
        return null;
      })) as {
        ok?: boolean;
        imageUrl?: string;
        aspectRatio?: AspectRatio;
        billingMode?: BifrostBillingMode;
        creditsCharged?: number;
        error?: string;
      } | null;

      if (!response.ok || !data?.ok || !data.imageUrl?.trim()) {
        const fallbackMsg =
          keyframeBillingMode === 'spark_credits' && availableSparkCredits < 1
            ? 'Not enough Spark credits. Add a Gemini or fal.ai key in Bifrost, or top up Spark credits.'
            : 'Unable to generate start keyframe right now. Please try again.';
        setKeyframeError(
          sanitizeClientErrorCopy(data?.error ?? '', fallbackMsg)
        );
        return;
      }

      const nextUrl = data.imageUrl.trim();
      setFailedPreviewUrls((prev) => {
        if (!prev[nextUrl]) return prev;
        const copy = { ...prev };
        delete copy[nextUrl];
        return copy;
      });
      patchShot({ first_frame_url: nextUrl });
      onFirstFrameGenerated?.(shot.id, nextUrl);
      dispatchSparkWalletUpdated();
    } catch (err) {
      console.warn('[FocusedShotInspector] Keyframe generation failed:', err);
      setKeyframeError(
        err instanceof Error
          ? sanitizeClientErrorCopy(
              err.message,
              'Network error while generating start keyframe.'
            )
          : 'Network error while generating start keyframe.'
      );
    } finally {
      setGeneratingKeyframe(false);
    }
  };

  const handleGenerateMotionRigPair = async () => {
    if (generatingRigPair || !selectedBlueprint) return;
    if (!seriesId) {
      setRigPairError(
        'Save this series first before generating motion rig keyframes.'
      );
      return;
    }

    setRigPairError(null);
    setRigPairSuccess(null);
    setGeneratingRigPair(true);

    try {
      const geminiHeaders = getByokHeaderForProvider('gemini_veo');
      const localByokHeaders = geminiHeaders['x-ff-byok-key']
        ? geminiHeaders
        : getByokHeaderForProvider('fal_ai');
      const hasLocalDeviceKey = Boolean(localByokHeaders['x-ff-byok-key']);

      // Omit billingMode when no local device key header is attached so the server
      // auto-resolves encrypted cloud BYOK at $0 before falling back to Spark Credits.
      const response = await fetch('/api/forge/keyframe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...localByokHeaders,
        },
        body: JSON.stringify({
          seriesId,
          shotId: shot.id,
          generationMode: 'motion_rig_pair',
          motionBlueprintSlug: selectedBlueprint.slug,
          aspectRatio: shot.aspect_ratio,
          ...(hasLocalDeviceKey ? { billingMode: 'byok' as const } : {}),
        }),
      });

      const data = (await response.json().catch((err: unknown) => {
        console.warn(
          '[FocusedShotInspector] Unable to parse motion rig keyframe response JSON:',
          err
        );
        return null;
      })) as {
        ok?: boolean;
        firstFrameUrl?: string;
        lastFrameUrl?: string;
        error?: string;
      } | null;

      dispatchSparkWalletUpdated();

      if (!mountedRef.current) return;

      const nextFirstUrl = data?.firstFrameUrl?.trim() ?? '';
      const nextLastUrl = data?.lastFrameUrl?.trim() ?? '';

      if (!response.ok || !data?.ok || (!nextFirstUrl && !nextLastUrl)) {
        const fallbackMsg =
          response.status === 402
            ? 'Not enough Spark credits. Add a Gemini or fal.ai key in Bifrost for $0, or top up Spark credits.'
            : 'Unable to generate motion rig keyframes right now. Please try again.';
        setRigPairError(sanitizeClientErrorCopy(data?.error ?? '', fallbackMsg));
        return;
      }

      setFailedPreviewUrls((prev) => {
        const copy = { ...prev };
        if (nextFirstUrl && copy[nextFirstUrl]) delete copy[nextFirstUrl];
        if (nextLastUrl && copy[nextLastUrl]) delete copy[nextLastUrl];
        return copy;
      });
      patchShot({
        ...(nextFirstUrl ? { first_frame_url: nextFirstUrl } : {}),
        ...(nextLastUrl ? { last_frame_url: nextLastUrl } : {}),
        render_status: 'keyframed',
      });
      if (nextFirstUrl) {
        onFirstFrameGenerated?.(shot.id, nextFirstUrl);
      }
      setRigPairSuccess(
        `Generated Start + End keyframes for "${selectedBlueprint.title}".`
      );
    } catch (err) {
      console.warn('[FocusedShotInspector] Motion rig pair generation failed:', err);
      if (mountedRef.current) {
        setRigPairError(
          err instanceof Error
            ? sanitizeClientErrorCopy(
                err.message,
                'Network error while generating motion rig keyframes.'
              )
            : 'Network error while generating motion rig keyframes.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setGeneratingRigPair(false);
      }
    }
  };

  const handlePngIntakeFile = async (file: File) => {
    setPngFeedback(null);
    if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') {
      setPngFeedback({
        tone: 'error',
        message: 'Choose a .png exported from ComfyUI or Automatic1111.',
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
        matchedModel,
      ].filter(Boolean);

      setPngFeedback({
        tone: 'sage',
        message: `Loaded metadata from "${file.name}" (${summaryParts.join(' · ')}).`,
      });
    } catch (err) {
      console.warn('[FocusedShotInspector] PNG parse error:', err);
      setPngFeedback({
        tone: 'error',
        message: `Could not read metadata from "${file.name}".`,
      });
    } finally {
      setParsingPng(false);
    }
  };

  const handleDropPng = async (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setDropActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      await handlePngIntakeFile(file);
    }
  };

  const handleCopyPrompt = async () => {
    const payload = assembledPrompt.negativePrompt
      ? `${assembledPrompt.positivePrompt}\n\nNegative: ${assembledPrompt.negativePrompt}`
      : assembledPrompt.positivePrompt;

    const ok = await copyTextWithFallback(payload);
    if (!ok) return;

    setCopiedPrompt(true);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedPrompt(false);
    }, 2000);
  };

  const handlePullPrevLastFrame = () => {
    const prevLastUrl = previousShot?.last_frame_url?.trim() ?? '';
    if (!prevLastUrl) return;
    patchShot({ first_frame_url: prevLastUrl });
  };

  const handleWatchPrimaryTake = async (
    targetTake: ForgeShotTake,
    options?: { forceRewatch?: boolean }
  ) => {
    if (watchingTakeId) return;
    const forceRewatch = options?.forceRewatch === true;
    if (!seriesId) {
      setWatchError('Save this series first before running Odin Watch Take.');
      return;
    }

    const rawBenchmark = benchmarkUrlDraft.trim();
    let normalizedBenchmark: string | null = null;
    if (rawBenchmark.length > 0) {
      normalizedBenchmark = validateOdinBenchmarkYoutubeUrl(rawBenchmark);
      if (!normalizedBenchmark) {
        setBenchmarkOpen(true);
        setBenchmarkUrlError(
          'Enter a valid YouTube URL (https://www.youtube.com/watch?v=... or https://youtu.be/...).'
        );
        return;
      }
    }

    setBenchmarkUrlError(null);
    setWatchError(null);
    setWatchingTakeId(targetTake.id);

    try {
      const freshByokHeaders = getByokHeaderForProvider('gemini_veo');
      const hasFreshDeviceKey = Boolean(freshByokHeaders['x-ff-byok-key']);

      // Omit billingMode when no device-local key exists so the server auto-resolves
      // encrypted cloud BYOK keys at $0 before falling back to Spark Credits.
      const response = await fetch('/api/forge/odin/watch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...freshByokHeaders,
        },
        body: JSON.stringify({
          seriesId,
          takeId: targetTake.id,
          ...(normalizedBenchmark ? { benchmarkYoutubeUrl: normalizedBenchmark } : {}),
          ...(forceRewatch ? { forceRewatch: true } : {}),
          ...(hasFreshDeviceKey ? { billingMode: 'byok' as const } : {}),
        }),
      });

      const data = (await response.json().catch((err: unknown) => {
        console.warn('[FocusedShotInspector] Unable to parse Odin Watch response JSON:', err);
        return null;
      })) as OdinWatchApiResponse | null;

      dispatchSparkWalletUpdated();

      if (!mountedRef.current) return;

      if (!response.ok || !data?.ok || !data.autopsy) {
        const fallbackMsg =
          !hasFreshDeviceKey && response.status === 402
            ? `Need ${ODIN_WATCH_SPARK_COST} ⚡ for Odin Watch Take. Add a Gemini key in Bifrost for $0, or top up Spark credits.`
            : 'Unable to complete Odin Watch Take right now. Please try again.';
        setWatchError(sanitizeClientErrorCopy(data?.error ?? '', fallbackMsg));
        return;
      }

      const nextAutopsy = data.autopsy;
      setAutopsyByTakeId((prev) => ({
        ...prev,
        [targetTake.id]: nextAutopsy,
      }));
      setWatchCacheMetaByTakeId((prev) => ({
        ...prev,
        [targetTake.id]: {
          cacheHit: Boolean(data.cacheHit),
          creditsCharged: data.creditsCharged ?? data.sparkCreditsCharged,
          message: data.message,
        },
      }));
      onRuneLearned?.(nextAutopsy);
    } catch (err) {
      console.warn('[FocusedShotInspector] Odin Watch Take error:', err);
      if (mountedRef.current) {
        setWatchError(
          err instanceof Error
            ? sanitizeClientErrorCopy(
                err.message,
                'Network error while running Odin Watch Take.'
              )
            : 'Network error while running Odin Watch Take.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setWatchingTakeId((prev) => (prev === targetTake.id ? null : prev));
      }
    }
  };

  const handleSynthesizeDialogueTts = async () => {
    if (synthesizingTts) return;
    const trimmedDialogue = shot.dialogue_line.trim();
    if (!trimmedDialogue) {
      setTtsFeedback({
        tone: 'error',
        message: 'Enter a dialogue line before synthesizing a locked character voice.',
      });
      return;
    }
    if (!seriesId) {
      setTtsFeedback({
        tone: 'error',
        message: 'Save this series first before synthesizing a dialogue audio stem.',
      });
      return;
    }

    const speakerVoice = activeSpeakerCharacter?.voice_profile_json;
    const customVoiceId = speakerVoice?.customVoiceId?.trim() ?? '';
    const presetVoiceName = speakerVoice?.voiceName?.trim() ?? '';
    const resolvedVoiceName =
      customVoiceId || normalizeOdinVoiceName(presetVoiceName || 'Kore');
    const actingStyleCue = speakerVoice?.actingStyleCue?.trim() || undefined;

    setTtsFeedback(null);
    setSynthesizingTts(true);

    try {
      const byokHeaders = getByokHeaderForProvider('gemini_veo');
      const hasLocalDeviceKey = Boolean(byokHeaders['x-ff-byok-key']);

      // Omit billingMode when no local device key header is attached so the server
      // auto-resolves encrypted cloud BYOK at $0 before falling back to Spark Credits.
      const response = await fetch('/api/forge/audio/tts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...byokHeaders,
        },
        body: JSON.stringify({
          seriesId,
          shotId: shot.id,
          ...(activeSpeakerCharacter
            ? { characterAssetId: activeSpeakerCharacter.id }
            : {}),
          transcript: trimmedDialogue,
          voiceName: resolvedVoiceName,
          ...(actingStyleCue ? { actingStyleCue } : {}),
          ...(hasLocalDeviceKey ? { billingMode: 'byok' as const } : {}),
        }),
      });

      const data = (await response.json().catch((err: unknown) => {
        console.warn('[FocusedShotInspector] Unable to parse TTS response JSON:', err);
        return null;
      })) as {
        ok?: boolean;
        audioUrl?: string;
        error?: string;
      } | null;

      dispatchSparkWalletUpdated();

      if (!mountedRef.current) return;

      const nextAudioUrl = data?.audioUrl?.trim() ?? '';
      if (!response.ok || !data?.ok || !nextAudioUrl) {
        const fallbackMsg =
          response.status === 402
            ? `Need ${ODIN_TTS_SPARK_COST} ⚡ for Gemini 3.8 TTS. Add a Gemini key in Bifrost for $0, or top up Spark credits.`
            : 'Unable to synthesize dialogue voice stem right now. Please try again.';
        setTtsFeedback({
          tone: 'error',
          message: sanitizeClientErrorCopy(data?.error ?? '', fallbackMsg),
        });
        return;
      }

      if (!isValidHttpsKeyframeUrl(nextAudioUrl)) {
        if (isValidSafeAudioDataUrl(nextAudioUrl)) {
          setEphemeralTtsDataUrl(nextAudioUrl);
          setTtsFeedback({
            tone: 'sage',
            message: `Local voice preview ready (${resolvedVoiceName}). Audio persists to cloud storage once Migration 0018 is applied.`,
          });
          return;
        }
        setTtsFeedback({
          tone: 'error',
          message: 'TTS response returned an invalid audio URL.',
        });
        return;
      }

      setEphemeralTtsDataUrl(null);
      const currentAudioMode: ForgeDialogueAudioMode =
        shot.dialogue_audio_mode ?? 'native_video';
      const nextAudioMode: ForgeDialogueAudioMode =
        currentAudioMode === 'native_video'
          ? dialogueDeliveryMode === 'telepathy_closed_mouth'
            ? 'tts_overlay_keep_sfx'
            : 'tts_replace_audio'
          : currentAudioMode;

      patchShot({
        override_dialogue_audio_url: nextAudioUrl,
        dialogue_audio_mode: nextAudioMode,
      });
      setTtsFeedback({
        tone: 'sage',
        message: `Synthesized locked TTS stem (${resolvedVoiceName}). Active mode: ${
          nextAudioMode === 'tts_overlay_keep_sfx'
            ? 'Locked TTS + Clip SFX'
            : nextAudioMode === 'tts_replace_audio'
              ? 'Locked TTS Only (ADR)'
              : 'Native Video Speech'
        }.`,
      });
    } catch (err) {
      console.warn('[FocusedShotInspector] TTS synthesis failed:', err);
      if (mountedRef.current) {
        setTtsFeedback({
          tone: 'error',
          message:
            err instanceof Error
              ? sanitizeClientErrorCopy(
                  err.message,
                  'Network error while synthesizing dialogue voice stem.'
                )
              : 'Network error while synthesizing dialogue voice stem.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setSynthesizingTts(false);
      }
    }
  };

  const shotNumberPadded = String(
    Number.isFinite(shot.shot_number) && shot.shot_number > 0
      ? shot.shot_number
      : shotIndex + 1
  ).padStart(2, '0');
  const shotTypeLabel = getShotTypeLabel(shot.shot_type);
  const cameraMotionLabel = getCameraMotionLabel(shot.camera_motion);
  const safeDurationText = Number.isFinite(shot.duration_seconds)
    ? shot.duration_seconds.toFixed(1)
    : '0.0';
  const statusPill = getStatusPillProps(shot.render_status);
  const metadataParts = [
    shot.aspect_ratio,
    cameraMotionLabel,
    shot.seed_used?.trim() ? `Seed ${shot.seed_used.trim()}` : 'Unseeded',
  ];

  const overrideAudioUrlTrimmed = shot.override_dialogue_audio_url?.trim() ?? '';
  const hasValidHttpsDialogueAudio =
    Boolean(overrideAudioUrlTrimmed) &&
    isValidHttpsKeyframeUrl(overrideAudioUrlTrimmed);
  const dialogueAudioMode: ForgeDialogueAudioMode =
    shot.dialogue_audio_mode ?? 'native_video';

  const hasSecondaryNotes = Boolean(
    shot.speaker_name.trim() ||
      shot.dialogue_line.trim() ||
      shot.sfx_ambient_note.trim() ||
      shot.human_craft_note.trim() ||
      hasValidHttpsDialogueAudio
  );

  const firstFrameTrimmed = shot.first_frame_url?.trim() ?? '';
  const hasValidHttpsFirstFrame =
    Boolean(firstFrameTrimmed) && isValidHttpsKeyframeUrl(firstFrameTrimmed);
  const showFirstFrameThumb =
    hasValidHttpsFirstFrame && !failedPreviewUrls[firstFrameTrimmed];

  const promptDensityMode: ForgePromptDensityMode =
    shot.prompt_density_mode ?? 'auto';
  const isEffectiveCompactI2v =
    promptDensityMode === 'compact_i2v' ||
    (promptDensityMode === 'auto' && Boolean(firstFrameTrimmed));

  const dialogueDeliveryMode: ForgeDialogueDeliveryMode =
    shot.dialogue_delivery_mode ?? 'lip_sync';

  const lastFrameTrimmed = shot.last_frame_url?.trim() ?? '';
  const showLastFrameThumb =
    Boolean(lastFrameTrimmed) &&
    isSafeExternalHttpUrl(lastFrameTrimmed) &&
    !failedPreviewUrls[lastFrameTrimmed];

  const microTabs: ReadonlyArray<{ id: ShotInspectorMicroTab; label: string }> = [
    { id: 'prompt_cast', label: 'Prompt' },
    { id: 'frame_dialect', label: 'Frame' },
    { id: 'takes', label: `Takes (${takes.length})` },
  ];

  const handlePromptFieldFocus = (
    event: FocusEvent<HTMLTextAreaElement | HTMLInputElement>
  ) => {
    setIsPromptFocused(true);
    const targetEl = event.currentTarget;
    if (focusScrollTimerRef.current) {
      clearTimeout(focusScrollTimerRef.current);
    }
    const scrollTarget = () => {
      targetEl.scrollIntoView({ block: 'center', behavior: 'instant' });
    };
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(scrollTarget);
      focusScrollTimerRef.current = setTimeout(scrollTarget, 60);
    }
  };

  const handlePromptFieldBlur = (
    event: FocusEvent<HTMLTextAreaElement | HTMLInputElement>
  ) => {
    const next = event.relatedTarget as Node | null;
    if (next && promptFieldGroupRef.current?.contains(next)) {
      return;
    }
    if (focusScrollTimerRef.current) {
      clearTimeout(focusScrollTimerRef.current);
      focusScrollTimerRef.current = null;
    }
    setIsPromptFocused(false);
  };

  return (
    <article
      aria-label={`Shot ${shotNumberPadded} inspector`}
      onDragOver={(event) => {
        if (activeMicroTab === 'prompt_cast') {
          event.preventDefault();
          setDropActive(true);
        }
      }}
      onDragLeave={(event) => {
        if (
          activeMicroTab === 'prompt_cast' &&
          !event.currentTarget.contains(event.relatedTarget as Node | null)
        ) {
          setDropActive(false);
        }
      }}
      onDrop={(event) => {
        if (activeMicroTab === 'prompt_cast') {
          void handleDropPng(event);
        }
      }}
      className={`flex min-w-0 flex-col gap-2 sm:gap-3.5 rounded-2xl border bg-white p-2.5 sm:p-4 shadow-[0_4px_16px_rgba(25,24,23,0.04)] transition-colors ${
        dropActive
          ? 'border-[#C84B31] ring-2 ring-[#C84B31]/20'
          : 'border-[#E2DFD7]'
      }`}
    >
      {/* Hidden PNG Metadata File Input */}
      <input
        ref={pngInputRef}
        type="file"
        accept="image/png"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) {
            void handlePngIntakeFile(file);
          }
        }}
      />

      {/* Inspector Header (compact 1-row on mobile; actions sit below monitor on < sm so stage stays above fold) */}
      <div
        className={`${
          isPromptFocused && activeMicroTab === 'prompt_cast'
            ? 'hidden sm:contents'
            : 'contents'
        }`}
      >
        <header
          data-testid="focused-shot-header"
          className="order-2 sm:order-1 flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between min-w-0"
        >
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:items-start sm:gap-3">
            {shotPosterUrl && !failedPreviewUrls[shotPosterUrl] && (
              <button
                type="button"
                onClick={() => onMicroTabChange('takes')}
                aria-label={`Open rendered take preview for Shot ${shotNumberPadded}`}
                className={`${
                  primaryTake ? 'hidden sm:block' : 'block'
                } group relative h-11 w-16 min-h-[44px] min-w-[44px] shrink-0 overflow-hidden rounded-lg border border-[#DCD9D0] bg-[#161514] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31]`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={shotPosterUrl}
                  alt=""
                  onError={() =>
                    setFailedPreviewUrls((prev) => ({
                      ...prev,
                      [shotPosterUrl]: true,
                    }))
                  }
                  className="h-full w-full object-cover opacity-90 transition-opacity group-hover:opacity-100"
                />
                {primaryTake && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#161514]/25"
                  >
                    <Play className="h-3.5 w-3.5 fill-[#FAF9F6] text-[#FAF9F6] drop-shadow" />
                  </span>
                )}
              </button>
            )}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <h3
                  data-testid="focused-shot-title"
                  className="truncate sm:whitespace-normal font-serif text-base sm:text-xl font-medium leading-tight sm:leading-snug tabular-nums text-[#191817] break-words"
                >
                  Shot {shotNumberPadded} · {shotTypeLabel} · {safeDurationText}s
                </h3>
                <span
                  className={`sm:hidden shrink-0 inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusPill.className}`}
                >
                  {statusPill.showStar && (
                    <Star className="h-2.5 w-2.5 shrink-0 fill-current" aria-hidden="true" />
                  )}
                  <span>{statusPill.label}</span>
                </span>
              </div>
              <p className="hidden sm:block truncate text-xs tabular-nums text-[#57534E]">
                {metadataParts.join(' · ')}
              </p>
            </div>
          </div>

          <span
            className={`hidden sm:inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusPill.className}`}
          >
            {statusPill.showStar && (
              <Star className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
            )}
            <span>{statusPill.label}</span>
          </span>
        </header>

        <div className="order-3 sm:order-1 flex w-full sm:w-auto flex-col sm:flex-row sm:items-center sm:justify-end gap-1.5 min-w-0">
          <div
            className="flex flex-nowrap overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:flex-wrap items-center justify-start sm:justify-end gap-1.5 sm:gap-1"
            role="group"
            aria-label={`Actions for Shot ${shotNumberPadded}`}
          >
            <button
              type="button"
              disabled={shotIndex === 0}
              onClick={() => onMoveShot(shotIndex, -1)}
              aria-label={`Move Shot ${shotNumberPadded} up`}
              title="Move shot earlier"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={shotIndex >= totalShots - 1}
              onClick={() => onMoveShot(shotIndex, 1)}
              aria-label={`Move Shot ${shotNumberPadded} down`}
              title="Move shot later"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {shotIndex > 0 && (
              <button
                type="button"
                onClick={() => onToggleMatchCut(shotIndex)}
                aria-pressed={shot.links_from_prev_end_frame}
                aria-label={
                  shot.links_from_prev_end_frame
                    ? `Unlink match-cut from previous shot`
                    : `Link match-cut from previous shot`
                }
                title={
                  shot.links_from_prev_end_frame
                    ? 'Match-cut linked from previous end frame'
                    : 'Link match-cut from previous end frame'
                }
                className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border transition-colors ${
                  shot.links_from_prev_end_frame
                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6] hover:opacity-90'
                    : 'border-[#E2DFD7] bg-[#FAF9F6] text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817]'
                }`}
              >
                <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              disabled={isAtGuidedLimit}
              onClick={() => onDuplicateShot(shot.id)}
              aria-label={
                isAtGuidedLimit
                  ? `Duplicate disabled — Guided Mode limit reached`
                  : `Duplicate Shot ${shotNumberPadded}`
              }
              title={
                isAtGuidedLimit
                  ? 'Guided Mode limit (6/6 shots) reached — earn Lv. 2 Artisan Badge for unlimited shots'
                  : 'Duplicate shot'
              }
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {onAskOdin && (
              <button
                type="button"
                onClick={() => onAskOdin({ shotId: shot.id })}
                aria-label={`Ask Odin about Shot ${shotNumberPadded}`}
                title="Ask Odin Counsel about this shot"
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#FAF9F6] px-3 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
              >
                <MessageSquare
                  className="h-3.5 w-3.5 shrink-0 text-[#A63A22]"
                  aria-hidden="true"
                />
                <span>Ask Odin</span>
              </button>
            )}

            <div className="shrink-0 border-l border-[#E2DFD7] pl-1.5 sm:ml-0.5">
              <button
                type="button"
                onClick={() => onDeleteShot(shot.id)}
                aria-label={`Delete Shot ${shotNumberPadded}`}
                title="Delete shot"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] text-[#A63A22] transition-colors hover:bg-[#FBF1EE]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {isAtGuidedLimit && (
            <p className="text-[11px] text-[#57534E] sm:text-right">
              6/6 Guided limit · Duplicate unlocks at Lv. 2
            </p>
          )}
        </div>
      </div>

      {/* Persistent Main-Desk Cinema Shot Monitor (always mounted above the 3 tabs) */}
      {primaryTake && (() => {
        const primaryPlatformLabel =
          ODIN_PLATFORM_SPECS[primaryTake.platform_slug]?.targetModelLabel ??
          primaryTake.platform_slug;
        const hasPrimaryEmbed = isExternalEmbedTake(primaryTake);
        const isCrowningPrimary = crowningTakeId === primaryTake.id;
        const isPrimaryVaulted = Boolean(
          primaryTake.storage_status === 'r2_synced' &&
            primaryTake.r2PlaybackUrl &&
            isUnexpiredR2PresignedUrl(primaryTake.r2PlaybackUrl)
        );
        const isSyncingPrimary = syncingR2TakeId === primaryTake.id;
        const isReplacingPrimary = Boolean(replacingVideoTakeId);
        const canSyncPrimaryToR2 =
          Boolean(seriesId) &&
          primaryTake.status === 'succeeded' &&
          !hasPrimaryEmbed &&
          !isPrimaryVaulted &&
          VAULT_UUID_RE.test(primaryTake.id);
        const downloadFilename = `fableforge-s${shotNumberPadded}-t${String(primaryTake.take_number).padStart(2, '0')}.mp4`;
        const primaryDownloadHref =
          isPrimaryVaulted && primaryTake.r2DownloadUrl && isUnexpiredR2PresignedUrl(primaryTake.r2DownloadUrl)
            ? primaryTake.r2DownloadUrl
            : primaryMedia.playableUrl;
        const isKeyRelatedError = Boolean(
          primaryMedia.errorMessage &&
            /(key|auth|connect|vault|api|401|403)/i.test(primaryMedia.errorMessage)
        );
        const statusLabel = primaryTake.is_winning_take
          ? '★ Winning Take'
          : primaryTake.status === 'succeeded'
            ? 'Draft Ready'
            : 'Recovering Preview';
        const replaceButtonLabel = isReplacingPrimary
          ? replacePhase === 'uploading'
            ? `Uploading ${replaceUploadPct}%…`
            : replacePhase === 'committing'
              ? 'Saving…'
              : 'Preparing…'
          : 'Replace Video';

        const handleCrownPrimary = async () => {
          if (!onCrownWinningTake || isCrowningPrimary) return;
          setCrownError(null);
          setCrowningTakeId(primaryTake.id);
          try {
            await onCrownWinningTake(shot.id, primaryTake);
          } catch (err) {
            console.warn('[FocusedShotInspector] Crown winner failed:', err);
            setCrownError(
              err instanceof Error
                ? err.message
                : 'Unable to crown winning take.'
            );
          } finally {
            setCrowningTakeId(null);
          }
        };

        return (
          <section
            aria-label="Persistent shot video monitor"
            className={`${
              isPromptFocused && activeMicroTab === 'prompt_cast'
                ? 'hidden sm:flex'
                : 'flex'
            } order-1 sm:order-2 min-w-0 flex-col gap-1.5 sm:gap-2 rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-1.5 sm:p-3`}
          >
            <input
              ref={replaceVideoInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              className="hidden"
              aria-hidden="true"
              tabIndex={-1}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) {
                  void handleReplacePrimaryVideoFile(file, primaryTake);
                } else {
                  event.currentTarget.value = '';
                }
              }}
            />

            <div className="order-2 sm:order-1 flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span
                  className={`inline-flex shrink-0 max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                    primaryTake.is_winning_take
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
                  }`}
                >
                  {primaryTake.is_winning_take && (
                    <Star className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
                  )}
                  <span className="truncate">
                    Take #{String(primaryTake.take_number).padStart(2, '0')} · {primaryPlatformLabel} · {statusLabel}
                  </span>
                </span>

                {isPrimaryVaulted && (
                  <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                    <Cloud className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>
                      Vaulted on R2
                      {typeof primaryTake.r2_size_bytes === 'number' &&
                      primaryTake.r2_size_bytes > 0
                        ? ` · ${formatR2VaultMegabytes(primaryTake.r2_size_bytes)}`
                        : ''}
                    </span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {!primaryTake.is_winning_take &&
                  primaryTake.status === 'succeeded' &&
                  onCrownWinningTake && (
                    <button
                      type="button"
                      disabled={isCrowningPrimary}
                      onClick={() => void handleCrownPrimary()}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {isCrowningPrimary ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Star className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                      )}
                      <span>{isCrowningPrimary ? 'Crowning…' : '★ Crown Winner'}</span>
                    </button>
                  )}

                {canSyncPrimaryToR2 && (
                  <button
                    type="button"
                    disabled={isSyncingPrimary || isReplacingPrimary}
                    onClick={() => void handleSyncPrimaryToR2(primaryTake)}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 text-xs font-semibold text-[#3B6E5C] transition-colors hover:bg-[#D8E7DF] disabled:opacity-55"
                  >
                    {isSyncingPrimary ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>{isSyncingPrimary ? 'Saving…' : 'Save to R2'}</span>
                  </button>
                )}

                {Boolean(seriesId) && (
                  <button
                    type="button"
                    disabled={isReplacingPrimary || isSyncingPrimary}
                    onClick={() => {
                      setVaultError(null);
                      replaceVideoInputRef.current?.click();
                    }}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:opacity-55 tabular-nums"
                  >
                    {isReplacingPrimary ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#C84B31]" aria-hidden="true" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                    )}
                    <span>{replaceButtonLabel}</span>
                  </button>
                )}

                {primaryDownloadHref && !hasPrimaryEmbed && (
                  <a
                    href={primaryDownloadHref}
                    download={downloadFilename}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download .mp4</span>
                  </a>
                )}

                <button
                  type="button"
                  aria-expanded={!monitorCollapsed}
                  onClick={() => setMonitorCollapsed((prev) => !prev)}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#57534E] transition-colors hover:bg-[#ECE9E1] hover:text-[#191817]"
                >
                  {monitorCollapsed ? (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Show Monitor</span>
                    </>
                  ) : (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Collapse</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {!monitorCollapsed && (
              <div
                data-primary-work-stage="true"
                className="order-1 sm:order-2 relative flex aspect-video max-h-[210px] sm:max-h-[280px] w-full items-center justify-center overflow-hidden rounded-xl border border-[#2B2927] bg-[#161514] text-[#FAF9F6]"
              >
                {hasPrimaryEmbed &&
                primaryTake.embed_provider &&
                primaryTake.embed_external_id ? (
                  <iframe
                    key={primaryTake.id}
                    src={getPreviewEmbedUrl(
                      primaryTake.embed_provider,
                      primaryTake.embed_external_id,
                      true
                    )}
                    title={`Shot ${shotNumberPadded} Take ${primaryTake.take_number} preview`}
                    allow="autoplay; fullscreen; picture-in-picture"
                    allowFullScreen
                    className="h-full w-full border-0"
                  />
                ) : primaryMedia.playableUrl && !inlineVideoError ? (
                  <video
                    key={`${primaryTake.id}-${primaryTake.r2_object_key ?? ''}-${primaryTake.r2_synced_at ?? ''}`}
                    controls
                    playsInline
                    preload="metadata"
                    crossOrigin={
                      /^https?:\/\//i.test(primaryMedia.playableUrl)
                        ? 'anonymous'
                        : undefined
                    }
                    poster={primaryMedia.posterUrl ?? shotPosterUrl ?? undefined}
                    src={primaryMedia.playableUrl}
                    onLoadedData={(e) => handleCaptureMonitorPoster(e.currentTarget)}
                    onCanPlay={(e) => handleCaptureMonitorPoster(e.currentTarget)}
                    onTimeUpdate={(e) => handleCaptureMonitorPoster(e.currentTarget)}
                    onError={() => setInlineVideoError(true)}
                    className="h-full w-full bg-[#161514] object-contain"
                  />
                ) : primaryMedia.isLoading ? (
                  <div className="flex flex-col items-center justify-center gap-2 p-4 text-center">
                    <Loader2
                      className="h-6 w-6 animate-spin text-[#FAF9F6]"
                      aria-hidden="true"
                    />
                    <p className="text-xs font-medium text-[#FAF9F6]">
                      Streaming Gemini Omni preview…
                    </p>
                  </div>
                ) : primaryMedia.errorMessage || inlineVideoError ? (
                  <div
                    role="alert"
                    className="flex max-w-md flex-col items-center justify-center gap-2.5 p-4 text-center"
                  >
                    <AlertCircle
                      className="h-5 w-5 text-[#FAF9F6]"
                      aria-hidden="true"
                    />
                    <p className="text-xs leading-relaxed text-[#FAF9F6]/85">
                      {primaryMedia.errorMessage ??
                        'Browser could not decode this video stream. Retry or inspect in Full Take Bin.'}
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {isKeyRelatedError && onOpenByokVault && (
                        <button
                          type="button"
                          onClick={onOpenByokVault}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#FAF9F6] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
                        >
                          <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Open Bifrost · Connect Gemini Key</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setInlineVideoError(false);
                          primaryMedia.retryLoad();
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#FAF9F6]/25 bg-[#FAF9F6]/10 px-4 text-xs font-semibold text-[#FAF9F6] transition-colors hover:bg-[#FAF9F6]/20"
                      >
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Retry Preview</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-1.5 p-4 text-center">
                    <Clapperboard
                      className="h-5 w-5 text-[#FAF9F6]/60"
                      aria-hidden="true"
                    />
                    <p className="text-xs text-[#FAF9F6]/75">
                      Take ready in Full Take Bin.
                    </p>
                  </div>
                )}
              </div>
            )}

            {crownError && (
              <p role="alert" className="order-3 text-xs font-medium text-[#9F2E1A] break-words">
                {crownError}
              </p>
            )}

            {vaultError && (
              <p role="alert" className="order-3 text-xs font-medium text-[#9F2E1A] break-words">
                {vaultError}
              </p>
            )}

            {vaultFeedback && !vaultError && (
              <p role="status" className="order-3 text-xs font-medium text-[#3B6E5C] break-words">
                {vaultFeedback}
              </p>
            )}

            {/* Compact Odin Watch Take controls + Inline Multimodal Take Autopsy Card */}
            {/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(primaryTake.id) &&
              primaryTake.status !== 'failed' &&
              (primaryTake.status === 'succeeded' ||
                Boolean(primaryTake.embed_provider && primaryTake.embed_external_id) ||
                Boolean(primaryTake.preview_video_url?.trim()) ||
                Boolean(primaryTake.provider_job_id?.trim()) ||
                Boolean(primaryTake.provider_status_url?.trim())) && (() => {
              const isWatchingPrimary = watchingTakeId === primaryTake.id;
              const primaryAutopsy = autopsyByTakeId[primaryTake.id] ?? null;
              const primaryWatchCacheMeta = watchCacheMetaByTakeId[primaryTake.id] ?? null;
              const isPrimaryCacheHit = Boolean(primaryWatchCacheMeta?.cacheHit);
              const verdictMeta = primaryAutopsy
                ? (AUTOPSY_VERDICT_META[primaryAutopsy.verdict] ??
                    AUTOPSY_VERDICT_META.needs_tweak)
                : null;
              const mappedPatch = primaryAutopsy
                ? mapOdinSuggestedShotPatch(primaryAutopsy.suggestedShotPatch)
                : {};
              const canApplyPatch = Boolean(
                primaryAutopsy && hasNonEmptyOdinPatch(mappedPatch)
              );
              const isApplied = Boolean(
                primaryAutopsy && appliedAutopsyIds[primaryAutopsy.id]
              );
              const spawnedRune = primaryAutopsy?.spawnedRune ?? null;
              const isRuneActive = Boolean(
                spawnedRune &&
                  spawnedRune.golden_eval_passed &&
                  spawnedRune.status === 'active'
              );

              return (
                <div className="order-4 min-w-0 space-y-2 border-t border-[#E2DFD7] pt-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={Boolean(watchingTakeId)}
                      onClick={() => void handleWatchPrimaryTake(primaryTake)}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                    >
                      {isWatchingPrimary ? (
                        <Loader2
                          className="h-3.5 w-3.5 shrink-0 animate-spin text-[#A63A22]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Eye
                          className="h-3.5 w-3.5 shrink-0 text-[#A63A22]"
                          aria-hidden="true"
                        />
                      )}
                      <span>
                        {isWatchingPrimary ? 'Watching Take…' : 'Odin Watch Take'}
                      </span>
                      {!isWatchingPrimary && (
                        <span className="whitespace-nowrap rounded-full bg-[#FAF9F6]/15 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#FAF9F6]">
                          {odinWatchRailLabel}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      aria-expanded={benchmarkOpen}
                      onClick={() => setBenchmarkOpen((prev) => !prev)}
                      className="inline-flex min-h-[44px] max-w-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#57534E] transition-colors hover:bg-[#ECE9E1] hover:text-[#191817]"
                    >
                      <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Compare YouTube Ref</span>
                    </button>
                  </div>

                  {benchmarkOpen && (
                    <label className="block min-w-0 space-y-1">
                      <span className="block text-[11px] font-medium text-[#6E6A63]">
                        Optional reference YouTube URL (watch?v= or youtu.be/)
                      </span>
                      <input
                        type="url"
                        value={benchmarkUrlDraft}
                        onChange={(event) => {
                          const nextVal = event.target.value;
                          setBenchmarkUrlDraft(nextVal);
                          if (benchmarkUrlError) {
                            const trimmed = nextVal.trim();
                            if (!trimmed || validateOdinBenchmarkYoutubeUrl(trimmed)) {
                              setBenchmarkUrlError(null);
                            }
                          }
                        }}
                        placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                        className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                      />
                      {benchmarkUrlError && (
                        <p role="alert" className="text-[11px] font-medium text-[#A63A22] break-words">
                          {benchmarkUrlError}
                        </p>
                      )}
                    </label>
                  )}

                  {watchError && (
                    <div
                      role="alert"
                      className="flex items-start justify-between gap-2 rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-2 text-xs text-[#A63A22]"
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="min-w-0 leading-relaxed break-words">{watchError}</span>
                      </div>
                      <button
                        type="button"
                        aria-label="Dismiss Odin Watch error"
                        onClick={() => setWatchError(null)}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full hover:bg-[#C84B31]/10"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {primaryAutopsy && verdictMeta && (
                    <div
                      aria-label="Odin Multimodal Take Autopsy"
                      className="min-w-0 space-y-2.5 rounded-xl border border-[#E2DFD7] bg-white p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#191817]">
                          <Eye className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                          <span>Odin Autopsy</span>
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {isPrimaryCacheHit && (
                            <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                              Cached · 0 ⚡
                            </span>
                          )}
                          <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                            {Math.round(primaryAutopsy.alignmentScore)}/100
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${verdictMeta.className}`}
                          >
                            {verdictMeta.label}
                          </span>
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed text-[#191817] break-words">
                        {primaryAutopsy.summary}
                      </p>

                      {primaryAutopsy.timestampFindings.length > 0 && (
                        <ul className="space-y-1.5" aria-label="Timestamp findings">
                          {primaryAutopsy.timestampFindings.map((finding, idx) => (
                            <li
                              key={`${primaryAutopsy.id}-f-${idx}-${finding.timecode}`}
                              className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] p-2 text-[11px] space-y-0.5"
                            >
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="rounded-full border border-[#DCD9D0] bg-white px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#191817]">
                                  {finding.timecode}
                                </span>
                                <span className="rounded-full bg-[#ECE9E1] px-1.5 py-0.5 text-[10px] font-semibold text-[#57534E]">
                                  {finding.category.replace(/_/g, ' ')}
                                </span>
                              </div>
                              <p className="text-[#191817] leading-relaxed break-words">
                                {finding.observed}
                              </p>
                              {finding.fix && (
                                <p className="text-[#3B6E5C] leading-relaxed break-words">
                                  <span className="font-semibold">Fix:</span> {finding.fix}
                                </p>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {canApplyPatch && (
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateShot(shot.id, mappedPatch);
                              setAppliedAutopsyIds((prev) => ({
                                ...prev,
                                [primaryAutopsy.id]: true,
                              }));
                            }}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                              isApplied
                                ? 'border border-[#3B6E5C]/35 bg-[#E6EFEA] text-[#3B6E5C]'
                                : 'bg-[#191817] text-[#FAF9F6] hover:opacity-90'
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>
                              {isApplied ? 'Applied' : 'Apply Odin Fix to Shot Card'}
                            </span>
                          </button>
                        )}

                        {isPrimaryCacheHit && (
                          <button
                            type="button"
                            disabled={Boolean(watchingTakeId)}
                            onClick={() =>
                              void handleWatchPrimaryTake(primaryTake, { forceRewatch: true })
                            }
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-55"
                          >
                            {isWatchingPrimary ? (
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span>Re-Watch Fresh</span>
                          </button>
                        )}

                        {onOpenOdinDirectory && (
                          <button
                            type="button"
                            onClick={onOpenOdinDirectory}
                            className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
                          >
                            Review / Promote in Odin ↗
                          </button>
                        )}
                      </div>

                      {spawnedRune && (
                        <p
                          role="status"
                          className={`rounded-lg border px-2.5 py-2 text-[11px] font-medium break-words ${
                            isRuneActive
                              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                              : 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
                          }`}
                        >
                          {isRuneActive
                            ? `Learned & Auto-Activated in Series Sandbox: ${spawnedRune.title}`
                            : `Quarantined in Series Sandbox: ${spawnedRune.title}`}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </section>
        );
      })()}

      {/* 3-Tab Micro-Switcher */}
      <div
        role="tablist"
        aria-label={`Shot ${shotNumberPadded} sections`}
        className={`${
          isPromptFocused && activeMicroTab === 'prompt_cast'
            ? 'hidden sm:grid'
            : 'grid'
        } order-4 grid-cols-3 gap-1 rounded-xl bg-[#ECE9E1] p-1`}
      >
        {microTabs.map((tab) => {
          const isActive = activeMicroTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onMicroTabChange(tab.id)}
              className={`min-h-[44px] min-w-0 truncate whitespace-nowrap rounded-lg px-2 text-xs font-semibold tabular-nums transition-all ${
                isActive
                  ? 'bg-white text-[#191817] shadow-[0_1px_3px_rgba(25,24,23,0.08)]'
                  : 'text-[#57534E] hover:text-[#191817]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Panel 1: Prompt & Cast */}
      {activeMicroTab === 'prompt_cast' && (
        <div
          ref={promptFieldGroupRef}
          role="tabpanel"
          aria-label="Prompt and Cast"
          className="order-5 min-w-0 space-y-3"
        >
          {/* Character Pills */}
          <div className={`${isPromptFocused ? 'hidden sm:block' : 'block'} min-w-0 space-y-1.5`}>
            {characters.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {characters.map((char) => {
                  const isActive = shot.character_asset_ids.includes(char.id);
                  const stateMap = shot.character_state_map ?? {};
                  const mapHasEntries = Object.keys(stateMap).length > 0;
                  const isFirstTagged = char.id === shot.character_asset_ids[0];
                  const activeStateLabel = isActive
                    ? stateMap[char.id] ??
                      (!mapHasEntries && isFirstTagged
                        ? shot.wardrobe_variant_label ?? ''
                        : '')
                    : '';

                  return (
                    <button
                      key={char.id}
                      type="button"
                      onClick={() => handleToggleCharacter(char.id)}
                      aria-pressed={isActive}
                      className={`inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors ${
                        isActive
                          ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                          : 'border-[#E2DFD7] bg-[#F1EFEA] text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      {isActive && (
                        <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      <span className="min-w-0 truncate">{char.name}</span>
                      {activeStateLabel && (
                        <span className="min-w-0 truncate text-[10px] text-[#FAF9F6]/75">
                          · {activeStateLabel}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#6E6A63]">
                No characters in World Vault yet. Add cast sheets in World to lock seeds across shots.
              </p>
            )}

            {charactersWithVariants.length > 0 && (
              <div className="space-y-1.5 pt-1" aria-label="Per-character state selectors">
                {charactersWithVariants.map((char) => {
                  const stateMap = shot.character_state_map ?? {};
                  const mapHasEntries = Object.keys(stateMap).length > 0;
                  const isFirstTagged = char.id === shot.character_asset_ids[0];
                  const selectedVariant =
                    stateMap[char.id] ??
                    (!mapHasEntries && isFirstTagged
                      ? shot.wardrobe_variant_label ?? ''
                      : '');

                  return (
                    <div
                      key={char.id}
                      className="flex flex-wrap items-center gap-2 min-w-0"
                    >
                      <label className="inline-flex max-w-full flex-wrap items-center gap-2 text-[11px] font-medium text-[#6E6A63]">
                        <span className="shrink-0 font-semibold text-[#191817]">
                          {char.name}:
                        </span>
                        <select
                          aria-label={`State variant for ${char.name}`}
                          value={selectedVariant}
                          onChange={(event) =>
                            handleSetCharacterState(char.id, event.target.value)
                          }
                          className="min-h-[44px] min-w-0 max-w-full rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                        >
                          <option value="">Base Look</option>
                          {char.state_variants.map((variant) => {
                            const cleanLabel = variant.label.trim();
                            if (!cleanLabel) return null;
                            return (
                              <option key={variant.id || cleanLabel} value={cleanLabel}>
                                {cleanLabel}
                                {variant.episodeRange
                                  ? ` (${variant.episodeRange})`
                                  : ''}
                              </option>
                            );
                          })}
                          {selectedVariant &&
                            !char.state_variants.some(
                              (variant) =>
                                variant.label.trim().toLowerCase() ===
                                selectedVariant.toLowerCase()
                            ) && (
                              <option value={selectedVariant}>
                                {selectedVariant}
                              </option>
                            )}
                        </select>
                      </label>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Compact Location & Lens/LUT Selectors */}
          <div className={`${isPromptFocused ? 'hidden sm:grid' : 'grid'} grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0`}>
            <label className="block min-w-0 space-y-1">
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6A63]">
                <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>Location</span>
              </span>
              <select
                value={shot.location_asset_id ?? ''}
                onChange={(event) =>
                  patchShot({
                    location_asset_id: event.target.value || null,
                  })
                }
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                <option value="">Freeform setting</option>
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
                <Camera className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>Lens / LUT</span>
              </span>
              <select
                value={shot.lens_asset_id ?? ''}
                onChange={(event) =>
                  patchShot({
                    lens_asset_id: event.target.value || null,
                  })
                }
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                <option value="">Default optics</option>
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

          {/* Core Prompt Textarea */}
          <label className="block min-w-0 space-y-1">
            <span className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              <span>Visual Prompt</span>
              {dropActive && (
                <span className="text-[#A63A22] normal-case tracking-normal font-medium">
                  Release .png to import metadata
                </span>
              )}
            </span>
            <textarea
              rows={3}
              value={shot.visual_prompt}
              onFocus={handlePromptFieldFocus}
              onBlur={handlePromptFieldBlur}
              onChange={(event) => patchShot({ visual_prompt: event.target.value })}
              placeholder="Describe subject blocking, lighting contrast, and focal beat — or drop a ComfyUI / A1111 .png anywhere on this card..."
              className={`min-h-[84px] sm:min-h-[128px] w-full resize-y rounded-xl border p-3 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none ${
                dropActive
                  ? 'border-dashed border-[#C84B31] bg-[#FBF1EE]/60'
                  : 'border-[#E2DFD7] bg-[#FAF9F6]'
              }`}
            />
          </label>

          {/* Inline Mid-Clip Cut Guardrail */}
          {internalCutCheck.hasCut && (
            <div
              role="alert"
              className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3.5 py-2.5 text-xs text-[#191817]"
            >
              <div className="flex min-w-0 items-start gap-2">
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[#A63A22]"
                  aria-hidden="true"
                />
                <span className="min-w-0 leading-relaxed">
                  {internalCutCheck.reason}
                </span>
              </div>
              <button
                type="button"
                disabled={!onSplitShot}
                onClick={() => onSplitShot?.(shot.id)}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Scissors className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Split into 2 Shots</span>
              </button>
            </div>
          )}

          {/* PNG Drop Feedback */}
          {pngFeedback && (
            <div
              role={pngFeedback.tone === 'error' ? 'alert' : 'status'}
              className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                pngFeedback.tone === 'sage'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
              }`}
            >
              <div className="flex min-w-0 items-start gap-2">
                {pngFeedback.tone === 'sage' ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0">{pngFeedback.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setPngFeedback(null)}
                aria-label="Dismiss PNG import status"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full hover:bg-black/5"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Collapsible Dialogue / Speaker / SFX & Human Craft Note */}
          <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6]">
            <button
              type="button"
              aria-expanded={detailsOpen}
              onClick={() => setDetailsOpen((prev) => !prev)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 text-left text-xs font-medium text-[#191817] hover:bg-[#F1EFEA]/70 rounded-xl transition-colors"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate font-semibold">
                  Dialogue, SFX &amp; Craft Note
                </span>
                {hasSecondaryNotes && !detailsOpen && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#3B6E5C]" aria-hidden="true" />
                    <span>Added</span>
                  </span>
                )}
              </span>
              {detailsOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-[#6E6A63]" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-[#6E6A63]" aria-hidden="true" />
              )}
            </button>

            {detailsOpen && (
              <div className="space-y-2.5 border-t border-[#E2DFD7] p-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
                  <label className="block min-w-0 space-y-1">
                    <span className="block text-[11px] font-medium text-[#6E6A63]">
                      Speaker
                    </span>
                    <input
                      type="text"
                      value={shot.speaker_name}
                      onFocus={handlePromptFieldFocus}
                      onBlur={handlePromptFieldBlur}
                      onChange={(event) =>
                        patchShot({ speaker_name: event.target.value })
                      }
                      placeholder="e.g. KAI"
                      className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="block min-w-0 sm:col-span-2 space-y-1">
                    <span className="block text-[11px] font-medium text-[#57534E]">
                      Dialogue Line
                    </span>
                    <input
                      type="text"
                      value={shot.dialogue_line}
                      onFocus={handlePromptFieldFocus}
                      onBlur={handlePromptFieldBlur}
                      onChange={(event) =>
                        patchShot({ dialogue_line: event.target.value })
                      }
                      placeholder="Spoken line for animatic & native lip-sync..."
                      className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                  </label>
                </div>

                {/* Vocal Delivery Mode Segmented Pill */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-medium text-[#6E6A63]">
                    Vocal Delivery Mode
                  </span>
                  <div
                    role="group"
                    aria-label="Vocal delivery mode"
                    className="inline-flex min-h-[44px] max-w-full flex-wrap items-center gap-1 rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] p-1"
                  >
                    {DIALOGUE_DELIVERY_OPTIONS.map((opt) => {
                      const isActive = dialogueDeliveryMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={isActive}
                          onClick={() =>
                            patchShot({ dialogue_delivery_mode: opt.value })
                          }
                          className={`inline-flex min-h-[44px] items-center rounded-lg px-3 text-xs font-semibold transition-colors ${
                            isActive
                              ? 'bg-[#191817] text-[#FAF9F6]'
                              : 'text-[#57534E] hover:text-[#191817]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  {dialogueDeliveryMode === 'telepathy_closed_mouth' && (
                    <p className="text-[11px] text-[#3B6E5C]">
                      Locks lips closed in prompt compiler; delivers line as internal VO.
                    </p>
                  )}
                </div>

                {/* A1 Locked Character Voice / Telepathy / ADR Stem (Gemini 3.8 TTS) */}
                {(shot.dialogue_line.trim().length > 0 ||
                  hasValidHttpsDialogueAudio ||
                  Boolean(ephemeralTtsDataUrl)) && (() => {
                  const playableDialogueAudioUrl = hasValidHttpsDialogueAudio
                    ? overrideAudioUrlTrimmed
                    : ephemeralTtsDataUrl;
                  const speakerVoice = activeSpeakerCharacter?.voice_profile_json;
                  const speakerVoiceLabel =
                    speakerVoice?.customVoiceId?.trim() ||
                    speakerVoice?.voiceName?.trim() ||
                    '';
                  const effectiveVoicePreview = speakerVoiceLabel || 'Kore';

                  return (
                    <div className="min-w-0 space-y-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#191817]">
                          <Mic className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                          <span>A1 Audio Delivery (Gemini 3.8 TTS)</span>
                        </span>
                        {hasValidHttpsDialogueAudio && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                            <Volume2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span>TTS Stem Ready</span>
                          </span>
                        )}
                      </div>

                      <div
                        role="group"
                        aria-label="A1 dialogue audio delivery mode"
                        className="grid grid-cols-1 sm:grid-cols-3 gap-2 min-w-0"
                      >
                        {DIALOGUE_AUDIO_MODES.map((mode) => {
                          const isActive = dialogueAudioMode === mode.value;
                          return (
                            <button
                              key={mode.value}
                              type="button"
                              aria-pressed={isActive}
                              onClick={() =>
                                patchShot({ dialogue_audio_mode: mode.value })
                              }
                              className={`flex min-h-[44px] w-full min-w-0 flex-col items-center justify-center rounded-xl border px-2.5 py-2 text-center transition-colors ${
                                isActive
                                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                  : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                              }`}
                            >
                              <span className="text-[11px] font-semibold leading-tight break-words">
                                {mode.label}
                              </span>
                              {mode.hint && (
                                <span
                                  className={`mt-0.5 text-[10px] leading-tight ${
                                    isActive
                                      ? 'text-[#FAF9F6]/80'
                                      : 'text-[#3B6E5C]'
                                  }`}
                                >
                                  {mode.hint}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {selectedCharacters.length > 1 ? (
                        <label className="block min-w-0 space-y-1">
                          <span className="block text-[11px] font-medium text-[#6E6A63]">
                            Speaking Character Voice
                          </span>
                          <select
                            value={activeSpeakerCharacter?.id ?? ''}
                            onChange={(event) =>
                              setSelectedSpeakerAssetId(event.target.value)
                            }
                            className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:outline-none"
                          >
                            {selectedCharacters.map((char) => {
                              const lockName =
                                char.voice_profile_json?.customVoiceId?.trim() ||
                                char.voice_profile_json?.voiceName?.trim() ||
                                '';
                              return (
                                <option key={char.id} value={char.id}>
                                  {char.name}
                                  {lockName ? ` — Voice Locked (${lockName})` : ' — Default Kore'}
                                </option>
                              );
                            })}
                          </select>
                        </label>
                      ) : activeSpeakerCharacter ? (
                        <p className="text-[11px] text-[#6E6A63] break-words">
                          Speaking voice:{' '}
                          <span className="font-semibold text-[#191817]">
                            {activeSpeakerCharacter.name}
                          </span>{' '}
                          ·{' '}
                          <span
                            className={
                              speakerVoiceLabel
                                ? 'font-semibold text-[#3B6E5C]'
                                : 'text-[#57534E]'
                            }
                          >
                            {speakerVoiceLabel
                              ? `Voice Locked (${speakerVoiceLabel})`
                              : 'Default Kore'}
                          </span>
                        </p>
                      ) : (
                        <p className="text-[11px] text-[#6E6A63]">
                          Tag a character above to use their locked voice, or synthesize with default{' '}
                          <span className="font-semibold text-[#191817]">
                            {effectiveVoicePreview}
                          </span>
                          .
                        </p>
                      )}

                      {shot.dialogue_line.trim().length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={synthesizingTts}
                            onClick={() => void handleSynthesizeDialogueTts()}
                            className="inline-flex min-h-[44px] w-full sm:w-auto flex-wrap items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 py-2 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                          >
                            {synthesizingTts ? (
                              <>
                                <Loader2
                                  className="h-3.5 w-3.5 shrink-0 animate-spin text-[#A63A22]"
                                  aria-hidden="true"
                                />
                                <span>Synthesizing Voice Stem…</span>
                              </>
                            ) : (
                              <>
                                <Mic
                                  className="h-3.5 w-3.5 shrink-0 text-[#A63A22]"
                                  aria-hidden="true"
                                />
                                <span>Synthesize Locked Character Voice</span>
                                <span className="rounded-full bg-[#FAF9F6]/15 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#FAF9F6]">
                                  $0 My Key / {ODIN_TTS_SPARK_COST} ⚡
                                </span>
                              </>
                            )}
                          </button>

                          {(hasValidHttpsDialogueAudio || Boolean(ephemeralTtsDataUrl)) && (
                            <button
                              type="button"
                              disabled={synthesizingTts}
                              onClick={() => {
                                setTtsFeedback(null);
                                setEphemeralTtsDataUrl(null);
                                patchShot({
                                  override_dialogue_audio_url: null,
                                  dialogue_audio_mode: 'native_video',
                                });
                              }}
                              className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#57534E] transition-colors hover:bg-[#ECE9E1] hover:text-[#191817] disabled:opacity-50"
                            >
                              <X className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Clear Stem</span>
                            </button>
                          )}
                        </div>
                      )}

                      {ttsFeedback && (
                        <div
                          role={ttsFeedback.tone === 'error' ? 'alert' : 'status'}
                          className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                            ttsFeedback.tone === 'sage'
                              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                              : 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
                          }`}
                        >
                          <div className="flex min-w-0 items-start gap-2">
                            {ttsFeedback.tone === 'sage' ? (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            ) : (
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            )}
                            <span className="min-w-0 leading-relaxed break-words">
                              {ttsFeedback.message}
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-label="Dismiss TTS status"
                            onClick={() => setTtsFeedback(null)}
                            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full hover:bg-black/5"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      )}

                      {playableDialogueAudioUrl && (
                        <div className="min-w-0 space-y-1.5 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/60 p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#3B6E5C]">
                              <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>
                                {hasValidHttpsDialogueAudio
                                  ? 'Active A1 TTS Stem'
                                  : 'Local A1 Voice Preview'}
                              </span>
                            </span>
                            {shot.dialogue_line.trim().length === 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setTtsFeedback(null);
                                  setEphemeralTtsDataUrl(null);
                                  patchShot({
                                    override_dialogue_audio_url: null,
                                    dialogue_audio_mode: 'native_video',
                                  });
                                }}
                                className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817]"
                              >
                                <X className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Clear</span>
                              </button>
                            )}
                          </div>
                          <audio
                            controls
                            preload="metadata"
                            src={playableDialogueAudioUrl}
                            className="w-full"
                          />
                        </div>
                      )}
                    </div>
                  );
                })()}

                <label className="block min-w-0 space-y-1">
                  <span className="block text-[11px] font-medium text-[#6E6A63]">
                    SFX &amp; Ambient Cue
                  </span>
                  <input
                    type="text"
                    value={shot.sfx_ambient_note}
                    onChange={(event) =>
                      patchShot({ sfx_ambient_note: event.target.value })
                    }
                    placeholder="e.g. Low orbital hum, rain hiss on glass"
                    className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                  />
                </label>

                <label className="block min-w-0 space-y-1">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#3B6E5C]">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>Human Craft Note (USCO Provenance)</span>
                  </span>
                  <input
                    type="text"
                    value={shot.human_craft_note}
                    onChange={(event) =>
                      patchShot({ human_craft_note: event.target.value })
                    }
                    placeholder="Document manual paint-over, timing trim, or compositing choice..."
                    className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/50 px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#3B6E5C] focus:bg-white focus:outline-none"
                  />
                </label>
              </div>
            )}
          </div>

          {/* Primary Action Pill Row */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => onOpenToolkitDock(shot.id)}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-[#FBF1EE] px-3.5 text-xs font-semibold text-[#A63A22] transition-colors hover:bg-[#F4DFD8]"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Insert From Armory</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyPrompt()}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold text-[#FAF9F6] transition-colors ${
                copiedPrompt ? 'bg-[#3B6E5C]' : 'bg-[#191817] hover:opacity-90'
              }`}
            >
              {copiedPrompt ? (
                <>
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Copy</span>
                </>
              )}
            </button>

            {takes.length === 0 && onOpenShotTakeBin && (
              <button
                type="button"
                onClick={() => onOpenShotTakeBin(shot.id)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-white px-3.5 text-xs font-semibold text-[#A63A22] transition-colors hover:bg-[#FBF1EE]"
              >
                <Clapperboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Render / Take Bin</span>
              </button>
            )}
          </div>

          {/* Subtle Sage Pill showing applied Odin Knowledge Runes in Master Prompt */}
          {appliedRunes.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" aria-label="Applied Odin Runes">
              <span
                title={appliedRunes.map((rune) => rune.title).join(' · ')}
                className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]"
              >
                <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {appliedRunes.length} Odin {appliedRunes.length === 1 ? 'Rune' : 'Runes'} applied to Master Prompt
                </span>
              </span>
              {onOpenOdinDirectory && (
                <button
                  type="button"
                  onClick={onOpenOdinDirectory}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#3B6E5C]/30 bg-white px-3 text-[11px] font-semibold text-[#3B6E5C] transition-colors hover:bg-[#E6EFEA]"
                >
                  Review in Odin ↗
                </button>
              )}
            </div>
          )}

          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 px-3 py-1.5">
            <button
              type="button"
              aria-expanded={advancedAiOpen}
              onClick={() => setAdvancedAiOpen((prev) => !prev)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-xs font-semibold text-[#191817]"
            >
              <span>Advanced AI Parameters</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6A63]">
                <span>ComfyUI PNG Drop</span>
                {advancedAiOpen ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </button>
            {advancedAiOpen && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DFD7] pb-2 pt-2.5">
                <span className="text-[11px] text-[#6E6A63]">
                  Drop or select a ComfyUI / A1111 .png to import prompt, seed &amp; sampler.
                </span>
                <button
                  type="button"
                  disabled={parsingPng}
                  onClick={() => pngInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:opacity-50"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{parsingPng ? 'Reading...' : '.png Drop'}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab Panel 2: Frame & Formatted Prompt */}
      {activeMicroTab === 'frame_dialect' && (
        <div role="tabpanel" aria-label="Frame and Formatted Prompt" className="order-5 min-w-0 space-y-3.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            <label className="block min-w-0 sm:col-span-2 space-y-1">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Scene Slugline
              </span>
              <input
                type="text"
                value={shot.scene_slugline}
                onChange={(event) =>
                  patchShot({ scene_slugline: event.target.value })
                }
                placeholder="INT. RAINY ALLEY — NIGHT"
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-sm font-medium text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block min-w-0 space-y-1">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Shot Type
              </span>
              <select
                value={shot.shot_type}
                onChange={(event) =>
                  patchShot({ shot_type: event.target.value as ForgeShotType })
                }
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                onChange={(event) =>
                  patchShot({
                    camera_motion: event.target.value as ForgeCameraMotion,
                  })
                }
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                {CAMERA_MOTION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block min-w-0 space-y-1">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Aspect Ratio
              </span>
              <select
                value={shot.aspect_ratio}
                onChange={(event) =>
                  patchShot({ aspect_ratio: event.target.value as AspectRatio })
                }
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-sm font-medium tabular-nums text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                onChange={(event) => {
                  const val = event.target.value;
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-sm font-semibold tabular-nums text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </label>

            <label className="block min-w-0 space-y-1">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Target Model
              </span>
              <select
                value={shot.target_model}
                onChange={(event) =>
                  patchShot({ target_model: event.target.value })
                }
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                {engineOptions.map((engine) => (
                  <option key={engine} value={engine}>
                    {engine}
                  </option>
                ))}
              </select>
            </label>

            <label className="block min-w-0 space-y-1">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Render Status
              </span>
              <select
                value={shot.render_status}
                onChange={(event) =>
                  patchShot({
                    render_status: event.target.value as ForgeRenderStatus,
                  })
                }
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                {RENDER_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {/* Beat Role, Sub-Second Cut Rhythm, Extreme Action Angle & Snap-Back Lock */}
            {(() => {
              const activeBeatRole: ForgeBeatRole = shot.beat_role ?? 'standard';
              const activeBeatEnv =
                BEAT_ROLE_VFX_MAP[activeBeatRole] ?? BEAT_ROLE_VFX_MAP.standard;
              const activeAngleSlug =
                shot.extreme_angle_preset &&
                shot.extreme_angle_preset in EXTREME_ACTION_ANGLE_MAP
                  ? (shot.extreme_angle_preset as ExtremeActionAngleSlug)
                  : '';
              const activeAnglePreset = activeAngleSlug
                ? EXTREME_ACTION_ANGLE_MAP[activeAngleSlug]
                : null;
              const snapbackLocked = Boolean(shot.lock_snapback_end_frame);

              return (
                <div className="sm:col-span-2 min-w-0 space-y-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#191817]">
                      Beat Role &amp; Action Timing
                    </span>
                    <span className="text-[11px] font-medium text-[#57534E] tabular-nums">
                      {activeBeatRole === 'standard'
                        ? 'Default pacing'
                        : activeBeatEnv.label}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                    <label className="block min-w-0 space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        Beat Role
                      </span>
                      <select
                        aria-label="Beat Role"
                        value={activeBeatRole}
                        onChange={(event) =>
                          patchShot({
                            beat_role: event.target.value as ForgeBeatRole,
                          })
                        }
                        className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:outline-none"
                      >
                        {BEAT_ROLE_VFX_ENVELOPES.map((env) => (
                          <option key={env.role} value={env.role}>
                            {env.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block min-w-0 space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        Cut Rhythm (s)
                      </span>
                      <input
                        type="number"
                        aria-label="Cut Rhythm (seconds)"
                        min={0.25}
                        max={30}
                        step={0.05}
                        value={cutRhythmDraft}
                        placeholder="e.g. 0.8, 1.2, 2.5"
                        onChange={(event) => {
                          const raw = event.target.value;
                          setCutRhythmDraft(raw);
                          if (raw.trim() === '') {
                            patchShot({ cut_rhythm_seconds: null });
                            return;
                          }
                          const parsed = Number.parseFloat(raw);
                          if (Number.isFinite(parsed) && parsed >= 0.25 && parsed <= 30) {
                            patchShot({
                              cut_rhythm_seconds: Number(
                                (Math.round(parsed * 20) / 20).toFixed(2)
                              ),
                            });
                          }
                        }}
                        onBlur={() => {
                          const trimmed = cutRhythmDraft.trim();
                          if (!trimmed) {
                            setCutRhythmDraft('');
                            if (shot.cut_rhythm_seconds != null) {
                              patchShot({ cut_rhythm_seconds: null });
                            }
                            return;
                          }
                          const parsed = Number.parseFloat(trimmed);
                          if (!Number.isFinite(parsed)) {
                            setCutRhythmDraft(
                              typeof shot.cut_rhythm_seconds === 'number'
                                ? String(shot.cut_rhythm_seconds)
                                : ''
                            );
                            return;
                          }
                          const clamped = Number(
                            Math.min(30, Math.max(0.25, Math.round(parsed * 20) / 20)).toFixed(2)
                          );
                          setCutRhythmDraft(String(clamped));
                          if (clamped !== shot.cut_rhythm_seconds) {
                            patchShot({ cut_rhythm_seconds: clamped });
                          }
                        }}
                        className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm font-semibold tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                      />
                    </label>

                    <label className="block min-w-0 space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        Extreme Action Angle
                      </span>
                      <select
                        aria-label="Extreme Action Angle"
                        value={activeAngleSlug}
                        onChange={(event) => {
                          const val = event.target.value;
                          patchShot({
                            extreme_angle_preset: val ? (val as ExtremeActionAngleSlug) : null,
                          });
                        }}
                        className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:outline-none"
                      >
                        <option value="">None (Standard Framing)</option>
                        {EXTREME_ACTION_ANGLE_PRESETS.map((preset) => (
                          <option key={preset.slug} value={preset.slug}>
                            {preset.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="flex flex-col justify-end min-w-0 space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        Snap-Back Frame Lock
                      </span>
                      <button
                        type="button"
                        aria-pressed={snapbackLocked}
                        onClick={() =>
                          patchShot({
                            lock_snapback_end_frame: !snapbackLocked,
                          })
                        }
                        className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-3 text-base sm:text-sm font-semibold transition-colors ${
                          snapbackLocked
                            ? 'border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        <Lock
                          className={`h-4 w-4 shrink-0 ${
                            snapbackLocked ? 'text-[#3B6E5C]' : 'text-[#A63A22]'
                          }`}
                          aria-hidden="true"
                        />
                        <span className="truncate">
                          {snapbackLocked ? 'Elastic Snap-Back On' : 'Elastic Snap-Back'}
                        </span>
                      </button>
                    </div>
                  </div>

                  {(activeBeatEnv.directive || activeAnglePreset) && (
                    <div className="space-y-1 border-t border-[#E2DFD7] pt-2 text-[11px] leading-relaxed text-[#6E6A63]">
                      {activeBeatEnv.directive && (
                        <p>
                          <span className="font-semibold text-[#191817]">Envelope:</span>{' '}
                          {activeBeatEnv.directive}
                        </p>
                      )}
                      {activeAnglePreset && (
                        <p>
                          <span className="font-semibold text-[#191817]">Optics:</span>{' '}
                          {activeAnglePreset.focalHint} — {activeAnglePreset.framingDirective}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="sm:col-span-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 px-3 py-1.5">
              <button
                type="button"
                aria-expanded={advancedAiOpen}
                onClick={() => setAdvancedAiOpen((prev) => !prev)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-xs font-semibold text-[#191817]"
              >
                <span>Advanced AI Parameters</span>
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6E6A63]">
                  <span>Seed &amp; CFG / Sampler</span>
                  {advancedAiOpen ? (
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                </span>
              </button>

              {advancedAiOpen && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-[#E2DFD7] pb-2 pt-3 min-w-0">
                  <label className="block min-w-0 space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                      Seed
                    </span>
                    <input
                      type="text"
                      value={shot.seed_used ?? ''}
                      onChange={(event) =>
                        patchShot({
                          seed_used: event.target.value.trim() ? event.target.value : null,
                        })
                      }
                      placeholder="e.g. 7710293"
                      className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="block min-w-0 space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                      Sampler / CFG
                    </span>
                    <input
                      type="text"
                      value={shot.sampler_cfg ?? ''}
                      onChange={(event) =>
                        patchShot({
                          sampler_cfg: event.target.value.trim() ? event.target.value : null,
                        })
                      }
                      placeholder="e.g. euler · 24 steps · CFG 5.5"
                      className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* Motion Blueprint (DoP & Sakuga Rig) + Tempo Pacing */}
            <div className="sm:col-span-2 min-w-0 space-y-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <Clapperboard
                    className="h-4 w-4 shrink-0 text-[#A63A22]"
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-[#191817]">
                    Motion Blueprint (DoP &amp; Sakuga Rig)
                  </span>
                </div>
                <span className="inline-flex shrink-0 items-center rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[10px] font-semibold text-[#6E6A63]">
                  {isAnimeMedium ? 'Anime Sakuga first' : 'Cinema DoP first'}
                </span>
              </div>

              <div
                role="group"
                aria-label="Filter Motion Blueprint categories"
                className="flex flex-wrap items-center gap-1.5 min-w-0"
              >
                {BLUEPRINT_FILTER_TABS.map((tab) => {
                  const isActive = blueprintFilter === tab.id;
                  const count = blueprintFilterCounts[tab.id];
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setBlueprintFilter(tab.id)}
                      className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold transition-colors tabular-nums ${
                        isActive
                          ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                          : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                          isActive
                            ? 'bg-[#FAF9F6]/15 text-[#FAF9F6]'
                            : 'bg-[#ECE9E1] text-[#57534E]'
                        }`}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative min-w-0">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6E6A63]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={blueprintSearch}
                  onChange={(event) => setBlueprintSearch(event.target.value)}
                  placeholder={`Filter ${blueprintCatalog.length} motion rigs…`}
                  aria-label="Filter motion blueprint rigs"
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white pl-9 pr-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                />
              </div>

              <label className="block min-w-0 space-y-1">
                <span className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  <span>Blueprint Rig</span>
                  <span className="font-medium normal-case tracking-normal tabular-nums text-[#6E6A63]">
                    {matchingBlueprints.length} of {orderedBlueprints.length} shown
                  </span>
                </span>
                <select
                  aria-label="Motion Blueprint"
                  value={shot.motion_blueprint_slug ?? ''}
                  onChange={(event) => {
                    const nextSlug = event.target.value.trim();
                    setRigPairError(null);
                    setRigPairSuccess(null);
                    const matched = nextSlug
                      ? getMotionBlueprintBySlug(nextSlug, blueprintCatalog)
                      : null;
                    patchShot({
                      motion_blueprint_slug: nextSlug || null,
                      ...(matched && !shot.tempo_pacing
                        ? { tempo_pacing: matched.recommendedTempo }
                        : {}),
                    });
                  }}
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:outline-none"
                >
                  <option value="">None (Freeform Camera)</option>
                  {!selectedBlueprint && shot.motion_blueprint_slug?.trim() && (
                    <option value={shot.motion_blueprint_slug}>
                      {shot.motion_blueprint_slug}
                    </option>
                  )}
                  {blueprintGroups.map((group) => (
                    <optgroup key={group.label} label={group.label}>
                      {group.items.map((bp) => (
                        <option key={bp.slug} value={bp.slug}>
                          {bp.title}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>

              {matchingBlueprints.length === 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-white px-3 py-2 text-[11px] text-[#6E6A63]">
                  <span className="min-w-0 break-words">
                    No rigs match this filter
                    {selectedBlueprint
                      ? ' — active rig remains pinned in the selector.'
                      : '.'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setBlueprintFilter('all');
                      setBlueprintSearch('');
                    }}
                    className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                  >
                    Show All
                  </button>
                </div>
              )}

              <div className="min-w-0 space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  Tempo
                </span>
                <div
                  role="group"
                  aria-label="Tempo pacing"
                  className="grid grid-cols-1 min-[360px]:grid-cols-2 sm:grid-cols-4 gap-2 min-w-0"
                >
                  {TEMPO_PACING_OPTIONS.map((opt) => {
                    const isActive = activeTempoPacing === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => patchShot({ tempo_pacing: opt.id })}
                        className={`inline-flex min-h-[44px] w-full min-w-0 items-center justify-center rounded-full px-2.5 py-2 text-center text-[11px] font-semibold leading-tight transition-colors ${
                          isActive
                            ? 'bg-[#191817] text-[#FAF9F6]'
                            : 'border border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {selectedBlueprint && (
                <div className="min-w-0 space-y-2.5 rounded-xl border border-[#E2DFD7] bg-white p-3">
                  <div className="space-y-1.5 min-w-0">
                    <p className="text-xs leading-relaxed text-[#191817] break-words">
                      <span className="font-semibold text-[#6E6A63]">
                        Trajectory:{' '}
                      </span>
                      {selectedBlueprint.trajectoryDirective}
                    </p>
                    <p className="text-xs leading-relaxed text-[#3B6E5C] break-words">
                      <span className="font-semibold">
                        Anti-freeze physics:{' '}
                      </span>
                      {selectedBlueprint.secondaryPhysicsRule}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={generatingRigPair}
                    onClick={() => void handleGenerateMotionRigPair()}
                    className="inline-flex min-h-[44px] w-full sm:w-auto flex-wrap items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 py-2 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {generatingRigPair ? (
                      <>
                        <Loader2
                          className="h-3.5 w-3.5 shrink-0 animate-spin text-[#A63A22]"
                          aria-hidden="true"
                        />
                        <span>Generating Rig Pair…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles
                          className="h-3.5 w-3.5 shrink-0 text-[#A63A22]"
                          aria-hidden="true"
                        />
                        <span>Generate Rig Start + End Keyframes</span>
                        <span className="rounded-full bg-[#FAF9F6]/15 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#FAF9F6]">
                          My Key · $0 or 2 ⚡
                        </span>
                      </>
                    )}
                  </button>

                  {rigPairError && (
                    <div
                      role="alert"
                      className="flex items-start justify-between gap-2 rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-2 text-xs text-[#A63A22]"
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <AlertCircle
                          className="mt-0.5 h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 leading-relaxed break-words">
                          {rigPairError}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label="Dismiss motion rig error"
                        onClick={() => setRigPairError(null)}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full hover:bg-[#C84B31]/10"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}

                  {rigPairSuccess && (
                    <div
                      role="status"
                      className="flex items-start justify-between gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-2 text-xs text-[#3B6E5C]"
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <CheckCircle2
                          className="mt-0.5 h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span className="min-w-0 leading-relaxed break-words">
                          {rigPairSuccess}
                        </span>
                      </div>
                      <button
                        type="button"
                        aria-label="Dismiss motion rig status"
                        onClick={() => setRigPairSuccess(null)}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full hover:bg-black/5"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {(firstFrameTrimmed || lastFrameTrimmed) && (
                <div className="min-w-0 space-y-1.5 border-t border-[#E2DFD7] pt-3">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Start Frame → End Frame
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
                    <div className="min-w-0 space-y-1">
                      <span className="block text-[11px] font-medium text-[#6E6A63]">
                        Start Frame
                      </span>
                      <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-[#2B2927] bg-[#161514]">
                        {showFirstFrameThumb ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={firstFrameTrimmed}
                            alt={`Shot ${shotNumberPadded} rig start frame`}
                            loading="lazy"
                            onError={() =>
                              setFailedPreviewUrls((prev) => ({
                                ...prev,
                                [firstFrameTrimmed]: true,
                              }))
                            }
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <span className="px-3 text-center text-[11px] text-[#FAF9F6]/70">
                            {firstFrameTrimmed
                              ? 'Start frame unavailable'
                              : 'No start frame yet'}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="min-w-0 space-y-1">
                      <span className="block text-[11px] font-medium text-[#6E6A63]">
                        End Frame
                      </span>
                      <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border border-[#2B2927] bg-[#161514]">
                        {showLastFrameThumb ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={lastFrameTrimmed}
                            alt={`Shot ${shotNumberPadded} rig end frame`}
                            loading="lazy"
                            onError={() =>
                              setFailedPreviewUrls((prev) => ({
                                ...prev,
                                [lastFrameTrimmed]: true,
                              }))
                            }
                            className="h-full w-full object-contain"
                          />
                        ) : (
                          <span className="px-3 text-center text-[11px] text-[#FAF9F6]/70">
                            {lastFrameTrimmed
                              ? 'End frame unavailable'
                              : 'No end frame yet'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="sm:col-span-2 min-w-0 space-y-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label
                  htmlFor={`first-frame-url-${shot.id}`}
                  className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]"
                >
                  First Frame URL · Start Keyframe Studio
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {hasValidHttpsFirstFrame && isEffectiveCompactI2v && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                      <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Compact I2V Motion Prompt Active</span>
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={generatingKeyframe}
                    onClick={() => void handleGenerateStartKeyframe()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {generatingKeyframe ? (
                      <>
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin text-[#A63A22]"
                          aria-hidden="true"
                        />
                        <span>Generating…</span>
                      </>
                    ) : (
                      <>
                        <Sparkles
                          className="h-3.5 w-3.5 text-[#A63A22]"
                          aria-hidden="true"
                        />
                        <span>Generate Start Keyframe</span>
                        <span className="rounded-full bg-[#FAF9F6]/15 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#FAF9F6]">
                          {keyframeRailBadge}
                        </span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {keyframeBillingMode === 'spark_credits' &&
                availableSparkCredits < 1 && (
                  <p className="text-[11px] text-[#6E6A63]">
                    0 Spark available. Add a Gemini or fal.ai key in Bifrost for $0 generation, or top up Spark credits.
                  </p>
                )}

              {keyframeError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-2 text-xs text-[#A63A22]"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 leading-relaxed">{keyframeError}</span>
                </div>
              )}

              <div className="flex items-center gap-2 min-w-0">
                <input
                  id={`first-frame-url-${shot.id}`}
                  type="url"
                  value={shot.first_frame_url ?? ''}
                  onChange={(event) => {
                    const nextVal = event.target.value.trim();
                    patchShot({
                      first_frame_url: nextVal ? event.target.value : null,
                    });
                  }}
                  placeholder="https://... start keyframe"
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                />
                {firstFrameTrimmed && (
                  <button
                    type="button"
                    onClick={() => patchShot({ first_frame_url: null })}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#57534E] transition-colors hover:bg-[#ECE9E1] hover:text-[#191817]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Clear</span>
                  </button>
                )}
              </div>

              {hasValidHttpsFirstFrame && (
                <div className="space-y-2.5 pt-1">
                  <div
                    className={`relative w-full overflow-hidden rounded-xl border border-[#2B2927] bg-[#161514] ${getKeyframeAspectClass(shot.aspect_ratio)}`}
                  >
                    {showFirstFrameThumb ? (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={firstFrameTrimmed}
                        alt={`Shot ${shotNumberPadded} start keyframe`}
                        loading="lazy"
                        onError={() =>
                          setFailedPreviewUrls((prev) => ({
                            ...prev,
                            [firstFrameTrimmed]: true,
                          }))
                        }
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center px-3 text-center text-[11px] text-[#FAF9F6]/70">
                        Start keyframe failed to load
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-medium text-[#6E6A63]">
                      Prompt Density
                    </span>
                    <div
                      role="group"
                      aria-label="Prompt density mode"
                      className="inline-flex min-h-[44px] flex-wrap items-center gap-1 rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] p-1"
                    >
                      {PROMPT_DENSITY_OPTIONS.map((opt) => {
                        const isActive = promptDensityMode === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={isActive}
                            onClick={() =>
                              patchShot({ prompt_density_mode: opt.value })
                            }
                            className={`inline-flex min-h-[44px] items-center rounded-lg px-3 text-xs font-semibold transition-colors ${
                              isActive
                                ? 'bg-white text-[#191817] shadow-[0_1px_3px_rgba(25,24,23,0.08)]'
                                : 'text-[#57534E] hover:text-[#191817]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <label className="block min-w-0 sm:col-span-2 space-y-1">
              <span className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                <span>Last Frame URL</span>
                {showLastFrameThumb && (
                  <span className="text-[10px] normal-case tracking-normal text-[#3B6E5C]">
                    Preview ready
                  </span>
                )}
              </span>
              <div className="flex items-center gap-2 min-w-0">
                {showLastFrameThumb && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={lastFrameTrimmed}
                    alt={`Shot ${shotNumberPadded} last frame`}
                    loading="lazy"
                    onError={() =>
                      setFailedPreviewUrls((prev) => ({
                        ...prev,
                        [lastFrameTrimmed]: true,
                      }))
                    }
                    className="h-11 w-16 shrink-0 rounded-lg border border-[#E2DFD7] bg-[#161514] object-cover"
                  />
                )}
                <input
                  type="url"
                  value={shot.last_frame_url ?? ''}
                  onChange={(event) =>
                    patchShot({
                      last_frame_url: event.target.value.trim()
                        ? event.target.value
                        : null,
                    })
                  }
                  placeholder="https://... end keyframe"
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>
            </label>

            <label className="block min-w-0 sm:col-span-2 space-y-1">
              <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                Negative Prompt
              </span>
              <input
                type="text"
                value={shot.negative_prompt}
                onChange={(event) =>
                  patchShot({ negative_prompt: event.target.value })
                }
                placeholder="blurry, low contrast, watermark, frame border, extra limbs"
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          {/* Phase 26 FinOps Waterfall Override & Twin-Rail Driving Motion Slot */}
          <div className="min-w-0 space-y-2.5 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center min-w-0">
              <div className="sm:col-span-7 min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                    Economy Tier
                  </span>
                  <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                    {economyEval.badgeLabel}
                  </span>
                  {motionVectorCount > 0 && (
                    <span className="inline-flex shrink-0 items-center rounded-full border border-[#C84B31]/25 bg-[#FBF1EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22] tabular-nums">
                      {motionVectorCount} Motion Vector{motionVectorCount === 1 ? '' : 's'}
                    </span>
                  )}
                </div>
                <p className="text-[11px] leading-snug text-[#57534E]">
                  {economyEval.rationale}
                </p>
              </div>

              <label className="block sm:col-span-5 min-w-0 space-y-1">
                <span className="sr-only">Economy tier override</span>
                <select
                  value={shot.economy_tier_override ?? 'auto'}
                  onChange={(event) => {
                    const nextVal = event.target.value as EconomyTierOverride;
                    patchShot({
                      economy_tier_override: nextVal === 'auto' ? 'auto' : nextVal,
                    });
                  }}
                  aria-label="Economy tier override"
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-base sm:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:outline-none"
                >
                  {ECONOMY_OVERRIDE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <DrivingMotionSlot
              seriesId={seriesId ?? ''}
              shot={shot}
              onUpdateShot={onUpdateShot}
              onOpenCodeCanvas={() => setCodeCanvasOpen(true)}
              economyBadgeLabel={economyEval.badgeLabel}
            />
          </div>

          {/* Frame & Block Action Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenKeyframeCanvas?.(shot.id)}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#C84B31]/30 bg-[#FBF1EE] px-4 text-xs font-semibold text-[#A63A22] transition-colors hover:bg-[#F4DFD8]"
            >
              <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Frame &amp; Block</span>
            </button>

            {(economyEval.tier === 0 || economyEval.tier === 1) && (
              <button
                type="button"
                onClick={() => setCodeCanvasOpen(true)}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 text-xs font-semibold text-[#3B6E5C] transition-colors hover:bg-[#D8E7DE]"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>$0 Code-Canvas</span>
              </button>
            )}

            {blockingShapesCount > 0 && (
              <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 text-xs font-semibold tabular-nums text-[#3B6E5C]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Blocked ({blockingShapesCount})</span>
              </span>
            )}

            {motionVectorCount > 0 && (
              <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-semibold tabular-nums text-[#191817]">
                <span>Vectors ({motionVectorCount})</span>
              </span>
            )}

            {shotIndex > 0 &&
              shot.links_from_prev_end_frame &&
              previousShot?.last_frame_url?.trim() && (
                <button
                  type="button"
                  onClick={handlePullPrevLastFrame}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7]"
                >
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="tabular-nums">
                    Pull S{String(previousShot.shot_number || shotIndex).padStart(2, '0')} End Frame
                  </span>
                </button>
              )}

            {!canUseAdvancedForge && (
              <span className="text-[11px] text-[#6E6A63]">
                Guided Mode active (up to 6 shots per episode)
              </span>
            )}
          </div>

          {/* Embedded Eye of Odin Platform Bridge */}
          <ShotPlatformBridgeBar
            shot={shot}
            seriesSlug={seriesSlug}
            creatorHandle={creatorHandle}
            characters={selectedCharacters}
            location={selectedLocation}
            lensLut={selectedLens}
            takesForShot={takes}
            onAdoptTargetModel={(targetModelLabel) =>
              patchShot({ target_model: targetModelLabel })
            }
            onOpenDialectInspector={(platform) =>
              onOpenShotDialect?.(shot.id, platform)
            }
            onQuickLogLaunchpadTake={async (packet) => {
              if (onQuickLogLaunchpadTake) {
                await onQuickLogLaunchpadTake(shot.id, packet);
              }
            }}
            onOpenTakeBin={() => onOpenShotTakeBin?.(shot.id)}
          />
        </div>
      )}

      {/* Tab Panel 3: Takes */}
      {activeMicroTab === 'takes' && (
        <div role="tabpanel" aria-label={`Takes (${takes.length})`} className="order-5 min-w-0 space-y-3">
          {winningTake && (
            <div className="min-w-0 space-y-1.5 rounded-xl border border-[#3B6E5C]/35 bg-[#E6EFEA]/65 p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#3B6E5C] px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF9F6]">
                    <Star className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
                    <span>Winning Take</span>
                  </span>
                  <span className="truncate text-xs font-semibold tabular-nums text-[#191817]">
                    Take #{String(winningTake.take_number).padStart(2, '0')} ·{' '}
                    {ODIN_PLATFORM_SPECS[winningTake.platform_slug]?.targetModelLabel ??
                      winningTake.platform_slug}
                  </span>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${getTakeStatusMeta(winningTake.status).className}`}
                >
                  {getTakeStatusMeta(winningTake.status).label}
                </span>
              </div>

              {winningTake.selection_rationale.trim() ? (
                <p className="text-xs leading-relaxed text-[#191817]">
                  {winningTake.selection_rationale}
                </p>
              ) : (
                <p className="text-xs text-[#3B6E5C]">
                  Locked as the canonical cut for Shot {shotNumberPadded}.
                </p>
              )}
            </div>
          )}

          {recentTakes.length > 0 ? (
            <ul className="space-y-2" aria-label="Recent takes">
              {recentTakes.map((take) => {
                const statusMeta = getTakeStatusMeta(take.status);
                const platformName =
                  ODIN_PLATFORM_SPECS[take.platform_slug]?.targetModelLabel ??
                  take.platform_slug;

                return (
                  <li
                    key={take.id}
                    className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="shrink-0 text-xs font-semibold tabular-nums text-[#191817]">
                        Take #{String(take.take_number).padStart(2, '0')}
                      </span>
                      <span className="min-w-0 truncate text-xs text-[#6E6A63]">
                        {platformName} · {getExecutionModeLabel(take.execution_mode)}
                      </span>
                      {take.is_winning_take && (
                        <Star
                          aria-label="Winning take"
                          className="h-3.5 w-3.5 shrink-0 fill-[#3B6E5C] text-[#3B6E5C]"
                        />
                      )}
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusMeta.className}`}
                    >
                      {statusMeta.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed border-[#DCD9D0] bg-[#FAF9F6] p-5 text-center space-y-1">
              <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-[#ECE9E1] text-[#57534E]">
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              </div>
              <p className="text-xs font-semibold text-[#191817]">
                No takes logged for Shot {shotNumberPadded} yet
              </p>
              <p className="text-xs text-[#6E6A63]">
                Launch a prompt packet or trigger a BYOK render from the Take Bin.
              </p>
            </div>
          )}

          {/* Render-readiness summary pills */}
          {(() => {
            const hasFirstFrame = Boolean(shot.first_frame_url?.trim());
            const hasLastFrame = Boolean(shot.last_frame_url?.trim());
            const matchCutLabel =
              hasFirstFrame && hasLastFrame
                ? 'First + Last Frame'
                : hasFirstFrame
                  ? 'First Frame'
                  : hasLastFrame
                    ? 'Last Frame'
                    : 'Text-to-Video';
            const hasMatchCutFrames = hasFirstFrame || hasLastFrame;
            const hasNegativePrompt = Boolean(shot.negative_prompt.trim());

            return (
              <div
                className="flex min-w-0 flex-wrap items-center gap-1.5"
                aria-label="Render readiness summary"
              >
                <span className="inline-flex shrink-0 items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                  {shot.aspect_ratio}
                </span>
                <span className="inline-flex shrink-0 items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                  {shot.duration_seconds}s
                </span>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    hasMatchCutFrames
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E]'
                  }`}
                >
                  {matchCutLabel}
                </span>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    hasNegativePrompt
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E]'
                  }`}
                >
                  {hasNegativePrompt ? 'Neg. Prompt Ready' : 'No Neg. Prompt'}
                </span>
              </div>
            );
          })()}

          <button
            type="button"
            onClick={() => onOpenShotTakeBin?.(shot.id)}
            className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90"
          >
            <Clapperboard className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Open Full Take Bin / Render</span>
          </button>
        </div>
      )}

      {codeCanvasOpen && (
        <CodeCanvasPlateModal
          isOpen={codeCanvasOpen}
          onClose={() => setCodeCanvasOpen(false)}
          seriesId={seriesId ?? ''}
          shot={shot}
          onPlateUploaded={({ take, notice }) => {
            if (take) {
              onTakeVaultMutated?.(take);
            }
            if (notice) {
              setVaultFeedback(notice);
            }
          }}
        />
      )}
    </article>
  );
}
