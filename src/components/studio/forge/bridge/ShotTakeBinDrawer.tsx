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
import {
  AlertCircle,
  CheckCircle2,
  Clapperboard,
  Clock,
  Cloud,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  FastForward,
  Film,
  KeyRound,
  Link2,
  Loader2,
  MessageSquare,
  Pin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  BIFROST_ENGINE_CATALOG,
  BIFROST_PROVIDER_LABELS,
  estimateBifrostTakeCostUsd,
  isValidByokProviderSlug,
  normalizeBifrostUpstreamError,
  resolveEffectiveEngineConnections,
  resolvePreferredByokProviderForPlatform,
} from '@/lib/forge/bifrost-engines';
import {
  acquireGeminiMediaPreview,
  capturePosterFromVideoElement,
  extractPosterDataUrlFromVideoUrl,
  getCachedGeminiMediaPreview,
  invalidateTakePosterCache,
  persistTakePosterToServer,
  registerCachedGeminiMediaBlob,
  releaseGeminiMediaPreview,
  resolveTakeProxyRequest,
  setCachedShotPoster,
} from '@/lib/forge/gemini-media-preview-cache';
import {
  R2_VAULT_MAX_VIDEO_BYTES,
  formatR2VaultMegabytes,
  isAllowedR2VideoContentType,
  isUnexpiredR2PresignedUrl,
} from '@/lib/forge/r2-vault-contract';
import {
  GEMINI_COST_PER_SECOND,
  GEMINI_OMNI_MODEL,
  clampGeminiDurationSeconds,
  estimateGeminiOmniCostUsd,
  isGeminiMediaProxyUri,
  normalizeGeminiAspectRatio,
  validateGeminiInteractionId,
} from '@/lib/forge/gemini-omni-protocol';
import {
  NIDAVELLIR_PASS_META_BY_TYPE,
  NIDAVELLIR_STUDIO_PASSES,
} from '@/lib/forge/nidavellir-contract';
import {
  ODIN_WATCH_SPARK_COST,
  validateOdinBenchmarkYoutubeUrl,
  type OdinAutopsyVerdict,
  type OdinSuggestedShotPatch,
  type OdinTakeAutopsyResult,
  type OdinWatchApiResponse,
} from '@/lib/forge/odin-directory-guardrails';
import {
  ODIN_PLATFORM_LIST,
  ODIN_PLATFORM_SPECS,
  compilePlatformDialectPacket,
  normalizeTargetModelToPlatformSlug,
} from '@/lib/forge/odin-platform-registry';
import {
  WELCOME_SPARK_GRANT,
  calculateNidavellirPassSparkCost,
  calculateShotSparkCost,
  formatSparkCredits,
  normalizeSparkEngineSlug,
  validateTrialWalletRenderPolicy,
} from '@/lib/forge/spark-credit-pricing';
import {
  dispatchSparkWalletUpdated,
  useSparkWallet,
} from '@/lib/forge/use-spark-wallet';
import {
  BYOK_UPDATED_EVENT,
  getByokHeaderForProvider,
  readDeviceByokVault,
  writeLocalShotTakes,
} from '@/lib/storage/byok-vault';
import type { VideoProvider } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeDialogueDeliveryMode,
  ForgeShotCard,
} from '@/lib/types/phase5-episodic-forge.types';
import type { BifrostBillingMode } from '@/lib/types/spark-credits.types';
import type {
  BifrostNormalizedError,
  BifrostRoutingPreference,
  ByokConnectionRecord,
  ByokProviderSlug,
  DeviceByokEntry,
  ForgeShotTake,
  GeminiRenderMediaFields,
  GeminiVideoResolution,
  NidavellirPassType,
  OdinExecutionMode,
  OdinPlatformSlug,
  OdinTakeStatus,
  RenderStatusPayload,
  RenderSubmitPayload,
  SeedanceRenderOptions,
  SeedanceResolution,
  SeedanceVariant,
  VideoPlatformSlug,
} from '@/lib/types/phase6-odin-bridge.types';
import type { ShotTakeBinDrawerExtendedProps } from '@/lib/types/phase7-comfy-xray.types';
import { TierUnlockCard } from '@/components/shared/TierUnlockCard';
import {
  getPreviewEmbedUrl,
  isSafeExternalHttpUrl,
  parseVideoUrl,
} from '@/lib/video/providers';

const ComfyBridgeModal = dynamic(
  () =>
    import('@/components/studio/forge/comfy/ComfyBridgeModal').then(
      (mod) => mod.ComfyBridgeModal
    ),
  { ssr: false }
);

const SparkTopUpModal = dynamic(
  () =>
    import('@/components/maker/SparkTopUpModal').then(
      (mod) => mod.SparkTopUpModal
    ),
  { ssr: false }
);

function isManagedSparkEngineSlug(slug: VideoPlatformSlug): boolean {
  return slug === 'veo' || slug === 'seedance';
}

function resolveDefaultBillingMode(
  slug: VideoPlatformSlug,
  isByokReady: boolean
): BifrostBillingMode {
  if (isByokReady) return 'byok';
  if (isManagedSparkEngineSlug(slug)) return 'spark_credits';
  return 'byok';
}

const BIFROST_ROUTING_PREF_KEY = 'fableforge_bifrost_routing_pref_v1';

const CLOUD_VIDEO_ENGINE_SLUGS: ReadonlyArray<VideoPlatformSlug> = [
  'seedance',
  'veo',
  'kling',
  'luma',
  'higgsfield',
  'runway',
  'hailuo',
];

const SEEDANCE_RESOLUTION_OPTIONS: ReadonlyArray<SeedanceResolution> = [
  '480p',
  '720p',
  '1080p',
];

const SEEDANCE_DURATION_OPTIONS: ReadonlyArray<5 | 10> = [5, 10];

function isCloudVideoEngineSlug(slug: string): slug is VideoPlatformSlug {
  return CLOUD_VIDEO_ENGINE_SLUGS.includes(slug as VideoPlatformSlug);
}

function readRoutingPref(): BifrostRoutingPreference {
  if (typeof window === 'undefined') return 'odin_auto_connected';
  try {
    const raw = window.localStorage.getItem(BIFROST_ROUTING_PREF_KEY);
    if (!raw) return 'odin_auto_connected';
    const cleaned = raw.trim().replace(/^"|"$/g, '');
    if (cleaned === 'odin_auto_connected') return 'odin_auto_connected';
    if (Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, cleaned)) {
      return cleaned as VideoPlatformSlug;
    }
    return 'odin_auto_connected';
  } catch (err) {
    console.warn('[ShotTakeBinDrawer] Unable to read routing preference:', err);
    return 'odin_auto_connected';
  }
}

function buildWebStudioOutUrl(
  platform: OdinPlatformSlug,
  seriesSlug?: string,
  creatorHandle?: string
): string {
  const toolSlug = ODIN_PLATFORM_SPECS[platform]?.affiliateToolSlug ?? platform;
  const params = new URLSearchParams({ tool: toolSlug });
  if (seriesSlug) params.set('series', seriesSlug);
  if (creatorHandle) params.set('creator', creatorHandle);
  return `/api/out?${params.toString()}`;
}

const EXECUTION_MODE_LABELS: Record<OdinExecutionMode, string> = {
  launchpad: 'Launchpad',
  byok_api: 'BYOK API',
  manual_embed: 'External Embed',
};

const TAKE_STATUS_META: Record<
  OdinTakeStatus,
  { label: string; badgeClass: string }
> = {
  awaiting_external: {
    label: 'Awaiting Clip',
    badgeClass: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E]',
  },
  queued: {
    label: 'Queued',
    badgeClass: 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]',
  },
  rendering: {
    label: 'Rendering',
    badgeClass: 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]',
  },
  succeeded: {
    label: 'Ready',
    badgeClass: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
  },
  failed: {
    label: 'Failed',
    badgeClass: 'border-[#C84B31]/40 bg-[#F9ECE8] text-[#A63A22]',
  },
};

const GEMINI_RESOLUTION_OPTIONS: ReadonlyArray<{
  value: GeminiVideoResolution;
  label: string;
}> = [
  { value: '360p', label: '360p · Draft' },
  { value: '720p', label: '720p · Native' },
  { value: '1080p', label: '1080p · HD' },
];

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

function sanitizeOdinErrorCopy(raw: string, fallback: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return fallback;
  const redacted = cleaned.replace(
    /\b[A-Z0-9_]*(?:API_KEY|SERVICE_ROLE_KEY|SECRET_KEY|ACCESS_TOKEN|WEBHOOK_SECRET|R2_[A-Z0-9_]+)\b/g,
    'provider configuration'
  );
  return redacted || fallback;
}

function isExternalEmbedTake(
  take: Pick<ForgeShotTake, 'embed_provider' | 'embed_external_id'>
): boolean {
  return Boolean(take.embed_provider && take.embed_external_id);
}

function stripTransientR2UrlsFromTakes(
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

function resolveR2VideoContentType(file: File): string {
  const declared = (file.type || '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (declared) return declared;
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.webm')) return 'video/webm';
  if (lowerName.endsWith('.mov')) return 'video/quicktime';
  if (lowerName.endsWith('.mp4')) return 'video/mp4';
  return 'video/mp4';
}

function uploadVideoFileToR2PresignedUrl(params: {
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
      reject(new Error('Network error during direct R2 upload. Check connection and retry.'));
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
        console.warn('[ShotTakeBinDrawer] XHR abort warning:', err);
      }
    },
  };
}

function getValidR2PlaybackUrl(
  take: Pick<ForgeShotTake, 'r2PlaybackUrl'> | null | undefined
): string | null {
  const raw = take?.r2PlaybackUrl?.trim() ?? '';
  if (!raw) return null;
  return isUnexpiredR2PresignedUrl(raw) ? raw : null;
}

const TAKE_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function canWatchTake(take: ForgeShotTake): boolean {
  if (!TAKE_UUID_RE.test(take.id)) return false;
  if (take.status === 'failed') return false;
  if (take.status === 'succeeded') return true;
  if (take.embed_provider && take.embed_external_id) return true;
  if (take.preview_video_url && take.preview_video_url.trim().length > 0) return true;
  return false;
}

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

function base64ToVideoBlobUrl(base64Data: string, mimeType: string): string {
  const cleanBase64 = base64Data.includes(',')
    ? base64Data.slice(base64Data.indexOf(',') + 1)
    : base64Data;
  const binaryString = window.atob(cleanBase64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i += 1) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  const safeMime =
    mimeType && mimeType.trim().startsWith('video/')
      ? mimeType.trim()
      : 'video/mp4';
  const blob = new Blob([bytes], { type: safeMime });
  return URL.createObjectURL(blob);
}

function createLocalTakeId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `take-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function parseExternalClipInput(rawInput: string):
  | {
      ok: true;
      executionMode: OdinExecutionMode;
      embedProvider: VideoProvider | null;
      embedExternalId: string | null;
      previewVideoUrl: string | null;
      detectedLabel: string;
    }
  | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Paste a YouTube, Vimeo, Bunny Stream, or safe HTTPS preview URL.',
    };
  }

  const standardEmbed = parseVideoUrl(trimmed);
  if (standardEmbed) {
    return {
      ok: true,
      executionMode: 'manual_embed',
      embedProvider: standardEmbed.provider,
      embedExternalId: standardEmbed.externalId,
      previewVideoUrl: null,
      detectedLabel:
        standardEmbed.provider === 'youtube' ? 'YouTube Embed' : 'Vimeo Embed',
    };
  }

  if (trimmed.toLowerCase().startsWith('bunny:')) {
    const extId = trimmed.slice('bunny:'.length).trim().replace(/^\/+|\/+$/g, '');
    if (/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(extId)) {
      return {
        ok: true,
        executionMode: 'manual_embed',
        embedProvider: 'bunny_stream',
        embedExternalId: extId,
        previewVideoUrl: null,
        detectedLabel: 'Bunny Stream Embed',
      };
    }
  }

  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (
      host === 'iframe.mediadelivery.net' &&
      (segments[0] === 'embed' || segments[0] === 'play') &&
      segments[1] &&
      segments[2]
    ) {
      return {
        ok: true,
        executionMode: 'manual_embed',
        embedProvider: 'bunny_stream',
        embedExternalId: `${segments[1]}/${segments[2]}`,
        previewVideoUrl: null,
        detectedLabel: 'Bunny Stream Embed',
      };
    }
  } catch (err) {
    console.warn('[ShotTakeBinDrawer] External URL parse check failed:', err);
  }

  if (isSafeExternalHttpUrl(trimmed)) {
    return {
      ok: true,
      executionMode: 'launchpad',
      embedProvider: null,
      embedExternalId: null,
      previewVideoUrl: trimmed,
      detectedLabel: 'Temporary Share Clip',
    };
  }

  return {
    ok: false,
    error:
      'Enter a valid YouTube/Vimeo/Bunny Stream link or an http(s):// preview URL.',
  };
}

function formatExpiryCountdown(
  expiresAtIso: string | null,
  nowMs: number
): { label: string; expired: boolean } | null {
  if (!expiresAtIso) return null;
  const targetMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(targetMs)) return null;

  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return {
      label: 'Preview link expired · Log YouTube/Vimeo archive',
      expired: true,
    };
  }

  const totalMinutes = Math.max(1, Math.floor(diffMs / 60000));
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    return {
      label: `Preview expires in ${days}d ${remHours}h`,
      expired: false,
    };
  }
  if (hours > 0) {
    return {
      label: `Preview expires in ${hours}h ${mins}m`,
      expired: false,
    };
  }
  return {
    label: `Preview expires in ${mins}m`,
    expired: false,
  };
}

function isLocalComfyTake(take: ForgeShotTake): boolean {
  return (
    take.dialect_payload?.mode === 'local_comfyui_bridge' ||
    take.dialect_payload?.engine === 'comfyui_local_gpu'
  );
}

function getLocalComfyMeta(take: ForgeShotTake): {
  outputLabel: string;
  gpuName: string;
  seedUsed: string;
  workflowSha256: string;
} {
  const payload = take.dialect_payload ?? {};
  return {
    outputLabel: payload.outputLabel || payload.artifactSummary || '',
    gpuName: payload.gpuName || '',
    seedUsed: payload.seedUsed || payload.seed || '',
    workflowSha256: payload.workflowSha256 || '',
  };
}

function isImagePreviewUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const filenameParam = (parsed.searchParams.get('filename') ?? '').toLowerCase();
    const target = filenameParam || parsed.pathname.toLowerCase();
    return /\.(png|jpe?g|webp|gif)$/i.test(target);
  } catch (err) {
    console.warn('[ShotTakeBinDrawer] Unable to parse preview URL extension:', err);
    return /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url);
  }
}

function isLocalImagePreview(take: ForgeShotTake): boolean {
  if (!take.preview_video_url) return false;
  if (take.dialect_payload?.previewMediaKind === 'image') return true;
  return isImagePreviewUrl(take.preview_video_url);
}

function resolveExecutionModeLabel(take: ForgeShotTake): string {
  if (take.billing_mode === 'spark_credits') return 'Bifrost Spark';
  if (isLocalComfyTake(take)) return 'Local ComfyUI GPU';
  return EXECUTION_MODE_LABELS[take.execution_mode];
}

function resolveByokProviderForTake(take: ForgeShotTake): ByokProviderSlug | null {
  const fromPayload =
    take.dialect_payload?.byokProvider ?? take.dialect_payload?.byok_provider;
  if (typeof fromPayload === 'string' && isValidByokProviderSlug(fromPayload)) {
    return fromPayload;
  }
  return ODIN_PLATFORM_SPECS[take.platform_slug]?.byokProviderSlug ?? null;
}

const STATEFUL_EDIT_WINDOW_MS = 48 * 3600 * 1000;

const EXTEND_DURATION_OPTIONS: ReadonlyArray<3 | 5 | 8 | 10> = [3, 5, 8, 10];

const SURGICAL_QUICK_FIX_CHIPS: ReadonlyArray<{
  label: string;
  prompt: string;
}> = [
  {
    label: 'Seal telepathy lips',
    prompt:
      "Keep both characters' mouths closed during the telepathy line; remove lip-flap motion while preserving eyes and camera framing.",
  },
  {
    label: 'Fix hand anatomy',
    prompt:
      'Fix hand and finger anatomy cleanly while keeping the pose, lighting, and background unchanged.',
  },
  {
    label: 'Remove end freeze',
    prompt:
      'Keep natural motion flowing smoothly through the final second; eliminate end-frame freeze.',
  },
  {
    label: 'Match dusk lighting',
    prompt:
      'Smoothly match warm dusk rim lighting across subject edges without altering faces or blocking.',
  },
];

function canStatefulEditTake(take: ForgeShotTake): boolean {
  if (take.status !== 'succeeded') return false;
  const createdMs = Date.parse(take.created_at);
  if (!Number.isFinite(createdMs)) return false;
  if (Date.now() - createdMs > STATEFUL_EDIT_WINDOW_MS) return false;

  const byokProvider = resolveByokProviderForTake(take);
  const isGemini = take.platform_slug === 'veo' || byokProvider === 'gemini_veo';
  if (isGemini) {
    const interactionId = (
      take.dialect_payload?.interactionId ??
      take.provider_job_id ??
      ''
    ).trim();
    return Boolean(validateGeminiInteractionId(interactionId));
  }

  if (take.platform_slug === 'kling') {
    const jobId = (take.provider_job_id ?? '').trim();
    const hasSafePreview = Boolean(
      take.preview_video_url && isSafeExternalHttpUrl(take.preview_video_url)
    );
    return jobId.length > 0 && hasSafePreview;
  }

  return false;
}

function resolveParentTakeNumber(
  take: ForgeShotTake,
  takesForShot: ReadonlyArray<ForgeShotTake>
): number | null {
  if (take.parent_take_id) {
    const idx = takesForShot.findIndex((item) => item.id === take.parent_take_id);
    if (idx !== -1) {
      return takesForShot[idx]?.take_number ?? idx + 1;
    }
  }
  const fromPayload = take.dialect_payload?.parentTakeNumber?.trim();
  if (fromPayload && /^\d+$/.test(fromPayload)) {
    return Number.parseInt(fromPayload, 10);
  }
  return null;
}

function getTakePassLineageBadge(
  take: ForgeShotTake,
  takesForShot: ReadonlyArray<ForgeShotTake>
): { label: string; isFreeOrLocal: boolean } | null {
  const passType = take.pass_type;
  if (!passType || passType === 'base_render' || passType === 'surgical_edit') {
    return null;
  }
  const parentNum = resolveParentTakeNumber(take, takesForShot);
  if (passType === 'lipsync_dub') {
    return {
      label: parentNum ? `Locked-Voice Dub of Take #${parentNum}` : 'Locked-Voice Dub',
      isFreeOrLocal: false,
    };
  }
  if (passType === 'upscale_4k') {
    return {
      label: parentNum ? `4K Master of Take #${parentNum}` : '4K Master',
      isFreeOrLocal: false,
    };
  }
  if (passType === 'masked_inpaint') {
    return {
      label: parentNum ? `Mask Repair of Take #${parentNum}` : 'Mask Repair',
      isFreeOrLocal: false,
    };
  }
  if (passType === 'motion_transfer') {
    return { label: 'Motion-Driven Take', isFreeOrLocal: false };
  }
  if (passType === 'code_canvas_plate') {
    return { label: '$0 Code-Canvas Plate', isFreeOrLocal: true };
  }
  if (passType === 'parallax_2_5d') {
    return { label: '2.5D Parallax', isFreeOrLocal: true };
  }
  return null;
}

interface NidavellirJobRecord {
  id?: string;
  status?: string;
  error_message?: string | null;
  output_take_id?: string | null;
  output_r2_key?: string | null;
}

interface NidavellirApiResponse {
  ok?: boolean;
  code?: string;
  jobId?: string;
  status?: string;
  fallbackUsed?: boolean;
  fallbackProvider?: string;
  notice?: string;
  error?: string;
  requiredCredits?: number;
  take?: ForgeShotTake | null;
  job?: NidavellirJobRecord | null;
  jobs?: NidavellirJobRecord[];
}

type ShotTakeBinDrawerPropsWithPhase26 = ShotTakeBinDrawerExtendedProps & {
  onOpenMaskRepairCanvas?: (shotId: string, take: ForgeShotTake) => void;
};

function getTakeParentLabel(
  take: ForgeShotTake,
  takesForShot: ReadonlyArray<ForgeShotTake>
): string {
  if (take.parent_take_id) {
    const idx = takesForShot.findIndex((item) => item.id === take.parent_take_id);
    if (idx !== -1) {
      const parent = takesForShot[idx];
      return `T${parent?.take_number ?? idx + 1}`;
    }
  }
  const fromPayload = take.dialect_payload?.parentTakeNumber?.trim();
  if (fromPayload && /^\d+$/.test(fromPayload)) {
    return `T${fromPayload}`;
  }
  return 'parent take';
}

function resolveGeminiProxyTarget(take: ForgeShotTake): {
  mediaUri: string | null;
  interactionId: string | null;
} {
  const mediaUri = isGeminiMediaProxyUri(take.preview_video_url)
    ? take.preview_video_url
    : isGeminiMediaProxyUri(take.provider_status_url)
      ? take.provider_status_url
      : null;
  const interactionId =
    (take.dialect_payload?.interactionId ?? take.provider_job_id ?? '').trim() || null;
  return { mediaUri, interactionId };
}

function needsGeminiMediaProxy(
  take: ForgeShotTake,
  hasInlineCache: boolean
): boolean {
  if (take.status !== 'succeeded') return false;
  if (getValidR2PlaybackUrl(take)) return false;
  if (hasInlineCache) return true;
  if (isGeminiMediaProxyUri(take.preview_video_url)) return true;
  if (take.dialect_payload?.requiresMediaProxy === 'true') return true;
  if (
    take.billing_mode === 'spark_credits' &&
    take.platform_slug === 'veo' &&
    Boolean(take.provider_job_id || take.provider_status_url)
  ) {
    return true;
  }
  return (
    take.execution_mode === 'byok_api' &&
    resolveByokProviderForTake(take) === 'gemini_veo' &&
    Boolean(take.provider_job_id || take.provider_status_url)
  );
}

function upsertTakeInSeries(
  seriesTakes: ForgeShotTake[],
  nextTake: ForgeShotTake
): ForgeShotTake[] {
  const index = seriesTakes.findIndex((t) => t.id === nextTake.id);
  if (index === -1) {
    return [...seriesTakes, nextTake];
  }
  return seriesTakes.map((t) => (t.id === nextTake.id ? nextTake : t));
}

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch (err) {
    console.warn('[ShotTakeBinDrawer] Failed parsing JSON response:', err);
    return null;
  }
}

interface ByokStatusResponse {
  ok?: boolean;
  cloudEncryptionAvailable?: boolean;
  connections?: ByokConnectionRecord[];
  migration0006Required?: boolean;
  error?: string;
}

interface TakeMutationResponse extends GeminiRenderMediaFields {
  ok?: boolean;
  persistedToServer?: boolean;
  migration0006Required?: boolean;
  take?: ForgeShotTake;
  takes?: ForgeShotTake[];
  status?: OdinTakeStatus;
  preview_video_url?: string | null;
  preview_expires_at?: string | null;
  error_message?: string | null;
  updated_at?: string;
  error?: string;
  code?: string;
  errorCode?: string;
  sparkOutcome?: 'reserved' | 'settled' | 'refunded' | 'held' | 'none';
  sparkCreditsCharged?: number;
  sparkCreditsRefunded?: number;
  requiredCredits?: number;
  availableCredits?: number;
  heldCredits?: number;
  transientRetryAfterMs?: number;
  normalizedError?: BifrostNormalizedError;
  prunedTakeIds?: string[];
  r2DownloadUrl?: string | null;
}

export function ShotTakeBinDrawer({
  isOpen,
  seriesId,
  seriesSlug,
  creatorHandle,
  shot,
  episodePlan,
  worldAssets,
  takes,
  canUseAdvancedForge,
  onClose,
  onTakesUpdated,
  onOpenByokVault,
  canDispatchLocalComfy = false,
  onOpenComfyBridge,
  isCurator = false,
  activeRunes,
  seriesGenres,
  onPatchShot,
  onRuneLearned,
  onOpenOdinDirectory,
  onAskOdin,
  initialSurgicalEditPrefill = null,
  autoPruneTakes = true,
  onToggleAutoPruneTakes,
  onSingleTakeReplacedOrSynced,
  onOpenMaskRepairCanvas,
}: ShotTakeBinDrawerPropsWithPhase26) {
  const [deviceKeys, setDeviceKeys] = useState<DeviceByokEntry[]>([]);
  const [cloudConnections, setCloudConnections] = useState<ByokConnectionRecord[]>([]);
  const [selectedEngineSlug, setSelectedEngineSlug] =
    useState<VideoPlatformSlug>('seedance');
  const [seedanceVariant, setSeedanceVariant] =
    useState<SeedanceVariant>('seedance_lite');
  const [seedanceResolution, setSeedanceResolution] =
    useState<SeedanceResolution>('720p');
  const [seedanceDuration, setSeedanceDuration] = useState<5 | 10>(5);
  const [seedanceCameraFixed, setSeedanceCameraFixed] = useState<boolean>(false);
  const [geminiResolution, setGeminiResolution] =
    useState<GeminiVideoResolution>('360p');
  const [geminiDuration, setGeminiDuration] = useState<5 | 10>(5);
  const [billingMode, setBillingMode] = useState<BifrostBillingMode>('spark_credits');
  const [sparkModalOpen, setSparkModalOpen] = useState(false);
  const [sparkRequiredHint, setSparkRequiredHint] = useState<number | null>(null);
  const [refundBanner, setRefundBanner] = useState<{
    credits: number;
    message: string;
  } | null>(null);
  const [refundedCreditsByTakeId, setRefundedCreditsByTakeId] = useState<
    Record<string, number>
  >({});
  const [useMatchCutKeyframes, setUseMatchCutKeyframes] = useState<boolean>(false);
  const sparkWallet = useSparkWallet({ enabled: isOpen });
  const [normalizedErrorByTakeId, setNormalizedErrorByTakeId] = useState<
    Record<string, BifrostNormalizedError>
  >({});
  const [submitNormalizedError, setSubmitNormalizedError] =
    useState<BifrostNormalizedError | null>(null);

  const [proxyBlobUrls, setProxyBlobUrls] = useState<Record<string, string>>({});
  const [proxyLoadingTakeId, setProxyLoadingTakeId] = useState<string | null>(null);
  const [proxyErrorByTakeId, setProxyErrorByTakeId] = useState<Record<string, string>>({});
  const [inlineMediaByTakeId, setInlineMediaByTakeId] = useState<
    Record<string, { base64: string; mimeType: string }>
  >({});

  const [inspectedTakeId, setInspectedTakeId] = useState<string | null>(null);
  const [drawerTab, setDrawerTab] = useState<'takes' | 'render'>('takes');
  const [stageMuted, setStageMuted] = useState(true);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [activeJumpBeat, setActiveJumpBeat] = useState<{
    takeId: string;
    startSec: number;
  } | null>(null);
  const activeVideoRef = useRef<HTMLVideoElement | null>(null);
  const pendingSeekRef = useRef<{ takeId: string; sec: number } | null>(null);

  const handleJumpToBeatTimecode = useCallback(
    (take: ForgeShotTake, startSec: number) => {
      if (!Number.isFinite(startSec) || startSec < 0) return;
      const safeSec = Math.max(0, startSec);
      setActiveJumpBeat({ takeId: take.id, startSec: safeSec });

      if (inspectedTakeId === take.id || (!inspectedTakeId && activeVideoRef.current)) {
        const videoEl = activeVideoRef.current;
        if (videoEl) {
          videoEl.currentTime = safeSec;
          void videoEl.play().catch((err: unknown) => {
            console.warn('[ShotTakeBinDrawer] Playback after timecode seek skipped:', err);
          });
          return;
        }
      }

      pendingSeekRef.current = { takeId: take.id, sec: safeSec };
      setInspectedTakeId(take.id);
    },
    [inspectedTakeId]
  );

  const applyPendingVideoSeek = useCallback(
    (takeId: string, videoEl: HTMLVideoElement) => {
      if (pendingSeekRef.current?.takeId !== takeId) return;
      const targetSec = pendingSeekRef.current.sec;
      pendingSeekRef.current = null;
      videoEl.currentTime = targetSec;
      void videoEl.play().catch((err: unknown) => {
        console.warn('[ShotTakeBinDrawer] Autoplay on pending timecode seek skipped:', err);
      });
    },
    []
  );

  const [submittingRender, setSubmittingRender] = useState(false);
  const [pollingStatus, setPollingStatus] = useState(false);
  const [loggingExternal, setLoggingExternal] = useState(false);
  const [loggingLocalComfy, setLoggingLocalComfy] = useState(false);
  const [mutatingTakeId, setMutatingTakeId] = useState<string | null>(null);

  const [externalClipUrl, setExternalClipUrl] = useState('');
  const [externalPlatform, setExternalPlatform] = useState<OdinPlatformSlug>('kling');
  const [externalNote, setExternalNote] = useState('');
  const [rationaleDrafts, setRationaleDrafts] = useState<Record<string, string>>({});

  const [internalComfyOpen, setInternalComfyOpen] = useState(false);
  const [comfyGpuName, setComfyGpuName] = useState('Local RTX GPU');
  const [comfySeedUsed, setComfySeedUsed] = useState('');
  const [comfyOutputLabel, setComfyOutputLabel] = useState('');
  const [comfyWorkflowHash, setComfyWorkflowHash] = useState('');
  const [comfyNote, setComfyNote] = useState('');
  const [brokenPreviewIds, setBrokenPreviewIds] = useState<Record<string, boolean>>({});

  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerInfo, setBannerInfo] = useState<string | null>(null);

  const [autopsyByTakeId, setAutopsyByTakeId] = useState<
    Record<string, OdinTakeAutopsyResult>
  >({});
  const [watchCacheMetaByTakeId, setWatchCacheMetaByTakeId] = useState<
    Record<string, { cacheHit: boolean; creditsCharged?: number; message?: string }>
  >({});
  const [watchingTakeId, setWatchingTakeId] = useState<string | null>(null);
  const [watchErrorByTakeId, setWatchErrorByTakeId] = useState<Record<string, string>>(
    {}
  );
  const [watchBenchmarkOpenByTakeId, setWatchBenchmarkOpenByTakeId] = useState<
    Record<string, boolean>
  >({});
  const [watchBenchmarkUrlByTakeId, setWatchBenchmarkUrlByTakeId] = useState<
    Record<string, string>
  >({});
  const [watchBenchmarkErrorByTakeId, setWatchBenchmarkErrorByTakeId] = useState<
    Record<string, string>
  >({});
  const [appliedAutopsyIds, setAppliedAutopsyIds] = useState<Record<string, boolean>>(
    {}
  );
  const [applyingAutopsyId, setApplyingAutopsyId] = useState<string | null>(null);

  const [openSurgeryDrawer, setOpenSurgeryDrawer] = useState<{
    takeId: string;
    mode: 'surgical_edit' | 'extend';
  } | null>(null);
  const [surgicalDraftByTakeId, setSurgicalDraftByTakeId] = useState<
    Record<string, string>
  >({});
  const [surgicalThinkingByTakeId, setSurgicalThinkingByTakeId] = useState<
    Record<string, 'low' | 'high'>
  >({});
  const [extendDraftByTakeId, setExtendDraftByTakeId] = useState<
    Record<string, string>
  >({});
  const [extendDurationByTakeId, setExtendDurationByTakeId] = useState<
    Record<string, 3 | 5 | 8 | 10>
  >({});
  const [statefulSubmittingTakeId, setStatefulSubmittingTakeId] = useState<
    string | null
  >(null);
  const [statefulSubmittingSource, setStatefulSubmittingSource] = useState<
    'drawer' | 'odin_autopsy' | null
  >(null);
  const [statefulErrorByTakeId, setStatefulErrorByTakeId] = useState<
    Record<string, string>
  >({});
  const [statefulErrorSourceByTakeId, setStatefulErrorSourceByTakeId] = useState<
    Record<string, 'drawer' | 'odin_autopsy'>
  >({});
  const [syncingR2TakeId, setSyncingR2TakeId] = useState<string | null>(null);
  const [pinningTakeId, setPinningTakeId] = useState<string | null>(null);
  const [replacingTakeId, setReplacingTakeId] = useState<string | null>(null);
  const [replaceUploadPct, setReplaceUploadPct] = useState<number>(0);
  const [replacePhase, setReplacePhase] = useState<
    'presigning' | 'uploading' | 'committing' | null
  >(null);
  const [nidavellirBusyPass, setNidavellirBusyPass] =
    useState<NidavellirPassType | null>(null);
  const [nidavellirActiveJob, setNidavellirActiveJob] = useState<{
    jobId: string;
    passType: NidavellirPassType;
    status: string;
  } | null>(null);
  const [nidavellirNotice, setNidavellirNotice] = useState<{
    tone: 'sage' | 'terracotta' | 'neutral';
    message: string;
  } | null>(null);
  const nidavellirPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [vaultErrorByTakeId, setVaultErrorByTakeId] = useState<Record<string, string>>({});
  const [togglingAutoPrune, setTogglingAutoPrune] = useState<boolean>(false);

  const takesRef = useRef<ForgeShotTake[]>(takes);
  takesRef.current = takes;

  const mountedRef = useRef(true);
  const lastPrefillNonceRef = useRef<number | null>(null);
  const pollInFlightRef = useRef(false);
  const pollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const replaceFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingReplaceTakeRef = useRef<ForgeShotTake | null>(null);
  const replaceXhrAbortRef = useRef<(() => void) | null>(null);
  const blobUrlMapRef = useRef<Map<string, string>>(new Map());
  const localInlineBlobUrlMapRef = useRef<Map<string, string>>(new Map());
  const sharedCacheKeysRef = useRef<Set<string>>(new Set());
  const proxyInFlightRef = useRef<Set<string>>(new Set());
  const activeRequestEpochRef = useRef(0);
  const lastInitShotIdRef = useRef<string | null>(null);
  const shotIdRef = useRef<string | null>(shot?.id ?? null);
  shotIdRef.current = shot?.id ?? null;

  const captureAndPublishPoster = useCallback(
    (take: ForgeShotTake, objectUrl: string) => {
      const targetShotId = take.shot_card_id ?? shotIdRef.current;
      void extractPosterDataUrlFromVideoUrl(objectUrl).then((dataUrl) => {
        if (!dataUrl) return;
        if (targetShotId) setCachedShotPoster(targetShotId, dataUrl);
        setCachedShotPoster(take.id, dataUrl);
        void persistTakePosterToServer({
          seriesId,
          takeId: take.id,
          dataUrl,
        });
      });
    },
    [seriesId]
  );

  const captureAndPublishPosterFromVideoEl = useCallback(
    (take: ForgeShotTake, videoEl: HTMLVideoElement) => {
      const dataUrl = capturePosterFromVideoElement(videoEl, 280);
      if (!dataUrl) return;
      const targetShotId = take.shot_card_id ?? shotIdRef.current;
      if (targetShotId) setCachedShotPoster(targetShotId, dataUrl);
      setCachedShotPoster(take.id, dataUrl);
      void persistTakePosterToServer({
        seriesId,
        takeId: take.id,
        dataUrl,
      });
    },
    [seriesId]
  );

  const revokeAllBlobUrls = useCallback(() => {
    activeRequestEpochRef.current += 1;
    sharedCacheKeysRef.current.forEach((cacheKey) => {
      releaseGeminiMediaPreview(cacheKey);
    });
    sharedCacheKeysRef.current.clear();
    localInlineBlobUrlMapRef.current.forEach((url) => {
      URL.revokeObjectURL(url);
    });
    localInlineBlobUrlMapRef.current.clear();
    blobUrlMapRef.current.clear();
    proxyInFlightRef.current.clear();
    if (mountedRef.current) {
      setProxyBlobUrls({});
      setProxyLoadingTakeId(null);
      setProxyErrorByTakeId({});
      setInlineMediaByTakeId({});
    }
  }, []);

  const setTakeBlobUrl = useCallback(
    (takeId: string, nextUrl: string, isLocalOnly = false) => {
      const existingLocal = localInlineBlobUrlMapRef.current.get(takeId);
      if (existingLocal && existingLocal !== nextUrl) {
        URL.revokeObjectURL(existingLocal);
        localInlineBlobUrlMapRef.current.delete(takeId);
      }
      if (isLocalOnly) {
        localInlineBlobUrlMapRef.current.set(takeId, nextUrl);
      }
      blobUrlMapRef.current.set(takeId, nextUrl);
      if (mountedRef.current) {
        setProxyBlobUrls((prev) => ({
          ...prev,
          [takeId]: nextUrl,
        }));
      }
    },
    []
  );

  const clearTakeBlobUrl = useCallback((takeId: string) => {
    const existingLocal = localInlineBlobUrlMapRef.current.get(takeId);
    if (existingLocal) {
      URL.revokeObjectURL(existingLocal);
      localInlineBlobUrlMapRef.current.delete(takeId);
    }
    blobUrlMapRef.current.delete(takeId);
    if (mountedRef.current) {
      setProxyBlobUrls((prev) => {
        if (!prev[takeId]) return prev;
        const next = { ...prev };
        delete next[takeId];
        return next;
      });
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (pollTimerRef.current !== null) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      if (nidavellirPollTimerRef.current !== null) {
        clearTimeout(nidavellirPollTimerRef.current);
        nidavellirPollTimerRef.current = null;
      }
      if (replaceXhrAbortRef.current) {
        replaceXhrAbortRef.current();
        replaceXhrAbortRef.current = null;
      }
      revokeAllBlobUrls();
    };
  }, [revokeAllBlobUrls]);

  useEffect(() => {
    if (!isOpen) {
      lastInitShotIdRef.current = null;
      if (pollTimerRef.current !== null) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      if (nidavellirPollTimerRef.current !== null) {
        clearTimeout(nidavellirPollTimerRef.current);
        nidavellirPollTimerRef.current = null;
      }
      if (replaceXhrAbortRef.current) {
        replaceXhrAbortRef.current();
        replaceXhrAbortRef.current = null;
      }
      revokeAllBlobUrls();
    }
  }, [isOpen, revokeAllBlobUrls]);

  const refreshByokStatus = useCallback(async () => {
    setDeviceKeys(readDeviceByokVault());
    try {
      const response = await fetch('/api/maker/byok', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) return;
      const data = await readJsonSafe<ByokStatusResponse>(response);
      if (mountedRef.current && data && Array.isArray(data.connections)) {
        setCloudConnections(data.connections);
      }
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Non-fatal BYOK status fetch failed:', err);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (internalComfyOpen || sparkModalOpen) return;
        onClose();
      }
    };
    const handleVaultSync = () => {
      void refreshByokStatus();
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('focus', handleVaultSync);
    window.addEventListener(BYOK_UPDATED_EVENT, handleVaultSync);

    void refreshByokStatus();

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('focus', handleVaultSync);
      window.removeEventListener(BYOK_UPDATED_EVENT, handleVaultSync);
    };
  }, [internalComfyOpen, isOpen, onClose, refreshByokStatus, sparkModalOpen]);

  useEffect(() => {
    if (!isOpen || !shot) return;
    if (lastInitShotIdRef.current === shot.id) return;
    lastInitShotIdRef.current = shot.id;
    revokeAllBlobUrls();

    const freshDeviceEntries = readDeviceByokVault();
    const resolvedStates = resolveEffectiveEngineConnections({
      connections: cloudConnections,
      deviceEntries: freshDeviceEntries,
    });
    const routingPref = readRoutingPref();
    const shotSlug = normalizeTargetModelToPlatformSlug(shot.target_model);
    setExternalPlatform(shotSlug);

    let nextEngine: VideoPlatformSlug = 'seedance';
    if (
      routingPref !== 'odin_auto_connected' &&
      isCloudVideoEngineSlug(routingPref) &&
      resolvedStates[routingPref]?.isReady
    ) {
      nextEngine = routingPref;
    } else if (
      isCloudVideoEngineSlug(shotSlug) &&
      (canUseAdvancedForge ||
        isManagedSparkEngineSlug(shotSlug) ||
        resolvedStates[shotSlug]?.isReady)
    ) {
      nextEngine = shotSlug;
    } else {
      const firstReady = CLOUD_VIDEO_ENGINE_SLUGS.find(
        (slug) => resolvedStates[slug]?.isReady
      );
      nextEngine = firstReady ?? 'seedance';
    }
    setSelectedEngineSlug(nextEngine);
    setBillingMode(
      resolveDefaultBillingMode(
        nextEngine,
        Boolean(resolvedStates[nextEngine]?.isReady)
      )
    );

    const seedanceCfg = resolvedStates.seedance?.providerConfig;
    setSeedanceVariant(
      seedanceCfg?.variant === 'seedance_pro' ? 'seedance_pro' : 'seedance_lite'
    );
    setSeedanceResolution(
      seedanceCfg?.defaultResolution === '480p' ||
        seedanceCfg?.defaultResolution === '1080p'
        ? seedanceCfg.defaultResolution
        : '720p'
    );
    setSeedanceDuration(shot.duration_seconds >= 8 ? 10 : 5);
    setSeedanceCameraFixed(shot.camera_motion === 'static');

    setGeminiResolution('360p');
    setGeminiDuration(shot.duration_seconds >= 8 ? 10 : 5);
    setSparkRequiredHint(null);
    setRefundBanner(null);
    setUseMatchCutKeyframes(Boolean(shot.first_frame_url || shot.last_frame_url));
    setSubmitNormalizedError(null);
    setBannerError(null);
    setBannerInfo(null);
    setExternalClipUrl('');
    setExternalNote('');
    setComfySeedUsed(shot.seed_used ?? '');
    setComfyOutputLabel('');
    setComfyWorkflowHash('');
    setComfyNote('');
    setInternalComfyOpen(false);
    setBrokenPreviewIds({});
    setInspectedTakeId(null);
    setWatchErrorByTakeId({});
    setWatchBenchmarkOpenByTakeId({});
    setWatchBenchmarkUrlByTakeId({});
    setWatchBenchmarkErrorByTakeId({});
    setApplyingAutopsyId(null);
    setOpenSurgeryDrawer(null);
    setSurgicalDraftByTakeId({});
    setSurgicalThinkingByTakeId({});
    setExtendDraftByTakeId({});
    setExtendDurationByTakeId({});
    setStatefulErrorByTakeId({});
    setStatefulErrorSourceByTakeId({});
    setVaultErrorByTakeId({});
    if (nidavellirPollTimerRef.current !== null) {
      clearTimeout(nidavellirPollTimerRef.current);
      nidavellirPollTimerRef.current = null;
    }
    setNidavellirNotice(null);
    setNidavellirActiveJob(null);
    const hasExistingTakes = takesRef.current.some(
      (t) => t.shot_card_id === shot.id
    );
    setDrawerTab(hasExistingTakes ? 'takes' : 'render');
  }, [canUseAdvancedForge, cloudConnections, isOpen, revokeAllBlobUrls, shot]);

  useEffect(() => {
    if (!isOpen || !initialSurgicalEditPrefill) return;
    if (lastPrefillNonceRef.current === initialSurgicalEditPrefill.nonce) return;
    lastPrefillNonceRef.current = initialSurgicalEditPrefill.nonce;
    setDrawerTab('takes');
    setInspectedTakeId(initialSurgicalEditPrefill.takeId);
    setOpenSurgeryDrawer({
      takeId: initialSurgicalEditPrefill.takeId,
      mode: 'surgical_edit',
    });
    setSurgicalDraftByTakeId((prev) => ({
      ...prev,
      [initialSurgicalEditPrefill.takeId]: initialSurgicalEditPrefill.instruction,
    }));
  }, [isOpen, initialSurgicalEditPrefill]);

  const takesForShot = useMemo(() => {
    if (!shot) return [];
    return takes
      .filter((t) => t.shot_card_id === shot.id)
      .slice()
      .sort((a, b) => a.take_number - b.take_number);
  }, [shot, takes]);

  const inspectedTake = useMemo(() => {
    if (takesForShot.length === 0) return null;
    if (inspectedTakeId) {
      const explicit = takesForShot.find((t) => t.id === inspectedTakeId);
      if (explicit) return explicit;
    }
    const winner = takesForShot.find((t) => t.is_winning_take);
    if (winner) return winner;
    const withMedia = [...takesForShot]
      .reverse()
      .find(
        (t) =>
          Boolean(getValidR2PlaybackUrl(t)) ||
          Boolean(t.embed_provider && t.embed_external_id) ||
          isSafeExternalHttpUrl(t.preview_video_url) ||
          Boolean(inlineMediaByTakeId[t.id]) ||
          needsGeminiMediaProxy(t, Boolean(inlineMediaByTakeId[t.id]))
      );
    return withMedia ?? takesForShot[takesForShot.length - 1] ?? null;
  }, [inlineMediaByTakeId, inspectedTakeId, takesForShot]);

  const scheduleNidavellirPoll = useCallback(
    (jobId: string, passType: NidavellirPassType, attempt: number) => {
      if (nidavellirPollTimerRef.current !== null) {
        clearTimeout(nidavellirPollTimerRef.current);
        nidavellirPollTimerRef.current = null;
      }
      if (!mountedRef.current || attempt >= 24) {
        if (mountedRef.current && attempt >= 24) {
          setNidavellirActiveJob(null);
          setNidavellirNotice({
            tone: 'neutral',
            message:
              'Studio GPU pass is still processing in the background. Reopen this Take Bin shortly to check the finished take.',
          });
        }
        return;
      }
      nidavellirPollTimerRef.current = setTimeout(() => {
        nidavellirPollTimerRef.current = null;
        void (async () => {
          try {
            const qs = new URLSearchParams({
              seriesId,
              jobId,
              ...(shot?.id ? { shotId: shot.id } : {}),
            });
            const res = await fetch(`/api/forge/nidavellir?${qs.toString()}`, {
              method: 'GET',
              cache: 'no-store',
            });
            const data = await readJsonSafe<NidavellirApiResponse>(res);
            if (!mountedRef.current) return;
            if (res.status === 401 || res.status === 403 || res.status === 404) {
              setNidavellirActiveJob(null);
              setNidavellirNotice({
                tone: 'terracotta',
                message: sanitizeOdinErrorCopy(
                  data?.error ?? '',
                  res.status === 404
                    ? 'Studio GPU job record could not be found.'
                    : 'Session expired while checking Studio GPU pass. Please sign in and retry.'
                ),
              });
              return;
            }
            const matchedJob =
              data?.job ??
              (Array.isArray(data?.jobs)
                ? data.jobs.find((j) => j.id === jobId) ?? null
                : null);
            const jobStatus = matchedJob?.status ?? data?.status ?? 'running';
            if (res.ok && data?.take) {
              const nextTakes = upsertTakeInSeries(takesRef.current, data.take);
              takesRef.current = nextTakes;
              onTakesUpdated(nextTakes);
              writeLocalShotTakes(seriesId, nextTakes);
              dispatchSparkWalletUpdated();
              setInspectedTakeId(data.take.id);
              setNidavellirActiveJob(null);
              const meta = NIDAVELLIR_PASS_META_BY_TYPE[passType];
              setNidavellirNotice({
                tone: 'sage',
                message:
                  data.notice?.trim() ||
                  `${meta.lineagePrefix} take added to Take Bin.`,
              });
              return;
            }
            if (jobStatus === 'completed') {
              setNidavellirActiveJob(null);
              dispatchSparkWalletUpdated();
              const meta = NIDAVELLIR_PASS_META_BY_TYPE[passType];
              setNidavellirNotice({
                tone: 'sage',
                message:
                  data?.notice?.trim() ||
                  `${meta.lineagePrefix} completed on GPU pod.`,
              });
              return;
            }
            if (jobStatus === 'failed' || jobStatus === 'cancelled') {
              setNidavellirActiveJob(null);
              setNidavellirNotice({
                tone: 'terracotta',
                message: sanitizeOdinErrorCopy(
                  matchedJob?.error_message?.trim() ||
                    data?.error?.trim() ||
                    '',
                  'Studio GPU pass could not finish. Any reserved Spark Credits are refunded automatically.'
                ),
              });
              dispatchSparkWalletUpdated();
              return;
            }
            setNidavellirActiveJob({ jobId, passType, status: jobStatus });
            scheduleNidavellirPoll(jobId, passType, attempt + 1);
          } catch (err) {
            console.warn('[ShotTakeBinDrawer] Nidavellir poll error:', err);
            if (mountedRef.current) {
              scheduleNidavellirPoll(jobId, passType, attempt + 1);
            }
          }
        })();
      }, 3000);
    },
    [onTakesUpdated, seriesId, shot?.id]
  );

  const handleDispatchNidavellirPass = useCallback(
    async (passType: NidavellirPassType) => {
      if (!shot || nidavellirBusyPass) return;
      const meta = NIDAVELLIR_PASS_META_BY_TYPE[passType];
      const passCost = calculateNidavellirPassSparkCost(passType);
      setNidavellirNotice(null);

      if (passType === 'masked_inpaint') {
        if (inspectedTake && onOpenMaskRepairCanvas) {
          onOpenMaskRepairCanvas(shot.id, inspectedTake);
          return;
        }
        if (!inspectedTake?.mask_r2_key?.trim()) {
          setNidavellirNotice({
            tone: 'neutral',
            message: inspectedTake
              ? 'Open Mask Repair Canvas to paint the region you want regenerated before dispatching.'
              : 'Select or render a take first to open Mask Repair.',
          });
          return;
        }
      }

      const drivingKey =
        shot.driving_motion_r2_key?.trim() ||
        inspectedTake?.driving_video_r2_key?.trim() ||
        '';
      if (passType === 'motion_transfer' && !drivingKey) {
        setNidavellirNotice({
          tone: 'neutral',
          message:
            'Attach a driving motion clip first (webcam acting, uploaded clip, or Odin Motion Rig) before running Motion Drive.',
        });
        return;
      }

      if (
        (passType === 'lipsync_dub' || passType === 'upscale_4k') &&
        !inspectedTake
      ) {
        setNidavellirNotice({
          tone: 'neutral',
          message: `Select or render a take first to run ${meta.label}.`,
        });
        return;
      }

      setNidavellirBusyPass(passType);
      try {
        const fallbackByokHeaders =
          passType === 'lipsync_dub'
            ? getByokHeaderForProvider('runware')
            : passType === 'motion_transfer'
              ? getByokHeaderForProvider('fal_ai')
              : {};
        const res = await fetch('/api/forge/nidavellir', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...fallbackByokHeaders,
          },
          body: JSON.stringify({
            seriesId,
            shotId: shot.id,
            shotCardId: shot.id,
            parentTakeId: inspectedTake?.id ?? null,
            passType,
            billingMode,
            ...(passType === 'lipsync_dub' && shot.override_dialogue_audio_url?.trim()
              ? { audioStemUrl: shot.override_dialogue_audio_url.trim() }
              : {}),
            ...(passType === 'masked_inpaint' && inspectedTake?.mask_r2_key
              ? { maskR2Key: inspectedTake.mask_r2_key }
              : {}),
            ...(passType === 'motion_transfer' && drivingKey
              ? { drivingVideoR2Key: drivingKey }
              : {}),
          }),
        });
        const data = await readJsonSafe<NidavellirApiResponse>(res);
        if (!mountedRef.current) return;

        if (res.status === 503 || data?.code === 'NIDAVELLIR_POD_NOT_CONFIGURED') {
          setNidavellirNotice({
            tone: 'neutral',
            message: sanitizeOdinErrorCopy(
              data?.error ?? '',
              isCurator
                ? 'Studio GPU Pod is not configured on this server yet. Check System Health under Curator tools for pod deployment status.'
                : 'Studio GPU Pod is getting configured. You can connect Runware or fal.ai in Bifrost or retry shortly.'
            ),
          });
          return;
        }

        if (res.status === 402) {
          setSparkRequiredHint(data?.requiredCredits ?? passCost);
          setNidavellirNotice({
            tone: 'terracotta',
            message: sanitizeOdinErrorCopy(
              data?.error ?? '',
              `Need ${formatSparkCredits(data?.requiredCredits ?? passCost)} ⚡ Spark Credits to run ${meta.label}.`
            ),
          });
          return;
        }

        if (!res.ok || data?.ok === false) {
          setNidavellirNotice({
            tone: 'terracotta',
            message: sanitizeOdinErrorCopy(
              data?.error ?? '',
              `Could not start ${meta.label} (HTTP ${res.status}).`
            ),
          });
          return;
        }

        const jobId = data?.jobId ?? data?.job?.id ?? '';
        if (data?.take) {
          const nextTakes = upsertTakeInSeries(takesRef.current, data.take);
          takesRef.current = nextTakes;
          onTakesUpdated(nextTakes);
          writeLocalShotTakes(seriesId, nextTakes);
          dispatchSparkWalletUpdated();
          setInspectedTakeId(data.take.id);
        }

        if (jobId) {
          setNidavellirActiveJob({
            jobId,
            passType,
            status: data?.status ?? data?.job?.status ?? 'queued',
          });
          setNidavellirNotice({
            tone: 'sage',
            message:
              data?.notice?.trim() ||
              `Queued ${meta.label} (${meta.gpuLabel} · ${passCost} ⚡). Polling status automatically…`,
          });
          scheduleNidavellirPoll(jobId, passType, 0);
          dispatchSparkWalletUpdated();
          return;
        }

        if (data?.take) {
          setNidavellirNotice({
            tone: 'sage',
            message:
              data.notice?.trim() ||
              (data.fallbackProvider || data.fallbackUsed
                ? `${meta.label} queued via ${data.fallbackProvider ?? 'studio'} fallback and added to Take Bin.`
                : `${meta.lineagePrefix} take created and added to Take Bin.`),
          });
          return;
        }

        setNidavellirNotice({
          tone: 'sage',
          message: data?.notice?.trim() || `${meta.label} request accepted.`,
        });
      } catch (err) {
        console.warn('[ShotTakeBinDrawer] Nidavellir dispatch error:', err);
        if (mountedRef.current) {
          setNidavellirNotice({
            tone: 'terracotta',
            message: `Network error while dispatching ${meta.label}. Please retry.`,
          });
        }
      } finally {
        if (mountedRef.current) {
          setNidavellirBusyPass(null);
        }
      }
    },
    [
      billingMode,
      inspectedTake,
      isCurator,
      nidavellirBusyPass,
      onOpenMaskRepairCanvas,
      onTakesUpdated,
      scheduleNidavellirPoll,
      seriesId,
      shot,
    ]
  );

  const activeByokPendingTakes = useMemo(
    () =>
      takesForShot.filter(
        (t) =>
          (t.execution_mode === 'byok_api' || t.billing_mode === 'spark_credits') &&
          (t.status === 'queued' || t.status === 'rendering')
      ),
    [takesForShot]
  );

  // Expiry countdown ticker when any take has preview_expires_at
  useEffect(() => {
    if (!isOpen || !takesForShot.some((t) => Boolean(t.preview_expires_at))) {
      return;
    }
    setNowMs(Date.now());
    const timer = setInterval(() => {
      if (mountedRef.current) {
        setNowMs(Date.now());
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [isOpen, takesForShot]);

  const pollActiveTakes = useCallback(
    async (targets: ForgeShotTake[]): Promise<number | null> => {
      if (targets.length === 0 || pollInFlightRef.current) return null;
      pollInFlightRef.current = true;
      if (mountedRef.current) {
        setPollingStatus(true);
      }

      let maxTransientRetryMs: number | null = null;

      try {
        const epoch = activeRequestEpochRef.current;
        let currentSeriesTakes = takesRef.current;
        let changed = false;

        for (const take of targets) {
          const isSparkTake = take.billing_mode === 'spark_credits';
          const byokProvider =
            resolveByokProviderForTake(take) ??
            (isSparkTake
              ? take.platform_slug === 'veo'
                ? 'gemini_veo'
                : 'seedance'
              : null);
          if (!byokProvider) continue;

          const payload: RenderStatusPayload = {
            seriesId,
            takeId: take.id,
            byokProvider,
            providerJobId: take.provider_job_id,
            interactionId: take.dialect_payload?.interactionId ?? take.provider_job_id ?? null,
            providerStatusUrl: take.provider_status_url,
            platformSlug: take.platform_slug,
            billingMode: isSparkTake ? 'spark_credits' : 'byok',
          };

          const response = await fetch('/api/forge/render/status', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(isSparkTake ? {} : getByokHeaderForProvider(byokProvider)),
            },
            body: JSON.stringify(payload),
          });

          const data = await readJsonSafe<TakeMutationResponse>(response);
          if (
            data?.sparkOutcome === 'settled' ||
            data?.sparkOutcome === 'refunded'
          ) {
            dispatchSparkWalletUpdated();
          }
          if (data?.sparkOutcome === 'refunded' && mountedRef.current) {
            const refundedAmount =
              typeof data.sparkCreditsRefunded === 'number' &&
              data.sparkCreditsRefunded > 0
                ? Math.round(data.sparkCreditsRefunded)
                : Math.max(0, take.spark_credits_charged ?? 0);
            setRefundedCreditsByTakeId((prev) => ({
              ...prev,
              [take.id]: refundedAmount,
            }));
            setRefundBanner({
              credits: refundedAmount,
              message: `Upstream render failed — ${formatSparkCredits(refundedAmount)} ⚡ automatically returned to your wallet`,
            });
          }
          if (
            typeof data?.transientRetryAfterMs === 'number' &&
            data.transientRetryAfterMs > 0
          ) {
            maxTransientRetryMs =
              maxTransientRetryMs === null
                ? data.transientRetryAfterMs
                : Math.max(maxTransientRetryMs, data.transientRetryAfterMs);
            if (mountedRef.current) {
              setBannerInfo(
                `Provider status check throttled — retrying Take T${take.take_number} automatically in ~${Math.max(2, Math.ceil(data.transientRetryAfterMs / 1000))}s.`
              );
            }
            continue;
          }

          if (data?.normalizedError && mountedRef.current) {
            const normErr = data.normalizedError;
            setNormalizedErrorByTakeId((prev) => ({
              ...prev,
              [take.id]: normErr,
            }));
          }

          if (
            response.ok &&
            data?.inlineVideoBase64 &&
            mountedRef.current &&
            epoch === activeRequestEpochRef.current
          ) {
            const mimeType = data.inlineVideoMimeType?.trim() || 'video/mp4';
            const inlineBase64 = data.inlineVideoBase64;
            setInlineMediaByTakeId((prev) => ({
              ...prev,
              [take.id]: { base64: inlineBase64, mimeType },
            }));
            try {
              const proxyReq = resolveTakeProxyRequest(take);
              if (proxyReq) {
                const binaryString = window.atob(
                  (inlineBase64.includes(',')
                    ? inlineBase64.slice(inlineBase64.indexOf(',') + 1)
                    : inlineBase64
                  ).replace(/\s+/g, '')
                );
                const bytes = new Uint8Array(binaryString.length);
                for (let i = 0; i < binaryString.length; i += 1) {
                  bytes[i] = binaryString.charCodeAt(i);
                }
                const entry = registerCachedGeminiMediaBlob({
                  cacheKey: proxyReq.cacheKey,
                  blob: new Blob([bytes], { type: mimeType }),
                  mimeType,
                });
                if (!sharedCacheKeysRef.current.has(proxyReq.cacheKey)) {
                  sharedCacheKeysRef.current.add(proxyReq.cacheKey);
                } else {
                  releaseGeminiMediaPreview(proxyReq.cacheKey);
                }
                setTakeBlobUrl(take.id, entry.objectUrl, false);
                captureAndPublishPoster(take, entry.objectUrl);
              } else {
                const objectUrl = base64ToVideoBlobUrl(inlineBase64, mimeType);
                setTakeBlobUrl(take.id, objectUrl, true);
                captureAndPublishPoster(take, objectUrl);
              }
              setProxyErrorByTakeId((prev) => {
                if (!prev[take.id]) return prev;
                const next = { ...prev };
                delete next[take.id];
                return next;
              });
            } catch (err) {
              console.warn('[ShotTakeBinDrawer] Failed decoding inline video bytes:', err);
              setProxyErrorByTakeId((prev) => ({
                ...prev,
                [take.id]:
                  'Unable to decode inline video preview returned by Gemini Omni.',
              }));
            }
          }

          if (response.ok && data?.take) {
            const mergedDialect: Record<string, string> = {
              ...data.take.dialect_payload,
              ...(data.requiresMediaProxy ? { requiresMediaProxy: 'true' } : {}),
              ...(data.interactionId ? { interactionId: data.interactionId } : {}),
            };
            const mergedTake: ForgeShotTake = {
              ...data.take,
              billing_mode: data.take.billing_mode ?? take.billing_mode,
              spark_credits_charged:
                data.take.spark_credits_charged ?? take.spark_credits_charged,
              spark_hold_id: data.take.spark_hold_id ?? take.spark_hold_id,
              dialect_payload: mergedDialect,
              r2_object_key: data.r2_object_key ?? data.take.r2_object_key ?? take.r2_object_key,
              r2_size_bytes: data.r2_size_bytes ?? data.take.r2_size_bytes ?? take.r2_size_bytes,
              storage_status: data.storage_status ?? data.take.storage_status ?? take.storage_status,
              r2PlaybackUrl:
                data.r2PlaybackUrl !== undefined
                  ? data.r2PlaybackUrl
                  : (data.take.r2PlaybackUrl ?? take.r2PlaybackUrl),
              r2DownloadUrl:
                data.r2DownloadUrl !== undefined
                  ? data.r2DownloadUrl
                  : (data.take.r2DownloadUrl ?? take.r2DownloadUrl),
            };
            if (mergedTake.status === 'succeeded' && mountedRef.current) {
              setProxyErrorByTakeId((prev) => {
                if (!prev[take.id]) return prev;
                const next = { ...prev };
                delete next[take.id];
                return next;
              });
              setNormalizedErrorByTakeId((prev) => {
                if (!prev[take.id]) return prev;
                const next = { ...prev };
                delete next[take.id];
                return next;
              });
            } else if (
              mergedTake.status === 'failed' &&
              !data.normalizedError &&
              mountedRef.current
            ) {
              const fallbackNorm = normalizeBifrostUpstreamError({
                rawMessage: mergedTake.error_message,
                providerLabel: BIFROST_PROVIDER_LABELS[byokProvider],
              });
              setNormalizedErrorByTakeId((prev) => ({
                ...prev,
                [take.id]: fallbackNorm,
              }));
            }
            currentSeriesTakes = upsertTakeInSeries(currentSeriesTakes, mergedTake);
            changed = true;
          } else if (response.ok && data?.status) {
            const patchedTake: ForgeShotTake = {
              ...take,
              status: data.status,
              dialect_payload: {
                ...take.dialect_payload,
                ...(data.requiresMediaProxy ? { requiresMediaProxy: 'true' } : {}),
                ...(data.interactionId ? { interactionId: data.interactionId } : {}),
              },
              preview_video_url:
                data.preview_video_url !== undefined
                  ? data.preview_video_url
                  : take.preview_video_url,
              preview_expires_at:
                data.preview_expires_at !== undefined
                  ? data.preview_expires_at
                  : take.preview_expires_at,
              error_message:
                data.error_message !== undefined
                  ? data.error_message
                  : take.error_message,
              r2_object_key: data.r2_object_key ?? take.r2_object_key,
              r2_size_bytes: data.r2_size_bytes ?? take.r2_size_bytes,
              storage_status: data.storage_status ?? take.storage_status,
              r2PlaybackUrl:
                data.r2PlaybackUrl !== undefined ? data.r2PlaybackUrl : take.r2PlaybackUrl,
              r2DownloadUrl:
                data.r2DownloadUrl !== undefined ? data.r2DownloadUrl : take.r2DownloadUrl,
              updated_at: data.updated_at || new Date().toISOString(),
            };
            if (patchedTake.status === 'succeeded' && mountedRef.current) {
              setProxyErrorByTakeId((prev) => {
                if (!prev[take.id]) return prev;
                const next = { ...prev };
                delete next[take.id];
                return next;
              });
              setNormalizedErrorByTakeId((prev) => {
                if (!prev[take.id]) return prev;
                const next = { ...prev };
                delete next[take.id];
                return next;
              });
            } else if (
              patchedTake.status === 'failed' &&
              !data.normalizedError &&
              mountedRef.current
            ) {
              const fallbackNorm = normalizeBifrostUpstreamError({
                rawMessage: patchedTake.error_message,
                providerLabel: BIFROST_PROVIDER_LABELS[byokProvider],
              });
              setNormalizedErrorByTakeId((prev) => ({
                ...prev,
                [take.id]: fallbackNorm,
              }));
            }
            currentSeriesTakes = upsertTakeInSeries(currentSeriesTakes, patchedTake);
            changed = true;
          } else if (!response.ok && data?.error && mountedRef.current) {
            if (!data.normalizedError) {
              const fallbackNorm = normalizeBifrostUpstreamError({
                status: response.status,
                rawMessage: data.error,
                providerLabel: BIFROST_PROVIDER_LABELS[byokProvider],
              });
              setNormalizedErrorByTakeId((prev) => ({
                ...prev,
                [take.id]: fallbackNorm,
              }));
            }
            setBannerError(data.error);
          }
        }

        if (changed && mountedRef.current) {
          takesRef.current = currentSeriesTakes;
          writeLocalShotTakes(seriesId, stripTransientR2UrlsFromTakes(currentSeriesTakes));
          onTakesUpdated(currentSeriesTakes);
        }
      } catch (err) {
        console.warn('[ShotTakeBinDrawer] Status poll error:', err);
      } finally {
        pollInFlightRef.current = false;
        if (mountedRef.current) {
          setPollingStatus(false);
        }
      }

      return maxTransientRetryMs;
    },
    [captureAndPublishPoster, onTakesUpdated, seriesId, setTakeBlobUrl]
  );

  const fetchGeminiProxyMedia = useCallback(
    async (take: ForgeShotTake, forceRefresh = false) => {
      if (proxyInFlightRef.current.has(take.id)) return;
      if (!forceRefresh && blobUrlMapRef.current.has(take.id)) return;

      const resolvedShared = resolveTakeProxyRequest(take);
      const fallbackTarget = resolveGeminiProxyTarget(take);
      const mediaUri = resolvedShared?.mediaUri ?? fallbackTarget.mediaUri;
      const interactionId =
        resolvedShared?.interactionId ?? fallbackTarget.interactionId;
      const cacheKey =
        resolvedShared?.cacheKey ?? mediaUri ?? (interactionId ? `gemini:${interactionId}` : null);

      if (!cacheKey || (!mediaUri && !interactionId)) {
        if (mountedRef.current) {
          setProxyErrorByTakeId((prev) => ({
            ...prev,
            [take.id]:
              'Authenticated Gemini preview URI is missing or expired (48h window). Archive or re-render this take.',
          }));
        }
        return;
      }

      if (!forceRefresh) {
        const hot = getCachedGeminiMediaPreview(cacheKey);
        if (hot) {
          if (!sharedCacheKeysRef.current.has(cacheKey)) {
            void acquireGeminiMediaPreview({
              cacheKey,
              mediaUri,
              interactionId,
              takeId: take.id,
              seriesId,
            })
              .then(() => {
                if (mountedRef.current) {
                  sharedCacheKeysRef.current.add(cacheKey);
                } else {
                  releaseGeminiMediaPreview(cacheKey);
                }
              })
              .catch((err) => {
                console.warn('[ShotTakeBinDrawer] Cache ref acquire warning:', err);
              });
          }
          setTakeBlobUrl(take.id, hot.objectUrl, false);
          captureAndPublishPoster(take, hot.objectUrl);
          return;
        }
      }

      const epoch = activeRequestEpochRef.current;
      proxyInFlightRef.current.add(take.id);
      if (mountedRef.current) {
        setProxyLoadingTakeId(take.id);
        setProxyErrorByTakeId((prev) => {
          if (!prev[take.id]) return prev;
          const next = { ...prev };
          delete next[take.id];
          return next;
        });
      }

      try {
        const entry = await acquireGeminiMediaPreview({
          cacheKey,
          mediaUri,
          interactionId,
          takeId: take.id,
          seriesId,
          forceRefresh,
        });

        if (epoch !== activeRequestEpochRef.current || !mountedRef.current) {
          releaseGeminiMediaPreview(cacheKey);
          return;
        }

        if (!sharedCacheKeysRef.current.has(cacheKey)) {
          sharedCacheKeysRef.current.add(cacheKey);
        } else {
          releaseGeminiMediaPreview(cacheKey);
        }
        setTakeBlobUrl(take.id, entry.objectUrl, false);
        captureAndPublishPoster(take, entry.objectUrl);
      } catch (err) {
        console.warn('[ShotTakeBinDrawer] Authenticated media proxy fetch failed:', err);
        if (epoch === activeRequestEpochRef.current && mountedRef.current) {
          setProxyErrorByTakeId((prev) => ({
            ...prev,
            [take.id]:
              err instanceof Error
                ? err.message
                : 'Unable to download authenticated Gemini Omni preview.',
          }));
        }
      } finally {
        proxyInFlightRef.current.delete(take.id);
        if (epoch === activeRequestEpochRef.current && mountedRef.current) {
          setProxyLoadingTakeId((prev) => (prev === take.id ? null : prev));
        }
      }
    },
    [captureAndPublishPoster, seriesId, setTakeBlobUrl]
  );

  // Auto-fetch authenticated Gemini Omni video preview once when selected take completes
  useEffect(() => {
    if (!isOpen || !inspectedTake || inspectedTake.status !== 'succeeded') {
      return;
    }

    const inlineData = inlineMediaByTakeId[inspectedTake.id];
    const needsProxy = needsGeminiMediaProxy(inspectedTake, Boolean(inlineData));

    if (!needsProxy) return;
    if (blobUrlMapRef.current.has(inspectedTake.id)) return;
    if (proxyErrorByTakeId[inspectedTake.id]) return;

    if (inlineData) {
      try {
        const objectUrl = base64ToVideoBlobUrl(inlineData.base64, inlineData.mimeType);
        setTakeBlobUrl(inspectedTake.id, objectUrl, true);
        captureAndPublishPoster(inspectedTake, objectUrl);
      } catch (err) {
        console.warn('[ShotTakeBinDrawer] Failed decoding cached inline media:', err);
        setProxyErrorByTakeId((prev) => ({
          ...prev,
          [inspectedTake.id]: 'Unable to decode inline video preview.',
        }));
      }
      return;
    }

    void fetchGeminiProxyMedia(inspectedTake);
  }, [
    captureAndPublishPoster,
    fetchGeminiProxyMedia,
    inlineMediaByTakeId,
    inspectedTake,
    isOpen,
    proxyErrorByTakeId,
    setTakeBlobUrl,
  ]);

  // Self-scheduling jittered timeout poll loop (4000ms default, respects transientRetryAfterMs)
  useEffect(() => {
    if (!isOpen || !shot || activeByokPendingTakes.length === 0) {
      if (pollTimerRef.current !== null) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    let cancelled = false;
    const scheduleNextPoll = (delayMs: number) => {
      if (cancelled || !mountedRef.current) return;
      if (pollTimerRef.current !== null) {
        clearTimeout(pollTimerRef.current);
      }
      pollTimerRef.current = setTimeout(() => {
        pollTimerRef.current = null;
        if (cancelled || !mountedRef.current) return;
        void pollActiveTakes(activeByokPendingTakes).then((retryAfterMs) => {
          if (cancelled || !mountedRef.current) return;
          if (typeof retryAfterMs === 'number' && retryAfterMs > 0) {
            const jitterMs = Math.floor(Math.random() * 800);
            scheduleNextPoll(retryAfterMs + jitterMs);
          } else {
            scheduleNextPoll(4000);
          }
        });
      }, delayMs);
    };

    scheduleNextPoll(4000);

    return () => {
      cancelled = true;
      if (pollTimerRef.current !== null) {
        clearTimeout(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [activeByokPendingTakes, isOpen, pollActiveTakes, shot]);

  const shotWorldContext = useMemo(() => {
    const assetById = new Map(worldAssets.map((a) => [a.id, a]));
    if (!shot) {
      return { characters: [], location: null, lensLut: null };
    }
    return {
      characters: shot.character_asset_ids
        .map((id) => assetById.get(id))
        .filter((asset): asset is NonNullable<typeof asset> => Boolean(asset)),
      location: shot.location_asset_id
        ? assetById.get(shot.location_asset_id) ?? null
        : null,
      lensLut: shot.lens_asset_id ? assetById.get(shot.lens_asset_id) ?? null : null,
    };
  }, [shot, worldAssets]);

  const engineStates = useMemo(
    () =>
      resolveEffectiveEngineConnections({
        connections: cloudConnections,
        deviceEntries: deviceKeys,
      }),
    [cloudConnections, deviceKeys]
  );

  const activeProvidersSet = useMemo(() => {
    const set = new Set<ByokProviderSlug>();
    for (const entry of deviceKeys) {
      if (entry.apiKey.trim().length > 0) {
        set.add(entry.provider);
      }
    }
    for (const conn of cloudConnections) {
      if (conn.is_active) {
        set.add(conn.provider);
      }
    }
    return set;
  }, [cloudConnections, deviceKeys]);

  const sortedCloudEngines = useMemo(() => {
    const items = BIFROST_ENGINE_CATALOG.filter((item) =>
      CLOUD_VIDEO_ENGINE_SLUGS.includes(item.platform)
    );
    return items.slice().sort((a, b) => {
      const aReady = engineStates[a.platform]?.isReady ? 0 : 1;
      const bReady = engineStates[b.platform]?.isReady ? 0 : 1;
      if (aReady !== bReady) return aReady - bReady;
      return (
        CLOUD_VIDEO_ENGINE_SLUGS.indexOf(a.platform) -
        CLOUD_VIDEO_ENGINE_SLUGS.indexOf(b.platform)
      );
    });
  }, [engineStates]);

  const targetRenderPlatform: OdinPlatformSlug = selectedEngineSlug;
  const selectedEngineState = engineStates[selectedEngineSlug];
  const selectedEngineDescriptor = useMemo(
    () =>
      BIFROST_ENGINE_CATALOG.find(
        (item) => item.platform === selectedEngineSlug
      ) ?? null,
    [selectedEngineSlug]
  );
  const effectiveByokProvider: ByokProviderSlug | null = useMemo(() => {
    if (selectedEngineState?.activeProvider) {
      return selectedEngineState.activeProvider;
    }
    return resolvePreferredByokProviderForPlatform(
      selectedEngineSlug,
      activeProvidersSet
    );
  }, [
    activeProvidersSet,
    selectedEngineSlug,
    selectedEngineState?.activeProvider,
  ]);

  const compiledRenderPacket = useMemo(() => {
    if (!shot) return null;
    return compilePlatformDialectPacket({
      platform: targetRenderPlatform,
      shot,
      seriesSlug,
      creatorHandle,
      characters: shotWorldContext.characters,
      location: shotWorldContext.location,
      lensLut: shotWorldContext.lensLut,
      activeRunes,
      seriesGenres,
    });
  }, [
    activeRunes,
    creatorHandle,
    seriesGenres,
    seriesSlug,
    shot,
    shotWorldContext.characters,
    shotWorldContext.lensLut,
    shotWorldContext.location,
    targetRenderPlatform,
  ]);

  const hasGeminiByokKey = useMemo(
    () =>
      deviceKeys.some(
        (entry) =>
          entry.provider === 'gemini_veo' && entry.apiKey.trim().length > 0
      ) ||
      cloudConnections.some(
        (conn) =>
          (conn.provider === 'gemini_veo' ||
            String(conn.provider) === 'gemini' ||
            String(conn.provider) === 'veo') &&
          conn.is_active &&
          conn.storage_mode === 'encrypted_cloud'
      ),
    [cloudConnections, deviceKeys]
  );
  const odinWatchRailLabel = hasGeminiByokKey
    ? 'My Key · $0'
    : `${ODIN_WATCH_SPARK_COST} ⚡`;

  const applyVaultTakeMutation = useCallback(
    (updatedTake: ForgeShotTake, prunedTakeIds?: string[]) => {
      const prunedSet = new Set(Array.isArray(prunedTakeIds) ? prunedTakeIds : []);
      let nextSeriesTakes = upsertTakeInSeries(takesRef.current, updatedTake);
      if (prunedSet.size > 0) {
        nextSeriesTakes = nextSeriesTakes.filter(
          (item) => item.id === updatedTake.id || !prunedSet.has(item.id)
        );
      }
      takesRef.current = nextSeriesTakes;
      writeLocalShotTakes(seriesId, stripTransientR2UrlsFromTakes(nextSeriesTakes));
      if (onSingleTakeReplacedOrSynced) {
        onSingleTakeReplacedOrSynced(updatedTake, prunedTakeIds);
      } else {
        onTakesUpdated(nextSeriesTakes);
      }
    },
    [onSingleTakeReplacedOrSynced, onTakesUpdated, seriesId]
  );

  if (!isOpen || !shot) {
    return null;
  }

  const deviceEntryForSelected = effectiveByokProvider
    ? (deviceKeys.find((entry) => entry.provider === effectiveByokProvider) ?? null)
    : null;
  const cloudEntryForSelected = effectiveByokProvider
    ? (cloudConnections.find(
        (conn) =>
          conn.provider === effectiveByokProvider &&
          conn.is_active &&
          conn.storage_mode === 'encrypted_cloud'
      ) ?? null)
    : null;
  const hasConnectedKeyForSelected = Boolean(
    selectedEngineState?.isReady && effectiveByokProvider
  );

  const nextTakeNumber =
    takesForShot.reduce((max, item) => Math.max(max, item.take_number), 0) + 1;

  const commitSeriesTakes = (nextSeriesTakes: ForgeShotTake[]) => {
    takesRef.current = nextSeriesTakes;
    writeLocalShotTakes(seriesId, stripTransientR2UrlsFromTakes(nextSeriesTakes));
    onTakesUpdated(nextSeriesTakes);
  };

  const handleToggleAutoPrune = async () => {
    if (!onToggleAutoPruneTakes || togglingAutoPrune) return;
    const nextValue = !(autoPruneTakes ?? true);
    setBannerError(null);
    setTogglingAutoPrune(true);
    try {
      await onToggleAutoPruneTakes(nextValue);
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Auto-prune toggle failed:', err);
      if (mountedRef.current) {
        setBannerError(
          sanitizeOdinErrorCopy(
            err instanceof Error ? err.message : '',
            'Unable to update auto-prune preference.'
          )
        );
      }
    } finally {
      if (mountedRef.current) {
        setTogglingAutoPrune(false);
      }
    }
  };

  const handleSyncTakeToR2 = async (take: ForgeShotTake) => {
    if (syncingR2TakeId || replacingTakeId) return;
    setBannerError(null);
    setBannerInfo(null);
    setVaultErrorByTakeId((prev) => {
      if (!prev[take.id]) return prev;
      const next = { ...prev };
      delete next[take.id];
      return next;
    });
    setSyncingR2TakeId(take.id);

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
          takeId: take.id,
          shotId: shot.id,
        }),
      });
      const data = await readJsonSafe<TakeMutationResponse>(response);
      if (!response.ok || !data?.take) {
        throw new Error(
          sanitizeOdinErrorCopy(
            data?.error ?? '',
            `Unable to save take to R2 (${response.status}).`
          )
        );
      }

      if (mountedRef.current) {
        setBrokenPreviewIds((prev) => {
          if (!prev[take.id]) return prev;
          const next = { ...prev };
          delete next[take.id];
          return next;
        });
        applyVaultTakeMutation(data.take, data.prunedTakeIds);
        setBannerInfo(
          `Saved T${data.take.take_number} to R2${
            typeof data.take.r2_size_bytes === 'number' && data.take.r2_size_bytes > 0
              ? ` · ${formatR2VaultMegabytes(data.take.r2_size_bytes)}`
              : ''
          }.`
        );
      }
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Save to R2 failed:', err);
      const msg = sanitizeOdinErrorCopy(
        err instanceof Error ? err.message : '',
        'Unable to save take to R2.'
      );
      if (mountedRef.current) {
        setVaultErrorByTakeId((prev) => ({ ...prev, [take.id]: msg }));
      }
    } finally {
      if (mountedRef.current) {
        setSyncingR2TakeId(null);
      }
    }
  };

  const handleTogglePinTake = async (take: ForgeShotTake) => {
    if (pinningTakeId || !TAKE_UUID_RE.test(take.id)) return;
    setBannerError(null);
    setBannerInfo(null);
    setVaultErrorByTakeId((prev) => {
      if (!prev[take.id]) return prev;
      const next = { ...prev };
      delete next[take.id];
      return next;
    });
    setPinningTakeId(take.id);

    try {
      const response = await fetch('/api/forge/r2-vault', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'toggle_pin',
          seriesId,
          takeId: take.id,
        }),
      });
      const data = await readJsonSafe<TakeMutationResponse>(response);
      if (!response.ok || !data?.take) {
        throw new Error(
          sanitizeOdinErrorCopy(
            data?.error ?? '',
            `Unable to update pin state (${response.status}).`
          )
        );
      }

      if (mountedRef.current) {
        const mergedPinTake: ForgeShotTake = {
          ...take,
          ...data.take,
          r2PlaybackUrl:
            data.take.r2PlaybackUrl !== undefined
              ? data.take.r2PlaybackUrl
              : take.r2PlaybackUrl,
          r2DownloadUrl:
            data.take.r2DownloadUrl !== undefined
              ? data.take.r2DownloadUrl
              : take.r2DownloadUrl,
        };
        applyVaultTakeMutation(mergedPinTake);
        setBannerInfo(
          mergedPinTake.is_pinned
            ? `Pinned T${mergedPinTake.take_number} — protected from auto-prune.`
            : `Unpinned T${mergedPinTake.take_number}.`
        );
      }
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Toggle pin failed:', err);
      const msg = sanitizeOdinErrorCopy(
        err instanceof Error ? err.message : '',
        'Unable to update pin state.'
      );
      if (mountedRef.current) {
        setVaultErrorByTakeId((prev) => ({ ...prev, [take.id]: msg }));
      }
    } finally {
      if (mountedRef.current) {
        setPinningTakeId(null);
      }
    }
  };

  const handleReplaceTakeVideoFile = async (file: File, targetTake: ForgeShotTake) => {
    if (replacingTakeId || syncingR2TakeId) return;
    setBannerError(null);
    setBannerInfo(null);
    setVaultErrorByTakeId((prev) => {
      if (!prev[targetTake.id]) return prev;
      const next = { ...prev };
      delete next[targetTake.id];
      return next;
    });

    const contentType = resolveR2VideoContentType(file);
    if (!isAllowedR2VideoContentType(contentType)) {
      setVaultErrorByTakeId((prev) => ({
        ...prev,
        [targetTake.id]: 'Select an MP4, WebM, or QuickTime (.mov) video file.',
      }));
      return;
    }
    if (file.size <= 0) {
      setVaultErrorByTakeId((prev) => ({
        ...prev,
        [targetTake.id]: 'Selected video file is empty.',
      }));
      return;
    }
    if (file.size > R2_VAULT_MAX_VIDEO_BYTES) {
      setVaultErrorByTakeId((prev) => ({
        ...prev,
        [targetTake.id]: `Video must be 150 MB or smaller (selected ${formatR2VaultMegabytes(file.size)}).`,
      }));
      return;
    }

    setReplacingTakeId(targetTake.id);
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
          ...(TAKE_UUID_RE.test(targetTake.id) ? { takeId: targetTake.id } : {}),
          fileSizeBytes: file.size,
          contentType,
          autoPrune: autoPruneTakes ?? true,
        }),
      });
      const presignData = await readJsonSafe<{
        ok?: boolean;
        takeId?: string;
        uploadUrl?: string;
        objectKey?: string;
        contentType?: string;
        error?: string;
      }>(presignRes);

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
          sanitizeOdinErrorCopy(
            presignData?.error ?? '',
            `Unable to prepare R2 upload (${presignRes.status}).`
          )
        );
      }

      if (!mountedRef.current) return;
      setReplacePhase('uploading');
      const uploadTask = uploadVideoFileToR2PresignedUrl({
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
      const commitData = await readJsonSafe<TakeMutationResponse>(commitRes);
      if (!commitRes.ok || !commitData?.take) {
        throw new Error(
          sanitizeOdinErrorCopy(
            commitData?.error ?? '',
            `Unable to finalize replaced video (${commitRes.status}).`
          )
        );
      }

      clearTakeBlobUrl(commitData.take.id);
      invalidateTakePosterCache(commitData.take.id, shot.id);

      if (mountedRef.current) {
        setBrokenPreviewIds((prev) => {
          if (!prev[commitData.take!.id]) return prev;
          const next = { ...prev };
          delete next[commitData.take!.id];
          return next;
        });
        setProxyErrorByTakeId((prev) => {
          if (!prev[commitData.take!.id]) return prev;
          const next = { ...prev };
          delete next[commitData.take!.id];
          return next;
        });
        applyVaultTakeMutation(commitData.take, commitData.prunedTakeIds);
        setInspectedTakeId(commitData.take.id);
        const prunedCount = Array.isArray(commitData.prunedTakeIds)
          ? commitData.prunedTakeIds.length
          : 0;
        setBannerInfo(
          `Replaced T${commitData.take.take_number} on R2${
            typeof commitData.take.r2_size_bytes === 'number' &&
            commitData.take.r2_size_bytes > 0
              ? ` · ${formatR2VaultMegabytes(commitData.take.r2_size_bytes)}`
              : ''
          }${prunedCount > 0 ? ` · Pruned ${prunedCount} draft${prunedCount === 1 ? '' : 's'}` : ''}.`
        );
      }
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Replace video failed:', err);
      const msg = sanitizeOdinErrorCopy(
        err instanceof Error ? err.message : '',
        'Unable to replace video in R2.'
      );
      if (mountedRef.current) {
        setVaultErrorByTakeId((prev) => ({ ...prev, [targetTake.id]: msg }));
      }
    } finally {
      replaceXhrAbortRef.current = null;
      pendingReplaceTakeRef.current = null;
      if (replaceFileInputRef.current) {
        replaceFileInputRef.current.value = '';
      }
      if (mountedRef.current) {
        setReplacingTakeId(null);
        setReplacePhase(null);
        setReplaceUploadPct(0);
      }
    }
  };

  const getNormalizedErrorForTake = (take: ForgeShotTake): BifrostNormalizedError => {
    const stored = normalizedErrorByTakeId[take.id];
    if (stored) return stored;
    const provider = resolveByokProviderForTake(take);
    const providerLabel = provider
      ? BIFROST_PROVIDER_LABELS[provider]
      : ODIN_PLATFORM_SPECS[take.platform_slug]?.displayName ?? take.platform_slug;
    return normalizeBifrostUpstreamError({
      rawMessage: take.error_message,
      providerLabel,
    });
  };

  const hasAnyShotKeyframe = Boolean(shot.first_frame_url || shot.last_frame_url);
  const hasBothSelectedKeyframes =
    useMatchCutKeyframes && Boolean(shot.first_frame_url && shot.last_frame_url);
  const isSeedanceSelected = selectedEngineSlug === 'seedance';
  const isGeminiOmniSelected =
    selectedEngineSlug === 'veo' || effectiveByokProvider === 'gemini_veo';
  const isManagedEngineSelected = isManagedSparkEngineSlug(selectedEngineSlug);
  const isManagedSparkRailActive =
    isManagedEngineSelected && billingMode === 'spark_credits';
  const effectiveGeminiDuration = clampGeminiDurationSeconds(
    isManagedSparkRailActive ? geminiDuration : shot.duration_seconds,
    hasBothSelectedKeyframes
  );
  const estimatedGeminiCost = estimateGeminiOmniCostUsd(
    geminiResolution,
    effectiveGeminiDuration
  );
  const normalizedGeminiRatio = normalizeGeminiAspectRatio(shot.aspect_ratio);
  const isAspectRatioNormalized = shot.aspect_ratio !== normalizedGeminiRatio;
  const activeEstimatedCost = estimateBifrostTakeCostUsd({
    platform: selectedEngineSlug,
    durationSeconds: isGeminiOmniSelected
      ? effectiveGeminiDuration
      : isSeedanceSelected
        ? seedanceDuration
        : shot.duration_seconds,
    resolution: isGeminiOmniSelected
      ? geminiResolution
      : isSeedanceSelected
        ? seedanceResolution
        : undefined,
    seedanceVariant: isSeedanceSelected ? seedanceVariant : undefined,
  });

  const sparkEngineSlug = normalizeSparkEngineSlug(selectedEngineSlug);
  const sparkCost = sparkEngineSlug
    ? calculateShotSparkCost({
        engineSlug: sparkEngineSlug,
        variant: sparkEngineSlug === 'seedance' ? seedanceVariant : null,
        resolution:
          sparkEngineSlug === 'seedance' ? seedanceResolution : geminiResolution,
        durationSeconds:
          sparkEngineSlug === 'seedance'
            ? seedanceDuration
            : effectiveGeminiDuration,
      })
    : null;
  const availableSparkCredits = sparkWallet.wallet?.availableCredits ?? 0;
  const heldSparkCredits = sparkWallet.wallet?.heldCredits ?? 0;
  const trialPolicy =
    isManagedSparkRailActive && sparkEngineSlug
      ? validateTrialWalletRenderPolicy({
          lifetimePurchasedCredits:
            sparkWallet.wallet?.lifetimePurchasedCredits ?? 0,
          isCurator,
          engineSlug: sparkEngineSlug,
          variant: sparkEngineSlug === 'seedance' ? seedanceVariant : null,
          resolution:
            sparkEngineSlug === 'seedance' ? seedanceResolution : geminiResolution,
          durationSeconds:
            sparkEngineSlug === 'seedance'
              ? seedanceDuration
              : effectiveGeminiDuration,
        })
      : { allowed: true, upgradeRequired: false };
  const sparkWelcomeReady = Boolean(
    sparkWallet.wallet &&
      sparkWallet.wallet.schemaApplied &&
      sparkWallet.wallet.welcomeEligible &&
      !sparkWallet.wallet.welcomeGrantClaimed
  );
  const hasInsufficientSpark = Boolean(
    isManagedSparkRailActive &&
      sparkCost &&
      availableSparkCredits < sparkCost.credits
  );

  const handleRetryProxyPreview = (take: ForgeShotTake) => {
    setProxyErrorByTakeId((prev) => {
      if (!prev[take.id]) return prev;
      const next = { ...prev };
      delete next[take.id];
      return next;
    });
    const inlineData = inlineMediaByTakeId[take.id];
    if (inlineData) {
      try {
        const objectUrl = base64ToVideoBlobUrl(
          inlineData.base64,
          inlineData.mimeType
        );
        setTakeBlobUrl(take.id, objectUrl, true);
        captureAndPublishPoster(take, objectUrl);
      } catch (err) {
        console.warn('[ShotTakeBinDrawer] Retry inline video decode failed:', err);
        setProxyErrorByTakeId((prev) => ({
          ...prev,
          [take.id]: 'Unable to decode inline video preview.',
        }));
      }
      return;
    }
    void fetchGeminiProxyMedia(take, true);
  };

  const handleDirectByokRender = async (modeOverride?: BifrostBillingMode) => {
    const activeBillingMode: BifrostBillingMode =
      modeOverride ?? (isManagedSparkRailActive ? 'spark_credits' : 'byok');
    const isSparkRender = activeBillingMode === 'spark_credits';

    if (!compiledRenderPacket || submittingRender) {
      return;
    }

    if (isSparkRender) {
      if (!isManagedEngineSelected || !sparkCost) return;
      if (!trialPolicy.allowed) {
        setSparkRequiredHint(null);
        setSparkModalOpen(true);
        return;
      }
      if (availableSparkCredits < sparkCost.credits) {
        setSparkRequiredHint(sparkCost.credits);
        setSparkModalOpen(true);
        return;
      }
    } else if (!canUseAdvancedForge || !effectiveByokProvider) {
      return;
    }

    setBannerError(null);
    setSubmitNormalizedError(null);
    setBannerInfo(null);
    setRefundBanner(null);
    setSubmittingRender(true);

    const requestByokProvider: ByokProviderSlug | undefined = isSparkRender
      ? selectedEngineSlug === 'veo'
        ? 'gemini_veo'
        : 'seedance'
      : effectiveByokProvider ?? undefined;

    try {
      const isGeminiOmni =
        selectedEngineSlug === 'veo' || requestByokProvider === 'gemini_veo';
      const isSeedance = selectedEngineSlug === 'seedance';
      const seedanceOpts: SeedanceRenderOptions | undefined = isSeedance
        ? {
            variant: seedanceVariant,
            resolution: seedanceResolution,
            durationSeconds: seedanceDuration,
            cameraFixed: seedanceCameraFixed,
            ...(!isSparkRender && selectedEngineState?.providerConfig?.endpointId
              ? { endpointId: selectedEngineState.providerConfig.endpointId }
              : {}),
            ...(!isSparkRender && selectedEngineState?.providerConfig?.region
              ? { region: selectedEngineState.providerConfig.region }
              : {}),
          }
        : undefined;

      const payload: RenderSubmitPayload = {
        seriesId,
        shotCardId: shot.id,
        episodePlanId: episodePlan?.id ?? shot.episode_plan_id ?? null,
        platformSlug: targetRenderPlatform,
        ...(requestByokProvider ? { byokProvider: requestByokProvider } : {}),
        billingMode: activeBillingMode,
        compiledPrompt: compiledRenderPacket.formattedPrompt,
        negativePrompt: compiledRenderPacket.negativePrompt || undefined,
        aspectRatio: shot.aspect_ratio,
        durationSeconds: isGeminiOmni
          ? effectiveGeminiDuration
          : isSeedance
            ? seedanceDuration
            : shot.duration_seconds,
        ...(isGeminiOmni
          ? { resolution: geminiResolution }
          : isSeedance
            ? { resolution: seedanceResolution }
            : {}),
        ...(seedanceOpts ? { seedanceOptions: seedanceOpts } : {}),
        ...(!isSparkRender &&
        selectedEngineState?.providerConfig &&
        Object.keys(selectedEngineState.providerConfig).length > 0
          ? { providerConfig: selectedEngineState.providerConfig }
          : {}),
        firstFrameUrl: isGeminiOmni
          ? useMatchCutKeyframes
            ? shot.first_frame_url
            : null
          : shot.first_frame_url,
        lastFrameUrl: isGeminiOmni
          ? useMatchCutKeyframes
            ? shot.last_frame_url
            : null
          : shot.last_frame_url,
        dialectPayload: {
          ...compiledRenderPacket.structuredParameters,
          shotType: shot.shot_type,
          dialogueDeliveryMode: shot.dialogue_delivery_mode ?? 'lip_sync',
          characterCount: String(shot.character_asset_ids.length),
          ...(requestByokProvider ? { byokProvider: requestByokProvider } : {}),
          billingMode: activeBillingMode,
          ...(!isSparkRender && selectedEngineState?.viaHub
            ? { routeMode: 'via_fal_hub' }
            : {}),
          ...(isGeminiOmni
            ? {
                model: GEMINI_OMNI_MODEL,
                resolution: geminiResolution,
                normalizedAspectRatio: normalizedGeminiRatio,
                useMatchCutKeyframes: String(useMatchCutKeyframes),
              }
            : {}),
          ...(isSeedance && seedanceOpts
            ? {
                seedanceVariant: seedanceOpts.variant,
                resolution: seedanceOpts.resolution,
                cameraFixed: String(seedanceOpts.cameraFixed),
              }
            : {}),
        },
      };

      const response = await fetch('/api/forge/render', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(isSparkRender || !requestByokProvider
            ? {}
            : getByokHeaderForProvider(requestByokProvider)),
        },
        body: JSON.stringify(payload),
      });

      const data = await readJsonSafe<TakeMutationResponse>(response);

      if (
        response.status === 402 ||
        data?.code === 'insufficient_spark_credits' ||
        data?.errorCode === 'insufficient_spark_credits'
      ) {
        dispatchSparkWalletUpdated();
        setSparkRequiredHint(data?.requiredCredits ?? sparkCost?.credits ?? null);
        setSparkModalOpen(true);
        setBannerError(
          data?.error ?? 'Not enough Spark Credits for this render. Top up to continue.'
        );
        return;
      }

      if (
        isSparkRender ||
        data?.sparkOutcome === 'held' ||
        data?.sparkOutcome === 'reserved' ||
        data?.sparkOutcome === 'settled' ||
        data?.sparkOutcome === 'refunded'
      ) {
        dispatchSparkWalletUpdated();
      }

      if (data?.sparkOutcome === 'refunded' && mountedRef.current) {
        const refundedAmount =
          typeof data.sparkCreditsRefunded === 'number' &&
          data.sparkCreditsRefunded > 0
            ? Math.round(data.sparkCreditsRefunded)
            : (sparkCost?.credits ?? 0);
        setRefundBanner({
          credits: refundedAmount,
          message: `Upstream render failed — ${formatSparkCredits(refundedAmount)} ⚡ automatically returned to your wallet`,
        });
        if (data.take?.id) {
          const failedTakeId = data.take.id;
          setRefundedCreditsByTakeId((prev) => ({
            ...prev,
            [failedTakeId]: refundedAmount,
          }));
        }
      }

      if (!response.ok || !data?.take) {
        const errorMsg =
          data?.error ??
          (isSparkRender
            ? `Managed render request failed (${response.status}). Any held Spark has been released.`
            : `Direct render request failed (${response.status}). Check your BYOK key or launch via Tier 1.`);
        if (!isSparkRender) {
          const normErr =
            data?.normalizedError ??
            normalizeBifrostUpstreamError({
              status: response.status,
              rawMessage: errorMsg,
              providerLabel: requestByokProvider
                ? BIFROST_PROVIDER_LABELS[requestByokProvider]
                : 'Bifrost',
            });
          setSubmitNormalizedError(normErr);
        }
        setBannerError(errorMsg);
        return;
      }

      const normalizedTake: ForgeShotTake =
        data.migration0006Required && !data.persistedToServer
          ? {
              ...data.take,
              take_number: Math.max(data.take.take_number, nextTakeNumber),
            }
          : data.take;

      if (data.normalizedError) {
        const normErr = data.normalizedError;
        setNormalizedErrorByTakeId((prev) => ({
          ...prev,
          [normalizedTake.id]: normErr,
        }));
      }

      const nextTakes = upsertTakeInSeries(takesRef.current, normalizedTake);
      commitSeriesTakes(nextTakes);
      setInspectedTakeId(normalizedTake.id);
      setDrawerTab('takes');
      setBannerInfo(
        isSparkRender
          ? `Take T${normalizedTake.take_number} dispatched via Bifrost Spark (${formatSparkCredits(
              data.sparkCreditsCharged ??
                normalizedTake.spark_credits_charged ??
                sparkCost?.credits ??
                0
            )} ⚡ held — auto-refunds on failure).`
          : data.migration0006Required
            ? isCurator
              ? `Take T${normalizedTake.take_number} queued & cached locally (apply migration 0006 for cloud sync).`
              : `Take T${normalizedTake.take_number} queued & saved locally on this browser.`
            : `Take T${normalizedTake.take_number} dispatched to ${ODIN_PLATFORM_SPECS[targetRenderPlatform].displayName}.`
      );
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Direct render failed:', err);
      const errMsg =
        err instanceof Error
          ? err.message
          : 'Unable to contact render bridge right now.';
      if (!isSparkRender) {
        setSubmitNormalizedError(
          normalizeBifrostUpstreamError({
            rawMessage: errMsg,
            providerLabel: requestByokProvider
              ? BIFROST_PROVIDER_LABELS[requestByokProvider]
              : 'Bifrost',
          })
        );
      }
      setBannerError(errMsg);
    } finally {
      if (mountedRef.current) {
        setSubmittingRender(false);
      }
    }
  };

  const handleLogExternalTake = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loggingExternal) return;
    setBannerError(null);
    setBannerInfo(null);

    const parsed = parseExternalClipInput(externalClipUrl);
    if (!parsed.ok) {
      setBannerError(parsed.error);
      return;
    }

    setLoggingExternal(true);
    try {
      const packet = compilePlatformDialectPacket({
        platform: externalPlatform,
        shot,
        seriesSlug,
        creatorHandle,
        characters: shotWorldContext.characters,
        location: shotWorldContext.location,
        lensLut: shotWorldContext.lensLut,
        activeRunes,
        seriesGenres,
      });

      const nowIso = new Date().toISOString();
      const response = await fetch('/api/forge/takes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          shotCardId: shot.id,
          episodePlanId: episodePlan?.id ?? shot.episode_plan_id ?? null,
          existingTakeCount: takesForShot.length,
          takeNumber: nextTakeNumber,
          platformSlug: externalPlatform,
          executionMode: parsed.executionMode,
          compiledPrompt: packet.formattedPrompt,
          dialectPayload: packet.structuredParameters,
          status: 'succeeded',
          previewVideoUrl: parsed.previewVideoUrl,
          embedProvider: parsed.embedProvider,
          embedExternalId: parsed.embedExternalId,
          durationSeconds: shot.duration_seconds,
          estimatedCostUsd: packet.estimatedCostUsd,
          selectionRationale: externalNote.trim(),
        }),
      });

      const data = await readJsonSafe<TakeMutationResponse>(response);

      if (!response.ok) {
        setBannerError(
          data?.error ?? `Could not log take (${response.status}).`
        );
        return;
      }

      const rawTake: ForgeShotTake = data?.take ?? {
        id: createLocalTakeId(),
        shot_card_id: shot.id,
        series_id: seriesId,
        episode_plan_id: episodePlan?.id ?? shot.episode_plan_id ?? null,
        take_number: nextTakeNumber,
        platform_slug: externalPlatform,
        execution_mode: parsed.executionMode,
        compiled_prompt: packet.formattedPrompt,
        dialect_payload: packet.structuredParameters,
        provider_job_id: null,
        provider_status_url: null,
        status: 'succeeded',
        preview_video_url: parsed.previewVideoUrl,
        preview_expires_at: null,
        embed_provider: parsed.embedProvider,
        embed_external_id: parsed.embedExternalId,
        duration_seconds: shot.duration_seconds,
        estimated_cost_usd: packet.estimatedCostUsd,
        is_winning_take: false,
        selection_rationale: externalNote.trim(),
        error_message: null,
        created_at: nowIso,
        updated_at: nowIso,
      };
      const createdTake: ForgeShotTake =
        data?.migration0006Required && !data?.persistedToServer
          ? {
              ...rawTake,
              take_number: Math.max(rawTake.take_number, nextTakeNumber),
            }
          : rawTake;

      const nextTakes = upsertTakeInSeries(takesRef.current, createdTake);
      commitSeriesTakes(nextTakes);
      setInspectedTakeId(createdTake.id);
      setDrawerTab('takes');
      setExternalClipUrl('');
      setExternalNote('');
      setBannerInfo(
        data?.migration0006Required
          ? `${parsed.detectedLabel} logged as T${createdTake.take_number} in local Take Bin.`
          : `${parsed.detectedLabel} saved as Take T${createdTake.take_number}.`
      );
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] External take logging error:', err);
      setBannerError(
        err instanceof Error ? err.message : 'Unable to log external clip.'
      );
    } finally {
      if (mountedRef.current) {
        setLoggingExternal(false);
      }
    }
  };

  const persistLocalComfyTake = async (params: {
    compiledPrompt: string;
    workflowSha256: string;
    gpuName: string;
    seedUsed: string;
    outputLabel: string;
    checkpointName?: string | null;
    selectionRationale?: string;
    previewMediaUrl?: string | null;
  }) => {
    setBannerError(null);
    setBannerInfo(null);

    const cleanGpu = params.gpuName.trim() || 'Local ComfyUI GPU';
    const cleanSeed = params.seedUsed.trim() || shot.seed_used?.trim() || 'auto';
    const cleanOutput = params.outputLabel.trim() || 'Local ComfyUI Output';
    const cleanHash = params.workflowSha256.trim();
    const safePreview = isSafeExternalHttpUrl(params.previewMediaUrl)
      ? params.previewMediaUrl!.trim()
      : null;
    const previewMediaKind = safePreview
      ? isImagePreviewUrl(safePreview)
        ? 'image'
        : 'video'
      : null;

    const dialectPayload: Record<string, string> = {
      mode: 'local_comfyui_bridge',
      gpuName: cleanGpu,
      seedUsed: cleanSeed,
      outputLabel: cleanOutput,
      ...(cleanHash ? { workflowSha256: cleanHash } : {}),
      ...(params.checkpointName?.trim()
        ? { checkpointName: params.checkpointName.trim() }
        : {}),
      ...(previewMediaKind ? { previewMediaKind } : {}),
    };

    const rationaleText = (
      params.selectionRationale ??
      `${cleanOutput} · ${cleanGpu} (seed ${cleanSeed})`
    ).trim();

    const nowIso = new Date().toISOString();
    const response = await fetch('/api/forge/takes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seriesId,
        shotCardId: shot.id,
        episodePlanId: episodePlan?.id ?? shot.episode_plan_id ?? null,
        existingTakeCount: takesForShot.length,
        takeNumber: nextTakeNumber,
        platformSlug: 'comfyui',
        executionMode: 'launchpad',
        compiledPrompt: params.compiledPrompt,
        dialectPayload,
        status: 'succeeded',
        previewVideoUrl: safePreview,
        durationSeconds: shot.duration_seconds,
        estimatedCostUsd: 0,
        selectionRationale: rationaleText,
      }),
    });

    const data = await readJsonSafe<TakeMutationResponse>(response);
    if (!response.ok) {
      const message =
        data?.error ?? `Could not log local ComfyUI take (${response.status}).`;
      setBannerError(message);
      throw new Error(message);
    }

    const rawTake: ForgeShotTake = data?.take ?? {
      id: createLocalTakeId(),
      shot_card_id: shot.id,
      series_id: seriesId,
      episode_plan_id: episodePlan?.id ?? shot.episode_plan_id ?? null,
      take_number: nextTakeNumber,
      platform_slug: 'comfyui',
      execution_mode: 'launchpad',
      compiled_prompt: params.compiledPrompt,
      dialect_payload: dialectPayload,
      provider_job_id: null,
      provider_status_url: null,
      status: 'succeeded',
      preview_video_url: safePreview,
      preview_expires_at: null,
      embed_provider: null,
      embed_external_id: null,
      duration_seconds: shot.duration_seconds,
      estimated_cost_usd: 0,
      is_winning_take: false,
      selection_rationale: rationaleText,
      error_message: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    const createdTake: ForgeShotTake =
      data?.migration0006Required && !data?.persistedToServer
        ? {
            ...rawTake,
            take_number: Math.max(rawTake.take_number, nextTakeNumber),
          }
        : rawTake;

    const nextTakes = upsertTakeInSeries(takesRef.current, createdTake);
    commitSeriesTakes(nextTakes);
    setInspectedTakeId(createdTake.id);
    setDrawerTab('takes');
    setBannerInfo(
      data?.migration0006Required
        ? `Local ComfyUI Take T${createdTake.take_number} logged in local Take Bin.`
        : `Local ComfyUI Take T${createdTake.take_number} saved to Shot Take Bin.`
    );
  };

  const handleLogLocalComfySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loggingLocalComfy) return;

    const cleanOutput = comfyOutputLabel.trim();
    const cleanHash = comfyWorkflowHash.trim();
    if (!cleanOutput && !cleanHash) {
      setBannerError(
        'Enter an Output Label (e.g. ComfyUI_00012_.png) or a Workflow SHA-256 hash.'
      );
      return;
    }

    setLoggingLocalComfy(true);
    try {
      const comfyPacket = compilePlatformDialectPacket({
        platform: 'comfyui',
        shot,
        seriesSlug,
        creatorHandle,
        characters: shotWorldContext.characters,
        location: shotWorldContext.location,
        lensLut: shotWorldContext.lensLut,
        activeRunes,
        seriesGenres,
      });

      await persistLocalComfyTake({
        compiledPrompt: comfyPacket.formattedPrompt,
        workflowSha256: cleanHash || 'manual-local-comfy-log',
        gpuName: comfyGpuName,
        seedUsed: comfySeedUsed,
        outputLabel: cleanOutput || `Local Render (${cleanHash.slice(0, 12)})`,
        selectionRationale: comfyNote.trim() || undefined,
      });

      if (mountedRef.current) {
        setComfyOutputLabel('');
        setComfyWorkflowHash('');
        setComfyNote('');
      }
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Local ComfyUI take logging error:', err);
      if (mountedRef.current) {
        setBannerError(
          err instanceof Error
            ? err.message
            : 'Unable to log local ComfyUI take.'
        );
      }
    } finally {
      if (mountedRef.current) {
        setLoggingLocalComfy(false);
      }
    }
  };

  const handleCrownWinningTake = async (take: ForgeShotTake) => {
    if (mutatingTakeId) return;
    setBannerError(null);
    setBannerInfo(null);
    setMutatingTakeId(take.id);

    const rationale = (
      rationaleDrafts[take.id] ?? take.selection_rationale ?? ''
    ).trim();

    try {
      const response = await fetch('/api/forge/takes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          takeId: take.id,
          id: take.id,
          shotCardId: shot.id,
          action: 'promote_winning_take',
          selectionRationale: rationale,
          autoPruneTakes: autoPruneTakes ?? true,
        }),
      });

      const data = await readJsonSafe<TakeMutationResponse>(response);
      if (!response.ok && !(response.status === 400 && take.id.startsWith('local-'))) {
        setBannerError(
          data?.error ?? `Unable to crown winning take (${response.status}).`
        );
        return;
      }

      const prunedTakeIds = Array.isArray(data?.prunedTakeIds) ? data.prunedTakeIds : [];
      const prunedSet = new Set(prunedTakeIds);
      const nowIso = new Date().toISOString();
      const nextTakes = takesRef.current
        .filter((item) => item.id === take.id || !prunedSet.has(item.id))
        .map((item) => {
          if (item.shot_card_id !== shot.id) return item;
          if (item.id === take.id) {
            return {
              ...(data?.take ?? item),
              r2_object_key: data?.take?.r2_object_key ?? item.r2_object_key,
              r2_size_bytes: data?.take?.r2_size_bytes ?? item.r2_size_bytes,
              r2_sha256: data?.take?.r2_sha256 ?? item.r2_sha256,
              r2_synced_at: data?.take?.r2_synced_at ?? item.r2_synced_at,
              is_pinned: data?.take?.is_pinned ?? item.is_pinned,
              storage_status: data?.take?.storage_status ?? item.storage_status,
              r2PlaybackUrl:
                data?.take?.r2PlaybackUrl !== undefined
                  ? data.take.r2PlaybackUrl
                  : item.r2PlaybackUrl,
              r2DownloadUrl:
                data?.take?.r2DownloadUrl !== undefined
                  ? data.take.r2DownloadUrl
                  : item.r2DownloadUrl,
              is_winning_take: true,
              selection_rationale: rationale,
              updated_at: nowIso,
            };
          }
          return {
            ...item,
            is_winning_take: false,
          };
        });

      commitSeriesTakes(nextTakes);
      setInspectedTakeId(take.id);
      setBannerInfo(
        `Crowned T${take.take_number} as Winning Take for Sh. ${String(shot.shot_number).padStart(2, '0')} USCO provenance${
          prunedTakeIds.length > 0
            ? ` · Pruned ${prunedTakeIds.length} unpinned draft${prunedTakeIds.length === 1 ? '' : 's'}.`
            : '.'
        }`
      );
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Crown winning take error:', err);
      setBannerError(
        err instanceof Error ? err.message : 'Unable to crown winning take.'
      );
    } finally {
      if (mountedRef.current) {
        setMutatingTakeId(null);
      }
    }
  };

  const handleSaveTakeRationale = async (take: ForgeShotTake) => {
    if (mutatingTakeId) return;
    setBannerError(null);
    setBannerInfo(null);
    setMutatingTakeId(take.id);

    const rationale = (
      rationaleDrafts[take.id] ?? take.selection_rationale ?? ''
    ).trim();

    try {
      const response = await fetch('/api/forge/takes', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          takeId: take.id,
          id: take.id,
          shotCardId: shot.id,
          action: 'update_rationale',
          selectionRationale: rationale,
        }),
      });

      const data = await readJsonSafe<TakeMutationResponse>(response);
      if (!response.ok && !(response.status === 400 && take.id.startsWith('local-'))) {
        setBannerError(
          data?.error ?? `Unable to save rationale (${response.status}).`
        );
        return;
      }

      const nextTakes = takesRef.current.map((item) =>
        item.id === take.id
          ? {
              ...(data?.take ?? item),
              selection_rationale: rationale,
              updated_at: new Date().toISOString(),
            }
          : item
      );
      commitSeriesTakes(nextTakes);
      setBannerInfo(`Saved USCO human selection note on T${take.take_number}.`);
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Save rationale error:', err);
      setBannerError(
        err instanceof Error ? err.message : 'Unable to save rationale note.'
      );
    } finally {
      if (mountedRef.current) {
        setMutatingTakeId(null);
      }
    }
  };

  const handleDeleteTake = async (take: ForgeShotTake) => {
    if (mutatingTakeId) return;
    setBannerError(null);
    setBannerInfo(null);
    setMutatingTakeId(take.id);

    try {
      const query = new URLSearchParams({
        id: take.id,
        takeId: take.id,
        seriesId,
      });
      const response = await fetch(`/api/forge/takes?${query.toString()}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          takeId: take.id,
          id: take.id,
        }),
      });

      const data = await readJsonSafe<TakeMutationResponse>(response);
      if (!response.ok) {
        setBannerError(
          data?.error ?? `Unable to delete take (${response.status}).`
        );
        return;
      }

      const nextTakes = takesRef.current.filter((item) => item.id !== take.id);
      commitSeriesTakes(nextTakes);
      if (inspectedTakeId === take.id) {
        setInspectedTakeId(null);
      }
      if (openSurgeryDrawer?.takeId === take.id) {
        setOpenSurgeryDrawer(null);
      }
      setBannerInfo(`Removed Take T${take.take_number} from Shot Bin.`);
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Delete take error:', err);
      setBannerError(
        err instanceof Error ? err.message : 'Unable to delete take.'
      );
    } finally {
      if (mountedRef.current) {
        setMutatingTakeId(null);
      }
    }
  };

  const handleWatchTake = async (
    take: ForgeShotTake,
    options?: { forceRewatch?: boolean }
  ) => {
    if (watchingTakeId) return;
    const forceRewatch = options?.forceRewatch === true;

    const rawBenchmark = (watchBenchmarkUrlByTakeId[take.id] ?? '').trim();
    let normalizedBenchmark: string | null = null;
    if (rawBenchmark.length > 0) {
      normalizedBenchmark = validateOdinBenchmarkYoutubeUrl(rawBenchmark);
      if (!normalizedBenchmark) {
        setWatchBenchmarkOpenByTakeId((prev) => ({ ...prev, [take.id]: true }));
        setWatchBenchmarkErrorByTakeId((prev) => ({
          ...prev,
          [take.id]:
            'Enter a valid YouTube URL (https://www.youtube.com/watch?v=... or https://youtu.be/...).',
        }));
        return;
      }
    }

    setWatchBenchmarkErrorByTakeId((prev) => {
      if (!prev[take.id]) return prev;
      const next = { ...prev };
      delete next[take.id];
      return next;
    });
    setWatchErrorByTakeId((prev) => {
      if (!prev[take.id]) return prev;
      const next = { ...prev };
      delete next[take.id];
      return next;
    });
    setBannerError(null);
    setBannerInfo(null);
    setInspectedTakeId(take.id);
    setWatchingTakeId(take.id);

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
          takeId: take.id,
          ...(normalizedBenchmark ? { benchmarkYoutubeUrl: normalizedBenchmark } : {}),
          ...(forceRewatch ? { forceRewatch: true } : {}),
          ...(hasFreshDeviceKey ? { billingMode: 'byok' as const } : {}),
        }),
      });

      const data = await readJsonSafe<OdinWatchApiResponse>(response);
      dispatchSparkWalletUpdated();

      if (!mountedRef.current) return;

      if (!response.ok || !data?.ok || !data.autopsy) {
        if (response.status === 402) {
          setSparkRequiredHint(ODIN_WATCH_SPARK_COST);
          setSparkModalOpen(true);
        }
        setWatchErrorByTakeId((prev) => ({
          ...prev,
          [take.id]: sanitizeOdinErrorCopy(
            data?.error ?? '',
            !hasFreshDeviceKey && response.status === 402
              ? `Need ${ODIN_WATCH_SPARK_COST} ⚡ to run Odin Watch Take, or connect a Gemini key in Bifrost for $0.`
              : `Odin could not inspect Take T${take.take_number} right now (${response.status}).`
          ),
        }));
        return;
      }

      const nextAutopsy = data.autopsy;
      const isCacheHit = Boolean(data.cacheHit);
      setAutopsyByTakeId((prev) => ({
        ...prev,
        [take.id]: nextAutopsy,
      }));
      setWatchCacheMetaByTakeId((prev) => ({
        ...prev,
        [take.id]: {
          cacheHit: isCacheHit,
          creditsCharged: data.creditsCharged ?? data.sparkCreditsCharged,
          message: data.message,
        },
      }));
      onRuneLearned?.(nextAutopsy);
      setBannerInfo(
        isCacheHit
          ? data.message?.trim() ||
              `Loaded cached Odin autopsy for Take T${take.take_number} — 0 ⚡ charged.`
          : nextAutopsy.spawnedRune
            ? nextAutopsy.spawnedRune.golden_eval_passed &&
              nextAutopsy.spawnedRune.status === 'active'
              ? `Odin finished Take T${take.take_number} autopsy (${nextAutopsy.alignmentScore}/100) and activated a new Series Sandbox Rune.`
              : `Odin finished Take T${take.take_number} autopsy (${nextAutopsy.alignmentScore}/100). New Rune quarantined pending Golden Eval review.`
            : `Odin finished Take T${take.take_number} autopsy (${nextAutopsy.alignmentScore}/100).`
      );
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Odin Watch Take request failed:', err);
      if (mountedRef.current) {
        setWatchErrorByTakeId((prev) => ({
          ...prev,
          [take.id]: sanitizeOdinErrorCopy(
            err instanceof Error ? err.message : '',
            'Could not reach Odin multimodal autopsy service right now.'
          ),
        }));
      }
    } finally {
      if (mountedRef.current) {
        setWatchingTakeId((prev) => (prev === take.id ? null : prev));
      }
    }
  };

  const handleApplyOdinPatch = async (autopsy: OdinTakeAutopsyResult) => {
    if (!shot || !onPatchShot || applyingAutopsyId) return;
    const mappedPatch = mapOdinSuggestedShotPatch(autopsy.suggestedShotPatch);
    if (!hasNonEmptyOdinPatch(mappedPatch)) return;

    setApplyingAutopsyId(autopsy.id);
    setWatchErrorByTakeId((prev) => {
      if (!prev[autopsy.takeId]) return prev;
      const next = { ...prev };
      delete next[autopsy.takeId];
      return next;
    });
    try {
      await onPatchShot(shot.id, mappedPatch);
      if (mountedRef.current) {
        setAppliedAutopsyIds((prev) => ({
          ...prev,
          [autopsy.id]: true,
        }));
        setBannerInfo(
          `Applied Odin autopsy fix to Sh. ${String(shot.shot_number).padStart(2, '0')}.`
        );
      }
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Apply Odin patch failed:', err);
      if (mountedRef.current) {
        setWatchErrorByTakeId((prev) => ({
          ...prev,
          [autopsy.takeId]: sanitizeOdinErrorCopy(
            err instanceof Error ? err.message : '',
            'Unable to apply Odin fix to this shot card.'
          ),
        }));
      }
    } finally {
      if (mountedRef.current) {
        setApplyingAutopsyId((prev) => (prev === autopsy.id ? null : prev));
      }
    }
  };

  const handleStatefulEditDispatch = async (params: {
    parentTake: ForgeShotTake;
    editMode: 'surgical_edit' | 'extend';
    editInstruction: string;
    durationSeconds?: 3 | 5 | 8 | 10;
    thinkingLevel?: 'low' | 'high';
    source: 'drawer' | 'odin_autopsy';
  }) => {
    const { parentTake, editMode, editInstruction, durationSeconds, thinkingLevel, source } =
      params;
    const cleanInstruction = editInstruction.trim();
    if (!shot || !cleanInstruction || statefulSubmittingTakeId) return;

    if (!canStatefulEditTake(parentTake)) {
      const expiredMessage =
        'This take is outside the 48-hour stateful editing window or lacks a valid provider job ID.';
      setStatefulErrorByTakeId((prev) => ({
        ...prev,
        [parentTake.id]: expiredMessage,
      }));
      setStatefulErrorSourceByTakeId((prev) => ({
        ...prev,
        [parentTake.id]: source,
      }));
      return;
    }

    setStatefulErrorByTakeId((prev) => {
      if (!prev[parentTake.id]) return prev;
      const next = { ...prev };
      delete next[parentTake.id];
      return next;
    });
    setStatefulErrorSourceByTakeId((prev) => {
      if (!prev[parentTake.id]) return prev;
      const next = { ...prev };
      delete next[parentTake.id];
      return next;
    });
    setBannerError(null);
    setBannerInfo(null);
    setRefundBanner(null);
    setStatefulSubmittingTakeId(parentTake.id);
    setStatefulSubmittingSource(source);

    try {
      const parentByokProvider = resolveByokProviderForTake(parentTake);
      const editPlatformSlug: OdinPlatformSlug =
        parentTake.platform_slug === 'kling' ? 'kling' : 'veo';
      const isGeminiEdit =
        editPlatformSlug === 'veo' || parentByokProvider === 'gemini_veo';
      const candidateProvider: ByokProviderSlug = isGeminiEdit
        ? 'gemini_veo'
        : (parentByokProvider ??
          resolvePreferredByokProviderForPlatform(editPlatformSlug, activeProvidersSet) ??
          'fal_ai');

      const primaryHeaders = getByokHeaderForProvider(candidateProvider);
      const hasPrimaryDeviceKey = Boolean(primaryHeaders['x-ff-byok-key']);
      const freshByokHeaders =
        !hasPrimaryDeviceKey && !isGeminiEdit
          ? getByokHeaderForProvider('fal_ai')
          : primaryHeaders;
      const hasFreshDeviceKey = Boolean(freshByokHeaders['x-ff-byok-key']);
      const headerProviderRaw = freshByokHeaders['x-ff-byok-provider'];
      const requestByokProvider: ByokProviderSlug =
        hasFreshDeviceKey && headerProviderRaw && isValidByokProviderSlug(headerProviderRaw)
          ? headerProviderRaw
          : candidateProvider;

      const effectiveDuration =
        editMode === 'extend'
          ? Math.min(10, Math.max(3, Math.round(durationSeconds ?? 5)))
          : typeof parentTake.duration_seconds === 'number' &&
              Number.isFinite(parentTake.duration_seconds) &&
              parentTake.duration_seconds >= 3
            ? Math.round(parentTake.duration_seconds)
            : isGeminiEdit
              ? clampGeminiDurationSeconds(shot.duration_seconds, false)
              : Math.max(3, Math.round(shot.duration_seconds));

      const parentResolutionRaw = parentTake.dialect_payload?.resolution;
      const resolutionForEdit: GeminiVideoResolution | undefined = isGeminiEdit
        ? parentResolutionRaw === '360p' ||
          parentResolutionRaw === '720p' ||
          parentResolutionRaw === '1080p'
          ? parentResolutionRaw
          : geminiResolution
        : undefined;

      const packet = compilePlatformDialectPacket({
        platform: editPlatformSlug,
        shot,
        seriesSlug,
        creatorHandle,
        characters: shotWorldContext.characters,
        location: shotWorldContext.location,
        lensLut: shotWorldContext.lensLut,
        activeRunes,
        seriesGenres,
      });

      // Omit billingMode when no device-local key header is attached so the server
      // auto-resolves encrypted cloud BYOK keys at $0 before falling back to Spark Credits.
      const payload: RenderSubmitPayload = {
        seriesId,
        shotCardId: shot.id,
        episodePlanId: episodePlan?.id ?? shot.episode_plan_id ?? null,
        platformSlug: editPlatformSlug,
        byokProvider: requestByokProvider,
        ...(hasFreshDeviceKey ? { billingMode: 'byok' as const } : {}),
        compiledPrompt: packet.formattedPrompt || parentTake.compiled_prompt,
        negativePrompt: packet.negativePrompt || undefined,
        aspectRatio: shot.aspect_ratio,
        durationSeconds: effectiveDuration,
        ...(resolutionForEdit ? { resolution: resolutionForEdit } : {}),
        firstFrameUrl: null,
        lastFrameUrl: null,
        parentTakeId: parentTake.id,
        editMode,
        editInstruction: cleanInstruction,
        ...(editMode === 'surgical_edit' && thinkingLevel
          ? { thinkingLevel }
          : {}),
        dialectPayload: {
          ...packet.structuredParameters,
          shotType: shot.shot_type,
          dialogueDeliveryMode: shot.dialogue_delivery_mode ?? 'lip_sync',
          characterCount: String(shot.character_asset_ids.length),
          parentTakeId: parentTake.id,
          parentTakeNumber: String(parentTake.take_number),
          editMode,
          editInstruction: cleanInstruction.slice(0, 1000),
          byokProvider: requestByokProvider,
          ...(editMode === 'surgical_edit' && thinkingLevel
            ? { thinkingLevel }
            : {}),
          ...(isGeminiEdit
            ? {
                model: GEMINI_OMNI_MODEL,
                resolution: resolutionForEdit ?? geminiResolution,
                normalizedAspectRatio: normalizedGeminiRatio,
              }
            : {}),
        },
      };

      const response = await fetch('/api/forge/render', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...freshByokHeaders,
        },
        body: JSON.stringify(payload),
      });

      const data = await readJsonSafe<TakeMutationResponse>(response);

      if (
        response.status === 402 ||
        data?.code === 'insufficient_spark_credits' ||
        data?.errorCode === 'insufficient_spark_credits'
      ) {
        dispatchSparkWalletUpdated();
        if (mountedRef.current) {
          setSparkRequiredHint(data?.requiredCredits ?? null);
          setSparkModalOpen(true);
          setStatefulErrorByTakeId((prev) => ({
            ...prev,
            [parentTake.id]: sanitizeOdinErrorCopy(
              data?.error ?? '',
              'Not enough Spark Credits for this edit. Top up or connect a personal key in Bifrost.'
            ),
          }));
          setStatefulErrorSourceByTakeId((prev) => ({
            ...prev,
            [parentTake.id]: source,
          }));
        }
        return;
      }

      if (
        data?.sparkOutcome === 'held' ||
        data?.sparkOutcome === 'reserved' ||
        data?.sparkOutcome === 'settled' ||
        data?.sparkOutcome === 'refunded'
      ) {
        dispatchSparkWalletUpdated();
      }

      if (data?.sparkOutcome === 'refunded' && mountedRef.current) {
        const refundedAmount =
          typeof data.sparkCreditsRefunded === 'number' &&
          data.sparkCreditsRefunded > 0
            ? Math.round(data.sparkCreditsRefunded)
            : 0;
        if (refundedAmount > 0) {
          setRefundBanner({
            credits: refundedAmount,
            message: `Upstream edit failed — ${formatSparkCredits(refundedAmount)} ⚡ automatically returned to your wallet`,
          });
        }
        if (data.take?.id) {
          const failedTakeId = data.take.id;
          setRefundedCreditsByTakeId((prev) => ({
            ...prev,
            [failedTakeId]: refundedAmount,
          }));
        }
      }

      if (!mountedRef.current) return;

      if (!response.ok || !data?.take) {
        const fallbackLabel =
          editMode === 'extend' ? 'Extension' : 'Surgical edit';
        setStatefulErrorByTakeId((prev) => ({
          ...prev,
          [parentTake.id]: sanitizeOdinErrorCopy(
            data?.error ?? '',
            `${fallbackLabel} failed (${response.status}). Check your provider connection or try again.`
          ),
        }));
        setStatefulErrorSourceByTakeId((prev) => ({
          ...prev,
          [parentTake.id]: source,
        }));
        return;
      }

      const normalizedTake: ForgeShotTake = {
        ...data.take,
        take_number:
          data.migration0006Required && !data.persistedToServer
            ? Math.max(data.take.take_number, nextTakeNumber)
            : data.take.take_number,
        parent_take_id: data.take.parent_take_id ?? parentTake.id,
        edit_mode: data.take.edit_mode ?? editMode,
        edit_instruction: data.take.edit_instruction ?? cleanInstruction,
      };

      if (data.normalizedError) {
        const normErr = data.normalizedError;
        setNormalizedErrorByTakeId((prev) => ({
          ...prev,
          [normalizedTake.id]: normErr,
        }));
      }

      const nextTakes = upsertTakeInSeries(takesRef.current, normalizedTake);
      commitSeriesTakes(nextTakes);
      setInspectedTakeId(normalizedTake.id);
      setDrawerTab('takes');
      setOpenSurgeryDrawer((prev) =>
        prev?.takeId === parentTake.id ? null : prev
      );
      setBannerInfo(
        editMode === 'extend'
          ? `Extension Take T${normalizedTake.take_number} (+${effectiveDuration}s) dispatched from T${parentTake.take_number}.`
          : `Surgical Edit Take T${normalizedTake.take_number} dispatched from T${parentTake.take_number}.`
      );
    } catch (err) {
      console.warn('[ShotTakeBinDrawer] Stateful edit dispatch failed:', err);
      if (mountedRef.current) {
        setStatefulErrorByTakeId((prev) => ({
          ...prev,
          [parentTake.id]: sanitizeOdinErrorCopy(
            err instanceof Error ? err.message : '',
            'Unable to contact render bridge for stateful video surgery right now.'
          ),
        }));
        setStatefulErrorSourceByTakeId((prev) => ({
          ...prev,
          [parentTake.id]: source,
        }));
      }
    } finally {
      if (mountedRef.current) {
        setStatefulSubmittingTakeId((prev) =>
          prev === parentTake.id ? null : prev
        );
        setStatefulSubmittingSource((prev) =>
          prev === source ? null : prev
        );
      }
    }
  };

  const inspectedAutopsy = inspectedTake
    ? (autopsyByTakeId[inspectedTake.id] ?? null)
    : null;
  const inspectedWatchError = inspectedTake
    ? (watchErrorByTakeId[inspectedTake.id] ?? null)
    : null;

  const renderOdinAutopsyCard = (
    take: ForgeShotTake,
    autopsy: OdinTakeAutopsyResult
  ) => {
    const verdictMeta =
      AUTOPSY_VERDICT_META[autopsy.verdict] ?? AUTOPSY_VERDICT_META.needs_tweak;
    const mappedPatch = mapOdinSuggestedShotPatch(autopsy.suggestedShotPatch);
    const canApplyPatch = Boolean(
      hasNonEmptyOdinPatch(mappedPatch) && onPatchShot && shot
    );
    const isApplied = Boolean(appliedAutopsyIds[autopsy.id]);
    const isApplying = applyingAutopsyId === autopsy.id;
    const isWatchingThisTake = watchingTakeId === take.id;
    const watchCacheMeta = watchCacheMetaByTakeId[take.id] ?? null;
    const isCacheHit = Boolean(watchCacheMeta?.cacheHit);
    const repairPrompt = (autopsy.suggestedSurgicalEditPrompt ?? '').trim();
    const canSurgicalRepair = Boolean(
      repairPrompt.length > 0 && canStatefulEditTake(take)
    );
    const isRepairingThisTake =
      statefulSubmittingTakeId === take.id &&
      statefulSubmittingSource === 'odin_autopsy';
    const autopsyRepairError =
      statefulErrorSourceByTakeId[take.id] === 'odin_autopsy'
        ? (statefulErrorByTakeId[take.id] ?? null)
        : null;
    const spawnedRune = autopsy.spawnedRune;
    const isRuneActive = Boolean(
      spawnedRune &&
        spawnedRune.golden_eval_passed &&
        spawnedRune.status === 'active'
    );

    return (
      <section
        aria-label={`Odin Multimodal Take Autopsy for Take T${take.take_number}`}
        className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-white p-4 space-y-3 shadow-[0_4px_16px_rgba(25,24,23,0.04)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            <h3 className="font-serif text-base font-medium text-[#191817] min-w-0 break-words">
              Multimodal Take Autopsy · T{take.take_number}
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isCacheHit && (
              <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                Cached · 0 ⚡
              </span>
            )}
            <span className="inline-flex shrink-0 items-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#191817]">
              Alignment {Math.round(autopsy.alignmentScore)}/100
            </span>
            <span
              className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold ${verdictMeta.className}`}
            >
              {verdictMeta.label}
            </span>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-[#191817] break-words">
          {autopsy.summary}
        </p>

        {autopsy.timestampFindings.length > 0 && (
          <ul
            aria-label="Timestamped observations"
            className="space-y-2"
          >
            {autopsy.timestampFindings.map((finding, idx) => (
              <li
                key={`${autopsy.id}-finding-${idx}-${finding.timecode}`}
                className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-1 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex shrink-0 items-center rounded-full border border-[#DCD9D0] bg-white px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#191817]">
                    {finding.timecode}
                  </span>
                  <span className="inline-flex shrink-0 items-center rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#57534E]">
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

        {canSurgicalRepair && (
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-[11px] leading-relaxed text-[#57534E]">
            <span className="font-semibold text-[#191817]">
              Suggested surgical repair:
            </span>{' '}
            <span className="break-words">{repairPrompt}</span>
          </div>
        )}

        {(canSurgicalRepair || canApplyPatch || isCacheHit) && (
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            {canSurgicalRepair && (
              <button
                type="button"
                disabled={Boolean(statefulSubmittingTakeId)}
                onClick={() =>
                  void handleStatefulEditDispatch({
                    parentTake: take,
                    editMode: 'surgical_edit',
                    editInstruction: repairPrompt,
                    thinkingLevel: 'low',
                    source: 'odin_autopsy',
                  })
                }
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
              >
                {isRepairingThisTake ? (
                  <Loader2
                    className="h-3.5 w-3.5 shrink-0 animate-spin text-[#A63A22]"
                    aria-hidden="true"
                  />
                ) : (
                  <Wrench
                    className="h-3.5 w-3.5 shrink-0 text-[#A63A22]"
                    aria-hidden="true"
                  />
                )}
                <span>
                  {isRepairingThisTake
                    ? 'Dispatching Repair…'
                    : '1-Tap Surgical Repair Take'}
                </span>
              </button>
            )}

            {canApplyPatch && (
              <button
                type="button"
                disabled={isApplying}
                onClick={() => void handleApplyOdinPatch(autopsy)}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors disabled:opacity-55 ${
                  isApplied
                    ? 'border border-[#3B6E5C]/35 bg-[#E6EFEA] text-[#3B6E5C]'
                    : canSurgicalRepair
                      ? 'border border-[#191817] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                      : 'bg-[#191817] text-[#FAF9F6] hover:opacity-90'
                }`}
              >
                {isApplying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {isApplied
                    ? 'Applied'
                    : isApplying
                      ? 'Applying Fix…'
                      : 'Apply Odin Fix to Shot Card'}
                </span>
              </button>
            )}

            {isCacheHit && (
              <button
                type="button"
                disabled={Boolean(watchingTakeId)}
                onClick={() => void handleWatchTake(take, { forceRewatch: true })}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-55"
              >
                {isWatchingThisTake ? (
                  <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>Re-Watch Fresh</span>
              </button>
            )}
          </div>
        )}

        {canSurgicalRepair && autopsyRepairError && (
          <p
            role="alert"
            className="rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-2 text-xs font-medium text-[#A63A22] break-words"
          >
            {autopsyRepairError}
          </p>
        )}

        {spawnedRune && (
          <div
            role="status"
            className={`min-w-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs ${
              isRuneActive
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
            }`}
          >
            <div className="flex min-w-0 items-start gap-2">
              {isRuneActive ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold break-words">
                  {isRuneActive
                    ? `Learned & Auto-Activated in Series Sandbox: ${spawnedRune.title}`
                    : `Quarantined in Series Sandbox: ${spawnedRune.title}`}
                </p>
                {!isRuneActive && spawnedRune.quarantine_reason && (
                  <p className="text-[11px] leading-relaxed break-words opacity-90">
                    {sanitizeOdinErrorCopy(
                      spawnedRune.quarantine_reason,
                      'Held pending Golden Eval review.'
                    )}
                  </p>
                )}
              </div>
            </div>

            {onOpenOdinDirectory && (
              <button
                type="button"
                onClick={onOpenOdinDirectory}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] whitespace-nowrap"
              >
                <span>Review / Promote in Odin ↗</span>
              </button>
            )}
          </div>
        )}
      </section>
    );
  };

  const inspectedR2Url = getValidR2PlaybackUrl(inspectedTake);
  const isInspectedVaulted = Boolean(
    inspectedTake?.storage_status === 'r2_synced' && inspectedR2Url
  );
  const inspectedExpiry =
    inspectedTake && !isInspectedVaulted
      ? formatExpiryCountdown(inspectedTake.preview_expires_at, nowMs)
      : null;
  const hasSafeDirectPreview = Boolean(
    inspectedTake && isSafeExternalHttpUrl(inspectedTake.preview_video_url)
  );
  const inspectedDirectVideoUrl =
    inspectedR2Url ??
    (hasSafeDirectPreview ? (inspectedTake?.preview_video_url ?? null) : null);
  const hasDirectOrR2Preview = Boolean(inspectedDirectVideoUrl);
  const inspectedDownloadHref =
    isInspectedVaulted &&
    inspectedTake?.r2DownloadUrl &&
    isUnexpiredR2PresignedUrl(inspectedTake.r2DownloadUrl)
      ? inspectedTake.r2DownloadUrl
      : inspectedR2Url;
  const hasExternalEmbed = Boolean(
    inspectedTake?.embed_provider && inspectedTake?.embed_external_id
  );
  const isGeminiProxyTake = Boolean(
    inspectedTake &&
      needsGeminiMediaProxy(
        inspectedTake,
        Boolean(inlineMediaByTakeId[inspectedTake.id])
      )
  );
  const inspectedProxyBlobUrl = inspectedTake
    ? (proxyBlobUrls[inspectedTake.id] ?? null)
    : null;
  const inspectedProxyError = inspectedTake
    ? (proxyErrorByTakeId[inspectedTake.id] ?? null)
    : null;
  const isInspectedProxyLoading = Boolean(
    inspectedTake && proxyLoadingTakeId === inspectedTake.id
  );
  const effectiveAutoPrune = autoPruneTakes ?? true;

  return (
    <div className="fixed inset-0 z-[60] flex justify-end">
      <input
        ref={replaceFileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.target.files?.[0];
          const target = pendingReplaceTakeRef.current;
          if (file && target) {
            void handleReplaceTakeVideoFile(file, target);
          } else {
            pendingReplaceTakeRef.current = null;
            event.currentTarget.value = '';
          }
        }}
      />
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close Shot Take Bin"
        onClick={onClose}
        className="fixed inset-0 bg-[#191817]/40 backdrop-blur-[2px] cursor-default"
      />

      {/* Slide-Over Warm Gallery Drawer */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="take-bin-drawer-title"
        className="relative z-10 flex h-full w-full max-w-2xl flex-col border-l border-[#E2DFD7] bg-[#F6F4EF] shadow-2xl"
      >
        {/* Header */}
        <header className="flex items-start justify-between gap-3 border-b border-[#E2DFD7] bg-white px-5 py-4">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817] tabular-nums">
                <Clapperboard className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
                <span>Sh. {String(shot.shot_number).padStart(2, '0')}</span>
              </span>
              {episodePlan && (
                <span className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                  S{String(episodePlan.season_number).padStart(2, '0')}E
                  {String(episodePlan.episode_number).padStart(2, '0')} · {shot.aspect_ratio}
                </span>
              )}
              <span className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                {takesForShot.length} {takesForShot.length === 1 ? 'take' : 'takes'}
              </span>
            </div>
            <h2
              id="take-bin-drawer-title"
              className="font-serif text-xl font-medium text-[#191817] truncate"
            >
              Per-Shot Take Bin &amp; Winner Lock
            </h2>
            <p className="text-xs text-[#6E6A63] truncate">
              {shot.scene_slugline || 'Untitled Scene Beat'}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Take Bin drawer"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 pt-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-4">
          {/* Active Take Preview Stage (#161514 Matte Warm Espresso) */}
          <section
            aria-label="Active Take Preview Stage"
            className="rounded-2xl border border-[#DCD9D0] bg-[#161514] p-3.5 text-[#FAF9F6] space-y-3 shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#C84B31]" aria-hidden="true" />
                <span className="text-xs font-semibold">
                  {inspectedTake
                    ? `Active Preview · T${inspectedTake.take_number} (${ODIN_PLATFORM_SPECS[inspectedTake.platform_slug]?.targetModelLabel ?? inspectedTake.platform_slug})`
                    : 'Active Take Preview Stage'}
                </span>
                {inspectedTake?.is_winning_take && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#3B6E5C] px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF9F6]">
                    <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                    <span>Winning Take</span>
                  </span>
                )}
                {isInspectedVaulted && inspectedTake && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                    <Cloud className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>
                      Vaulted on R2
                      {typeof inspectedTake.r2_size_bytes === 'number' &&
                      inspectedTake.r2_size_bytes > 0
                        ? ` · ${formatR2VaultMegabytes(inspectedTake.r2_size_bytes)}`
                        : ''}
                    </span>
                  </span>
                )}
                {inspectedTake?.is_sequence_master_take && (() => {
                  const beatList = Array.isArray(inspectedTake.beat_timecodes_json)
                    ? inspectedTake.beat_timecodes_json
                    : [];
                  const coveredCount =
                    (Array.isArray(inspectedTake.covered_shot_ids)
                      ? inspectedTake.covered_shot_ids.length
                      : 0) || beatList.length;
                  const spanSec =
                    beatList.length > 0
                      ? beatList[beatList.length - 1]?.endSec ??
                        inspectedTake.duration_seconds ??
                        0
                      : inspectedTake.duration_seconds ?? 0;
                  return (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#FAF9F6]/25 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                      <Film className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>
                        Sequence Master Spine
                        {coveredCount > 0 ? ` · Covers ${coveredCount} Shot${coveredCount === 1 ? '' : 's'}` : ''}
                        {spanSec > 0 ? ` · ${Number(spanSec).toFixed(1)}s` : ''}
                      </span>
                    </span>
                  );
                })()}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {inspectedExpiry && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${
                      inspectedExpiry.expired
                        ? 'bg-[#C84B31]/25 text-[#FAF9F6]'
                        : 'bg-[#FAF9F6]/12 text-[#FAF9F6]/90'
                    }`}
                  >
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    <span>{inspectedExpiry.label}</span>
                  </span>
                )}
                {hasExternalEmbed && (
                  <button
                    type="button"
                    onClick={() => setStageMuted((prev) => !prev)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#FAF9F6]/20 px-3 text-[11px] font-semibold text-[#FAF9F6] hover:bg-[#FAF9F6]/10"
                  >
                    {stageMuted ? (
                      <>
                        <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Muted</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Audio On</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            <div className="relative aspect-video w-full overflow-hidden rounded-xl bg-[#161514] border border-[#FAF9F6]/12 flex items-center justify-center">
              {inspectedTake && hasExternalEmbed && inspectedTake.embed_provider && inspectedTake.embed_external_id ? (
                <iframe
                  key={`${inspectedTake.id}-${stageMuted ? 'm' : 'u'}`}
                  src={getPreviewEmbedUrl(
                    inspectedTake.embed_provider,
                    inspectedTake.embed_external_id,
                    stageMuted
                  )}
                  className="h-full w-full border-0"
                  allow="autoplay; fullscreen; picture-in-picture"
                  allowFullScreen
                  title={`Take T${inspectedTake.take_number} preview`}
                />
              ) : inspectedTake && isGeminiProxyTake ? (
                inspectedProxyBlobUrl ? (
                  <video
                    ref={activeVideoRef}
                    key={inspectedTake.id}
                    src={inspectedProxyBlobUrl}
                    crossOrigin={
                      /^https?:\/\//i.test(inspectedProxyBlobUrl)
                        ? 'anonymous'
                        : undefined
                    }
                    controls
                    playsInline
                    onLoadedMetadata={(e) =>
                      applyPendingVideoSeek(inspectedTake.id, e.currentTarget)
                    }
                    onLoadedData={(e) =>
                      captureAndPublishPosterFromVideoEl(inspectedTake, e.currentTarget)
                    }
                    onCanPlay={(e) =>
                      captureAndPublishPosterFromVideoEl(inspectedTake, e.currentTarget)
                    }
                    onError={() => {
                      clearTakeBlobUrl(inspectedTake.id);
                      setProxyErrorByTakeId((prev) => ({
                        ...prev,
                        [inspectedTake.id]:
                          'Browser could not decode this Gemini Omni video stream. Retry or download after re-rendering.',
                      }));
                    }}
                    className="h-full w-full object-contain bg-[#161514]"
                  />
                ) : inspectedProxyError ? (
                  <div
                    role="alert"
                    className="flex flex-col items-center justify-center gap-3 p-6 text-center max-w-md"
                  >
                    <AlertCircle className="h-6 w-6 text-[#C84B31]" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-[#FAF9F6]">
                        Authenticated Preview Unavailable
                      </p>
                      <p className="text-xs text-[#FAF9F6]/75 leading-relaxed">
                        {inspectedProxyError}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isInspectedProxyLoading}
                      onClick={() => handleRetryProxyPreview(inspectedTake)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#FAF9F6]/25 bg-[#FAF9F6]/10 px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#FAF9F6]/20 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 ${isInspectedProxyLoading ? 'animate-spin' : ''}`}
                        aria-hidden="true"
                      />
                      <span>Retry Preview</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 p-6 text-center">
                    <Loader2
                      className="h-7 w-7 animate-spin text-[#FAF9F6]"
                      aria-hidden="true"
                    />
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-[#FAF9F6]">
                        Fetching authenticated preview...
                      </p>
                      <p className="text-xs text-[#FAF9F6]/70 tabular-nums">
                        Streaming Take T{inspectedTake.take_number} securely via Bifrost media proxy
                      </p>
                    </div>
                  </div>
                )
              ) : inspectedTake &&
                hasDirectOrR2Preview &&
                inspectedDirectVideoUrl &&
                !brokenPreviewIds[inspectedTake.id] ? (
                !inspectedR2Url && isLocalImagePreview(inspectedTake) ? (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    key={inspectedTake.id}
                    src={inspectedDirectVideoUrl}
                    alt={`Local ComfyUI output for Take T${inspectedTake.take_number}`}
                    onError={() =>
                      setBrokenPreviewIds((prev) => ({
                        ...prev,
                        [inspectedTake.id]: true,
                      }))
                    }
                    className="h-full w-full object-contain bg-[#161514]"
                  />
                ) : (
                  <video
                    ref={activeVideoRef}
                    key={`${inspectedTake.id}-${inspectedTake.r2_object_key ?? ''}-${inspectedTake.r2_synced_at ?? ''}`}
                    src={inspectedDirectVideoUrl}
                    crossOrigin={
                      /^https?:\/\//i.test(inspectedDirectVideoUrl)
                        ? 'anonymous'
                        : undefined
                    }
                    controls
                    playsInline
                    onLoadedMetadata={(e) =>
                      applyPendingVideoSeek(inspectedTake.id, e.currentTarget)
                    }
                    onLoadedData={(e) =>
                      captureAndPublishPosterFromVideoEl(inspectedTake, e.currentTarget)
                    }
                    onCanPlay={(e) =>
                      captureAndPublishPosterFromVideoEl(inspectedTake, e.currentTarget)
                    }
                    onError={() =>
                      setBrokenPreviewIds((prev) => ({
                        ...prev,
                        [inspectedTake.id]: true,
                      }))
                    }
                    className="h-full w-full object-contain bg-[#161514]"
                  />
                )
              ) : inspectedTake && brokenPreviewIds[inspectedTake.id] ? (
                <div
                  role="alert"
                  className="flex flex-col items-center justify-center gap-3 p-6 text-center max-w-md"
                >
                  <AlertCircle className="h-6 w-6 text-[#C84B31]" aria-hidden="true" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#FAF9F6]">
                      Preview expired or unavailable
                    </p>
                    <p className="text-xs text-[#FAF9F6]/75 leading-relaxed">
                      Take T{inspectedTake.take_number}&apos;s preview link failed to load or may have expired. Retry loading or open the source URL directly.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setBrokenPreviewIds((prev) => {
                          const next = { ...prev };
                          delete next[inspectedTake.id];
                          return next;
                        })
                      }
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#FAF9F6]/25 bg-[#FAF9F6]/10 px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#FAF9F6]/20 transition-colors"
                    >
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Retry Preview</span>
                    </button>
                    {hasSafeDirectPreview && inspectedTake.preview_video_url && (
                      <a
                        href={inspectedTake.preview_video_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#FAF9F6] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Open Source URL</span>
                      </a>
                    )}
                  </div>
                </div>
              ) : inspectedTake && isLocalComfyTake(inspectedTake) ? (() => {
                const comfyMeta = getLocalComfyMeta(inspectedTake);
                return (
                  <div className="flex flex-col items-center justify-center gap-2.5 p-6 text-center max-w-md">
                    <Cpu className="h-6 w-6 text-[#3B6E5C]" aria-hidden="true" />
                    <p className="text-sm font-semibold text-[#FAF9F6]">
                      Local ComfyUI GPU Take Logged (T{inspectedTake.take_number})
                    </p>
                    <p className="text-xs text-[#FAF9F6]/80 tabular-nums leading-relaxed">
                      {comfyMeta.outputLabel || 'Local Render'}
                      {comfyMeta.gpuName ? ` · ${comfyMeta.gpuName}` : ''}
                      {comfyMeta.seedUsed ? ` · Seed ${comfyMeta.seedUsed}` : ''}
                      {comfyMeta.workflowSha256
                        ? ` · SHA ${comfyMeta.workflowSha256.slice(0, 12)}`
                        : ''}
                    </p>
                    <p className="text-[11px] text-[#FAF9F6]/60 leading-relaxed">
                      Zero-cost metadata provenance stored — crown this take as Winner or attach an archive link later.
                    </p>
                  </div>
                );
              })() : inspectedTake &&
                (inspectedTake.status === 'queued' ||
                  inspectedTake.status === 'rendering') ? (
                <div className="flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <Loader2
                    className="h-7 w-7 animate-spin text-[#FAF9F6]"
                    aria-hidden="true"
                  />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#FAF9F6]">
                      {inspectedTake.status === 'queued'
                        ? 'Job Queued on Provider Cloud'
                        : 'Rendering Video Take...'}
                    </p>
                    <p className="text-xs text-[#FAF9F6]/70 tabular-nums">
                      Take T{inspectedTake.take_number} ·{' '}
                      {ODIN_PLATFORM_SPECS[inspectedTake.platform_slug]?.displayName ??
                        inspectedTake.platform_slug}
                      {inspectedTake.provider_job_id
                        ? ` · Job ${inspectedTake.provider_job_id.slice(0, 12)}`
                        : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={pollingStatus}
                    onClick={() => void pollActiveTakes([inspectedTake])}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#FAF9F6]/25 bg-[#FAF9F6]/10 px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#FAF9F6]/20 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${pollingStatus ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Check Status</span>
                  </button>
                </div>
              ) : inspectedTake && inspectedTake.status === 'awaiting_external' ? (
                <div className="flex flex-col items-center justify-center gap-2.5 p-6 text-center max-w-md">
                  <ExternalLink className="h-6 w-6 text-[#C84B31]" aria-hidden="true" />
                  <p className="text-sm font-semibold text-[#FAF9F6]">
                    Launchpad Take Logged (T{inspectedTake.take_number})
                  </p>
                  <p className="text-xs text-[#FAF9F6]/70 leading-relaxed">
                    Once your render completes in{' '}
                    {ODIN_PLATFORM_SPECS[inspectedTake.platform_slug]?.displayName ??
                      inspectedTake.platform_slug}
                    , paste the YouTube, Vimeo, or temporary share URL in Mode 2 below.
                  </p>
                </div>
              ) : inspectedTake && inspectedTake.status === 'failed' ? (() => {
                const errInfo = getNormalizedErrorForTake(inspectedTake);
                const isSparkFailedTake = inspectedTake.billing_mode === 'spark_credits';
                const refundedAmt = refundedCreditsByTakeId[inspectedTake.id] ?? null;
                const webStudioUrl = buildWebStudioOutUrl(
                  inspectedTake.platform_slug,
                  seriesSlug,
                  creatorHandle
                );
                return (
                  <div
                    role="alert"
                    className="w-full max-w-md rounded-2xl border border-[#E2DFD7] bg-white p-4 text-left text-[#191817] shadow-sm space-y-3 mx-3"
                  >
                    <div className="flex items-start gap-2.5">
                      <AlertCircle
                        className="h-4 w-4 shrink-0 mt-0.5 text-[#A63A22]"
                        aria-hidden="true"
                      />
                      <div className="min-w-0 space-y-1">
                        <p className="text-sm font-semibold text-[#191817]">
                          {isSparkFailedTake ? 'Managed Render Failed' : errInfo.headline}
                        </p>
                        <p className="text-xs leading-relaxed text-[#6E6A63]">
                          {inspectedTake.error_message || errInfo.recoveryHint}
                        </p>
                      </div>
                    </div>
                    {isSparkFailedTake && (refundedAmt !== null || (inspectedTake.spark_credits_charged ?? 0) > 0) && (
                      <div className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {refundedAmt !== null
                            ? `${formatSparkCredits(refundedAmt)} ⚡ automatically returned to your wallet`
                            : 'Held Spark credits release automatically on failed renders'}
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      {isSparkFailedTake ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSparkRequiredHint(null);
                            setSparkModalOpen(true);
                          }}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                        >
                          <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Spark Wallet</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={onOpenByokVault}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Verify Key</span>
                        </button>
                      )}
                      {(inspectedTake.execution_mode === 'byok_api' || isSparkFailedTake) && (
                        <button
                          type="button"
                          disabled={pollingStatus}
                          onClick={() => void pollActiveTakes([inspectedTake])}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-50 transition-colors"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${pollingStatus ? 'animate-spin' : ''}`}
                            aria-hidden="true"
                          />
                          <span>Re-check Status</span>
                        </button>
                      )}
                      <a
                        href={webStudioUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                      >
                        <span>Open Web Studio ↗</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                );
              })() : (
                <div className="flex flex-col items-center justify-center gap-2.5 p-6 text-center max-w-md">
                  <Film className="h-6 w-6 text-[#FAF9F6]/60" aria-hidden="true" />
                  <p className="text-sm font-semibold text-[#FAF9F6]">
                    No Takes Logged for Sh. {String(shot.shot_number).padStart(2, '0')}
                  </p>
                  <p className="text-xs text-[#FAF9F6]/70 leading-relaxed">
                    Dispatch a direct BYOK render or paste a YouTube / Vimeo / temporary share link below. Temporary preview links expire—archive winners to YouTube or Vimeo before publishing.
                  </p>
                </div>
              )}
            </div>

            {inspectedTake?.is_sequence_master_take &&
              Array.isArray(inspectedTake.beat_timecodes_json) &&
              inspectedTake.beat_timecodes_json.length > 0 && (
                <div className="space-y-1.5 pt-0.5">
                  <p className="text-[11px] font-semibold text-[#FAF9F6]/70">
                    Sequence Spine Beats (tap to scrub)
                  </p>
                  <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 min-w-0">
                    {inspectedTake.beat_timecodes_json.map((beat) => {
                      const isActiveBeat =
                        activeJumpBeat?.takeId === inspectedTake.id &&
                        Math.abs(activeJumpBeat.startSec - beat.startSec) < 0.05;
                      return (
                        <button
                          key={`stage-${inspectedTake.id}-${beat.shotId}-${beat.startSec}`}
                          type="button"
                          onClick={() => handleJumpToBeatTimecode(inspectedTake, beat.startSec)}
                          className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors ${
                            isActiveBeat
                              ? 'border-[#FAF9F6] bg-[#FAF9F6] text-[#191817]'
                              : 'border-[#FAF9F6]/25 bg-[#FAF9F6]/10 text-[#FAF9F6] hover:bg-[#FAF9F6]/20'
                          }`}
                        >
                          <span>Sh. {String(beat.shotNumber).padStart(2, '0')}</span>
                          <span
                            className={
                              isActiveBeat ? 'text-[#6E6A63]' : 'text-[#FAF9F6]/70'
                            }
                          >
                            {Number(beat.startSec).toFixed(1)}s
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

            {inspectedTake && isInspectedVaulted && inspectedDownloadHref && !hasExternalEmbed && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#FAF9F6]/85">
                  <Cloud className="h-3.5 w-3.5 shrink-0 text-[#E6EFEA]" aria-hidden="true" />
                  <span>Stored securely in Sovereign R2 Shot Vault</span>
                </span>
                <a
                  href={inspectedDownloadHref}
                  download={`fableforge-s${String(shot.shot_number).padStart(2, '0')}-t${String(inspectedTake.take_number).padStart(2, '0')}.mp4`}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#FAF9F6] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download .mp4</span>
                </a>
              </div>
            )}

            {inspectedTake && !isInspectedVaulted && isGeminiProxyTake && inspectedProxyBlobUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-[#FAF9F6]/70">
                  Authenticated Gemini Omni clip ready · Archive winners before 48h window ends
                </span>
                <a
                  href={inspectedProxyBlobUrl}
                  download={`fableforge-s${String(shot.shot_number).padStart(2, '0')}-t${String(inspectedTake.take_number).padStart(2, '0')}.mp4`}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#FAF9F6] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Download .mp4 (48h window)</span>
                </a>
              </div>
            )}
          </section>

          {/* Multimodal Take Autopsy Card directly beneath the #161514 video player */}
          {inspectedTake && watchingTakeId === inspectedTake.id && (
            <div
              role="status"
              className="flex items-center gap-2.5 rounded-2xl border border-[#E2DFD7] bg-white px-4 py-3 text-xs text-[#191817]"
            >
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-[#C84B31]" aria-hidden="true" />
              <span className="min-w-0 font-medium">
                Odin is watching Take T{inspectedTake.take_number} frame-by-frame for alignment, continuity, and lip-sync…
              </span>
            </div>
          )}

          {inspectedTake && inspectedWatchError && watchingTakeId !== inspectedTake.id && (
            <div
              role="alert"
              className="flex items-start justify-between gap-2 rounded-2xl border border-[#C84B31]/30 bg-[#FBF1EE] px-4 py-3 text-xs text-[#A63A22]"
            >
              <div className="flex min-w-0 items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 leading-relaxed break-words">
                  {inspectedWatchError}
                </span>
              </div>
              <button
                type="button"
                aria-label="Dismiss Odin autopsy error"
                onClick={() =>
                  setWatchErrorByTakeId((prev) => {
                    const next = { ...prev };
                    delete next[inspectedTake.id];
                    return next;
                  })
                }
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full hover:bg-[#C84B31]/10 transition-colors"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {inspectedTake && inspectedAutopsy &&
            renderOdinAutopsyCard(inspectedTake, inspectedAutopsy)}

          {/* Status Feedback Banners */}
          {refundBanner && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 py-2.5 text-xs font-medium text-[#3B6E5C]"
            >
              <div className="flex items-start gap-2 min-w-0">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span className="tabular-nums">{refundBanner.message}</span>
              </div>
              <button
                type="button"
                aria-label="Dismiss refund notice"
                onClick={() => setRefundBanner(null)}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full hover:bg-[#3B6E5C]/10 transition-colors"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {submitNormalizedError ? (
            <div
              role="alert"
              className="rounded-2xl border border-[#C84B31]/30 bg-white p-3.5 space-y-2.5 shadow-sm"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle
                  className="h-4 w-4 shrink-0 mt-0.5 text-[#A63A22]"
                  aria-hidden="true"
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-xs font-semibold text-[#A63A22]">
                    {submitNormalizedError.headline}
                  </p>
                  <p className="text-xs leading-relaxed text-[#6E6A63]">
                    {submitNormalizedError.recoveryHint}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenByokVault}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Verify Key</span>
                </button>
                <a
                  href={buildWebStudioOutUrl(
                    selectedEngineSlug,
                    seriesSlug,
                    creatorHandle
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                >
                  <span>Open Web Studio ↗</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          ) : bannerError ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] p-3 text-xs text-[#A63A22]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{bannerError}</span>
            </div>
          ) : null}

          {bannerInfo && (
            <div
              role="status"
              className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3 text-xs text-[#3B6E5C]"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{bannerInfo}</span>
            </div>
          )}

          {/* 2-Tab Drawer Switcher directly below Preview Stage */}
          <div
            role="tablist"
            aria-label="Take Bin View"
            className="grid grid-cols-2 gap-1 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'takes'}
              onClick={() => setDrawerTab('takes')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors tabular-nums ${
                drawerTab === 'takes'
                  ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'text-[#57534E] hover:text-[#191817]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Takes ({takesForShot.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'render'}
              onClick={() => setDrawerTab('render')}
              className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors ${
                drawerTab === 'render'
                  ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'text-[#57534E] hover:text-[#191817]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Render / Add Take</span>
            </button>
          </div>

          {drawerTab === 'render' && (
          <div className="space-y-4">
          {/* Mode 1: Dual-Rail Bifrost Cloud Render (Spark Credits or BYOK) */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                <h3 className="font-serif text-base font-medium text-[#191817]">
                  Mode 1 · Bifrost Cloud Render
                </h3>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  isManagedSparkRailActive
                    ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'bg-[#ECE9E1] text-[#57534E]'
                }`}
              >
                {isManagedSparkRailActive
                  ? 'Managed Spark · Auto-Refund'
                  : 'Zero-Markup User Key'}
              </span>
            </div>

            <div className="space-y-3 min-w-0">
              {/* Bifrost Engine Pill Switcher (Connected First) */}
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Bifrost Engine
                  </span>
                  {selectedEngineDescriptor && (
                    <span className="text-[11px] text-[#6E6A63] truncate">
                      {selectedEngineDescriptor.tagline}
                    </span>
                  )}
                </div>
                <div
                  role="radiogroup"
                  aria-label="Bifrost cloud video engine"
                  className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1"
                >
                  {sortedCloudEngines.map((engine) => {
                    const state = engineStates[engine.platform];
                    const isReady = Boolean(state?.isReady);
                    const isManaged = isManagedSparkEngineSlug(engine.platform);
                    const isSelected = selectedEngineSlug === engine.platform;
                    return (
                      <button
                        key={engine.platform}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        onClick={() => {
                          setSelectedEngineSlug(engine.platform);
                          setBillingMode(
                            resolveDefaultBillingMode(engine.platform, isReady)
                          );
                          setSubmitNormalizedError(null);
                          setBannerError(null);
                          setRefundBanner(null);
                        }}
                        className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                          isSelected
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : isReady
                              ? 'border-[#3B6E5C]/35 bg-[#E6EFEA]/65 text-[#191817] hover:bg-[#E6EFEA]'
                              : isManaged
                                ? 'border-[#E2DFD7] bg-[#FBF1EE]/75 text-[#191817] hover:bg-[#FBF1EE]'
                                : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#57534E] hover:text-[#191817]'
                        }`}
                      >
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${
                            isReady
                              ? 'bg-[#3B6E5C]'
                              : isManaged
                                ? 'bg-[#C84B31]'
                                : isSelected
                                  ? 'bg-[#FAF9F6]/50'
                                  : 'bg-[#6E6A63]/45'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{engine.shortName}</span>
                        {state?.viaHub ? (
                          <span
                            className={`text-[10px] font-medium ${
                              isSelected ? 'text-[#FAF9F6]/80' : 'text-[#3B6E5C]'
                            }`}
                          >
                            via fal.ai
                          </span>
                        ) : isManaged && !isReady ? (
                          <span
                            className={`text-[10px] font-medium ${
                              isSelected ? 'text-[#FAF9F6]/80' : 'text-[#A63A22]'
                            }`}
                          >
                            ⚡
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={onOpenByokVault}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-dashed border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Connect Engine</span>
                  </button>
                </div>
              </div>

              {/* Dual-Rail Billing Toggle for Managed Engines */}
              {isManagedEngineSelected && sparkCost && (
                <div
                  role="radiogroup"
                  aria-label="Billing mode"
                  className="grid grid-cols-1 gap-2 sm:grid-cols-2 rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-1.5"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={billingMode === 'spark_credits'}
                    onClick={() => {
                      setBillingMode('spark_credits');
                      setSubmitNormalizedError(null);
                      setBannerError(null);
                    }}
                    className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold tabular-nums transition-colors ${
                      billingMode === 'spark_credits'
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-transparent bg-transparent text-[#57534E] hover:text-[#191817]'
                    }`}
                  >
                    <Zap
                      className={`h-3.5 w-3.5 shrink-0 ${
                        billingMode === 'spark_credits'
                          ? 'text-[#FAF9F6]'
                          : 'text-[#A63A22]'
                      }`}
                      aria-hidden="true"
                    />
                    <span>Spark Credits ({formatSparkCredits(sparkCost.credits)} ⚡)</span>
                  </button>

                  <button
                    type="button"
                    role="radio"
                    aria-checked={billingMode === 'byok'}
                    onClick={() => {
                      setBillingMode('byok');
                      setSubmitNormalizedError(null);
                      setBannerError(null);
                    }}
                    className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      billingMode === 'byok'
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-transparent bg-transparent text-[#57534E] hover:text-[#191817]'
                    }`}
                  >
                    <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>My API Key ($0)</span>
                  </button>
                </div>
              )}

              {!canUseAdvancedForge && !isManagedSparkRailActive ? (
                <TierUnlockCard
                  requiredLevel={2}
                  requiredTitle="Artisan"
                  featureName="Personal API Key Rendering"
                  description="Switch to Seedance or Gemini Omni using Spark Credits above for instant Lv. 1 rendering, or unlock personal BYOK keys at Lv. 2."
                  unlockBenefits={[
                    'Generate takes straight from Shot Inspector with your own key',
                    'Save winning takes to your episode sequence',
                    'Log human selection provenance automatically',
                  ]}
                  primaryHref="/maker?tab=guild"
                  secondaryHref="/bounties"
                  secondaryLabel="Browse Open-Canon Bounties"
                  compact
                />
              ) : (
                <>

                {/* Seedance Native Controls */}
                {isSeedanceSelected && (
                  <div className="min-w-0 space-y-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                          Seedance Controls
                        </span>
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                            isManagedSparkRailActive
                              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                              : selectedEngineState?.mode === 'connected_direct'
                                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                : selectedEngineState?.viaHub
                                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                  : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isManagedSparkRailActive || selectedEngineState?.isReady
                                ? 'bg-[#3B6E5C]'
                                : 'bg-[#C84B31]'
                            }`}
                            aria-hidden="true"
                          />
                          <span>
                            {isManagedSparkRailActive && sparkCost
                              ? `${formatSparkCredits(sparkCost.credits)} ⚡ · ${seedanceDuration}s ${seedanceResolution}`
                              : selectedEngineState?.mode === 'connected_direct'
                                ? 'Direct BytePlus'
                                : selectedEngineState?.viaHub
                                  ? 'via fal.ai Hub'
                                  : 'Needs Key'}
                          </span>
                        </span>
                      </div>

                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                          shot.first_frame_url
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            : shot.links_from_prev_end_frame
                              ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                              : 'border-[#DCD9D0] bg-white text-[#6E6A63]'
                        }`}
                      >
                        {shot.first_frame_url
                          ? 'I2V Anchor Active'
                          : shot.links_from_prev_end_frame
                            ? 'Match-Cut Flag'
                            : 'Text-to-Video'}
                      </span>
                    </div>

                    {/* Pro / Lite Variant Toggle */}
                    <div
                      role="radiogroup"
                      aria-label="Seedance model tier"
                      className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={seedanceVariant === 'seedance_pro'}
                        onClick={() => setSeedanceVariant('seedance_pro')}
                        className={`min-h-[44px] min-w-0 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                          seedanceVariant === 'seedance_pro'
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        Seedance Pro
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={seedanceVariant === 'seedance_lite'}
                        onClick={() => setSeedanceVariant('seedance_lite')}
                        className={`min-h-[44px] min-w-0 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                          seedanceVariant === 'seedance_lite'
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        Seedance Lite (Fast)
                      </button>
                    </div>

                    {/* Resolution Pills */}
                    <div className="space-y-1 min-w-0">
                      <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        Resolution
                      </span>
                      <div
                        role="radiogroup"
                        aria-label="Seedance output resolution"
                        className="grid grid-cols-3 gap-2 min-w-0"
                      >
                        {SEEDANCE_RESOLUTION_OPTIONS.map((res) => {
                          const isSelected = seedanceResolution === res;
                          return (
                            <button
                              key={res}
                              type="button"
                              role="radio"
                              aria-checked={isSelected}
                              onClick={() => setSeedanceResolution(res)}
                              className={`min-h-[44px] min-w-0 rounded-xl border px-2 text-xs font-semibold tabular-nums transition-colors ${
                                isSelected
                                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                  : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                              }`}
                            >
                              {res}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Duration & Camera Controls */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
                      <div className="space-y-1 min-w-0">
                        <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                          Duration
                        </span>
                        <div
                          role="radiogroup"
                          aria-label="Seedance clip duration"
                          className="grid grid-cols-2 gap-2 min-w-0"
                        >
                          {SEEDANCE_DURATION_OPTIONS.map((dur) => {
                            const isSelected = seedanceDuration === dur;
                            return (
                              <button
                                key={dur}
                                type="button"
                                role="radio"
                                aria-checked={isSelected}
                                onClick={() => setSeedanceDuration(dur)}
                                className={`min-h-[44px] min-w-0 rounded-xl border px-2 text-xs font-semibold tabular-nums transition-colors ${
                                  isSelected
                                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                    : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                                }`}
                              >
                                {dur}s
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="space-y-1 min-w-0">
                        <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                          Camera Mode
                        </span>
                        <div
                          role="radiogroup"
                          aria-label="Seedance camera mode"
                          className="grid grid-cols-2 gap-2 min-w-0"
                        >
                          <button
                            type="button"
                            role="radio"
                            aria-checked={!seedanceCameraFixed}
                            onClick={() => setSeedanceCameraFixed(false)}
                            className={`min-h-[44px] min-w-0 rounded-xl border px-2 text-xs font-semibold transition-colors ${
                              !seedanceCameraFixed
                                ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                            }`}
                          >
                            Dynamic Camera
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={seedanceCameraFixed}
                            onClick={() => setSeedanceCameraFixed(true)}
                            className={`min-h-[44px] min-w-0 rounded-xl border px-2 text-xs font-semibold transition-colors ${
                              seedanceCameraFixed
                                ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                            }`}
                          >
                            Camera Fixed
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Gemini Omni 1.2 Flash Resolution, Cost & Match-Cut Controls */}
                {isGeminiOmniSelected && (
                  <div className="min-w-0 space-y-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 min-w-0">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                          Resolution Tier
                        </span>
                        <span className="rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#57534E]">
                          {GEMINI_OMNI_MODEL}
                        </span>
                      </div>
                      <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                        {isManagedSparkRailActive && sparkCost
                          ? `${formatSparkCredits(sparkCost.credits)} ⚡ for ${effectiveGeminiDuration}s @ ${geminiResolution}`
                          : `Est. ~$${estimatedGeminiCost.toFixed(2)} for ${effectiveGeminiDuration}s @ ${geminiResolution}`}
                      </span>
                    </div>

                    <div
                      role="radiogroup"
                      aria-label="Gemini Omni output resolution"
                      className="grid grid-cols-3 gap-2 min-w-0"
                    >
                      {GEMINI_RESOLUTION_OPTIONS.map((option) => {
                        const isSelected = geminiResolution === option.value;
                        const ratePerSec = GEMINI_COST_PER_SECOND[option.value];
                        const optionSparkCost = calculateShotSparkCost({
                          engineSlug: 'gemini_veo',
                          resolution: option.value,
                          durationSeconds: effectiveGeminiDuration,
                        });
                        return (
                          <button
                            key={option.value}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => setGeminiResolution(option.value)}
                            className={`flex min-h-[44px] min-w-0 flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center transition-colors ${
                              isSelected
                                ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                            }`}
                          >
                            <span className="text-[11px] font-semibold leading-tight">
                              {option.label}
                            </span>
                            <span
                              className={`text-[10px] tabular-nums ${
                                isSelected ? 'text-[#FAF9F6]/80' : 'text-[#57534E]'
                              }`}
                            >
                              {isManagedSparkRailActive
                                ? `${formatSparkCredits(optionSparkCost.credits)} ⚡`
                                : `~$${ratePerSec.toFixed(3)}/s`}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {isManagedSparkRailActive && (
                      <div className="space-y-1 min-w-0">
                        <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                          Duration
                        </span>
                        <div
                          role="radiogroup"
                          aria-label="Gemini Omni clip duration"
                          className="grid grid-cols-2 gap-2 min-w-0"
                        >
                          {SEEDANCE_DURATION_OPTIONS.map((dur) => {
                            const isSelected = geminiDuration === dur;
                            return (
                              <button
                                key={dur}
                                type="button"
                                role="radio"
                                aria-checked={isSelected}
                                onClick={() => setGeminiDuration(dur)}
                                className={`min-h-[44px] min-w-0 rounded-xl border px-2 text-xs font-semibold tabular-nums transition-colors ${
                                  isSelected
                                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                    : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                                }`}
                              >
                                {dur}s
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {(isAspectRatioNormalized ||
                      effectiveGeminiDuration !== shot.duration_seconds) && (
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6E6A63]">
                        {isAspectRatioNormalized && (
                          <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-white px-2.5 py-0.5 tabular-nums">
                            Aspect {shot.aspect_ratio} → {normalizedGeminiRatio} (framing hint kept in prompt)
                          </span>
                        )}
                        {effectiveGeminiDuration !== shot.duration_seconds && (
                          <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-white px-2.5 py-0.5 tabular-nums">
                            Duration clamped {shot.duration_seconds}s → {effectiveGeminiDuration}s
                          </span>
                        )}
                      </div>
                    )}

                    {hasAnyShotKeyframe && (
                      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2DFD7] bg-white px-3 py-2.5">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-semibold text-[#191817]">
                            Match-Cut Keyframes (
                            {shot.first_frame_url && shot.last_frame_url
                              ? 'First + Last Frame'
                              : shot.first_frame_url
                                ? 'First Frame'
                                : 'Last Frame'}
                            )
                          </p>
                          <p className="text-[11px] text-[#6E6A63] leading-relaxed">
                            {shot.first_frame_url && shot.last_frame_url
                              ? 'When both first + last frames are enabled, duration auto-clamps to <= 10s.'
                              : 'Anchors generation to the attached shot keyframe reference.'}
                          </p>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={useMatchCutKeyframes}
                          aria-label="Toggle Match-Cut Keyframes"
                          onClick={() => setUseMatchCutKeyframes((prev) => !prev)}
                          className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                            useMatchCutKeyframes
                              ? 'border-[#3B6E5C]/35 bg-[#E6EFEA] text-[#3B6E5C]'
                              : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E]'
                          }`}
                        >
                          <span
                            className={`h-2.5 w-2.5 rounded-full ${
                              useMatchCutKeyframes ? 'bg-[#3B6E5C]' : 'bg-[#6E6A63]/50'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{useMatchCutKeyframes ? 'Included' : 'Off'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Trial Policy Notice (Free Welcome Wallet Only) */}
                {isManagedSparkRailActive && !trialPolicy.allowed && (
                  <div
                    role="status"
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3.5 py-3 text-xs text-[#191817]"
                  >
                    <p className="leading-relaxed min-w-0">
                      {trialPolicy.reason ??
                        'Free trial Spark supports Draft renders (Seedance Lite 480p or Gemini 360p up to 5s). Top up any Spark pack to unlock HD and 10s takes.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSparkRequiredHint(null);
                        setSparkModalOpen(true);
                      }}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity whitespace-nowrap"
                    >
                      <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Top Up Spark</span>
                    </button>
                  </div>
                )}

                {/* Readiness & Render Dispatch */}
                {isManagedSparkRailActive && sparkCost ? (
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs min-w-0">
                      <Zap
                        className="h-4 w-4 shrink-0 text-[#A63A22]"
                        aria-hidden="true"
                      />
                      <span className="font-semibold tabular-nums text-[#191817]">
                        Available: {formatSparkCredits(availableSparkCredits)} ⚡
                      </span>
                      {heldSparkCredits > 0 && (
                        <span className="text-[11px] tabular-nums text-[#6E6A63]">
                          · Held {formatSparkCredits(heldSparkCredits)} ⚡
                        </span>
                      )}
                      {sparkWelcomeReady && (
                        <button
                          type="button"
                          disabled={sparkWallet.claimingWelcome}
                          onClick={() => void sparkWallet.claimWelcomeSpark()}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#3B6E5C]/35 bg-[#E6EFEA] px-3 text-[11px] font-semibold text-[#3B6E5C] hover:bg-[#DAE7E0] disabled:opacity-55 transition-colors"
                        >
                          <span>
                            {sparkWallet.claimingWelcome
                              ? 'Claiming...'
                              : `Claim ${WELCOME_SPARK_GRANT} Free`}
                          </span>
                        </button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSparkRequiredHint(
                            hasInsufficientSpark ? sparkCost.credits : null
                          );
                          setSparkModalOpen(true);
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                      >
                        <span>Top Up</span>
                      </button>

                      {!trialPolicy.allowed ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSparkRequiredHint(null);
                            setSparkModalOpen(true);
                          }}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                        >
                          <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Top Up to Unlock HD &amp; 10s</span>
                        </button>
                      ) : hasInsufficientSpark ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSparkRequiredHint(sparkCost.credits);
                            setSparkModalOpen(true);
                          }}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity tabular-nums"
                        >
                          <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            Top Up Spark to Render ({formatSparkCredits(sparkCost.credits)} ⚡ needed)
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={submittingRender}
                          onClick={() => void handleDirectByokRender('spark_credits')}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-55 transition-opacity tabular-nums"
                        >
                          {submittingRender ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                              <span>Dispatching...</span>
                            </>
                          ) : (
                            <>
                              <Zap className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                              <span>
                                Render via Bifrost · {formatSparkCredits(sparkCost.credits)} ⚡
                              </span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                    <div className="flex items-center gap-2 text-xs min-w-0">
                      <KeyRound
                        className={`h-4 w-4 shrink-0 ${
                          hasConnectedKeyForSelected ? 'text-[#3B6E5C]' : 'text-[#A63A22]'
                        }`}
                        aria-hidden="true"
                      />
                      {hasConnectedKeyForSelected && deviceEntryForSelected ? (
                        <span className="font-medium text-[#3B6E5C] tabular-nums">
                          {selectedEngineState?.viaHub ? 'fal.ai Hub Key · ' : 'Device Key Connected · '}
                          {deviceEntryForSelected.keyHint}
                          {deviceEntryForSelected.sessionOnly ? ' (Session)' : ''}
                        </span>
                      ) : hasConnectedKeyForSelected && cloudEntryForSelected ? (
                        <span className="font-medium text-[#3B6E5C] tabular-nums">
                          {selectedEngineState?.viaHub
                            ? 'Cloud fal.ai Hub Key · '
                            : 'Encrypted Cloud Key Connected · '}
                          {cloudEntryForSelected.key_hint}
                        </span>
                      ) : (
                        <span className="text-[#6E6A63]">
                          No API key saved for{' '}
                          {selectedEngineDescriptor?.displayName ?? selectedEngineSlug}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!hasConnectedKeyForSelected ? (
                        <button
                          type="button"
                          onClick={onOpenByokVault}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Open Bifrost · Connect Key</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={onOpenByokVault}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                          >
                            <span>Manage Key</span>
                          </button>
                          <button
                            type="button"
                            disabled={submittingRender}
                            onClick={() => void handleDirectByokRender('byok')}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-55 transition-opacity"
                          >
                            {submittingRender ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                                <span>Dispatching...</span>
                              </>
                            ) : (
                              <>
                                <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                                <span className="tabular-nums">
                                  Render via Bifrost · ~${activeEstimatedCost.toFixed(2)}
                                </span>
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}
                </>
              )}
            </div>
          </section>

          {/* Mode 2: Log External / Launchpad Take (Open to All Tiers) */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                <h3 className="font-serif text-base font-medium text-[#191817]">
                  Mode 2 · Log External / Launchpad Take
                </h3>
              </div>
              <span className="rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                Zero Video Storage
              </span>
            </div>

            <form onSubmit={(e) => void handleLogExternalTake(e)} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block space-y-1">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Platform
                  </span>
                  <select
                    value={externalPlatform}
                    onChange={(e) =>
                      setExternalPlatform(e.target.value as OdinPlatformSlug)
                    }
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-semibold text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                  >
                    {ODIN_PLATFORM_LIST.map((spec) => (
                      <option key={spec.slug} value={spec.slug}>
                        {spec.displayName}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="sm:col-span-2 block space-y-1">
                  <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    YouTube / Vimeo / Bunny / Temp Share URL
                  </span>
                  <input
                    type="text"
                    value={externalClipUrl}
                    onChange={(e) => setExternalClipUrl(e.target.value)}
                    placeholder="https://youtu.be/... or https://vimeo.com/... or provider clip URL"
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={externalNote}
                  onChange={(e) => setExternalNote(e.target.value)}
                  placeholder="Optional human selection note (e.g. best eyeline match on cut)"
                  className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={loggingExternal}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-55 transition-opacity"
                >
                  {loggingExternal ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Logging Take...</span>
                    </>
                  ) : (
                    <>
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="tabular-nums">Log as T{nextTakeNumber}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </section>

          {/* Mode 3: Local ComfyUI GPU (Gated to Lv. 4 Auteur / canDispatchLocalComfy) */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                <h3 className="font-serif text-base font-medium text-[#191817]">
                  Mode 3 · Bifrost Local GPU (ComfyUI)
                </h3>
              </div>
              <span className="rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                {canDispatchLocalComfy ? '$0 Cloud Cost · Direct WS' : 'Lv. 4 Auteur'}
              </span>
            </div>

            {!canDispatchLocalComfy ? (
              <TierUnlockCard
                requiredLevel={4}
                requiredTitle="Auteur"
                featureName="Local ComfyUI GPU Bridge"
                description="Mode 2 External Clip Logging stays open for all tiers right above."
                unlockBenefits={[
                  'Connect local 127.0.0.1:8188 or HTTPS GPU tunnel',
                  'Live VRAM stats & checkpoint auto-detection',
                  'Dispatch API graphs directly to Take Bin with SHA-256 logs',
                ]}
                primaryHref="/maker?tab=guild"
                secondaryHref="/bounties"
                secondaryLabel="Explore Guild Path"
                compact
              />
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[#191817]">
                      Browser-Direct Local ComfyUI WebSocket Studio Unlocked
                    </p>
                    <p className="text-[11px] text-[#57534E] leading-relaxed">
                      Injects shot prompts, seed &amp; dimensions into ComfyUI API JSON, tracks live GPU steps, and saves SHA-256 provenance without uploading binaries.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (onOpenComfyBridge) {
                        onOpenComfyBridge();
                      } else {
                        setInternalComfyOpen(true);
                      }
                    }}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    <Cpu className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                    <span>Open ComfyUI Bridge</span>
                  </button>
                </div>

                <form
                  onSubmit={(e) => void handleLogLocalComfySubmit(e)}
                  className="space-y-2.5 pt-1 border-t border-[#E2DFD7]"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                    Quick Local GPU Take Logger
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={comfyGpuName}
                      onChange={(e) => setComfyGpuName(e.target.value)}
                      placeholder="GPU Name (e.g. RTX 4090)"
                      aria-label="Local GPU Name"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />

                    <input
                      type="text"
                      value={comfySeedUsed}
                      onChange={(e) => setComfySeedUsed(e.target.value)}
                      placeholder="Seed Used (e.g. 448102)"
                      aria-label="Local ComfyUI Seed Used"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] tabular-nums placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={comfyOutputLabel}
                      onChange={(e) => setComfyOutputLabel(e.target.value)}
                      placeholder="Output Label (e.g. ComfyUI_00012_.png · 1280×720)"
                      aria-label="Local ComfyUI Output Label"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />

                    <input
                      type="text"
                      value={comfyWorkflowHash}
                      onChange={(e) => setComfyWorkflowHash(e.target.value)}
                      placeholder="Workflow SHA-256 (optional)"
                      aria-label="ComfyUI Workflow SHA-256"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] tabular-nums placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      value={comfyNote}
                      onChange={(e) => setComfyNote(e.target.value)}
                      placeholder="Optional human selection note (e.g. Flux LoRA rim light pass)"
                      aria-label="Local ComfyUI Human Selection Note"
                      className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={loggingLocalComfy}
                      className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-55 transition-colors"
                    >
                      {loggingLocalComfy ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Logging GPU Take...</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span className="tabular-nums">
                            Log Local GPU Take as T{nextTakeNumber}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>
          </div>
          )}

          {/* Takes Tab: Quick Switcher Strip + Comparison & USCO Log */}
          {drawerTab === 'takes' && (
          <section className="space-y-3">
            {takesForShot.length > 0 && (
              <div
                aria-label="Quick take switcher"
                className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5"
              >
                {takesForShot.map((take) => {
                  const active = inspectedTake?.id === take.id;
                  return (
                    <button
                      key={`quick-${take.id}`}
                      type="button"
                      onClick={() => setInspectedTakeId(take.id)}
                      className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold tabular-nums transition-colors ${
                        active
                          ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                          : take.is_winning_take
                            ? 'border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      {take.is_winning_take && (
                        <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                      )}
                      <span>T{take.take_number}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                <h3 className="font-serif text-base font-medium text-[#191817]">
                  Takes Comparison &amp; USCO Human-Selection Log
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {onToggleAutoPruneTakes && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={effectiveAutoPrune}
                    disabled={togglingAutoPrune}
                    onClick={() => void handleToggleAutoPrune()}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors disabled:opacity-55 ${
                      effectiveAutoPrune
                        ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                        : 'border-[#DCD9D0] bg-white text-[#57534E] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        effectiveAutoPrune ? 'bg-[#3B6E5C]' : 'bg-[#DCD9D0]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                          effectiveAutoPrune ? 'translate-x-[18px]' : 'translate-x-1'
                        }`}
                      />
                    </span>
                    <span>Auto-Prune Old Takes</span>
                  </button>
                )}
                {activeByokPendingTakes.length > 0 && (
                  <button
                    type="button"
                    disabled={pollingStatus}
                    onClick={() => void pollActiveTakes(activeByokPendingTakes)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${pollingStatus ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>Check Status</span>
                  </button>
                )}
              </div>
            </div>

            {/* Non-Destructive Studio Passes Bar (Nidavellir GPU Pod) */}
            <div
              role="region"
              aria-label="Non-Destructive Studio Passes"
              className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 space-y-2.5 min-w-0"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#191817]">
                    Studio Passes (Non-Destructive)
                  </p>
                  <p className="text-[11px] text-[#57534E]">
                    {inspectedTake
                      ? `Creates a child take from T${inspectedTake.take_number} without overwriting the original.`
                      : 'Select or render a take to unlock lip-sync, 4K upscale, or mask repair.'}
                  </p>
                </div>
                {nidavellirActiveJob && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    <span className="capitalize">
                      {NIDAVELLIR_PASS_META_BY_TYPE[nidavellirActiveJob.passType].shortLabel} ·{' '}
                      {nidavellirActiveJob.status}
                    </span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 min-w-0">
                {NIDAVELLIR_STUDIO_PASSES.map((pass) => {
                  const cost = calculateNidavellirPassSparkCost(pass.passType);
                  const isBusyThis = nidavellirBusyPass === pass.passType;
                  const isAnyBusy = Boolean(nidavellirBusyPass);
                  return (
                    <button
                      key={pass.passType}
                      type="button"
                      disabled={isAnyBusy}
                      title={`${pass.modelName} · ${pass.description}`}
                      onClick={() => void handleDispatchNidavellirPass(pass.passType)}
                      className="inline-flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-1.5 text-center text-[#191817] hover:border-[#191817]/40 hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                    >
                      <span className="flex max-w-full items-center justify-center gap-1 text-[11px] font-semibold leading-tight">
                        {isBusyThis ? (
                          <Loader2
                            className="h-3 w-3 shrink-0 animate-spin text-[#C84B31]"
                            aria-hidden="true"
                          />
                        ) : (
                          <span aria-hidden="true">{pass.iconEmoji}</span>
                        )}
                        <span className="truncate">{pass.shortLabel}</span>
                      </span>
                      <span className="text-[10px] font-semibold tabular-nums text-[#57534E]">
                        {cost} ⚡
                      </span>
                    </button>
                  );
                })}
              </div>

              {nidavellirNotice && (
                <div
                  role={nidavellirNotice.tone === 'terracotta' ? 'alert' : 'status'}
                  className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                    nidavellirNotice.tone === 'sage'
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : nidavellirNotice.tone === 'terracotta'
                        ? 'border-[#C84B31]/35 bg-[#F9ECE8] text-[#A63A22]'
                        : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]'
                  }`}
                >
                  <span className="min-w-0 break-words">{nidavellirNotice.message}</span>
                  <button
                    type="button"
                    aria-label="Dismiss studio pass notice"
                    onClick={() => setNidavellirNotice(null)}
                    className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full hover:bg-black/5 -my-2 -mr-2"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {takesForShot.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-white p-6 text-center space-y-3">
                <div className="space-y-1.5">
                  <p className="text-sm font-semibold text-[#191817]">
                    Take Bin is Empty for Shot {String(shot.shot_number).padStart(2, '0')}
                  </p>
                  <p className="text-xs text-[#6E6A63] leading-relaxed">
                    Use Copy &amp; Launch in the Shot Bar, run a Direct BYOK Render, or log an external YouTube / Vimeo clip to begin comparing takes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerTab('render')}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Render / Add Take</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {takesForShot.map((take) => {
                  const isInspecting = inspectedTake?.id === take.id;
                  const statusMeta = TAKE_STATUS_META[take.status];
                  const draftRationale =
                    rationaleDrafts[take.id] ?? take.selection_rationale ?? '';
                  const rationaleChanged =
                    draftRationale.trim() !== (take.selection_rationale ?? '').trim();
                  const takeR2Url = getValidR2PlaybackUrl(take);
                  const isTakeVaulted = Boolean(
                    take.storage_status === 'r2_synced' && takeR2Url
                  );
                  const isTakeExternalEmbed = isExternalEmbedTake(take);
                  const isTakePinned = Boolean(take.is_pinned);
                  const isTakeServerUuid = TAKE_UUID_RE.test(take.id);
                  const isSyncingThisTake = syncingR2TakeId === take.id;
                  const isPinningThisTake = pinningTakeId === take.id;
                  const isReplacingThisTake = replacingTakeId === take.id;
                  const takeVaultError = vaultErrorByTakeId[take.id] ?? null;
                  const takeExpiry = !isTakeVaulted
                    ? formatExpiryCountdown(take.preview_expires_at, nowMs)
                    : null;
                  const replaceTakeLabel = isReplacingThisTake
                    ? replacePhase === 'uploading'
                      ? `Uploading ${replaceUploadPct}%…`
                      : replacePhase === 'committing'
                        ? 'Saving…'
                        : 'Preparing…'
                    : 'Replace Video';
                  const isMutating = mutatingTakeId === take.id;
                  const passLineageBadge = getTakePassLineageBadge(take, takesForShot);
                  const hasLineage = Boolean(
                    !passLineageBadge &&
                      (take.parent_take_id ||
                        take.edit_mode === 'surgical_edit' ||
                        take.edit_mode === 'extend')
                  );
                  const isExtendChild = take.edit_mode === 'extend';
                  const parentLabel = hasLineage
                    ? getTakeParentLabel(take, takesForShot)
                    : null;
                  const editInstructionText = (take.edit_instruction ?? '').trim();
                  const isStatefulEligible = canStatefulEditTake(take);
                  const isSurgicalOpen =
                    openSurgeryDrawer?.takeId === take.id &&
                    openSurgeryDrawer.mode === 'surgical_edit';
                  const isExtendOpen =
                    openSurgeryDrawer?.takeId === take.id &&
                    openSurgeryDrawer.mode === 'extend';
                  const isStatefulBusy = statefulSubmittingTakeId === take.id;
                  const surgicalDraft = surgicalDraftByTakeId[take.id] ?? '';
                  const surgicalThinking = surgicalThinkingByTakeId[take.id] ?? 'low';
                  const extendDraft = extendDraftByTakeId[take.id] ?? '';
                  const extendDuration = extendDurationByTakeId[take.id] ?? 5;
                  const drawerEditError =
                    statefulErrorSourceByTakeId[take.id] === 'drawer'
                      ? (statefulErrorByTakeId[take.id] ?? null)
                      : null;

                  return (
                    <article
                      key={take.id}
                      className={`rounded-2xl border bg-white p-4 space-y-3 transition-colors ${
                        take.is_winning_take
                          ? 'border-[#3B6E5C]/50 shadow-sm'
                          : isInspecting
                            ? 'border-[#191817]'
                            : 'border-[#E2DFD7]'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectedTakeId(take.id)}
                            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold tabular-nums transition-colors ${
                              isInspecting
                                ? 'bg-[#191817] text-[#FAF9F6]'
                                : 'bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                            }`}
                          >
                            <span>T{take.take_number}</span>
                            {isInspecting && <span>· Viewing</span>}
                          </button>

                          <span className="rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-1 text-[11px] font-semibold text-[#191817]">
                            {ODIN_PLATFORM_SPECS[take.platform_slug]?.targetModelLabel ??
                              take.platform_slug}
                          </span>

                          <span className="rounded-full bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-medium text-[#57534E]">
                            {resolveExecutionModeLabel(take)}
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                          >
                            {(take.status === 'queued' ||
                              take.status === 'rendering') && (
                              <Loader2
                                className="h-3 w-3 animate-spin"
                                aria-hidden="true"
                              />
                            )}
                            <span>{statusMeta.label}</span>
                          </span>

                          {take.is_winning_take && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                              <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                              <span>Winning Take</span>
                            </span>
                          )}

                          {isTakeVaulted && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                              <Cloud className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>
                                Vaulted on R2
                                {typeof take.r2_size_bytes === 'number' && take.r2_size_bytes > 0
                                  ? ` · ${formatR2VaultMegabytes(take.r2_size_bytes)}`
                                  : ''}
                              </span>
                            </span>
                          )}

                          {isTakePinned && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                              <Pin className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span>Pinned</span>
                            </span>
                          )}

                          {take.is_sequence_master_take && (() => {
                            const beatList = Array.isArray(take.beat_timecodes_json)
                              ? take.beat_timecodes_json
                              : [];
                            const coveredCount =
                              (Array.isArray(take.covered_shot_ids)
                                ? take.covered_shot_ids.length
                                : 0) || beatList.length;
                            const spanSec =
                              beatList.length > 0
                                ? beatList[beatList.length - 1]?.endSec ??
                                  take.duration_seconds ??
                                  0
                                : take.duration_seconds ?? 0;
                            return (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                                <Film className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>
                                  Sequence Master Spine
                                  {coveredCount > 0 ? ` · Covers ${coveredCount} Shot${coveredCount === 1 ? '' : 's'}` : ''}
                                  {spanSec > 0 ? ` · ${Number(spanSec).toFixed(1)}s` : ''}
                                </span>
                              </span>
                            );
                          })()}

                          {passLineageBadge && (
                            <span
                              className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                                passLineageBadge.isFreeOrLocal
                                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                  : 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
                              }`}
                            >
                              <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                              <span className="truncate">{passLineageBadge.label}</span>
                            </span>
                          )}

                          {hasLineage && parentLabel && (
                            <span
                              title={editInstructionText || undefined}
                              className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 py-1 text-[11px] font-semibold text-[#57534E]"
                            >
                              {isExtendChild ? (
                                <FastForward
                                  className="h-3 w-3 shrink-0 text-[#A63A22]"
                                  aria-hidden="true"
                                />
                              ) : (
                                <Wrench
                                  className="h-3 w-3 shrink-0 text-[#A63A22]"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="tabular-nums truncate">
                                {isExtendChild
                                  ? `Extended from ${parentLabel}`
                                  : `Edited from ${parentLabel}`}
                              </span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-2 text-[11px] font-medium tabular-nums text-[#6E6A63]">
                          {typeof take.duration_seconds === 'number' && (
                            <span>{take.duration_seconds}s</span>
                          )}
                          {take.billing_mode === 'spark_credits' &&
                          typeof take.spark_credits_charged === 'number' &&
                          take.spark_credits_charged > 0 ? (
                            <span className="inline-flex items-center gap-0.5 font-semibold text-[#191817]">
                              {formatSparkCredits(take.spark_credits_charged)} ⚡
                            </span>
                          ) : typeof take.estimated_cost_usd === 'number' ? (
                            <span>${take.estimated_cost_usd.toFixed(2)}</span>
                          ) : null}
                        </div>
                      </div>

                      {take.is_sequence_master_take &&
                        Array.isArray(take.beat_timecodes_json) &&
                        take.beat_timecodes_json.length > 0 && (
                          <div className="space-y-1.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                              Jump Preview to Beat Timecode
                            </p>
                            <div className="flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 min-w-0">
                              {take.beat_timecodes_json.map((beat) => {
                                const isActiveBeat =
                                  activeJumpBeat?.takeId === take.id &&
                                  Math.abs(activeJumpBeat.startSec - beat.startSec) < 0.05;
                                return (
                                  <button
                                    key={`${take.id}-${beat.shotId}-${beat.startSec}`}
                                    type="button"
                                    onClick={() => handleJumpToBeatTimecode(take, beat.startSec)}
                                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-xs font-semibold tabular-nums transition-colors ${
                                      isActiveBeat
                                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                        : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                                    }`}
                                  >
                                    <span>Sh. {String(beat.shotNumber).padStart(2, '0')}</span>
                                    <span
                                      className={
                                        isActiveBeat ? 'text-[#FAF9F6]/75' : 'text-[#57534E]'
                                      }
                                    >
                                      {Number(beat.startSec).toFixed(1)}s
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                      {hasLineage && editInstructionText.length > 0 && (
                        <p
                          title={editInstructionText}
                          className="text-[11px] leading-snug text-[#6E6A63] truncate"
                        >
                          <span className="font-semibold text-[#191817]">
                            {isExtendChild ? 'Extension:' : 'Surgery:'}
                          </span>{' '}
                          {editInstructionText}
                        </p>
                      )}

                      {isLocalComfyTake(take) && (() => {
                        const comfyMeta = getLocalComfyMeta(take);
                        return (
                          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-[11px] font-medium text-[#191817] tabular-nums">
                            {comfyMeta.outputLabel && <span>{comfyMeta.outputLabel}</span>}
                            {comfyMeta.gpuName && (
                              <span className="text-[#57534E]">· {comfyMeta.gpuName}</span>
                            )}
                            {comfyMeta.seedUsed && (
                              <span className="text-[#6E6A63]">
                                · Seed {comfyMeta.seedUsed}
                              </span>
                            )}
                            {comfyMeta.workflowSha256 && (
                              <span className="rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                                SHA {comfyMeta.workflowSha256.slice(0, 12)}
                              </span>
                            )}
                          </div>
                        );
                      })()}

                      {takeExpiry && (
                        <p
                          className={`text-[11px] font-medium tabular-nums ${
                            takeExpiry.expired ? 'text-[#A63A22]' : 'text-[#57534E]'
                          }`}
                        >
                          {takeExpiry.label}
                        </p>
                      )}

                      {take.status === 'failed' && (() => {
                        const takeErr = getNormalizedErrorForTake(take);
                        const isSparkTake = take.billing_mode === 'spark_credits';
                        const refundedAmt = refundedCreditsByTakeId[take.id] ?? null;
                        const webUrl = buildWebStudioOutUrl(
                          take.platform_slug,
                          seriesSlug,
                          creatorHandle
                        );
                        return (
                          <div className="rounded-xl border border-[#C84B31]/25 bg-[#FAF9F6] p-3 space-y-2.5">
                            <div className="flex items-start gap-2">
                              <AlertCircle
                                className="h-4 w-4 shrink-0 mt-0.5 text-[#A63A22]"
                                aria-hidden="true"
                              />
                              <div className="min-w-0 space-y-0.5">
                                <p className="text-xs font-semibold text-[#A63A22]">
                                  {isSparkTake ? 'Managed Render Failed' : takeErr.headline}
                                </p>
                                <p className="text-xs leading-relaxed text-[#6E6A63]">
                                  {take.error_message || takeErr.recoveryHint}
                                </p>
                              </div>
                            </div>
                            {isSparkTake && (refundedAmt !== null || (take.spark_credits_charged ?? 0) > 0) && (
                              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>
                                  {refundedAmt !== null
                                    ? `${formatSparkCredits(refundedAmt)} ⚡ automatically returned to your wallet`
                                    : 'Held Spark credits release automatically on failed renders'}
                                </span>
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                              {isSparkTake ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSparkRequiredHint(null);
                                    setSparkModalOpen(true);
                                  }}
                                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                                >
                                  <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Spark Wallet</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={onOpenByokVault}
                                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                                >
                                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Verify Key</span>
                                </button>
                              )}
                              {(take.execution_mode === 'byok_api' || isSparkTake) && (
                                <button
                                  type="button"
                                  disabled={pollingStatus}
                                  onClick={() => void pollActiveTakes([take])}
                                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                                >
                                  <RefreshCw
                                    className={`h-3.5 w-3.5 ${pollingStatus ? 'animate-spin' : ''}`}
                                    aria-hidden="true"
                                  />
                                  <span>Re-check Status</span>
                                </button>
                              )}
                              <a
                                href={webUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                              >
                                <span>Open Web Studio ↗</span>
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                              </a>
                            </div>
                          </div>
                        );
                      })()}

                      {/* Odin Watch Take — Multimodal Video Autopsy */}
                      {canWatchTake(take) && (() => {
                        const isWatchingThis = watchingTakeId === take.id;
                        const isBenchmarkOpen = Boolean(watchBenchmarkOpenByTakeId[take.id]);
                        const benchmarkValue = watchBenchmarkUrlByTakeId[take.id] ?? '';
                        const benchmarkError = watchBenchmarkErrorByTakeId[take.id] ?? null;
                        const takeWatchError = watchErrorByTakeId[take.id] ?? null;
                        const takeAutopsy = autopsyByTakeId[take.id] ?? null;
                        const takeVerdictMeta = takeAutopsy
                          ? (AUTOPSY_VERDICT_META[takeAutopsy.verdict] ??
                              AUTOPSY_VERDICT_META.needs_tweak)
                          : null;

                        return (
                          <div className="min-w-0 space-y-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={Boolean(watchingTakeId)}
                                onClick={() => void handleWatchTake(take)}
                                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                              >
                                {isWatchingThis ? (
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
                                  {isWatchingThis ? 'Watching Take…' : 'Odin Watch Take'}
                                </span>
                                {!isWatchingThis && (
                                  <span className="rounded-full bg-[#FAF9F6]/15 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#FAF9F6]">
                                    {odinWatchRailLabel}
                                  </span>
                                )}
                              </button>

                              <button
                                type="button"
                                aria-expanded={isBenchmarkOpen}
                                onClick={() =>
                                  setWatchBenchmarkOpenByTakeId((prev) => ({
                                    ...prev,
                                    [take.id]: !prev[take.id],
                                  }))
                                }
                                className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3 py-2 text-left text-xs font-semibold text-[#57534E] transition-colors hover:bg-[#ECE9E1] hover:text-[#191817]"
                              >
                                <Link2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Compare Against Reference YouTube URL</span>
                              </button>
                            </div>

                            {isBenchmarkOpen && (
                              <label className="block min-w-0 space-y-1">
                                <span className="block text-[11px] font-medium text-[#6E6A63]">
                                  Optional reference YouTube link (watch?v= or youtu.be/)
                                </span>
                                <input
                                  type="url"
                                  value={benchmarkValue}
                                  onChange={(e) => {
                                    const nextVal = e.target.value;
                                    setWatchBenchmarkUrlByTakeId((prev) => ({
                                      ...prev,
                                      [take.id]: nextVal,
                                    }));
                                    if (benchmarkError) {
                                      const trimmed = nextVal.trim();
                                      if (!trimmed || validateOdinBenchmarkYoutubeUrl(trimmed)) {
                                        setWatchBenchmarkErrorByTakeId((prev) => {
                                          const next = { ...prev };
                                          delete next[take.id];
                                          return next;
                                        });
                                      }
                                    }
                                  }}
                                  placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                                />
                                {benchmarkError && (
                                  <p role="alert" className="text-[11px] font-medium text-[#A63A22] break-words">
                                    {benchmarkError}
                                  </p>
                                )}
                              </label>
                            )}

                            {takeWatchError && !isInspecting && (
                              <p role="alert" className="text-xs font-medium text-[#A63A22] break-words">
                                {takeWatchError}
                              </p>
                            )}

                            {takeAutopsy && takeVerdictMeta && !isInspecting && (() => {
                              const takeIsCacheHit = Boolean(
                                watchCacheMetaByTakeId[take.id]?.cacheHit
                              );
                              return (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-white px-3 py-2 text-xs">
                                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                    {takeIsCacheHit && (
                                      <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#3B6E5C]">
                                        Cached · 0 ⚡
                                      </span>
                                    )}
                                    <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#191817]">
                                      {Math.round(takeAutopsy.alignmentScore)}/100
                                    </span>
                                    <span
                                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${takeVerdictMeta.className}`}
                                    >
                                      {takeVerdictMeta.label}
                                    </span>
                                    {takeAutopsy.spawnedRune && (
                                      <span
                                        className={`text-[11px] font-medium truncate ${
                                          takeAutopsy.spawnedRune.status === 'active'
                                            ? 'text-[#3B6E5C]'
                                            : 'text-[#A63A22]'
                                        }`}
                                      >
                                        {takeAutopsy.spawnedRune.status === 'active'
                                          ? 'Rune learned'
                                          : 'Rune quarantined'}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {takeIsCacheHit && (
                                      <button
                                        type="button"
                                        disabled={Boolean(watchingTakeId)}
                                        onClick={() =>
                                          void handleWatchTake(take, { forceRewatch: true })
                                        }
                                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-[11px] font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-55"
                                      >
                                        {isWatchingThis ? (
                                          <Loader2
                                            className="h-3 w-3 shrink-0 animate-spin"
                                            aria-hidden="true"
                                          />
                                        ) : (
                                          <RefreshCw
                                            className="h-3 w-3 shrink-0"
                                            aria-hidden="true"
                                          />
                                        )}
                                        <span>Re-Watch Fresh</span>
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setInspectedTakeId(take.id)}
                                      className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-[11px] font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
                                    >
                                      View Autopsy
                                    </button>
                                    {onAskOdin && (
                                      <button
                                        type="button"
                                        data-testid={`take-bin-ask-odin-${take.id}`}
                                        onClick={() =>
                                          onAskOdin({
                                            shotId: shot?.id ?? null,
                                            takeId: take.id,
                                          })
                                        }
                                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-[11px] font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
                                      >
                                        <MessageSquare
                                          className="h-3.5 w-3.5 shrink-0 text-[#A63A22]"
                                          aria-hidden="true"
                                        />
                                        <span>Ask Odin</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              );
                            })()}
                          </div>
                        );
                      })()}

                      {/* Human Selection Rationale for USCO Provenance */}
                      <div className="space-y-2">
                        <label className="block space-y-1">
                          <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                            Why I selected this take (USCO Human Authorship Log)
                          </span>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              type="text"
                              value={draftRationale}
                              onChange={(e) =>
                                setRationaleDrafts((prev) => ({
                                  ...prev,
                                  [take.id]: e.target.value,
                                }))
                              }
                              placeholder="Document framing accuracy, actor expression, lighting match, or trim intent..."
                              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                            />
                            {rationaleChanged && (
                              <button
                                type="button"
                                disabled={isMutating}
                                onClick={() => void handleSaveTakeRationale(take)}
                                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
                              >
                                Save Note
                              </button>
                            )}
                          </div>
                        </label>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <button
                            type="button"
                            disabled={isMutating}
                            onClick={() => void handleCrownWinningTake(take)}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors disabled:opacity-50 ${
                              take.is_winning_take
                                ? 'border border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                                : 'bg-[#191817] text-[#FAF9F6] hover:opacity-90'
                            }`}
                          >
                            <Star
                              className={`h-3.5 w-3.5 ${take.is_winning_take ? 'fill-current' : ''}`}
                              aria-hidden="true"
                            />
                            <span>
                              {take.is_winning_take
                                ? 'Crowned Winning Take'
                                : '★ Crown Winning Take'}
                            </span>
                          </button>

                          {take.status === 'succeeded' &&
                            !isTakeExternalEmbed &&
                            !isTakeVaulted &&
                            isTakeServerUuid && (
                            <button
                              type="button"
                              disabled={isSyncingThisTake || Boolean(replacingTakeId)}
                              onClick={() => void handleSyncTakeToR2(take)}
                              className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 text-xs font-semibold text-[#3B6E5C] transition-colors hover:bg-[#D8E7DF] disabled:opacity-55"
                            >
                              {isSyncingThisTake ? (
                                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                              ) : (
                                <Cloud className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>{isSyncingThisTake ? 'Saving…' : 'Save to R2'}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={Boolean(replacingTakeId) || isSyncingThisTake}
                            onClick={() => {
                              pendingReplaceTakeRef.current = take;
                              setVaultErrorByTakeId((prev) => {
                                if (!prev[take.id]) return prev;
                                const next = { ...prev };
                                delete next[take.id];
                                return next;
                              });
                              replaceFileInputRef.current?.click();
                            }}
                            className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:opacity-55 tabular-nums"
                          >
                            {isReplacingThisTake ? (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#C84B31]" aria-hidden="true" />
                            ) : (
                              <Upload className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                            )}
                            <span>{replaceTakeLabel}</span>
                          </button>

                          {isTakeServerUuid && (
                            <button
                              type="button"
                              aria-pressed={isTakePinned}
                              disabled={isPinningThisTake}
                              onClick={() => void handleTogglePinTake(take)}
                              className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors disabled:opacity-55 ${
                                isTakePinned
                                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C] hover:bg-[#D8E7DF]'
                                  : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                              }`}
                            >
                              {isPinningThisTake ? (
                                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                              ) : (
                                <Pin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              )}
                              <span>{isTakePinned ? 'Pinned' : 'Pin'}</span>
                            </button>
                          )}

                          {isStatefulEligible && (
                            <>
                              <button
                                type="button"
                                aria-label={`Surgical Edit Take T${take.take_number}`}
                                aria-expanded={isSurgicalOpen}
                                onClick={() =>
                                  setOpenSurgeryDrawer((prev) =>
                                    prev?.takeId === take.id &&
                                    prev.mode === 'surgical_edit'
                                      ? null
                                      : { takeId: take.id, mode: 'surgical_edit' }
                                  )
                                }
                                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                                  isSurgicalOpen
                                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                    : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                                }`}
                              >
                                <Wrench
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    isSurgicalOpen
                                      ? 'text-[#FAF9F6]'
                                      : 'text-[#A63A22]'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span>Surgical Edit</span>
                              </button>

                              <button
                                type="button"
                                aria-label={`Extend Take T${take.take_number} (+3s to 10s)`}
                                aria-expanded={isExtendOpen}
                                onClick={() =>
                                  setOpenSurgeryDrawer((prev) =>
                                    prev?.takeId === take.id && prev.mode === 'extend'
                                      ? null
                                      : { takeId: take.id, mode: 'extend' }
                                  )
                                }
                                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                                  isExtendOpen
                                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                    : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                                }`}
                              >
                                <Plus
                                  className={`h-3.5 w-3.5 shrink-0 ${
                                    isExtendOpen
                                      ? 'text-[#FAF9F6]'
                                      : 'text-[#3B6E5C]'
                                  }`}
                                  aria-hidden="true"
                                />
                                <span className="sm:hidden">Extend</span>
                                <span className="hidden sm:inline">
                                  Extend (+3s–10s)
                                </span>
                              </button>
                            </>
                          )}
                          {onAskOdin && !autopsyByTakeId[take.id] && (
                            <button
                              type="button"
                              data-testid={`take-bin-ask-odin-${take.id}`}
                              onClick={() =>
                                onAskOdin({
                                  shotId: shot?.id ?? null,
                                  takeId: take.id,
                                })
                              }
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
                            >
                              <MessageSquare
                                className="h-3.5 w-3.5 shrink-0 text-[#A63A22]"
                                aria-hidden="true"
                              />
                              <span>Ask Odin</span>
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={isMutating}
                          onClick={() => void handleDeleteTake(take)}
                          aria-label={`Delete Take T${take.take_number}`}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#6E6A63] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#A63A22] disabled:opacity-50 transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      </div>

                      {takeVaultError && (
                        <p
                          role="alert"
                          className="rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-2 text-xs font-medium text-[#9F2E1A] break-words"
                        >
                          {takeVaultError}
                        </p>
                      )}

                      {/* Inline Stateful Surgical Edit Drawer */}
                      {isStatefulEligible && isSurgicalOpen && (
                        <div className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-3">
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <Wrench
                                className="h-4 w-4 shrink-0 text-[#A63A22]"
                                aria-hidden="true"
                              />
                              <h4 className="font-serif text-sm font-medium text-[#191817] break-words">
                                Keep this exact clip, only fix…
                              </h4>
                            </div>
                            <button
                              type="button"
                              aria-label="Close Surgical Edit panel"
                              onClick={() => setOpenSurgeryDrawer(null)}
                              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                            {SURGICAL_QUICK_FIX_CHIPS.map((chip) => {
                              const isSelected =
                                surgicalDraft.trim() === chip.prompt;
                              return (
                                <button
                                  key={chip.label}
                                  type="button"
                                  onClick={() =>
                                    setSurgicalDraftByTakeId((prev) => ({
                                      ...prev,
                                      [take.id]: chip.prompt,
                                    }))
                                  }
                                  className={`min-h-[44px] w-full min-w-0 rounded-xl border px-3 py-2 text-left text-xs font-semibold transition-colors ${
                                    isSelected
                                      ? 'border-[#C84B31] bg-[#FBF1EE] text-[#191817]'
                                      : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                                  }`}
                                >
                                  {chip.label}
                                </button>
                              );
                            })}
                          </div>

                          <label className="block space-y-1 min-w-0">
                            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                              Repair Instruction
                            </span>
                            <textarea
                              rows={3}
                              value={surgicalDraft}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                setSurgicalDraftByTakeId((prev) => ({
                                  ...prev,
                                  [take.id]: nextVal,
                                }));
                              }}
                              placeholder="Describe only what should change while keeping framing, faces, and timing locked…"
                              className="min-h-[88px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 py-2.5 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                            />
                          </label>

                          <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                            <div
                              role="radiogroup"
                              aria-label={`Thinking level for Take T${take.take_number} surgical edit`}
                              className="flex flex-wrap items-center gap-1.5"
                            >
                              <span className="text-[11px] font-semibold text-[#6E6A63] mr-0.5">
                                Thinking:
                              </span>
                              <button
                                type="button"
                                role="radio"
                                aria-checked={surgicalThinking === 'low'}
                                onClick={() =>
                                  setSurgicalThinkingByTakeId((prev) => ({
                                    ...prev,
                                    [take.id]: 'low',
                                  }))
                                }
                                className={`inline-flex min-h-[44px] items-center rounded-full border px-3 text-xs font-semibold transition-colors ${
                                  surgicalThinking === 'low'
                                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                    : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                                }`}
                              >
                                Standard
                              </button>
                              <button
                                type="button"
                                role="radio"
                                aria-checked={surgicalThinking === 'high'}
                                onClick={() =>
                                  setSurgicalThinkingByTakeId((prev) => ({
                                    ...prev,
                                    [take.id]: 'high',
                                  }))
                                }
                                className={`inline-flex min-h-[44px] items-center rounded-full border px-3 text-xs font-semibold transition-colors ${
                                  surgicalThinking === 'high'
                                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                    : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                                }`}
                              >
                                High Physics
                              </button>
                            </div>

                            <button
                              type="button"
                              disabled={
                                isStatefulBusy ||
                                Boolean(statefulSubmittingTakeId) ||
                                surgicalDraft.trim().length === 0
                              }
                              onClick={() =>
                                void handleStatefulEditDispatch({
                                  parentTake: take,
                                  editMode: 'surgical_edit',
                                  editInstruction: surgicalDraft,
                                  thinkingLevel: surgicalThinking,
                                  source: 'drawer',
                                })
                              }
                              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55"
                            >
                              {isStatefulBusy &&
                              statefulSubmittingSource === 'drawer' ? (
                                <>
                                  <Loader2
                                    className="h-3.5 w-3.5 shrink-0 animate-spin text-[#A63A22]"
                                    aria-hidden="true"
                                  />
                                  <span>Dispatching Surgery…</span>
                                </>
                              ) : (
                                <>
                                  <Wrench
                                    className="h-3.5 w-3.5 shrink-0 text-[#A63A22]"
                                    aria-hidden="true"
                                  />
                                  <span>Dispatch Surgical Edit</span>
                                </>
                              )}
                            </button>
                          </div>

                          {drawerEditError && (
                            <p
                              role="alert"
                              className="rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-2 text-xs font-medium text-[#A63A22] break-words"
                            >
                              {drawerEditError}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Inline Stateful Extend Drawer */}
                      {isStatefulEligible && isExtendOpen && (
                        <div className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-3">
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <FastForward
                                className="h-4 w-4 shrink-0 text-[#3B6E5C]"
                                aria-hidden="true"
                              />
                              <h4 className="font-serif text-sm font-medium text-[#191817] break-words">
                                Continue from final frame into…
                              </h4>
                            </div>
                            <button
                              type="button"
                              aria-label="Close Extend panel"
                              onClick={() => setOpenSurgeryDrawer(null)}
                              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center -my-2 -mr-2 rounded-full text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors"
                            >
                              <X className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>

                          <div
                            role="radiogroup"
                            aria-label={`Extension duration for Take T${take.take_number}`}
                            className="flex flex-wrap items-center gap-2 min-w-0"
                          >
                            {EXTEND_DURATION_OPTIONS.map((sec) => {
                              const isSelected = extendDuration === sec;
                              return (
                                <button
                                  key={sec}
                                  type="button"
                                  role="radio"
                                  aria-checked={isSelected}
                                  onClick={() =>
                                    setExtendDurationByTakeId((prev) => ({
                                      ...prev,
                                      [take.id]: sec,
                                    }))
                                  }
                                  className={`inline-flex min-h-[44px] min-w-[54px] items-center justify-center rounded-full border px-4 text-xs font-semibold tabular-nums transition-colors ${
                                    isSelected
                                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                      : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                                  }`}
                                >
                                  +{sec}s
                                </button>
                              );
                            })}
                          </div>

                          <label className="block space-y-1 min-w-0">
                            <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                              Continuation Directive
                            </span>
                            <textarea
                              rows={3}
                              value={extendDraft}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                setExtendDraftByTakeId((prev) => ({
                                  ...prev,
                                  [take.id]: nextVal,
                                }));
                              }}
                              placeholder="Describe the camera move, action beat, and ambient audio flowing smoothly from the last frame…"
                              className="min-h-[88px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 py-2.5 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                            />
                          </label>

                          <div className="flex flex-wrap items-center justify-end gap-2 min-w-0">
                            <button
                              type="button"
                              disabled={
                                isStatefulBusy ||
                                Boolean(statefulSubmittingTakeId) ||
                                extendDraft.trim().length === 0
                              }
                              onClick={() =>
                                void handleStatefulEditDispatch({
                                  parentTake: take,
                                  editMode: 'extend',
                                  editInstruction: extendDraft,
                                  durationSeconds: extendDuration,
                                  source: 'drawer',
                                })
                              }
                              className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-55 tabular-nums"
                            >
                              {isStatefulBusy &&
                              statefulSubmittingSource === 'drawer' ? (
                                <>
                                  <Loader2
                                    className="h-3.5 w-3.5 shrink-0 animate-spin text-[#A63A22]"
                                    aria-hidden="true"
                                  />
                                  <span>Dispatching Extension…</span>
                                </>
                              ) : (
                                <>
                                  <FastForward
                                    className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                                    aria-hidden="true"
                                  />
                                  <span>Extend Take (+{extendDuration}s)</span>
                                </>
                              )}
                            </button>
                          </div>

                          {drawerEditError && (
                            <p
                              role="alert"
                              className="rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-2 text-xs font-medium text-[#A63A22] break-words"
                            >
                              {drawerEditError}
                            </p>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          )}
        </div>
      </div>

      {!onOpenComfyBridge && internalComfyOpen && (
        <ComfyBridgeModal
          isOpen={internalComfyOpen}
          onClose={() => setInternalComfyOpen(false)}
          seriesId={seriesId}
          activeShot={shot}
          characters={shotWorldContext.characters}
          location={shotWorldContext.location}
          lensLut={shotWorldContext.lensLut}
          defaultAspectRatio={shot.aspect_ratio}
          canDispatchLocalGpu={Boolean(canDispatchLocalComfy)}
          onLogComfyTakeToShot={async (payload) => {
            await persistLocalComfyTake({
              compiledPrompt: payload.compiledPrompt,
              workflowSha256: payload.workflowSha256,
              gpuName: payload.gpuName,
              seedUsed: payload.seed,
              outputLabel: payload.artifactSummary,
              checkpointName: payload.checkpointName,
              selectionRationale: `${payload.artifactSummary} · ${payload.gpuName} (seed ${payload.seed})`,
              previewMediaUrl: payload.previewMediaUrl,
            });
          }}
        />
      )}
      {sparkModalOpen && (
        <SparkTopUpModal
          isOpen={sparkModalOpen}
          onClose={() => {
            setSparkModalOpen(false);
            setSparkRequiredHint(null);
          }}
          onOpenByokVault={onOpenByokVault}
          requiredCreditsHint={sparkRequiredHint}
        />
      )}
    </div>
  );
}
