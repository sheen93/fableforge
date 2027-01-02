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
  ArrowUpRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  Palette,
  Pin,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import { canDispatchLocalGpu as checkCanDispatchLocalGpu } from '@/lib/constants/classes';
import {
  ARMORY_STYLE_GROUPS,
  BUILTIN_ARMORY_STYLE_GALLERY,
  type ArmoryStyleGroup,
  type ArmoryStylePreset,
} from '@/lib/forge/armory-style-gallery';
import {
  BIFROST_ENGINE_CATALOG,
  FAL_HUB_UNLOCKED_ENGINES,
  RUNWARE_HUB_UNLOCKED_ENGINES,
  isValidSeedanceEndpointId,
  resolveEffectiveEngineConnections,
  sanitizeByokProviderConfig,
} from '@/lib/forge/bifrost-engines';
import {
  formatSparkCredits,
  WELCOME_SPARK_GRANT,
} from '@/lib/forge/spark-credit-pricing';
import { useSparkWallet } from '@/lib/forge/use-spark-wallet';
import { validateComfyEndpointUrl } from '@/lib/forge/comfy-bridge-protocol';
import {
  BYOK_UPDATED_EVENT,
  COMFY_STATUS_EVENT,
  dispatchByokUpdatedEvent,
  getDeviceByokKey,
  maskApiKeyHint,
  readBifrostRoutingPreference,
  readDeviceByokVault,
  removeDeviceByokKey,
  saveDeviceByokKey,
  updateDeviceByokMeta,
  validateProviderKeyFormat,
  writeBifrostRoutingPreference,
  type ComfyStatusEventDetail,
} from '@/lib/storage/byok-vault';
import {
  DEFAULT_COMFY_ENDPOINT,
  readComfyEndpointUrl,
} from '@/lib/storage/comfy-bridge-storage';
import type {
  MakerToolkitCategory,
  MakerToolkitItem,
} from '@/lib/types/phase4-bounties-maker.types';
import type {
  BifrostEngineCardDescriptor,
  BifrostHealthStatus,
  BifrostKeyVerifyResult,
  BifrostRoutingPreference,
  ByokConnectionRecord,
  ByokProviderConfig,
  ByokProviderSlug,
  ByokStorageMode,
  DeviceByokEntry,
  SeedanceRegion,
  SeedanceVariant,
  VideoPlatformSlug,
} from '@/lib/types/phase6-odin-bridge.types';
import type { ComfySystemStats } from '@/lib/types/phase7-comfy-xray.types';
import type {
  ForgeToolkitRackProps,
  ToolkitCategoryFilter,
} from '@/lib/types/phase11-ultimate-forge-ui.types';
import type { SparkLedgerEntryType } from '@/lib/types/spark-credits.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const SPARK_LEDGER_ENTRY_LABELS: Record<SparkLedgerEntryType, string> = {
  welcome_grant: 'Welcome Grant',
  pack_purchase: 'Pack Purchase',
  pack_refund: 'Pack Refund',
  render_hold: 'In-Flight Hold',
  render_settle: 'Render Settled',
  render_release: 'Auto-Refund',
  curator_grant: 'Curator Grant',
};

function formatSparkLedgerTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '';
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const ByokProviderVaultModal = dynamic(
  () =>
    import('@/components/maker/ByokProviderVaultModal').then(
      (m) => m.ByokProviderVaultModal
    ),
  { ssr: false }
);

const ComfyBridgeModal = dynamic(
  () =>
    import('@/components/studio/forge/comfy/ComfyBridgeModal').then(
      (m) => m.ComfyBridgeModal
    ),
  { ssr: false }
);

const SparkTopUpModal = dynamic(
  () =>
    import('@/components/maker/SparkTopUpModal').then(
      (m) => m.SparkTopUpModal
    ),
  { ssr: false }
);

const LOCAL_TOOLKIT_STORAGE_KEY = 'fableforge_maker_toolkit_v1';

type BifrostEngineFilter = 'all' | 'ready' | 'direct_api' | 'local_gpu';

interface BifrostVerifyFeedback {
  status: BifrostHealthStatus;
  latencyMs: number;
  message: string;
  unlockedEngines: VideoPlatformSlug[];
  verifiedAt?: string;
}

interface ByokGetResponse {
  ok?: boolean;
  cloudEncryptionAvailable?: boolean;
  connections?: ByokConnectionRecord[];
}

interface ByokMutationResponse {
  ok?: boolean;
  persistedToServer?: boolean;
  migration0006Required?: boolean;
  migration0012Required?: boolean;
  fallbackMode?: string;
  connection?: ByokConnectionRecord;
  error?: string;
}

const VERTEX_GCP_LOCATION_OPTIONS = [
  'us-central1',
  'us-east4',
  'us-west1',
  'europe-west4',
  'asia-northeast1',
] as const;

function extractGcpProjectId(rawJson: string): string | undefined {
  const clean = rawJson.trim();
  if (!clean.startsWith('{')) return undefined;
  try {
    const parsed = JSON.parse(clean) as Record<string, unknown>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed) &&
      typeof parsed.project_id === 'string'
    ) {
      const proj = parsed.project_id.trim();
      return proj ? proj.slice(0, 80) : undefined;
    }
  } catch (err) {
    void err;
  }
  return undefined;
}

const BIFROST_FILTER_PILLS: ReadonlyArray<{
  key: BifrostEngineFilter;
  label: string;
}> = [
  { key: 'all', label: 'All Engines' },
  { key: 'ready', label: 'Ready Now' },
  { key: 'direct_api', label: 'Direct API' },
  { key: 'local_gpu', label: 'Local GPU' },
];

const ROUTING_PREFERENCE_OPTIONS: ReadonlyArray<{
  value: BifrostRoutingPreference;
  label: string;
}> = [
  { value: 'odin_auto_connected', label: 'Odin Auto-Pick (Connected)' },
  { value: 'seedance', label: 'Seedance' },
  { value: 'veo', label: 'Gemini Omni' },
  { value: 'kling', label: 'Kling' },
  { value: 'higgsfield', label: 'Higgsfield' },
  { value: 'luma', label: 'Luma Ray' },
  { value: 'runway', label: 'Runway' },
  { value: 'hailuo', label: 'Hailuo & Wan' },
];

const ENGINE_SHORT_NAME_MAP: Partial<Record<VideoPlatformSlug, string>> =
  BIFROST_ENGINE_CATALOG.reduce<Partial<Record<VideoPlatformSlug, string>>>(
    (acc, engine) => {
      acc[engine.platform] = engine.shortName;
      return acc;
    },
    {}
  );

function buildAffiliateStudioHref(
  toolSlug: string,
  creatorHandle?: string | null
): string {
  const params = new URLSearchParams({ tool: toolSlug });
  if (creatorHandle?.trim()) {
    params.set('creator', creatorHandle.trim());
  }
  return `/api/out?${params.toString()}`;
}

function getBifrostHealthBadgeMeta(
  status: BifrostHealthStatus,
  latencyMs?: number | null
): { label: string; className: string } {
  if (status === 'verified') {
    return {
      label:
        typeof latencyMs === 'number' && Number.isFinite(latencyMs) && latencyMs >= 0
          ? `Verified · ${Math.round(latencyMs)}ms`
          : 'Verified',
      className: 'bg-[#E6EFEA] text-[#3B6E5C]',
    };
  }
  if (status === 'invalid_key') {
    return {
      label: 'Invalid Key',
      className: 'bg-[#F9ECE8] text-[#A63A22]',
    };
  }
  if (status === 'quota_exceeded') {
    return {
      label: 'Quota Exceeded',
      className: 'bg-[#F9ECE8] text-[#A63A22]',
    };
  }
  return {
    label: 'Unreachable',
    className: 'bg-[#F9ECE8] text-[#A63A22]',
  };
}

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch (err) {
    console.warn('[ForgeToolkitRack] Failed parsing JSON response:', err);
    return null;
  }
}

const CATEGORY_FILTER_PILLS: ReadonlyArray<{
  key: ToolkitCategoryFilter;
  label: string;
}> = [
  { key: 'all', label: 'All' },
  { key: 'video', label: 'Video' },
  { key: 'image_lora', label: 'Image & LoRA' },
  { key: 'voice_sfx', label: 'Voice & SFX' },
  { key: 'presets', label: 'Presets' },
];

const CATEGORY_SHORT_LABELS: Record<MakerToolkitCategory, string> = {
  video_model: 'Video',
  image_model: 'Image',
  lora_checkpoint: 'LoRA · Comfy',
  audio_voice: 'Voice & SFX',
  editing_nle: 'Editing',
  prompt_preset: 'Preset',
};

const CATEGORY_SELECT_OPTIONS: ReadonlyArray<{
  value: MakerToolkitCategory;
  label: string;
}> = [
  { value: 'video_model', label: 'Video Model' },
  { value: 'image_model', label: 'Image Model' },
  { value: 'lora_checkpoint', label: 'LoRA / ComfyUI' },
  { value: 'audio_voice', label: 'Voice & SFX' },
  { value: 'editing_nle', label: 'Editing & NLE' },
  { value: 'prompt_preset', label: 'Prompt Preset' },
];

interface QuickAddStackItem {
  chipLabel: string;
  tool_name: string;
  category: MakerToolkitCategory;
  tool_slug: string;
  aliases: ReadonlyArray<string>;
  external_url: string;
  default_notes: string;
}

const QUICK_ADD_STACK: ReadonlyArray<QuickAddStackItem> = [
  {
    chipLabel: 'Kling',
    tool_name: AFFILIATE_TOOLS.kling?.name ?? 'Kling AI',
    category: 'video_model',
    tool_slug: 'kling',
    aliases: ['kling', 'kling-1-6', 'kling ai'],
    external_url: AFFILIATE_TOOLS.kling?.baseUrl ?? 'https://klingai.com/',
    default_notes:
      'Kling cinema image-to-video, motion brush trajectories, and multi-element continuity.',
  },
  {
    chipLabel: 'Higgsfield',
    tool_name: AFFILIATE_TOOLS.higgsfield?.name ?? 'Higgsfield Cinema Studio',
    category: 'video_model',
    tool_slug: 'higgsfield',
    aliases: ['higgsfield', 'higgsfield cinema studio'],
    external_url: AFFILIATE_TOOLS.higgsfield?.baseUrl ?? 'https://higgsfield.ai/',
    default_notes:
      'Cinema Studio lens stock, aperture control, and physical camera rig choreography.',
  },
  {
    chipLabel: 'Veo',
    tool_name: AFFILIATE_TOOLS.veo?.name ?? 'Google Veo / Flow',
    category: 'video_model',
    tool_slug: 'veo',
    aliases: ['veo', 'veo-3', 'google veo', 'google veo / flow', 'flow'],
    external_url:
      AFFILIATE_TOOLS.veo?.baseUrl ?? 'https://labs.google/fx/tools/flow',
    default_notes:
      'Veo native quoted dialogue, foley ambience, and Flow scene ingredient continuity.',
  },
  {
    chipLabel: 'Runway',
    tool_name: AFFILIATE_TOOLS.runway?.name ?? 'Runway',
    category: 'video_model',
    tool_slug: 'runway',
    aliases: ['runway', 'runwayml'],
    external_url: AFFILIATE_TOOLS.runway?.baseUrl ?? 'https://runwayml.com/',
    default_notes:
      'Gen-4 expressive character acting, director camera motion, and Act-One performance.',
  },
  {
    chipLabel: 'Luma',
    tool_name: AFFILIATE_TOOLS.luma?.name ?? 'Luma Dream Machine',
    category: 'video_model',
    tool_slug: 'luma',
    aliases: ['luma', 'luma dream machine'],
    external_url:
      AFFILIATE_TOOLS.luma?.baseUrl ?? 'https://lumalabs.ai/dream-machine',
    default_notes:
      'Start-and-end keyframe interpolation for seamless match-cut transitions.',
  },
  {
    chipLabel: 'ComfyUI',
    tool_name: 'ComfyUI',
    category: 'lora_checkpoint',
    tool_slug: 'comfyui',
    aliases: ['comfyui', 'comfyui / flux local'],
    external_url: AFFILIATE_TOOLS.comfyui?.baseUrl ?? 'https://www.comfy.org/',
    default_notes:
      'Local node-graph workflow — export API .json or parse PNG metadata directly into shots.',
  },
  {
    chipLabel: 'Flux',
    tool_name: 'Flux',
    category: 'image_model',
    tool_slug: 'flux',
    aliases: ['flux'],
    external_url: 'https://blackforestlabs.ai/',
    default_notes:
      'Photorealistic keyframe plates, character turnarounds, and locked LoRA lookdev stills.',
  },
  {
    chipLabel: 'ElevenLabs',
    tool_name: AFFILIATE_TOOLS.elevenlabs?.name ?? 'ElevenLabs',
    category: 'audio_voice',
    tool_slug: 'elevenlabs',
    aliases: ['elevenlabs', 'eleven labs'],
    external_url: AFFILIATE_TOOLS.elevenlabs?.baseUrl ?? 'https://elevenlabs.io/',
    default_notes:
      'Character voice performances, room-tone foley beds, and directional sound cues.',
  },
];

const STARTER_PRESETS: ReadonlyArray<MakerToolkitItem> = [
  {
    id: 'starter-anamorphic-night',
    tool_name: 'Anamorphic 35mm Night',
    category: 'video_model',
    tool_slug: 'higgsfield',
    external_url: AFFILIATE_TOOLS.higgsfield?.baseUrl ?? 'https://higgsfield.ai/',
    preset_notes:
      '35mm anamorphic lens, subtle halation on sodium streetlights, wet asphalt reflections, slow dolly push-in at 24fps, natural film grain.',
    is_pinned: false,
    created_at: '2026-01-01T00:00:00.000Z',
    source: 'local',
  },
  {
    id: 'starter-dialogue-closeup',
    tool_name: 'Dialogue Close-Up',
    category: 'video_model',
    tool_slug: 'veo',
    external_url:
      AFFILIATE_TOOLS.veo?.baseUrl ?? 'https://labs.google/fx/tools/flow',
    preset_notes:
      '85mm shallow depth close-up, steady locked-off tripod, quiet interior room tone, crisp lip sync for quoted dialogue with subtle eye-line shift.',
    is_pinned: false,
    created_at: '2026-01-01T00:00:00.000Z',
    source: 'local',
  },
  {
    id: 'starter-character-lookbook',
    tool_name: 'Character Seed Lookbook',
    category: 'image_model',
    tool_slug: 'flux',
    external_url: 'https://blackforestlabs.ai/',
    preset_notes:
      'Three-quarter portrait reference sheet, neutral warm gallery backdrop, soft diffused key light, locked wardrobe texture and facial proportions. --seed 448102',
    is_pinned: false,
    created_at: '2026-01-01T00:00:00.000Z',
    source: 'local',
  },
  {
    id: 'starter-foley-bed',
    tool_name: 'Foley & Rain Bed',
    category: 'audio_voice',
    tool_slug: 'elevenlabs',
    external_url: AFFILIATE_TOOLS.elevenlabs?.baseUrl ?? 'https://elevenlabs.io/',
    preset_notes:
      'Layered soft rain tapping slate glass, distant muffled harbor horn, subtle analog tape hiss room tone, warm natural stereo width.',
    is_pinned: false,
    created_at: '2026-01-01T00:00:00.000Z',
    source: 'local',
  },
];

function isToolkitCategory(value: unknown): value is MakerToolkitCategory {
  return (
    value === 'video_model' ||
    value === 'image_model' ||
    value === 'audio_voice' ||
    value === 'editing_nle' ||
    value === 'lora_checkpoint' ||
    value === 'prompt_preset'
  );
}

function matchesCategoryFilter(
  category: MakerToolkitCategory,
  filter: ToolkitCategoryFilter
): boolean {
  if (filter === 'all') return true;
  if (filter === 'video') return category === 'video_model';
  if (filter === 'image_lora') {
    return category === 'image_model' || category === 'lora_checkpoint';
  }
  if (filter === 'voice_sfx') return category === 'audio_voice';
  return category === 'prompt_preset' || category === 'editing_nle';
}

function readLocalToolkitItems(): MakerToolkitItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_TOOLKIT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const items: MakerToolkitItem[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'object' || entry === null) continue;
      const obj = entry as Record<string, unknown>;
      if (
        typeof obj.id !== 'string' ||
        typeof obj.tool_name !== 'string' ||
        !isToolkitCategory(obj.category)
      ) {
        continue;
      }
      items.push({
        id: obj.id,
        user_id: typeof obj.user_id === 'string' ? obj.user_id : null,
        creator_id: typeof obj.creator_id === 'string' ? obj.creator_id : null,
        tool_name: obj.tool_name,
        category: obj.category,
        tool_slug: typeof obj.tool_slug === 'string' ? obj.tool_slug : null,
        external_url:
          typeof obj.external_url === 'string' ? obj.external_url : null,
        preset_notes:
          typeof obj.preset_notes === 'string' ? obj.preset_notes : null,
        is_pinned: typeof obj.is_pinned === 'boolean' ? obj.is_pinned : true,
        created_at:
          typeof obj.created_at === 'string'
            ? obj.created_at
            : new Date().toISOString(),
        source: 'local',
      });
    }
    return items;
  } catch (err) {
    console.warn('[ForgeToolkitRack] Failed reading local toolkit:', err);
    return [];
  }
}

function writeLocalToolkitItems(items: MakerToolkitItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    const localOnly = items.filter(
      (item) => item.source === 'local' || item.id.startsWith('local-')
    );
    window.localStorage.setItem(
      LOCAL_TOOLKIT_STORAGE_KEY,
      JSON.stringify(localOnly)
    );
  } catch (err) {
    console.warn('[ForgeToolkitRack] Failed writing local toolkit:', err);
  }
}

function parseComfyStatsResponse(raw: unknown): ComfySystemStats {
  const root =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const sys =
    typeof root.system === 'object' &&
    root.system !== null &&
    !Array.isArray(root.system)
      ? (root.system as Record<string, unknown>)
      : {};
  const rawDevices = Array.isArray(root.devices) ? root.devices : [];
  const devices = rawDevices
    .filter(
      (d): d is Record<string, unknown> =>
        typeof d === 'object' && d !== null && !Array.isArray(d)
    )
    .map((d, idx) => ({
      name:
        typeof d.name === 'string' && d.name.trim()
          ? d.name.trim()
          : `GPU ${idx}`,
      type: typeof d.type === 'string' ? d.type : 'cuda',
      index:
        typeof d.index === 'number' && Number.isFinite(d.index) ? d.index : idx,
      vramTotalBytes:
        typeof d.vram_total === 'number' && Number.isFinite(d.vram_total)
          ? d.vram_total
          : 0,
      vramFreeBytes:
        typeof d.vram_free === 'number' && Number.isFinite(d.vram_free)
          ? d.vram_free
          : 0,
    }));

  const primary = devices[0];
  const bytesPerGb = 1024 * 1024 * 1024;
  return {
    comfyVersion:
      typeof sys.comfyui_version === 'string' ? sys.comfyui_version : null,
    devices,
    primaryGpuName: primary?.name ?? 'Local GPU',
    vramFreeGb: primary
      ? Number((primary.vramFreeBytes / bytesPerGb).toFixed(1))
      : 0,
    vramTotalGb: primary
      ? Number((primary.vramTotalBytes / bytesPerGb).toFixed(1))
      : 0,
  };
}

function parseEndpointDisplay(rawUrl: string): { host: string; port: string } {
  try {
    const parsed = new URL(rawUrl);
    const defaultPort = parsed.protocol === 'https:' ? '443' : '8188';
    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port || defaultPort,
    };
  } catch (err) {
    console.warn('[ForgeToolkitRack] Failed parsing ComfyUI endpoint:', err);
    return { host: '127.0.0.1', port: '8188' };
  }
}

function resolveLaunchHref(
  item: MakerToolkitItem,
  creatorHandle?: string | null
): string | null {
  const slug = item.tool_slug?.trim().toLowerCase() ?? '';
  if (slug && Object.prototype.hasOwnProperty.call(AFFILIATE_TOOLS, slug)) {
    const params = new URLSearchParams({ tool: slug });
    if (creatorHandle?.trim()) {
      params.set('creator', creatorHandle.trim());
    }
    return `/api/out?${params.toString()}`;
  }
  if (item.external_url && isSafeExternalHttpUrl(item.external_url)) {
    return item.external_url;
  }
  return null;
}

function shortenGpuName(name: string): string {
  const trimmed = name.trim();
  const withoutPrefix = trimmed
    .replace(/^cuda:\d+\s*/i, '')
    .replace(/^nvidia\s+/i, '')
    .replace(/^geforce\s+/i, '')
    .replace(/\s*:\s*cudaMallocAsync$/i, '')
    .trim();
  return withoutPrefix || trimmed || 'Local GPU';
}

export function ForgeToolkitRack({
  initialItems,
  autoDetectedTools,
  schema0004Applied,
  isAuthenticated,
  makerLevel,
  isCurator,
  creatorHandle = null,
  activeShotLabel = null,
  view = 'armory',
  onStampPreset,
  onItemsChange,
  onActiveCountChange,
}: ForgeToolkitRackProps) {
  const [items, setItems] = useState<MakerToolkitItem[]>(initialItems);
  const [activeFilter, setActiveFilter] =
    useState<ToolkitCategoryFilter>('all');
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  const [toolNameInput, setToolNameInput] = useState('');
  const [categoryInput, setCategoryInput] =
    useState<MakerToolkitCategory>('prompt_preset');
  const [externalUrlInput, setExternalUrlInput] = useState('');
  const [presetNotesInput, setPresetNotesInput] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [stampedId, setStampedId] = useState<string | null>(null);
  const [styleGalleryOpen, setStyleGalleryOpen] = useState(false);
  const [styleGalleryGroup, setStyleGalleryGroup] = useState<
    'all' | ArmoryStyleGroup
  >('all');
  const [copiedStyleId, setCopiedStyleId] = useState<string | null>(null);
  const [stampedStyleId, setStampedStyleId] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [localModeActive, setLocalModeActive] = useState(!schema0004Applied);

  const [byokVaultOpen, setByokVaultOpen] = useState(false);
  const [deviceVaultEntries, setDeviceVaultEntries] = useState<
    DeviceByokEntry[]
  >([]);
  const [cloudByokConnections, setCloudByokConnections] = useState<
    ByokConnectionRecord[]
  >([]);
  const [cloudEncryptionAvailable, setCloudEncryptionAvailable] = useState(false);
  const [bifrostStorageMode, setBifrostStorageMode] =
    useState<ByokStorageMode>('device_only');
  const [routingPref, setRoutingPref] =
    useState<BifrostRoutingPreference>('odin_auto_connected');
  const [bifrostFilter, setBifrostFilter] = useState<BifrostEngineFilter>('all');
  const [expandedEngine, setExpandedEngine] = useState<VideoPlatformSlug | null>(
    null
  );
  const [engineKeyDrafts, setEngineKeyDrafts] = useState<
    Partial<Record<ByokProviderSlug, string>>
  >({});
  const [engineKeyRevealed, setEngineKeyRevealed] = useState<
    Partial<Record<ByokProviderSlug, boolean>>
  >({});
  const [engineBusyProvider, setEngineBusyProvider] =
    useState<ByokProviderSlug | null>(null);
  const [engineVerifyingProvider, setEngineVerifyingProvider] =
    useState<ByokProviderSlug | null>(null);
  const [engineConfirmRemove, setEngineConfirmRemove] =
    useState<ByokProviderSlug | null>(null);
  const [engineVerifyFeedback, setEngineVerifyFeedback] = useState<
    Partial<Record<ByokProviderSlug, BifrostVerifyFeedback>>
  >({});
  const [engineInlineError, setEngineInlineError] = useState<
    Partial<Record<ByokProviderSlug, string>>
  >({});

  const [seedanceVariant, setSeedanceVariant] =
    useState<SeedanceVariant>('seedance_lite');
  const [seedanceEndpointId, setSeedanceEndpointId] = useState('');
  const [seedanceRegion, setSeedanceRegion] =
    useState<SeedanceRegion>('ap-southeast');
  const [seedanceConfigError, setSeedanceConfigError] = useState<string | null>(
    null
  );
  const [gcpLocation, setGcpLocation] = useState<string>('us-central1');
  const [falTier, setFalTier] = useState<'flash_default' | 'standard_50ref'>(
    'flash_default'
  );

  const [comfyBridgeOpen, setComfyBridgeOpen] = useState(false);
  const [sparkModalOpen, setSparkModalOpen] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const {
    wallet: sparkWallet,
    paymentProvider: sparkPaymentProvider,
    isSandboxMode: sparkIsSandboxMode,
    verifyingSession: sparkVerifyingSession,
    checkoutNotice: sparkCheckoutNotice,
    dismissCheckoutNotice: handleDismissSparkCheckoutNotice,
    claimingWelcome: sparkClaimingWelcome,
    claimWelcomeSpark: handleClaimWelcomeSpark,
    actionMessage: sparkActionMessage,
    actionTone: sparkActionTone,
  } = useSparkWallet({ enabled: view === 'bifrost' });
  const availableCredits = sparkWallet?.availableCredits ?? 0;
  const heldCredits = sparkWallet?.heldCredits ?? 0;
  const recentLedger = sparkWallet?.ledger ?? [];
  const welcomeClaimable = Boolean(
    sparkWallet &&
      sparkWallet.schemaApplied &&
      sparkWallet.welcomeEligible &&
      !sparkWallet.welcomeGrantClaimed
  );
  const [comfyEndpointUrl, setComfyEndpointUrl] = useState(
    DEFAULT_COMFY_ENDPOINT
  );
  const [comfyGpuStats, setComfyGpuStats] = useState<ComfySystemStats | null>(
    null
  );
  const [comfyRefreshing, setComfyRefreshing] = useState(false);
  const [comfyOfflineNote, setComfyOfflineNote] = useState(false);

  const mountedRef = useRef(true);
  const itemsRef = useRef<MakerToolkitItem[]>(initialItems);
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const bifrostStorageInitializedRef = useRef(false);
  const seedanceConfigHydratedRef = useRef(false);
  const vertexConfigHydratedRef = useRef(false);
  const falConfigHydratedRef = useRef(false);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const handle = setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== handle);
      if (mountedRef.current) {
        fn();
      }
    }, ms);
    timersRef.current.push(handle);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      for (const timer of timersRef.current) {
        clearTimeout(timer);
      }
      timersRef.current = [];
    };
  }, []);

  const showToast = useCallback(
    (message: string) => {
      setToastMsg(message);
      scheduleTimer(() => {
        setToastMsg((curr) => (curr === message ? null : curr));
      }, 2600);
    },
    [scheduleTimer]
  );

  const hydrateSeedanceConfigFromVault = useCallback(
    (devices: DeviceByokEntry[], clouds: ByokConnectionRecord[]) => {
      if (!seedanceConfigHydratedRef.current) {
        const devCfg = devices.find((e) => e.provider === 'seedance')?.providerConfig;
        const cloudCfg = clouds.find(
          (c) => c.provider === 'seedance' && c.is_active
        )?.provider_config;
        const merged = sanitizeByokProviderConfig({
          ...(cloudCfg ?? {}),
          ...(devCfg ?? {}),
        });
        if (merged.variant === 'seedance_pro' || merged.variant === 'seedance_lite') {
          setSeedanceVariant(merged.variant);
        }
        if (merged.endpointId) {
          setSeedanceEndpointId(merged.endpointId);
        }
        if (merged.region === 'ap-southeast' || merged.region === 'cn-beijing') {
          setSeedanceRegion(merged.region);
        }
        if (merged.variant || merged.endpointId || merged.region) {
          seedanceConfigHydratedRef.current = true;
        }
      }

      if (!vertexConfigHydratedRef.current) {
        const devCfg = devices.find((e) => e.provider === 'vertex_veo')?.providerConfig;
        const cloudCfg = clouds.find(
          (c) => c.provider === 'vertex_veo' && c.is_active
        )?.provider_config;
        const merged = sanitizeByokProviderConfig({
          ...(cloudCfg ?? {}),
          ...(devCfg ?? {}),
        });
        if (merged.gcpLocation) {
          setGcpLocation(merged.gcpLocation);
          vertexConfigHydratedRef.current = true;
        }
      }

      if (!falConfigHydratedRef.current) {
        const devCfg = devices.find((e) => e.provider === 'fal_ai')?.providerConfig;
        const cloudCfg = clouds.find(
          (c) => c.provider === 'fal_ai' && c.is_active
        )?.provider_config;
        const merged = sanitizeByokProviderConfig({
          ...(cloudCfg ?? {}),
          ...(devCfg ?? {}),
        });
        const nextTier = merged.falTier ?? merged.tier;
        if (nextTier === 'flash_default' || nextTier === 'standard_50ref') {
          setFalTier(nextTier);
          falConfigHydratedRef.current = true;
        }
      }
    },
    []
  );

  const fetchCloudByokConnections = useCallback(async () => {
    if (!isAuthenticated) {
      if (mountedRef.current) {
        setCloudByokConnections([]);
        setCloudEncryptionAvailable(false);
        setBifrostStorageMode('device_only');
      }
      return;
    }
    try {
      const response = await fetch('/api/maker/byok', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!mountedRef.current) return;
      if (!response.ok) {
        if (response.status === 401) {
          setCloudByokConnections([]);
          setCloudEncryptionAvailable(false);
          setBifrostStorageMode('device_only');
        }
        return;
      }
      const data = await readJsonSafe<ByokGetResponse>(response);
      if (!mountedRef.current || !data) return;
      const canEncrypt = Boolean(data.cloudEncryptionAvailable);
      setCloudEncryptionAvailable(canEncrypt);
      if (!canEncrypt) {
        setBifrostStorageMode('device_only');
      } else if (!bifrostStorageInitializedRef.current) {
        bifrostStorageInitializedRef.current = true;
        setBifrostStorageMode('encrypted_cloud');
      }
      const nextClouds = Array.isArray(data.connections) ? data.connections : [];
      setCloudByokConnections(nextClouds);
      hydrateSeedanceConfigFromVault(readDeviceByokVault(), nextClouds);
    } catch (err) {
      console.warn('[ForgeToolkitRack] Failed syncing cloud BYOK badges:', err);
    }
  }, [hydrateSeedanceConfigFromVault, isAuthenticated]);

  const syncDeviceVault = useCallback(() => {
    const nextDevices = readDeviceByokVault();
    setDeviceVaultEntries(nextDevices);
    hydrateSeedanceConfigFromVault(nextDevices, []);
  }, [hydrateSeedanceConfigFromVault]);

  const syncComfyEndpoint = useCallback(() => {
    const endpoint = readComfyEndpointUrl();
    setComfyEndpointUrl(endpoint);
    return endpoint;
  }, []);

  useEffect(() => {
    syncDeviceVault();
    setRoutingPref(readBifrostRoutingPreference());
    void fetchCloudByokConnections();
    syncComfyEndpoint();
    const handleVaultUpdated = () => {
      syncDeviceVault();
      setRoutingPref(readBifrostRoutingPreference());
      void fetchCloudByokConnections();
    };
    const handleComfyUpdated = () => {
      syncComfyEndpoint();
    };
    const handleComfyStatus = (event: Event) => {
      const customEvent = event as CustomEvent<ComfyStatusEventDetail>;
      const detail = customEvent.detail;
      if (!detail) return;
      if (detail.endpointUrl) {
        setComfyEndpointUrl(detail.endpointUrl);
      }
      if (detail.connected) {
        setComfyOfflineNote(false);
        setComfyGpuStats((prev) => ({
          comfyVersion: prev?.comfyVersion ?? null,
          devices: prev?.devices ?? [],
          primaryGpuName:
            detail.primaryGpuName ?? prev?.primaryGpuName ?? 'Local GPU',
          vramFreeGb:
            typeof detail.vramFreeGb === 'number'
              ? detail.vramFreeGb
              : (prev?.vramFreeGb ?? 0),
          vramTotalGb:
            typeof detail.vramTotalGb === 'number'
              ? detail.vramTotalGb
              : (prev?.vramTotalGb ?? 0),
        }));
      } else {
        setComfyGpuStats(null);
        setComfyOfflineNote(true);
      }
    };
    window.addEventListener(BYOK_UPDATED_EVENT, handleVaultUpdated);
    window.addEventListener('fableforge:comfy-updated', handleComfyUpdated);
    window.addEventListener(COMFY_STATUS_EVENT, handleComfyStatus);
    return () => {
      window.removeEventListener(BYOK_UPDATED_EVENT, handleVaultUpdated);
      window.removeEventListener(
        'fableforge:comfy-updated',
        handleComfyUpdated
      );
      window.removeEventListener(COMFY_STATUS_EVENT, handleComfyStatus);
    };
  }, [fetchCloudByokConnections, syncComfyEndpoint, syncDeviceVault]);

  useEffect(() => {
    const serverIds = new Set(initialItems.map((item) => item.id));
    const localStored = readLocalToolkitItems().filter(
      (localItem) => !serverIds.has(localItem.id)
    );
    if (localStored.length > 0) {
      setLocalModeActive(true);
    }
    setItems((prev) => {
      const tempItems = prev.filter((item) => item.id.startsWith('temp-'));
      const merged = [...tempItems, ...initialItems, ...localStored];
      itemsRef.current = merged;
      return merged;
    });
  }, [initialItems]);

  const handleRefreshComfyStatus = useCallback(async () => {
    if (comfyRefreshing) return;
    const currentEndpoint = syncComfyEndpoint();
    const validation = validateComfyEndpointUrl(currentEndpoint);
    if (!validation.valid) {
      setComfyGpuStats(null);
      setComfyOfflineNote(true);
      showToast('Invalid ComfyUI endpoint — open Local GPU settings.');
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setComfyRefreshing(true);
    setComfyOfflineNote(false);

    const timeoutId = setTimeout(() => {
      controller.abort();
    }, 2800);
    timersRef.current.push(timeoutId);

    try {
      const response = await fetch(`${validation.httpBaseUrl}/system_stats`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const raw: unknown = await response.json();
      if (!mountedRef.current) return;
      const stats = parseComfyStatsResponse(raw);
      setComfyGpuStats(stats);
      setComfyOfflineNote(false);
    } catch (err) {
      console.warn('[ForgeToolkitRack] ComfyUI status offline:', err);
      if (mountedRef.current) {
        setComfyGpuStats(null);
        setComfyOfflineNote(true);
      }
    } finally {
      clearTimeout(timeoutId);
      timersRef.current = timersRef.current.filter((t) => t !== timeoutId);
      if (mountedRef.current) {
        setComfyRefreshing(false);
      }
    }
  }, [comfyRefreshing, showToast, syncComfyEndpoint]);

  const updateItemsAndNotify = useCallback(
    (updater: (prev: MakerToolkitItem[]) => MakerToolkitItem[]) => {
      const next = updater(itemsRef.current);
      itemsRef.current = next;
      setItems(next);
      onItemsChange?.(next);
    },
    [onItemsChange]
  );

  const persistItem = useCallback(
    async (payload: {
      tool_name: string;
      category: MakerToolkitCategory;
      tool_slug?: string | null;
      external_url?: string | null;
      preset_notes?: string | null;
      is_pinned?: boolean;
    }): Promise<boolean> => {
      setErrorMsg(null);
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const optimistic: MakerToolkitItem = {
        id: tempId,
        tool_name: payload.tool_name,
        category: payload.category,
        tool_slug: payload.tool_slug ?? null,
        external_url: payload.external_url ?? null,
        preset_notes: payload.preset_notes ?? null,
        is_pinned: payload.is_pinned ?? true,
        created_at: new Date().toISOString(),
        source: schema0004Applied && isAuthenticated ? 'manual' : 'local',
      };

      updateItemsAndNotify((prev) => [optimistic, ...prev]);

      if (!isAuthenticated) {
        const localItem: MakerToolkitItem = {
          ...optimistic,
          id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          source: 'local',
        };
        updateItemsAndNotify((prev) => {
          const next = prev.map((entry) =>
            entry.id === tempId ? localItem : entry
          );
          writeLocalToolkitItems(next);
          return next;
        });
        setLocalModeActive(true);
        showToast(`Pinned "${localItem.tool_name}" locally.`);
        return true;
      }

      try {
        const response = await fetch('/api/maker/toolkit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const data = (await response.json()) as {
          persistedToServer?: boolean;
          item?: MakerToolkitItem;
          error?: string;
        };

        if (!response.ok || !data.item) {
          if (response.status >= 400 && response.status < 500 && response.status !== 401) {
            updateItemsAndNotify((prev) =>
              prev.filter((entry) => entry.id !== tempId)
            );
            setErrorMsg(data.error ?? 'Unable to save Armory preset.');
            return false;
          }
          throw new Error(data.error ?? 'Fallback to local storage.');
        }

        const savedItem: MakerToolkitItem = {
          ...data.item,
          source: data.persistedToServer ? 'manual' : 'local',
        };

        updateItemsAndNotify((prev) => {
          const next = prev.map((entry) =>
            entry.id === tempId ? savedItem : entry
          );
          if (!data.persistedToServer) {
            writeLocalToolkitItems(next);
            setLocalModeActive(true);
          }
          return next;
        });

        showToast(
          data.persistedToServer
            ? `Added "${savedItem.tool_name}" to your Armory.`
            : `Saved "${savedItem.tool_name}" in this browser.`
        );
        return true;
      } catch (err) {
        console.warn('[ForgeToolkitRack] Falling back to localStorage:', err);
        const localItem: MakerToolkitItem = {
          ...optimistic,
          id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          source: 'local',
        };
        updateItemsAndNotify((prev) => {
          const next = prev.map((entry) =>
            entry.id === tempId ? localItem : entry
          );
          writeLocalToolkitItems(next);
          return next;
        });
        setLocalModeActive(true);
        showToast(`Saved "${localItem.tool_name}" locally.`);
        return true;
      }
    },
    [isAuthenticated, schema0004Applied, showToast, updateItemsAndNotify]
  );

  const existingSignatures = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.tool_slug) set.add(item.tool_slug.trim().toLowerCase());
      set.add(item.tool_name.trim().toLowerCase());
    }
    return set;
  }, [items]);

  const mergedCards = useMemo(() => {
    const sortedPersonal = [...items].sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
      return b.created_at.localeCompare(a.created_at);
    });

    const seenAuto = new Set<string>();
    for (const item of sortedPersonal) {
      if (item.tool_slug) seenAuto.add(item.tool_slug.trim().toLowerCase());
      seenAuto.add(item.tool_name.trim().toLowerCase());
    }

    const dedupedAuto = autoDetectedTools.filter((tool) => {
      const slugKey = tool.tool_slug?.trim().toLowerCase() ?? '';
      const nameKey = tool.tool_name.trim().toLowerCase();
      if ((slugKey && seenAuto.has(slugKey)) || seenAuto.has(nameKey)) {
        return false;
      }
      if (slugKey) seenAuto.add(slugKey);
      seenAuto.add(nameKey);
      return true;
    });

    return [...sortedPersonal, ...dedupedAuto];
  }, [autoDetectedTools, items]);

  const usingStarters = mergedCards.length === 0;

  const visibleCards = useMemo(() => {
    const pool = usingStarters ? STARTER_PRESETS : mergedCards;
    return pool.filter((item) =>
      matchesCategoryFilter(item.category, activeFilter)
    );
  }, [activeFilter, mergedCards, usingStarters]);

  const filteredStylePresets = useMemo<ReadonlyArray<ArmoryStylePreset>>(() => {
    if (styleGalleryGroup === 'all') return BUILTIN_ARMORY_STYLE_GALLERY;
    return BUILTIN_ARMORY_STYLE_GALLERY.filter(
      (preset) => preset.group === styleGalleryGroup
    );
  }, [styleGalleryGroup]);

  const handleStampStylePreset = async (preset: ArmoryStylePreset) => {
    if (typeof onStampPreset === 'function') {
      onStampPreset({
        label: preset.name,
        promptSnippet: preset.promptSnippet,
        toolSlug: preset.id,
        category: 'prompt_preset',
      });
      setStampedStyleId(preset.id);
      showToast(
        activeShotLabel
          ? `Stamped "${preset.name}" into ${activeShotLabel}.`
          : `Stamped "${preset.name}" to active shot.`
      );
      scheduleTimer(() => {
        setStampedStyleId((curr) => (curr === preset.id ? null : curr));
      }, 1600);
      return;
    }

    try {
      await navigator.clipboard.writeText(preset.promptSnippet);
      setCopiedStyleId(preset.id);
      showToast('Copied');
      scheduleTimer(() => {
        setCopiedStyleId((curr) => (curr === preset.id ? null : curr));
      }, 1800);
    } catch (err) {
      console.warn('[ForgeToolkitRack] Style preset clipboard copy failed:', err);
      setErrorMsg('Clipboard blocked — copy the style prompt manually.');
    }
  };

  const handleAddStylePresetToArmory = async (preset: ArmoryStylePreset) => {
    if (busyKey || submitting) return;
    if (existingSignatures.has(preset.name.trim().toLowerCase())) {
      showToast(`"${preset.name}" is already in your Armory.`);
      return;
    }

    setBusyKey(preset.id);
    const notesText = preset.negativeHint.trim()
      ? `${preset.promptSnippet}\n\nAvoid: ${preset.negativeHint.trim()}`
      : preset.promptSnippet;
    await persistItem({
      tool_name: preset.name,
      category: 'prompt_preset',
      tool_slug: preset.id,
      preset_notes: notesText.slice(0, 2000),
      is_pinned: true,
    });
    if (mountedRef.current) {
      setBusyKey(null);
    }
  };

  const handleQuickAdd = async (chip: QuickAddStackItem) => {
    if (busyKey || submitting) return;
    const alreadyAdded = chip.aliases.some((alias) =>
      existingSignatures.has(alias.toLowerCase())
    );
    if (alreadyAdded) {
      showToast(`${chip.chipLabel} is already in your Armory.`);
      return;
    }

    setBusyKey(chip.tool_slug);
    await persistItem({
      tool_name: chip.tool_name,
      category: chip.category,
      tool_slug: chip.tool_slug,
      external_url: chip.external_url,
      preset_notes: chip.default_notes,
      is_pinned: true,
    });
    if (mountedRef.current) {
      setBusyKey(null);
    }
  };

  const handlePinStarter = async (starter: MakerToolkitItem) => {
    if (busyKey || submitting) return;
    setBusyKey(starter.id);
    await persistItem({
      tool_name: starter.tool_name,
      category: starter.category,
      tool_slug: starter.tool_slug,
      external_url: starter.external_url,
      preset_notes: starter.preset_notes,
      is_pinned: true,
    });
    if (mountedRef.current) {
      setBusyKey(null);
    }
  };

  const handleCustomSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    const trimmedName = toolNameInput.trim();
    if (!trimmedName) {
      setErrorMsg('Enter a preset, tool, or LoRA name.');
      return;
    }
    const trimmedUrl = externalUrlInput.trim();
    if (trimmedUrl && !isSafeExternalHttpUrl(trimmedUrl)) {
      setErrorMsg('External URL must start with http:// or https://.');
      return;
    }

    setSubmitting(true);
    const ok = await persistItem({
      tool_name: trimmedName,
      category: categoryInput,
      external_url: trimmedUrl || null,
      preset_notes: presetNotesInput.trim() || null,
      is_pinned: true,
    });
    if (mountedRef.current) {
      setSubmitting(false);
      if (ok) {
        setToolNameInput('');
        setExternalUrlInput('');
        setPresetNotesInput('');
        setShowCustomForm(false);
      }
    }
  };

  const handleDeleteItem = async (target: MakerToolkitItem) => {
    if (deletingId) return;
    setErrorMsg(null);
    setDeletingId(target.id);

    const previous = items;
    const next = items.filter((entry) => entry.id !== target.id);
    updateItemsAndNotify(() => next);
    writeLocalToolkitItems(next);

    const isServerItem =
      target.source !== 'local' &&
      !target.id.startsWith('local-') &&
      !target.id.startsWith('temp-');

    if (isServerItem && isAuthenticated) {
      try {
        const response = await fetch(
          `/api/maker/toolkit?id=${encodeURIComponent(target.id)}`,
          { method: 'DELETE' }
        );
        if (!response.ok) {
          const data = (await response.json()) as { error?: string };
          updateItemsAndNotify(() => previous);
          writeLocalToolkitItems(previous);
          setErrorMsg(data.error ?? 'Unable to remove Armory item.');
        } else {
          showToast(`Removed "${target.tool_name}".`);
        }
      } catch (err) {
        console.warn('[ForgeToolkitRack] Failed deleting item:', err);
        updateItemsAndNotify(() => previous);
        writeLocalToolkitItems(previous);
        setErrorMsg('Network error removing Armory item.');
      }
    } else {
      showToast(`Removed "${target.tool_name}".`);
    }

    if (mountedRef.current) {
      setDeletingId(null);
    }
  };

  const handleCopy = async (item: MakerToolkitItem) => {
    const text = item.preset_notes?.trim() || item.tool_name;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      scheduleTimer(() => {
        setCopiedId((curr) => (curr === item.id ? null : curr));
      }, 1800);
    } catch (err) {
      console.warn('[ForgeToolkitRack] Clipboard write failed:', err);
      setErrorMsg('Clipboard blocked — select and copy preset notes manually.');
    }
  };

  const handleStamp = (item: MakerToolkitItem) => {
    const promptSnippet = item.preset_notes?.trim() || item.tool_name;
    onStampPreset({
      label: item.tool_name,
      promptSnippet,
      toolSlug: item.tool_slug ?? undefined,
      category: item.category,
    });
    setStampedId(item.id);
    showToast(
      activeShotLabel
        ? `Stamped "${item.tool_name}" into ${activeShotLabel}.`
        : `Stamped "${item.tool_name}" to active shot.`
    );
    scheduleTimer(() => {
      setStampedId((curr) => (curr === item.id ? null : curr));
    }, 1600);
  };

  const canDispatchLocalGpu = checkCanDispatchLocalGpu({ makerLevel, isCurator });

  const effectiveBifrostStorageMode: ByokStorageMode =
    bifrostStorageMode === 'encrypted_cloud' && cloudEncryptionAvailable
      ? 'encrypted_cloud'
      : 'device_only';

  const resolvedConnections = useMemo(
    () =>
      resolveEffectiveEngineConnections({
        connections: cloudByokConnections,
        deviceEntries: deviceVaultEntries,
        comfyOnline: Boolean(comfyGpuStats),
      }),
    [cloudByokConnections, comfyGpuStats, deviceVaultEntries]
  );

  const readyEngineCount = useMemo(
    () =>
      BIFROST_ENGINE_CATALOG.filter(
        (engine) => resolvedConnections[engine.platform].isReady
      ).length,
    [resolvedConnections]
  );

  useEffect(() => {
    onActiveCountChange?.(readyEngineCount);
  }, [onActiveCountChange, readyEngineCount]);

  const filteredBifrostEngines = useMemo<ReadonlyArray<BifrostEngineCardDescriptor>>(() => {
    if (bifrostFilter === 'ready') {
      return BIFROST_ENGINE_CATALOG.filter(
        (engine) => resolvedConnections[engine.platform].isReady
      );
    }
    if (bifrostFilter === 'direct_api') {
      return BIFROST_ENGINE_CATALOG.filter((engine) => engine.supportsDirectApi);
    }
    if (bifrostFilter === 'local_gpu') {
      return BIFROST_ENGINE_CATALOG.filter((engine) => engine.supportsLocalGpu);
    }
    return BIFROST_ENGINE_CATALOG;
  }, [bifrostFilter, resolvedConnections]);

  const falDeviceEntry = useMemo(
    () => deviceVaultEntries.find((entry) => entry.provider === 'fal_ai') ?? null,
    [deviceVaultEntries]
  );
  const falCloudEntry = useMemo(
    () =>
      cloudByokConnections.find(
        (conn) => conn.provider === 'fal_ai' && conn.is_active
      ) ?? null,
    [cloudByokConnections]
  );
  const falConnectedHint =
    falDeviceEntry?.keyHint ?? falCloudEntry?.key_hint ?? null;
  const falIsConnected = Boolean(falConnectedHint);
  const falVerifyLive = engineVerifyFeedback.fal_ai ?? null;
  const falHealthStatus: BifrostHealthStatus | null =
    falVerifyLive?.status ??
    falDeviceEntry?.lastHealthStatus ??
    falCloudEntry?.last_health_status ??
    null;
  const falLatencyMs: number | null =
    falVerifyLive?.latencyMs ??
    falDeviceEntry?.lastLatencyMs ??
    falCloudEntry?.last_latency_ms ??
    null;
  const falHealthBadge = falHealthStatus
    ? getBifrostHealthBadgeMeta(falHealthStatus, falLatencyMs)
    : null;

  const getInlineHubState = (provider: 'runware' | 'vertex_veo' | 'groq') => {
    const dev =
      deviceVaultEntries.find((entry) => entry.provider === provider) ?? null;
    const cloud =
      cloudByokConnections.find(
        (conn) => conn.provider === provider && conn.is_active
      ) ?? null;
    const hint = dev?.keyHint ?? cloud?.key_hint ?? null;
    const connected = Boolean(hint);
    const live = engineVerifyFeedback[provider] ?? null;
    const healthStatus: BifrostHealthStatus | null =
      live?.status ?? dev?.lastHealthStatus ?? cloud?.last_health_status ?? null;
    const latencyMs: number | null =
      live?.latencyMs ?? dev?.lastLatencyMs ?? cloud?.last_latency_ms ?? null;
    const healthBadge = healthStatus
      ? getBifrostHealthBadgeMeta(healthStatus, latencyMs)
      : null;
    return { dev, cloud, hint, connected, live, healthBadge };
  };

  const runwareState = getInlineHubState('runware');
  const vertexState = getInlineHubState('vertex_veo');
  const groqState = getInlineHubState('groq');

  const buildSeedanceConfig = useCallback((): {
    valid: boolean;
    config?: ByokProviderConfig;
    error?: string;
  } => {
    const trimmedEp = seedanceEndpointId.trim();
    if (trimmedEp && !isValidSeedanceEndpointId(trimmedEp)) {
      return {
        valid: false,
        error:
          'Endpoint ID must be 3–96 letters, numbers, dots, underscores, or hyphens (no slashes).',
      };
    }
    return {
      valid: true,
      config: sanitizeByokProviderConfig({
        variant: seedanceVariant,
        region: seedanceRegion,
        ...(trimmedEp ? { endpointId: trimmedEp } : {}),
      }),
    };
  }, [seedanceEndpointId, seedanceRegion, seedanceVariant]);

  const handleRoutingPrefChange = useCallback(
    (nextPref: BifrostRoutingPreference) => {
      setRoutingPref(nextPref);
      writeBifrostRoutingPreference(nextPref);
      const option = ROUTING_PREFERENCE_OPTIONS.find(
        (opt) => opt.value === nextPref
      );
      showToast(
        option
          ? `Default routing set to ${option.label}.`
          : 'Default routing preference saved.'
      );
    },
    [showToast]
  );

  const handleSaveBifrostKey = useCallback(
    async (provider: ByokProviderSlug, label: string) => {
      if (engineBusyProvider || engineVerifyingProvider) return;
      setEngineInlineError((prev) => ({ ...prev, [provider]: undefined }));
      setSeedanceConfigError(null);

      const rawKey = (engineKeyDrafts[provider] ?? '').trim();
      const validation = validateProviderKeyFormat(provider, rawKey);
      if (!validation.valid) {
        setEngineInlineError((prev) => ({
          ...prev,
          [provider]: validation.error ?? `Enter a valid API key for ${label}.`,
        }));
        return;
      }

      if (effectiveBifrostStorageMode === 'encrypted_cloud' && rawKey.length < 8) {
        setEngineInlineError((prev) => ({
          ...prev,
          [provider]: `Enter a valid API key for ${label} (minimum 8 characters for Encrypted Cloud).`,
        }));
        return;
      }

      let providerConfig: ByokProviderConfig | undefined;
      if (provider === 'seedance') {
        const cfgResult = buildSeedanceConfig();
        if (!cfgResult.valid) {
          setSeedanceConfigError(
            cfgResult.error ?? 'Invalid Seedance Endpoint ID.'
          );
          return;
        }
        providerConfig = cfgResult.config;
      } else if (provider === 'vertex_veo') {
        const projectId = extractGcpProjectId(rawKey);
        providerConfig = sanitizeByokProviderConfig({
          gcpLocation: gcpLocation || 'us-central1',
          ...(projectId ? { gcpProjectId: projectId } : {}),
        });
      } else if (provider === 'fal_ai') {
        providerConfig = sanitizeByokProviderConfig({
          falTier,
          tier: falTier,
        });
      }

      setEngineBusyProvider(provider);
      const keyHint = maskApiKeyHint(rawKey);

      try {
        const updatedDevice = saveDeviceByokKey(
          provider,
          rawKey,
          false,
          providerConfig ? { providerConfig } : undefined
        );
        setDeviceVaultEntries(updatedDevice);

        // Security invariant: NEVER send plaintext apiKey when storage_mode === 'device_only'
        const payload =
          effectiveBifrostStorageMode === 'encrypted_cloud'
            ? {
                provider,
                storage_mode: 'encrypted_cloud' as const,
                storageMode: 'encrypted_cloud' as const,
                key_hint: keyHint,
                keyHint,
                apiKey: rawKey,
                ...(providerConfig ? { providerConfig } : {}),
              }
            : {
                provider,
                storage_mode: 'device_only' as const,
                storageMode: 'device_only' as const,
                key_hint: keyHint,
                keyHint,
                ...(providerConfig ? { providerConfig } : {}),
              };

        const response = await fetch('/api/maker/byok', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });

        const data = await readJsonSafe<ByokMutationResponse>(response);
        if (!mountedRef.current) return;

        const usedLocalFallback = Boolean(
          data?.migration0012Required ||
            data?.migration0006Required ||
            data?.fallbackMode === 'device_only' ||
            data?.persistedToServer === false
        );

        if (response.ok && data?.connection && !usedLocalFallback) {
          setCloudByokConnections((prev) => {
            const rest = prev.filter((c) => c.provider !== provider);
            return [...rest, data.connection as ByokConnectionRecord];
          });
        } else if (
          !response.ok &&
          response.status !== 401 &&
          response.status !== 404 &&
          response.status !== 503 &&
          effectiveBifrostStorageMode === 'encrypted_cloud'
        ) {
          setEngineInlineError((prev) => ({
            ...prev,
            [provider]:
              data?.error ??
              `Saved locally, though cloud sync returned ${response.status}.`,
          }));
        }

        setEngineKeyDrafts((prev) => ({ ...prev, [provider]: '' }));
        setEngineKeyRevealed((prev) => ({ ...prev, [provider]: false }));
        setEngineConfirmRemove((curr) => (curr === provider ? null : curr));
        setEngineVerifyFeedback((prev) => {
          const next = { ...prev };
          delete next[provider];
          return next;
        });
        showToast(
          usedLocalFallback
            ? `${label} saved securely on this browser (${keyHint}).`
            : effectiveBifrostStorageMode === 'encrypted_cloud'
              ? `${label} connected (${keyHint}) with encrypted cloud sync.`
              : `${label} saved in browser vault (${keyHint}).`
        );
        dispatchByokUpdatedEvent();
      } catch (err) {
        console.warn('[ForgeToolkitRack] BYOK save fallback to browser:', err);
        if (!mountedRef.current) return;
        setEngineKeyDrafts((prev) => ({ ...prev, [provider]: '' }));
        showToast(`${label} saved securely in this browser (${keyHint}).`);
        dispatchByokUpdatedEvent();
      } finally {
        if (mountedRef.current) {
          setEngineBusyProvider(null);
        }
      }
    },
    [
      buildSeedanceConfig,
      effectiveBifrostStorageMode,
      engineBusyProvider,
      engineKeyDrafts,
      engineVerifyingProvider,
      falTier,
      gcpLocation,
      showToast,
    ]
  );

  const handleSaveHubConfigOnly = useCallback(
    async (provider: 'vertex_veo' | 'fal_ai') => {
      if (engineBusyProvider || engineVerifyingProvider) return;
      setEngineInlineError((prev) => ({ ...prev, [provider]: undefined }));

      const devEntry =
        deviceVaultEntries.find((e) => e.provider === provider) ?? null;
      const cloudEntry =
        cloudByokConnections.find(
          (c) => c.provider === provider && c.is_active
        ) ?? null;

      const providerConfig: ByokProviderConfig =
        provider === 'vertex_veo'
          ? sanitizeByokProviderConfig({
              ...(cloudEntry?.provider_config ?? {}),
              ...(devEntry?.providerConfig ?? {}),
              gcpLocation: gcpLocation || 'us-central1',
            })
          : sanitizeByokProviderConfig({
              ...(cloudEntry?.provider_config ?? {}),
              ...(devEntry?.providerConfig ?? {}),
              falTier,
              tier: falTier,
            });

      if (!devEntry && !cloudEntry) {
        showToast(
          provider === 'vertex_veo'
            ? 'Vertex AI region staged — paste your Service Account JSON and click Save Key.'
            : 'fal.ai cost guard staged — paste your key and click Save Hub Key.'
        );
        return;
      }

      setEngineBusyProvider(provider);
      try {
        if (devEntry) {
          const updated = updateDeviceByokMeta(provider, { providerConfig });
          setDeviceVaultEntries(updated);
        }
        let cloudUpdated = false;
        if (
          effectiveBifrostStorageMode === 'encrypted_cloud' &&
          devEntry?.apiKey?.trim()
        ) {
          const keyHint = maskApiKeyHint(devEntry.apiKey);
          const response = await fetch('/api/maker/byok', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              provider,
              storage_mode: 'encrypted_cloud',
              storageMode: 'encrypted_cloud',
              key_hint: keyHint,
              keyHint,
              apiKey: devEntry.apiKey,
              providerConfig,
            }),
          });
          const data = await readJsonSafe<ByokMutationResponse>(response);
          if (
            mountedRef.current &&
            response.ok &&
            data?.connection &&
            !data.migration0012Required &&
            data.fallbackMode !== 'device_only'
          ) {
            cloudUpdated = true;
            setCloudByokConnections((prev) => {
              const rest = prev.filter((c) => c.provider !== provider);
              return [...rest, data.connection as ByokConnectionRecord];
            });
          }
        }
        if (mountedRef.current) {
          if (
            effectiveBifrostStorageMode === 'encrypted_cloud' &&
            !devEntry?.apiKey?.trim()
          ) {
            setEngineInlineError((prev) => ({
              ...prev,
              [provider]:
                'To update cloud settings on this device, paste your key/JSON again and click Save.',
            }));
          } else {
            showToast(
              provider === 'vertex_veo'
                ? `Saved Vertex AI region (${gcpLocation || 'us-central1'})${cloudUpdated ? ' to cloud.' : ' on this device.'}`
                : falTier === 'flash_default'
                  ? `fal.ai cost guard set to Flash Default${cloudUpdated ? ' (cloud synced).' : '.'}`
                  : `fal.ai tier set to Standard 50-Ref${cloudUpdated ? ' (cloud synced).' : '.'}`
            );
          }
        }
      } catch (err) {
        console.warn('[ForgeToolkitRack] Hub config save error:', err);
        if (mountedRef.current) {
          setEngineInlineError((prev) => ({
            ...prev,
            [provider]: 'Unable to save settings right now.',
          }));
        }
      } finally {
        if (mountedRef.current) {
          setEngineBusyProvider(null);
        }
      }
    },
    [
      cloudByokConnections,
      deviceVaultEntries,
      effectiveBifrostStorageMode,
      engineBusyProvider,
      engineVerifyingProvider,
      falTier,
      gcpLocation,
      showToast,
    ]
  );

  const handleSaveSeedanceConfigOnly = useCallback(async () => {
    if (engineBusyProvider || engineVerifyingProvider) return;
    setEngineInlineError((prev) => ({ ...prev, seedance: undefined }));
    setSeedanceConfigError(null);

    const cfgResult = buildSeedanceConfig();
    if (!cfgResult.valid || !cfgResult.config) {
      setSeedanceConfigError(
        cfgResult.error ?? 'Invalid Seedance Endpoint ID.'
      );
      return;
    }

    const devEntry =
      deviceVaultEntries.find((e) => e.provider === 'seedance') ?? null;
    const cloudEntry =
      cloudByokConnections.find(
        (c) => c.provider === 'seedance' && c.is_active
      ) ?? null;

    if (!devEntry && !cloudEntry) {
      showToast('Seedance options staged — paste your key and click Save Key.');
      return;
    }

    setEngineBusyProvider('seedance');
    try {
      if (devEntry) {
        const updated = updateDeviceByokMeta('seedance', {
          providerConfig: cfgResult.config,
        });
        setDeviceVaultEntries(updated);
      }

      if (
        effectiveBifrostStorageMode === 'encrypted_cloud' &&
        devEntry?.apiKey?.trim()
      ) {
        const keyHint = maskApiKeyHint(devEntry.apiKey);
        const response = await fetch('/api/maker/byok', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            provider: 'seedance',
            storage_mode: 'encrypted_cloud',
            storageMode: 'encrypted_cloud',
            key_hint: keyHint,
            keyHint,
            apiKey: devEntry.apiKey,
            providerConfig: cfgResult.config,
          }),
        });
        const data = await readJsonSafe<ByokMutationResponse>(response);
        if (
          mountedRef.current &&
          response.ok &&
          data?.connection &&
          !data.migration0012Required &&
          data.fallbackMode !== 'device_only'
        ) {
          setCloudByokConnections((prev) => {
            const rest = prev.filter((c) => c.provider !== 'seedance');
            return [...rest, data.connection as ByokConnectionRecord];
          });
        }
      }

      if (mountedRef.current) {
        showToast(
          devEntry
            ? 'Saved Seedance model tier, endpoint & region.'
            : 'Staged for Verify Connection — re-enter key to update cloud config.'
        );
      }
    } catch (err) {
      console.warn('[ForgeToolkitRack] Seedance config update error:', err);
      if (mountedRef.current) {
        setEngineInlineError((prev) => ({
          ...prev,
          seedance: 'Unable to save Seedance settings right now.',
        }));
      }
    } finally {
      if (mountedRef.current) {
        setEngineBusyProvider(null);
      }
    }
  }, [
    buildSeedanceConfig,
    cloudByokConnections,
    deviceVaultEntries,
    effectiveBifrostStorageMode,
    engineBusyProvider,
    engineVerifyingProvider,
    showToast,
  ]);

  const handleVerifyBifrostKey = useCallback(
    async (
      provider: ByokProviderSlug,
      label: string,
      fallbackUnlocked: VideoPlatformSlug[]
    ) => {
      if (engineBusyProvider || engineVerifyingProvider) return;
      setEngineInlineError((prev) => ({ ...prev, [provider]: undefined }));
      setSeedanceConfigError(null);

      const draftKey = (engineKeyDrafts[provider] ?? '').trim();
      const storedDeviceKey = getDeviceByokKey(provider);
      const hasCloud = cloudByokConnections.some(
        (conn) => conn.provider === provider && conn.is_active
      );

      if (draftKey.length > 0) {
        const validation = validateProviderKeyFormat(provider, draftKey);
        if (!validation.valid) {
          setEngineInlineError((prev) => ({
            ...prev,
            [provider]:
              validation.error ?? `Enter a valid API key for ${label}.`,
          }));
          return;
        }
      } else if (!storedDeviceKey && !hasCloud) {
        setEngineInlineError((prev) => ({
          ...prev,
          [provider]: `Paste or save an API key for ${label} first.`,
        }));
        return;
      }

      let providerConfig: ByokProviderConfig | undefined;
      if (provider === 'seedance') {
        const cfgResult = buildSeedanceConfig();
        if (!cfgResult.valid) {
          setSeedanceConfigError(
            cfgResult.error ?? 'Invalid Seedance Endpoint ID.'
          );
          return;
        }
        providerConfig = cfgResult.config;
      } else if (provider === 'vertex_veo') {
        const projectId =
          draftKey.length > 0
            ? extractGcpProjectId(draftKey)
            : deviceVaultEntries.find((e) => e.provider === 'vertex_veo')
                ?.providerConfig?.gcpProjectId ??
              cloudByokConnections.find(
                (c) => c.provider === 'vertex_veo' && c.is_active
              )?.provider_config?.gcpProjectId;
        providerConfig = sanitizeByokProviderConfig({
          gcpLocation: gcpLocation || 'us-central1',
          ...(projectId ? { gcpProjectId: projectId } : {}),
        });
      } else if (provider === 'fal_ai') {
        providerConfig = sanitizeByokProviderConfig({
          falTier,
          tier: falTier,
        });
      }

      setEngineVerifyingProvider(provider);
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        const payload: {
          provider: ByokProviderSlug;
          rawKey?: string;
          useStoredCloudKey?: boolean;
          providerConfig?: ByokProviderConfig;
        } = {
          provider,
          ...(providerConfig ? { providerConfig } : {}),
        };

        if (draftKey.length > 0) {
          payload.rawKey = draftKey;
        } else if (storedDeviceKey) {
          headers['x-ff-byok-provider'] = provider;
          headers['x-ff-byok-key'] = storedDeviceKey;
        } else {
          payload.useStoredCloudKey = true;
        }

        const response = await fetch('/api/maker/byok/verify', {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
        });

        const data = await readJsonSafe<
          Partial<BifrostKeyVerifyResult> & { error?: string }
        >(response);
        if (!mountedRef.current) return;

        const status: BifrostHealthStatus =
          data?.status === 'verified' ||
          data?.status === 'invalid_key' ||
          data?.status === 'quota_exceeded' ||
          data?.status === 'unreachable'
            ? data.status
            : response.ok && data?.ok
              ? 'verified'
              : response.status === 401 || response.status === 403
                ? 'invalid_key'
                : response.status === 402 || response.status === 429
                  ? 'quota_exceeded'
                  : 'unreachable';

        const latencyMs =
          typeof data?.latencyMs === 'number' && Number.isFinite(data.latencyMs)
            ? Math.max(0, Math.round(data.latencyMs))
            : 0;
        const unlockedEngines = Array.isArray(data?.unlockedEngines)
          ? data.unlockedEngines
          : fallbackUnlocked;
        const message =
          data?.message?.trim() ||
          data?.error?.trim() ||
          (status === 'verified'
            ? `${label} connection verified.`
            : `Unable to verify ${label}.`);
        const verifiedAt =
          typeof data?.verifiedAt === 'string' && data.verifiedAt.trim()
            ? data.verifiedAt
            : new Date().toISOString();

        setEngineVerifyFeedback((prev) => ({
          ...prev,
          [provider]: {
            status,
            latencyMs,
            message,
            unlockedEngines,
            verifiedAt,
          },
        }));

        if (draftKey.length === 0 && storedDeviceKey) {
          const updated = updateDeviceByokMeta(provider, {
            lastHealthStatus: status,
            lastLatencyMs: latencyMs,
            lastVerifiedAt: verifiedAt,
            ...(providerConfig ? { providerConfig } : {}),
          });
          setDeviceVaultEntries(updated);
        }

        if (draftKey.length === 0 && hasCloud) {
          setCloudByokConnections((prev) =>
            prev.map((conn) =>
              conn.provider === provider
                ? {
                    ...conn,
                    last_health_status: status,
                    last_latency_ms: latencyMs,
                    last_verified_at: verifiedAt,
                  }
                : conn
            )
          );
        }

        if (status === 'verified') {
          showToast(`${label} verified · ${latencyMs}ms`);
        }
      } catch (err) {
        console.warn('[ForgeToolkitRack] BYOK verify failed:', err);
        if (!mountedRef.current) return;
        setEngineVerifyFeedback((prev) => ({
          ...prev,
          [provider]: {
            status: 'unreachable',
            latencyMs: 0,
            message:
              'Could not reach verification endpoint. Check network and retry.',
            unlockedEngines: fallbackUnlocked,
          },
        }));
      } finally {
        if (mountedRef.current) {
          setEngineVerifyingProvider(null);
        }
      }
    },
    [
      buildSeedanceConfig,
      cloudByokConnections,
      deviceVaultEntries,
      engineBusyProvider,
      engineKeyDrafts,
      engineVerifyingProvider,
      falTier,
      gcpLocation,
      showToast,
    ]
  );

  const handleRemoveBifrostKey = useCallback(
    async (provider: ByokProviderSlug, label: string) => {
      if (engineBusyProvider || engineVerifyingProvider) return;
      setEngineInlineError((prev) => ({ ...prev, [provider]: undefined }));
      setEngineConfirmRemove(null);
      setEngineBusyProvider(provider);

      try {
        const remaining = removeDeviceByokKey(provider);
        setDeviceVaultEntries(remaining);
        setEngineKeyDrafts((prev) => ({ ...prev, [provider]: '' }));
        setEngineVerifyFeedback((prev) => {
          const next = { ...prev };
          delete next[provider];
          return next;
        });

        const query = new URLSearchParams({ provider });
        const response = await fetch(`/api/maker/byok?${query.toString()}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ provider }),
        });

        if (response.ok || response.status === 401 || response.status === 404) {
          setCloudByokConnections((prev) =>
            prev.filter((conn) => conn.provider !== provider)
          );
        }

        showToast(`Removed ${label} key.`);
        dispatchByokUpdatedEvent();
      } catch (err) {
        console.warn('[ForgeToolkitRack] BYOK remove warning:', err);
        setCloudByokConnections((prev) =>
          prev.filter((conn) => conn.provider !== provider)
        );
        showToast(`Removed ${label} key from this browser.`);
        dispatchByokUpdatedEvent();
      } finally {
        if (mountedRef.current) {
          setEngineBusyProvider(null);
        }
      }
    },
    [engineBusyProvider, engineVerifyingProvider, showToast]
  );

  const endpointDisplay = useMemo(
    () => parseEndpointDisplay(comfyEndpointUrl),
    [comfyEndpointUrl]
  );

  const localGpuHeadline = comfyGpuStats
    ? shortenGpuName(comfyGpuStats.primaryGpuName)
    : endpointDisplay.host;

  const localGpuSubtitle = comfyGpuStats
    ? `${comfyGpuStats.vramFreeGb} GB Free · ${endpointDisplay.port}`
    : comfyOfflineNote
      ? `Offline · ${endpointDisplay.port}`
      : `Connect · ${endpointDisplay.port}`;

  const isArmoryView = view === 'armory';
  const isBifrostView = view === 'bifrost';

  return (
    <div className="space-y-1.5 sm:space-y-4 min-w-0">
      {/* Split Mode Header */}
      {isArmoryView ? (
        <header
          data-guide-anchor="armory-header"
          className="flex flex-nowrap sm:flex-wrap items-center sm:items-start justify-between gap-1.5 sm:gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-1.5 sm:px-4 sm:py-3.5 min-w-0"
        >
          <div className="min-w-0 flex-1 space-y-0.5">
            <h2 className="font-serif text-[18px] sm:text-[22px] font-medium leading-tight text-[#191817] whitespace-nowrap sm:whitespace-normal">
              <span className="sm:hidden">Armory</span>
              <span className="hidden sm:inline">Armory · Presets &amp; Craft Kit</span>
            </h2>
            <p className="hidden sm:block text-xs leading-relaxed text-[#57534E]">
              Reusable prompt recipes, seed/SREF looks, LoRAs, and pinned tools ready to copy or stamp straight into your active shot.
            </p>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              aria-expanded={quickAddOpen}
              onClick={() => setQuickAddOpen((prev) => !prev)}
              className={`sm:hidden inline-flex min-h-[44px] min-w-[44px] shrink-0 whitespace-nowrap items-center justify-center gap-1 rounded-full border px-3 text-xs font-semibold transition-colors ${
                quickAddOpen
                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                  : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
              }`}
            >
              {quickAddOpen ? (
                <X className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <Plus className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
              )}
              <span>Quick-Add</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCustomForm((prev) => !prev)}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 whitespace-nowrap items-center justify-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 sm:px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              {showCustomForm ? (
                <>
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cancel</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  <span className="sm:hidden">Custom</span>
                  <span className="hidden sm:inline">Custom Preset</span>
                </>
              )}
            </button>
          </div>
        </header>
      ) : (
        <header className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] px-4 py-4 min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bifrost 2.0 · Zero-Markup Mesh</span>
            </span>
          </div>
          <h2 className="font-serif text-[22px] font-medium leading-tight text-[#191817]">
            The Bifrost · Engines &amp; Keys
          </h2>
          <p className="text-xs leading-relaxed text-[#57534E]">
            Route shots directly across 8 AI video studios &amp; local GPUs using your own keys — pay providers directly at cost with zero platform markup.
          </p>
        </header>
      )}

      {/* Bifrost View: Inline Engine Control Deck */}
      {isBifrostView && (
        <div className="space-y-4 min-w-0">
          {/* Bifrost Spark Wallet Card */}
          <section
            aria-label="Bifrost Spark Wallet"
            data-testid="bifrost-spark-wallet"
            data-guide-anchor="bifrost-wallet"
            className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 md:p-5 space-y-2.5 md:space-y-3 min-w-0"
          >
            <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between min-w-0">
              {/* Mobile Compact 2-Row Wallet Layout */}
              <div className="flex flex-col gap-2 w-full min-w-0 md:hidden">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5 w-full min-w-0">
                  <div className="flex items-center gap-1 min-[390px]:gap-1.5 min-w-0">
                    <Zap
                      className="h-3.5 w-3.5 min-[390px]:h-4 min-[390px]:w-4 shrink-0 text-[#C84B31]"
                      aria-hidden="true"
                    />
                    <h3 className="font-serif text-[15px] min-[390px]:text-[16px] font-semibold leading-tight text-[#191817] whitespace-nowrap">
                      Spark Wallet
                    </h3>
                    {sparkWallet?.isSandboxMode === true && (
                      <span className="inline-flex shrink-0 items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-1.5 py-0.5 text-[10px] font-semibold leading-none text-[#57534E] whitespace-nowrap">
                        Sandbox
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1 min-[390px]:gap-1.5 shrink-0">
                    <span className="inline-flex items-center rounded-full bg-[#ECE9E1] px-2 min-[390px]:px-2.5 py-1 text-[12px] min-[390px]:text-[12.5px] font-semibold text-[#191817] whitespace-nowrap tabular-nums">
                      {formatSparkCredits(availableCredits)} ⚡
                      {heldCredits > 0 ? ` · ${formatSparkCredits(heldCredits)} Held` : ''}
                    </span>

                    {welcomeClaimable && availableCredits === 0 ? (
                      <button
                        type="button"
                        disabled={sparkClaimingWelcome}
                        onClick={() => void handleClaimWelcomeSpark()}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-full bg-[#191817] px-2.5 min-[390px]:px-3.5 text-[12px] min-[390px]:text-[12.5px] font-medium text-[#FAF9F6] whitespace-nowrap hover:opacity-90 disabled:opacity-55 transition-opacity"
                      >
                        {sparkClaimingWelcome ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            <span>Claiming…</span>
                          </>
                        ) : (
                          <span>Claim {WELCOME_SPARK_GRANT} ⚡</span>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSparkModalOpen(true)}
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full bg-[#191817] px-2.5 min-[390px]:px-3.5 text-[12px] min-[390px]:text-[12.5px] font-medium text-[#FAF9F6] whitespace-nowrap hover:opacity-90 transition-opacity"
                      >
                        + Top Up
                      </button>
                    )}
                  </div>
                </div>

                <div
                  data-testid="bifrost-wallet-copy"
                  className="flex items-center justify-between gap-2 w-full min-w-0 text-[12px] text-[#57534E]"
                >
                  <p className="min-w-0 flex-1 leading-snug">
                    Gemini Omni &amp; Seedance ready · Failed renders auto-refund · BYOK $0
                  </p>
                  {recentLedger.length > 0 && (
                    <button
                      type="button"
                      aria-expanded={ledgerOpen}
                      onClick={() => setLedgerOpen((prev) => !prev)}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-0.5 whitespace-nowrap px-1 text-[12px] font-semibold text-[#191817] hover:text-[#A63A22] transition-colors"
                    >
                      <span>Activity</span>
                      {ledgerOpen ? (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Desktop Wallet Header Layout */}
              <div className="hidden md:flex md:flex-1 md:items-center md:justify-between md:gap-4 min-w-0">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FBF1EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
                      <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>Managed Dual-Rail</span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        sparkWallet?.managedGeminiAvailable
                          ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                          : 'bg-[#ECE9E1] text-[#57534E]'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          sparkWallet?.managedGeminiAvailable
                            ? 'bg-[#3B6E5C]'
                            : 'bg-[#6E6A63]/50'
                        }`}
                        aria-hidden="true"
                      />
                      <span>Gemini Omni</span>
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        sparkWallet?.managedSeedanceAvailable
                          ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                          : 'bg-[#ECE9E1] text-[#57534E]'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          sparkWallet?.managedSeedanceAvailable
                            ? 'bg-[#3B6E5C]'
                            : 'bg-[#6E6A63]/50'
                        }`}
                        aria-hidden="true"
                      />
                      <span>Seedance</span>
                    </span>
                    {sparkIsSandboxMode && (
                      <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#57534E]">
                        Sandbox Test Mode
                      </span>
                    )}
                  </div>

                  <h3 className="font-serif text-[20px] font-medium leading-tight text-[#191817]">
                    Bifrost Spark Wallet
                  </h3>
                  <p className="text-xs leading-relaxed text-[#57534E]">
                    Render Gemini Omni 1.2 &amp; Seedance with zero API keys — failed renders refund automatically. Personal BYOK stays $0.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <span className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs font-semibold tabular-nums text-[#191817]">
                    <span className="text-[#57534E] font-medium">Available</span>
                    <span>{formatSparkCredits(availableCredits)} ⚡</span>
                  </span>
                  <span className="inline-flex min-h-[36px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs font-semibold tabular-nums text-[#57534E]">
                    <span className="font-medium">Held</span>
                    <span>{formatSparkCredits(heldCredits)} ⚡</span>
                  </span>
                </div>
              </div>
            </div>

            {sparkVerifyingSession && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-xs text-[#57534E]"
              >
                <Loader2
                  className="h-3.5 w-3.5 shrink-0 animate-spin text-[#C84B31]"
                  aria-hidden="true"
                />
                <span>Confirming your Stripe Spark Pack…</span>
              </div>
            )}

            {sparkCheckoutNotice && (
              <div
                role="status"
                className={`flex items-center justify-between gap-2 rounded-xl border pl-3 pr-1.5 py-1.5 text-xs leading-relaxed ${
                  sparkCheckoutNotice.tone === 'success'
                    ? 'bg-[#E6EFEA] border-[#3B6E5C]/30 text-[#2A5244]'
                    : 'bg-[#ECE9E1] border-[#DCD9D0] text-[#191817]'
                }`}
              >
                <div className="flex min-w-0 items-start gap-2 py-1">
                  {sparkCheckoutNotice.tone === 'success' ? (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#3B6E5C]"
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#57534E]"
                      aria-hidden="true"
                    />
                  )}
                  <span>{sparkCheckoutNotice.message}</span>
                </div>
                <button
                  type="button"
                  onClick={handleDismissSparkCheckoutNotice}
                  aria-label="Dismiss checkout notice"
                  className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full text-current opacity-75 hover:opacity-100 hover:bg-[#191817]/5 transition-colors"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            )}

            {sparkActionMessage && (
              <div
                role={sparkActionTone === 'error' ? 'alert' : 'status'}
                className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                  sparkActionTone === 'success'
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                    : sparkActionTone === 'error'
                      ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                      : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]'
                }`}
              >
                {sparkActionMessage}
              </div>
            )}

            <div className="hidden md:flex md:flex-wrap md:items-center md:gap-2">
              {welcomeClaimable && (
                <button
                  type="button"
                  disabled={sparkClaimingWelcome}
                  onClick={() => void handleClaimWelcomeSpark()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#3B6E5C]/35 bg-[#E6EFEA] px-4 text-xs font-semibold text-[#3B6E5C] hover:bg-[#DAE7E0] disabled:opacity-55 transition-colors"
                >
                  {sparkClaimingWelcome ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      <span>Claiming...</span>
                    </>
                  ) : (
                    <>
                      <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Claim {WELCOME_SPARK_GRANT} Free Spark</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setSparkModalOpen(true)}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Top Up Spark</span>
              </button>

              {recentLedger.length > 0 && (
                <button
                  type="button"
                  aria-expanded={ledgerOpen}
                  onClick={() => setLedgerOpen((prev) => !prev)}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  <span>Activity</span>
                  {ledgerOpen ? (
                    <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
                  )}
                </button>
              )}
            </div>

            {ledgerOpen && recentLedger.length > 0 && (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1">
                <ul className="divide-y divide-[#E2DFD7]/80">
                  {recentLedger.slice(0, 10).map((entry) => {
                    const isPositive =
                      entry.entry_type === 'welcome_grant' ||
                      entry.entry_type === 'pack_purchase' ||
                      entry.entry_type === 'render_release' ||
                      entry.entry_type === 'curator_grant' ||
                      entry.credits_delta > 0;
                    const deltaPrefix = entry.credits_delta > 0 ? '+' : '';
                    const label =
                      SPARK_LEDGER_ENTRY_LABELS[entry.entry_type] ?? entry.entry_type;

                    return (
                      <li
                        key={entry.id}
                        className="flex items-start justify-between gap-3 py-2 text-xs"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <p className="font-semibold text-[#191817]">{label}</p>
                          {entry.note ? (
                            <p className="text-[11px] text-[#57534E] break-words">
                              {entry.note}
                            </p>
                          ) : null}
                          <p className="text-[10px] tabular-nums text-[#57534E]">
                            {formatSparkLedgerTimestamp(entry.created_at)}
                          </p>
                        </div>

                        <div className="shrink-0 text-right space-y-0.5 tabular-nums">
                          <p
                            className={`font-semibold ${
                              isPositive ? 'text-[#3B6E5C]' : 'text-[#191817]'
                            }`}
                          >
                            {entry.credits_delta === 0
                              ? '0 ⚡'
                              : `${deltaPrefix}${formatSparkCredits(entry.credits_delta)} ⚡`}
                          </p>
                          <p className="text-[10px] text-[#57534E]">
                            Bal {formatSparkCredits(entry.available_after)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </section>

          {/* Strip 1: Bridge Telemetry & Routing Strip */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span
                  className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-xs font-semibold tabular-nums ${
                    readyEngineCount > 0
                      ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'bg-[#ECE9E1] text-[#57534E]'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      readyEngineCount > 0 ? 'bg-[#3B6E5C]' : 'bg-[#6E6A63]/50'
                    }`}
                    aria-hidden="true"
                  />
                  <span>
                    {readyEngineCount}{' '}
                    {readyEngineCount === 1 ? 'Engine Ready' : 'Engines Ready'}
                  </span>
                </span>

                <span
                  className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full px-3 text-xs font-medium ${
                    cloudEncryptionAvailable
                      ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'bg-[#ECE9E1] text-[#57534E]'
                  }`}
                >
                  {cloudEncryptionAvailable ? (
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <HardDrive className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {cloudEncryptionAvailable
                      ? 'Encrypted Cloud Ready'
                      : 'Browser Only'}
                  </span>
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <label
                    htmlFor="bifrost-routing-select"
                    className="shrink-0 text-[11px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    Default Route
                  </label>
                  <select
                    id="bifrost-routing-select"
                    value={routingPref}
                    onChange={(e) =>
                      handleRoutingPrefChange(
                        e.target.value as BifrostRoutingPreference
                      )
                    }
                    className="min-h-[44px] max-w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-base sm:text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                  >
                    {ROUTING_PREFERENCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setByokVaultOpen(true)}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  <KeyRound className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  <span>Manage All Keys</span>
                </button>
              </div>
            </div>

            {makerLevel < 2 && !isCurator && (
              <p className="rounded-xl border border-[#E2DFD7] bg-[#ECE9E1]/70 px-3.5 py-2 text-xs text-[#57534E]">
                Using Web Subscriptions · Direct API rendering unlocks at Lv. 2 Artisan
              </p>
            )}
          </section>

          {/* Strip 2: Featured 1-Key Multi-Engine Hub Card (fal.ai Accelerator) */}
          <section
            data-guide-anchor="bifrost-keys"
            className={`rounded-2xl border bg-[#FFFFFF] p-4 sm:p-5 space-y-4 min-w-0 transition-colors ${
              falIsConnected ? 'border-[#3B6E5C]/40' : 'border-[#E2DFD7]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FBF1EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    <span>1-Key Multi-Engine Hub</span>
                  </span>
                  {falIsConnected && falConnectedHint && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#3B6E5C]" aria-hidden="true" />
                      <span>Connected · {falConnectedHint}</span>
                    </span>
                  )}
                  {falHealthBadge && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${falHealthBadge.className}`}
                    >
                      <span>{falHealthBadge.label}</span>
                    </span>
                  )}
                </div>
                <h3 className="font-serif text-[20px] font-medium leading-tight text-[#191817]">
                  fal.ai Queue Hub
                </h3>
                <p className="text-xs leading-relaxed text-[#57534E]">
                  Paste <strong className="font-semibold text-[#191817]">1 fal.ai key</strong> to unlock{' '}
                  <span className="font-medium text-[#191817]">
                    Seedance · Kling · Luma Ray · Hailuo &amp; Wan
                  </span>{' '}
                  with automatic flash-tier cost protection enabled by default.
                </p>
              </div>

              <a
                href="https://fal.ai/dashboard/keys"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <span>Get fal.ai Key</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>

            {/* Storage Mode Switch + Key Entry */}
            <div className="space-y-2.5 min-w-0">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                <button
                  type="button"
                  disabled={!cloudEncryptionAvailable}
                  onClick={() => {
                    if (cloudEncryptionAvailable) {
                      bifrostStorageInitializedRef.current = true;
                      setBifrostStorageMode('encrypted_cloud');
                    }
                  }}
                  aria-pressed={effectiveBifrostStorageMode === 'encrypted_cloud'}
                  className={`flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    effectiveBifrostStorageMode === 'encrypted_cloud'
                      ? 'border-[#191817] bg-[#F6F4EF] text-[#191817]'
                      : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:text-[#191817]'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                  <span>
                    {cloudEncryptionAvailable
                      ? 'Encrypted Cloud'
                      : 'Encrypted Cloud (Unavailable)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setBifrostStorageMode('device_only')}
                  aria-pressed={effectiveBifrostStorageMode === 'device_only'}
                  className={`flex min-h-[44px] min-w-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                    effectiveBifrostStorageMode === 'device_only'
                      ? 'border-[#191817] bg-[#F6F4EF] text-[#191817]'
                      : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:text-[#191817]'
                  }`}
                >
                  <HardDrive className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                  <span>Browser Only</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                <div className="relative flex-1 min-w-0">
                  <input
                    type={engineKeyRevealed.fal_ai ? 'text' : 'password'}
                    value={engineKeyDrafts.fal_ai ?? ''}
                    onChange={(e) => {
                      setEngineKeyDrafts((prev) => ({
                        ...prev,
                        fal_ai: e.target.value,
                      }));
                      if (engineInlineError.fal_ai) {
                        setEngineInlineError((prev) => ({
                          ...prev,
                          fal_ai: undefined,
                        }));
                      }
                    }}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="fal.ai Multi-Engine Hub API Key"
                    placeholder={
                      falIsConnected
                        ? `Paste new fal.ai key to rotate (${falConnectedHint ?? 'connected'})`
                        : 'Paste key_id:key_secret or fal_...'
                    }
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] pl-3 pr-12 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setEngineKeyRevealed((prev) => ({
                        ...prev,
                        fal_ai: !prev.fal_ai,
                      }))
                    }
                    aria-label={
                      engineKeyRevealed.fal_ai
                        ? 'Hide fal.ai key'
                        : 'Reveal fal.ai key'
                    }
                    className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#57534E] hover:text-[#191817]"
                  >
                    {engineKeyRevealed.fal_ai ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={
                      engineBusyProvider !== null ||
                      engineVerifyingProvider !== null ||
                      !(engineKeyDrafts.fal_ai ?? '').trim()
                    }
                    onClick={() => void handleSaveBifrostKey('fal_ai', 'fal.ai Hub')}
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-45 transition-opacity"
                  >
                    {engineBusyProvider === 'fal_ai' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Save Hub Key</span>
                  </button>

                  <button
                    type="button"
                    disabled={
                      engineBusyProvider !== null ||
                      engineVerifyingProvider !== null ||
                      (!(engineKeyDrafts.fal_ai ?? '').trim() && !falIsConnected)
                    }
                    onClick={() =>
                      void handleVerifyBifrostKey('fal_ai', 'fal.ai Hub', [
                        ...FAL_HUB_UNLOCKED_ENGINES,
                      ])
                    }
                    className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45 transition-colors"
                  >
                    {engineVerifyingProvider === 'fal_ai' ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ShieldCheck
                        className="h-3.5 w-3.5 text-[#3B6E5C]"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {engineVerifyingProvider === 'fal_ai'
                        ? 'Verifying...'
                        : 'Verify Key'}
                    </span>
                  </button>

                  {falIsConnected && engineConfirmRemove !== 'fal_ai' && (
                    <button
                      type="button"
                      disabled={
                        engineBusyProvider !== null ||
                        engineVerifyingProvider !== null
                      }
                      onClick={() => setEngineConfirmRemove('fal_ai')}
                      className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#57534E] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#A63A22] disabled:opacity-45 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>

              {falIsConnected && engineConfirmRemove === 'fal_ai' && (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-3 py-2"
                >
                  <span className="text-xs font-medium text-[#A63A22]">
                    Remove fal.ai Hub key from this browser &amp; cloud?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRemoveBifrostKey('fal_ai', 'fal.ai Hub')}
                      className="inline-flex min-h-[44px] items-center rounded-full border border-[#C84B31]/40 bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#A63A22] hover:bg-[#FBF1EE] transition-colors"
                    >
                      Confirm Remove
                    </button>
                    <button
                      type="button"
                      onClick={() => setEngineConfirmRemove(null)}
                      className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#57534E] hover:text-[#191817] transition-colors"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}

              {engineInlineError.fal_ai && (
                <p
                  role="alert"
                  className="flex items-start gap-1.5 text-xs font-medium text-[#A63A22]"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{engineInlineError.fal_ai}</span>
                </p>
              )}

              {falVerifyLive && (
                <div
                  role={falVerifyLive.status === 'verified' ? 'status' : 'alert'}
                  className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
                    falVerifyLive.status === 'verified'
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/70 text-[#3B6E5C]'
                      : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                  }`}
                >
                  <span className="font-semibold tabular-nums">
                    {getBifrostHealthBadgeMeta(
                      falVerifyLive.status,
                      falVerifyLive.latencyMs
                    ).label}
                    {' · '}
                  </span>
                  <span>{falVerifyLive.message}</span>
                </div>
              )}
            </div>

            {/* fal.ai Flash-Default Cost Guard Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>
                    {falTier === 'flash_default'
                      ? 'Flash-default cost guard active'
                      : 'Standard 50-Ref enabled'}
                  </span>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-pressed={falTier === 'flash_default'}
                  onClick={() => setFalTier('flash_default')}
                  className={`inline-flex min-h-[44px] items-center rounded-full border px-3 text-xs font-semibold transition-colors ${
                    falTier === 'flash_default'
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:text-[#191817]'
                  }`}
                >
                  Flash Default
                </button>
                <button
                  type="button"
                  aria-pressed={falTier === 'standard_50ref'}
                  onClick={() => setFalTier('standard_50ref')}
                  className={`inline-flex min-h-[44px] items-center rounded-full border px-3 text-xs font-semibold transition-colors ${
                    falTier === 'standard_50ref'
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:text-[#191817]'
                  }`}
                >
                  Standard 50-Ref
                </button>
                {falIsConnected && (
                  <button
                    type="button"
                    disabled={engineBusyProvider !== null || engineVerifyingProvider !== null}
                    onClick={() => void handleSaveHubConfigOnly('fal_ai')}
                    className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45 transition-colors"
                  >
                    Save Guard
                  </button>
                )}
              </div>
            </div>

            {/* 4 Live Unlocked-Engine Chips */}
            <div className="grid grid-cols-1 min-[420px]:grid-cols-2 sm:grid-cols-4 gap-2 pt-1 min-w-0">
              {FAL_HUB_UNLOCKED_ENGINES.map((slug) => {
                const state = resolvedConnections[slug];
                const isDirect = state.mode === 'connected_direct';
                const isViaHub = state.mode === 'connected_via_hub';
                const label = ENGINE_SHORT_NAME_MAP[slug] ?? slug;
                return (
                  <div
                    key={slug}
                    className={`flex min-h-[44px] min-w-0 items-center justify-between gap-1.5 rounded-xl border px-3 py-2 text-xs ${
                      isDirect || isViaHub
                        ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/70 text-[#3B6E5C]'
                        : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E]'
                    }`}
                  >
                    <span className="truncate font-semibold">{label}</span>
                    {isDirect ? (
                      <span className="shrink-0 text-[10px] font-semibold">
                        Direct
                      </span>
                    ) : isViaHub ? (
                      <CheckCircle2
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <span className="shrink-0 text-[10px]">Locked</span>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Strip 2B: Cost-Saver Hubs & Free Tiers */}
          <section className="space-y-3 min-w-0" aria-label="Cost-Saver Hubs and Free Tiers">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5 min-w-0">
                <h3 className="font-serif text-[18px] font-medium text-[#191817]">
                  Cost-Saver Hubs &amp; Free Tiers
                </h3>
                <p className="text-xs text-[#57534E]">
                  Drop per-second video spend by routing drafts, silent HD, text Counsel, and post-passes to the lowest-cost engines first.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 min-w-0">
              {/* 1. Runware 1-Key Wholesale Hub */}
              <article
                className={`flex flex-col justify-between rounded-2xl border bg-[#FFFFFF] p-4 space-y-3 min-w-0 transition-colors ${
                  runwareState.connected ? 'border-[#3B6E5C]/40' : 'border-[#E2DFD7]'
                }`}
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                          <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>$0/mo · Non-expiring credits</span>
                        </span>
                        {runwareState.connected && runwareState.hint && (
                          <span className="inline-flex items-center rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                            {runwareState.hint}
                          </span>
                        )}
                        {runwareState.healthBadge && (
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${runwareState.healthBadge.className}`}
                          >
                            {runwareState.healthBadge.label}
                          </span>
                        )}
                      </div>
                      <h4 className="font-serif text-[18px] font-medium text-[#191817]">
                        Runware 1-Key Wholesale Hub
                      </h4>
                      <p className="text-xs leading-relaxed text-[#57534E]">
                        ~$0.035–$0.10/s Seedance Flash &amp; Kling Drafts, PixVerse &amp; lipsync fallback on one non-expiring credit balance.
                      </p>
                    </div>
                    <a
                      href="https://my.runware.ai/keys"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                    >
                      <span>Get Key</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>

                  <div className="relative min-w-0">
                    <input
                      type={engineKeyRevealed.runware ? 'text' : 'password'}
                      value={engineKeyDrafts.runware ?? ''}
                      onChange={(e) => {
                        setEngineKeyDrafts((prev) => ({
                          ...prev,
                          runware: e.target.value,
                        }));
                        if (engineInlineError.runware) {
                          setEngineInlineError((prev) => ({
                            ...prev,
                            runware: undefined,
                          }));
                        }
                      }}
                      autoComplete="off"
                      spellCheck={false}
                      aria-label="Runware 1-Key Wholesale Hub API Key"
                      placeholder={
                        runwareState.connected && runwareState.hint
                          ? `Rotate key (${runwareState.hint})`
                          : 'Paste Runware API key'
                      }
                      className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] pl-3 pr-12 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEngineKeyRevealed((prev) => ({
                          ...prev,
                          runware: !prev.runware,
                        }))
                      }
                      aria-label={
                        engineKeyRevealed.runware
                          ? 'Hide Runware key'
                          : 'Reveal Runware key'
                      }
                      className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#57534E] hover:text-[#191817]"
                    >
                      {engineKeyRevealed.runware ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        engineBusyProvider !== null ||
                        engineVerifyingProvider !== null ||
                        !(engineKeyDrafts.runware ?? '').trim()
                      }
                      onClick={() =>
                        void handleSaveBifrostKey(
                          'runware',
                          'Runware Wholesale Hub'
                        )
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-45 transition-opacity"
                    >
                      {engineBusyProvider === 'runware' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Save Hub Key</span>
                    </button>
                    <button
                      type="button"
                      disabled={
                        engineBusyProvider !== null ||
                        engineVerifyingProvider !== null ||
                        (!(engineKeyDrafts.runware ?? '').trim() &&
                          !runwareState.connected)
                      }
                      onClick={() =>
                        void handleVerifyBifrostKey(
                          'runware',
                          'Runware Wholesale Hub',
                          [...RUNWARE_HUB_UNLOCKED_ENGINES]
                        )
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45 transition-colors"
                    >
                      {engineVerifyingProvider === 'runware' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                      )}
                      <span>
                        {engineVerifyingProvider === 'runware'
                          ? 'Verifying...'
                          : 'Verify Key'}
                      </span>
                    </button>
                    {runwareState.connected && engineConfirmRemove !== 'runware' && (
                      <button
                        type="button"
                        onClick={() => setEngineConfirmRemove('runware')}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#57534E] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#A63A22] transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                  {runwareState.connected && engineConfirmRemove === 'runware' && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-3 py-2 text-xs text-[#A63A22]"
                    >
                      <span>Remove Runware key?</span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleRemoveBifrostKey(
                            'runware',
                            'Runware Wholesale Hub'
                          )
                        }
                        className="inline-flex min-h-[44px] items-center rounded-full border border-[#C84B31]/40 bg-[#FFFFFF] px-3 text-xs font-semibold text-[#A63A22]"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setEngineConfirmRemove(null)}
                        className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#57534E]"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  {engineInlineError.runware && (
                    <p role="alert" className="text-[11px] font-medium text-[#A63A22]">
                      {engineInlineError.runware}
                    </p>
                  )}
                  {runwareState.live && (
                    <p
                      role={runwareState.live.status === 'verified' ? 'status' : 'alert'}
                      className={`rounded-xl border px-3 py-2 text-[11px] ${
                        runwareState.live.status === 'verified'
                          ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/70 text-[#3B6E5C]'
                          : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                      }`}
                    >
                      {runwareState.live.message}
                    </p>
                  )}
                </div>
              </article>

              {/* 2. Google Vertex AI Veo 3.1 Lite */}
              <article
                className={`flex flex-col justify-between rounded-2xl border bg-[#FFFFFF] p-4 space-y-3 min-w-0 transition-colors ${
                  vertexState.connected ? 'border-[#3B6E5C]/40' : 'border-[#E2DFD7]'
                }`}
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                          $0.03–$0.05/s silent HD
                        </span>
                        {vertexState.connected && vertexState.hint && (
                          <span className="inline-flex items-center rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[11px] font-semibold text-[#191817]">
                            {vertexState.hint}
                          </span>
                        )}
                        {vertexState.healthBadge && (
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${vertexState.healthBadge.className}`}
                          >
                            {vertexState.healthBadge.label}
                          </span>
                        )}
                      </div>
                      <h4 className="font-serif text-[18px] font-medium text-[#191817]">
                        Google Vertex AI Veo 3.1 Lite
                      </h4>
                      <p className="text-xs leading-relaxed text-[#57534E]">
                        Paste GCP Service Account JSON to render silent 720p/1080p HD directly on your cloud credits.
                      </p>
                    </div>
                    <a
                      href="https://console.cloud.google.com/iam-admin/serviceaccounts"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                    >
                      <span>GCP Console</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-end min-w-0">
                    <div className="space-y-1 min-w-0">
                      <label
                        htmlFor="bifrost-vertex-location"
                        className="block text-[11px] font-semibold text-[#57534E]"
                      >
                        GCP Location (Optional)
                      </label>
                      <select
                        id="bifrost-vertex-location"
                        value={gcpLocation}
                        onChange={(e) => setGcpLocation(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                      >
                        {VERTEX_GCP_LOCATION_OPTIONS.map((loc) => (
                          <option key={loc} value={loc}>
                            {loc}
                          </option>
                        ))}
                      </select>
                    </div>
                    {vertexState.connected && (
                      <button
                        type="button"
                        disabled={
                          engineBusyProvider !== null ||
                          engineVerifyingProvider !== null
                        }
                        onClick={() => void handleSaveHubConfigOnly('vertex_veo')}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45 transition-colors"
                      >
                        Save Region
                      </button>
                    )}
                  </div>

                  <textarea
                    rows={3}
                    value={engineKeyDrafts.vertex_veo ?? ''}
                    onChange={(e) => {
                      setEngineKeyDrafts((prev) => ({
                        ...prev,
                        vertex_veo: e.target.value,
                      }));
                      if (engineInlineError.vertex_veo) {
                        setEngineInlineError((prev) => ({
                          ...prev,
                          vertex_veo: undefined,
                        }));
                      }
                    }}
                    autoComplete="off"
                    spellCheck={false}
                    aria-label="Google Vertex AI Veo 3.1 Lite Service Account JSON"
                    placeholder='{"type":"service_account","project_id":"...","client_email":"...","private_key":"..."}'
                    className="min-h-[84px] w-full resize-y rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-2 text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                  {(engineKeyDrafts.vertex_veo ?? '').trim().length > 0 && (
                    <p className="text-[11px] font-medium text-[#57534E]">
                      Preview hint: {maskApiKeyHint(engineKeyDrafts.vertex_veo ?? '')}
                    </p>
                  )}
                </div>

                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        engineBusyProvider !== null ||
                        engineVerifyingProvider !== null ||
                        !(engineKeyDrafts.vertex_veo ?? '').trim()
                      }
                      onClick={() =>
                        void handleSaveBifrostKey(
                          'vertex_veo',
                          'Vertex Veo 3.1 Lite'
                        )
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-45 transition-opacity"
                    >
                      {engineBusyProvider === 'vertex_veo' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Save Service JSON</span>
                    </button>
                    <button
                      type="button"
                      disabled={
                        engineBusyProvider !== null ||
                        engineVerifyingProvider !== null ||
                        (!(engineKeyDrafts.vertex_veo ?? '').trim() &&
                          !vertexState.connected)
                      }
                      onClick={() =>
                        void handleVerifyBifrostKey(
                          'vertex_veo',
                          'Vertex Veo 3.1 Lite',
                          ['veo']
                        )
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45 transition-colors"
                    >
                      {engineVerifyingProvider === 'vertex_veo' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                      )}
                      <span>
                        {engineVerifyingProvider === 'vertex_veo'
                          ? 'Verifying...'
                          : 'Verify Key'}
                      </span>
                    </button>
                    {vertexState.connected && engineConfirmRemove !== 'vertex_veo' && (
                      <button
                        type="button"
                        onClick={() => setEngineConfirmRemove('vertex_veo')}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#57534E] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#A63A22] transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                  {vertexState.connected && engineConfirmRemove === 'vertex_veo' && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-3 py-2 text-xs text-[#A63A22]"
                    >
                      <span>Remove Vertex Service Account JSON?</span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleRemoveBifrostKey(
                            'vertex_veo',
                            'Vertex Veo 3.1 Lite'
                          )
                        }
                        className="inline-flex min-h-[44px] items-center rounded-full border border-[#C84B31]/40 bg-[#FFFFFF] px-3 text-xs font-semibold text-[#A63A22]"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setEngineConfirmRemove(null)}
                        className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#57534E]"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  {engineInlineError.vertex_veo && (
                    <p role="alert" className="text-[11px] font-medium text-[#A63A22]">
                      {engineInlineError.vertex_veo}
                    </p>
                  )}
                  {vertexState.live && (
                    <p
                      role={vertexState.live.status === 'verified' ? 'status' : 'alert'}
                      className={`rounded-xl border px-3 py-2 text-[11px] ${
                        vertexState.live.status === 'verified'
                          ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/70 text-[#3B6E5C]'
                          : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                      }`}
                    >
                      {vertexState.live.message}
                    </p>
                  )}
                </div>
              </article>

              {/* 3. Groq / OpenRouter Free Odin Brain */}
              <article
                className={`flex flex-col justify-between rounded-2xl border bg-[#FFFFFF] p-4 space-y-3 min-w-0 transition-colors ${
                  groqState.connected ? 'border-[#3B6E5C]/40' : 'border-[#E2DFD7]'
                }`}
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                          $0 text Counsel
                        </span>
                        {groqState.connected && groqState.hint && (
                          <span className="inline-flex items-center rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                            {groqState.hint}
                          </span>
                        )}
                        {groqState.healthBadge && (
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${groqState.healthBadge.className}`}
                          >
                            {groqState.healthBadge.label}
                          </span>
                        )}
                      </div>
                      <h4 className="font-serif text-[18px] font-medium text-[#191817]">
                        Groq / OpenRouter Free Odin Brain
                      </h4>
                      <p className="text-xs leading-relaxed text-[#57534E]">
                        Offload Eye of Odin script &amp; prompt Counsel to free Llama 3.3 70B tiers so video credits stay focused on pixels.
                      </p>
                    </div>
                    <a
                      href="https://console.groq.com/keys"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                    >
                      <span>Get Groq Key</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  </div>

                  <div className="relative min-w-0">
                    <input
                      type={engineKeyRevealed.groq ? 'text' : 'password'}
                      value={engineKeyDrafts.groq ?? ''}
                      onChange={(e) => {
                        setEngineKeyDrafts((prev) => ({
                          ...prev,
                          groq: e.target.value,
                        }));
                        if (engineInlineError.groq) {
                          setEngineInlineError((prev) => ({
                            ...prev,
                            groq: undefined,
                          }));
                        }
                      }}
                      autoComplete="off"
                      spellCheck={false}
                      aria-label="Groq Free Odin Brain API Key"
                      placeholder={
                        groqState.connected && groqState.hint
                          ? `Rotate key (${groqState.hint})`
                          : 'Paste gsk_... key'
                      }
                      className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] pl-3 pr-12 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEngineKeyRevealed((prev) => ({
                          ...prev,
                          groq: !prev.groq,
                        }))
                      }
                      aria-label={
                        engineKeyRevealed.groq ? 'Hide Groq key' : 'Reveal Groq key'
                      }
                      className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#57534E] hover:text-[#191817]"
                    >
                      {engineKeyRevealed.groq ? (
                        <EyeOff className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Eye className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={
                        engineBusyProvider !== null ||
                        engineVerifyingProvider !== null ||
                        !(engineKeyDrafts.groq ?? '').trim()
                      }
                      onClick={() =>
                        void handleSaveBifrostKey('groq', 'Groq Free Brain')
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-45 transition-opacity"
                    >
                      {engineBusyProvider === 'groq' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Save Key</span>
                    </button>
                    <button
                      type="button"
                      disabled={
                        engineBusyProvider !== null ||
                        engineVerifyingProvider !== null ||
                        (!(engineKeyDrafts.groq ?? '').trim() && !groqState.connected)
                      }
                      onClick={() =>
                        void handleVerifyBifrostKey('groq', 'Groq Free Brain', [])
                      }
                      className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45 transition-colors"
                    >
                      {engineVerifyingProvider === 'groq' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                      )}
                      <span>
                        {engineVerifyingProvider === 'groq'
                          ? 'Verifying...'
                          : 'Verify Key'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setByokVaultOpen(true)}
                      className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                    >
                      OpenRouter Key
                    </button>
                    {groqState.connected && engineConfirmRemove !== 'groq' && (
                      <button
                        type="button"
                        onClick={() => setEngineConfirmRemove('groq')}
                        className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#57534E] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#A63A22] transition-colors"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                  {groqState.connected && engineConfirmRemove === 'groq' && (
                    <div
                      role="alert"
                      className="flex flex-wrap items-center gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-3 py-2 text-xs text-[#A63A22]"
                    >
                      <span>Remove Groq key?</span>
                      <button
                        type="button"
                        onClick={() =>
                          void handleRemoveBifrostKey('groq', 'Groq Free Brain')
                        }
                        className="inline-flex min-h-[44px] items-center rounded-full border border-[#C84B31]/40 bg-[#FFFFFF] px-3 text-xs font-semibold text-[#A63A22]"
                      >
                        Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => setEngineConfirmRemove(null)}
                        className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#57534E]"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  {engineInlineError.groq && (
                    <p role="alert" className="text-[11px] font-medium text-[#A63A22]">
                      {engineInlineError.groq}
                    </p>
                  )}
                  {groqState.live && (
                    <p
                      role={groqState.live.status === 'verified' ? 'status' : 'alert'}
                      className={`rounded-xl border px-3 py-2 text-[11px] ${
                        groqState.live.status === 'verified'
                          ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/70 text-[#3B6E5C]'
                          : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                      }`}
                    >
                      {groqState.live.message}
                    </p>
                  )}
                </div>
              </article>

              {/* 4. Modal Nidavellir GPU Pod */}
              <article className="flex flex-col justify-between rounded-2xl border border-[#3B6E5C]/35 bg-[#FFFFFF] p-4 space-y-3 min-w-0">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                      <Cpu className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>$30/mo free GPU tier</span>
                    </span>
                    <span className="inline-flex items-center rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                      Server-Managed
                    </span>
                  </div>
                  <h4 className="font-serif text-[18px] font-medium text-[#191817]">
                    Modal Nidavellir GPU Pod
                  </h4>
                  <p className="text-xs leading-relaxed text-[#57534E]">
                    Runs non-destructive open-weights finishing passes directly inside the Take Bin: MuseTalk 1.5 lip-sync, Real-CUGAN / SeedVR2 4K upscale, Wan 2.2 Mask Repair, Motion Drive, and 2.5D Depth Parallax.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {isCurator ? (
                    <Link
                      href="/curator/system"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                    >
                      <span>View Server Pod Status</span>
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  ) : (
                    <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#E6EFEA] px-4 text-xs font-semibold text-[#3B6E5C]">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Ready in Shot Take Bin</span>
                    </span>
                  )}
                </div>
              </article>
            </div>
          </section>
          <section data-guide-anchor="bifrost-launch" className="space-y-3 min-w-0">
            <div
              role="tablist"
              aria-label="Filter Bifrost engines"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar flex-nowrap pb-0.5 min-w-0 -mx-1 px-1 md:mx-0 md:px-0 md:gap-2"
            >
              {BIFROST_FILTER_PILLS.map((pill) => {
                const active = bifrostFilter === pill.key;
                const count =
                  pill.key === 'all'
                    ? BIFROST_ENGINE_CATALOG.length
                    : pill.key === 'ready'
                      ? readyEngineCount
                      : pill.key === 'direct_api'
                        ? BIFROST_ENGINE_CATALOG.filter((e) => e.supportsDirectApi)
                            .length
                        : BIFROST_ENGINE_CATALOG.filter((e) => e.supportsLocalGpu)
                            .length;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setBifrostFilter(pill.key)}
                    className="group inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
                  >
                    <span
                      className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#191817] text-[#FAF9F6]'
                          : 'border border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] group-hover:text-[#191817]'
                      }`}
                    >
                      <span>{pill.label}</span>
                      <span
                        className={`tabular-nums text-[11px] ${
                          active ? 'text-[#FAF9F6]/75' : 'text-[#57534E]'
                        }`}
                      >
                        {count}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {filteredBifrostEngines.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#E2DFD7] bg-[#FFFFFF] px-4 py-8 text-center space-y-2.5">
                <p className="font-serif text-lg font-medium text-[#191817]">
                  No engines ready yet
                </p>
                <p className="text-xs text-[#57534E]">
                  Add a fal.ai Hub key above to unlock 4 engines at once, or connect any studio directly below.
                </p>
                <button
                  type="button"
                  onClick={() => setBifrostFilter('all')}
                  className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  Show All Engines
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 min-w-0">
                {filteredBifrostEngines.map((engine) => {
                  const conn = resolvedConnections[engine.platform];
                  const isExpanded = expandedEngine === engine.platform;
                  const directSlug = engine.directProvider;
                  const directDevice = directSlug
                    ? deviceVaultEntries.find((e) => e.provider === directSlug) ?? null
                    : null;
                  const directCloud = directSlug
                    ? cloudByokConnections.find(
                        (c) => c.provider === directSlug && c.is_active
                      ) ?? null
                    : null;
                  const hasDirectKey = Boolean(directDevice || directCloud);
                  const draftKey = directSlug
                    ? engineKeyDrafts[directSlug] ?? ''
                    : '';
                  const isRevealed = directSlug
                    ? Boolean(engineKeyRevealed[directSlug])
                    : false;
                  const liveVerify = directSlug
                    ? engineVerifyFeedback[directSlug] ?? null
                    : null;
                  const inlineErr = directSlug
                    ? engineInlineError[directSlug] ?? null
                    : null;
                  const studioHref = buildAffiliateStudioHref(
                    engine.affiliateToolSlug,
                    creatorHandle
                  );

                  const badgeInfo =
                    conn.mode === 'connected_direct'
                      ? {
                          label:
                            conn.activeProvider === 'vertex_veo'
                              ? typeof conn.latencyMs === 'number' &&
                                conn.healthStatus === 'verified'
                                ? `Vertex Veo Lite · ${Math.round(conn.latencyMs)}ms`
                                : 'Vertex Veo Lite'
                              : typeof conn.latencyMs === 'number' &&
                                  conn.healthStatus === 'verified'
                                ? `Direct Key · ${Math.round(conn.latencyMs)}ms`
                                : 'Direct Key',
                          dotClass: 'bg-[#3B6E5C]',
                          pillClass: 'bg-[#E6EFEA] text-[#3B6E5C]',
                        }
                      : conn.mode === 'connected_via_hub'
                        ? {
                            label:
                              conn.activeProvider === 'runware'
                                ? typeof conn.latencyMs === 'number' &&
                                  conn.healthStatus === 'verified'
                                  ? `Ready via Runware · ${Math.round(conn.latencyMs)}ms`
                                  : 'Ready via Runware'
                                : typeof conn.latencyMs === 'number' &&
                                    conn.healthStatus === 'verified'
                                  ? `Ready via fal.ai · ${Math.round(conn.latencyMs)}ms`
                                  : 'Ready via fal.ai',
                            dotClass: 'bg-[#3B6E5C]',
                            pillClass: 'bg-[#E6EFEA] text-[#3B6E5C]',
                          }
                        : conn.mode === 'local_gpu_online'
                          ? {
                              label: 'Local GPU Online',
                              dotClass: 'bg-[#3B6E5C]',
                              pillClass: 'bg-[#E6EFEA] text-[#3B6E5C]',
                            }
                          : {
                              label: 'Web Launchpad',
                              dotClass: 'bg-[#6E6A63]/50',
                              pillClass: 'bg-[#ECE9E1] text-[#57534E]',
                            };

                  const hasErrorHealth =
                    conn.healthStatus === 'invalid_key' ||
                    conn.healthStatus === 'quota_exceeded' ||
                    conn.healthStatus === 'unreachable';

                  const verifyTargetProvider: ByokProviderSlug | null =
                    draftKey.trim().length > 0 && directSlug
                      ? directSlug
                      : hasDirectKey && directSlug
                        ? directSlug
                        : conn.mode === 'connected_via_hub'
                          ? conn.activeProvider ?? 'fal_ai'
                          : directSlug;

                  return (
                    <article
                      key={engine.platform}
                      className={`flex flex-col justify-between rounded-2xl border bg-[#FFFFFF] p-4 min-w-0 transition-colors ${
                        conn.isReady
                          ? 'border-[#3B6E5C]/35'
                          : 'border-[#E2DFD7]'
                      }`}
                    >
                      <div className="space-y-3 min-w-0">
                        {/* Status Row */}
                        <div className="flex flex-wrap items-center justify-between gap-1.5 min-w-0">
                          <span
                            className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${badgeInfo.pillClass}`}
                          >
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${badgeInfo.dotClass}`}
                              aria-hidden="true"
                            />
                            <span className="truncate">{badgeInfo.label}</span>
                          </span>

                          {hasErrorHealth && conn.healthStatus && (
                            <span className="inline-flex items-center rounded-full bg-[#F9ECE8] px-2 py-0.5 text-[10px] font-semibold text-[#A63A22]">
                              {
                                getBifrostHealthBadgeMeta(
                                  conn.healthStatus,
                                  conn.latencyMs
                                ).label
                              }
                            </span>
                          )}
                        </div>

                        {/* Title & Tagline */}
                        <div className="space-y-1 min-w-0">
                          <h3 className="font-serif text-[18px] font-medium leading-snug text-[#191817]">
                            {engine.displayName}
                          </h3>
                          <p className="text-xs leading-relaxed text-[#57534E]">
                            {engine.tagline}
                          </p>
                        </div>

                        {/* Craft Strengths */}
                        <ul className="space-y-1 text-xs text-[#57534E]">
                          {engine.craftStrengths.slice(0, 3).map((strength) => (
                            <li
                              key={strength}
                              className="flex items-start gap-2 min-w-0"
                            >
                              <span
                                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]/75"
                                aria-hidden="true"
                              />
                              <span className="min-w-0 leading-snug">
                                {strength}
                              </span>
                            </li>
                          ))}
                        </ul>

                        {/* Specs Pills */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#191817]">
                            {engine.typicalDraftCostLabel}
                          </span>
                          {engine.supportsNativeAudio && (
                            <span className="rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                              Native Audio
                            </span>
                          )}
                          {engine.resolutionBadges.map((res) => (
                            <span
                              key={res}
                              className="rounded-full bg-[#F6F4EF] border border-[#E2DFD7] px-2 py-0.5 text-[10px] font-medium text-[#57534E]"
                            >
                              {res}
                            </span>
                          ))}
                          <span className="rounded-full bg-[#F6F4EF] border border-[#E2DFD7] px-2 py-0.5 text-[10px] font-medium tabular-nums text-[#57534E]">
                            {engine.supportedAspectRatios.slice(0, 3).join(' · ')}
                            {engine.supportedAspectRatios.length > 3
                              ? ` +${engine.supportedAspectRatios.length - 3}`
                              : ''}
                          </span>
                        </div>

                        {/* ComfyUI Local GPU Readout */}
                        {engine.supportsLocalGpu && (
                          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2.5 flex items-center justify-between gap-2 min-w-0">
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-[#191817] tabular-nums">
                                {localGpuHeadline}
                              </p>
                              <p className="truncate text-[11px] text-[#57534E] tabular-nums">
                                {localGpuSubtitle}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleRefreshComfyStatus()}
                              disabled={comfyRefreshing}
                              aria-label="Refresh local ComfyUI GPU status"
                              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                            >
                              <RefreshCw
                                className={`h-3.5 w-3.5 ${
                                  comfyRefreshing ? 'animate-spin' : ''
                                }`}
                                aria-hidden="true"
                              />
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Card Footer Actions */}
                      <div className="mt-4 pt-3 border-t border-[#E2DFD7] space-y-2.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          {engine.supportsLocalGpu ? (
                            <button
                              type="button"
                              onClick={() => setComfyBridgeOpen(true)}
                              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                            >
                              <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {canDispatchLocalGpu
                                  ? 'Open ComfyUI Bridge'
                                  : 'Open Bridge (.json)'}
                              </span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => {
                                setExpandedEngine((curr) =>
                                  curr === engine.platform
                                    ? null
                                    : engine.platform
                                );
                                setEngineConfirmRemove(null);
                              }}
                              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                            >
                              <span>
                                {hasDirectKey ? 'Configure' : 'Connect'}
                              </span>
                              {isExpanded ? (
                                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>
                          )}

                          <a
                            href={studioHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                          >
                            <span>Open Web Studio</span>
                            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                          </a>
                        </div>

                        {/* Expandable Inline Connect / Configure Panel */}
                        {!engine.supportsLocalGpu &&
                          isExpanded &&
                          directSlug && (
                            <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2.5 min-w-0">
                              {conn.mode === 'connected_via_hub' && !hasDirectKey && (
                                <p className="text-[11px] leading-relaxed text-[#3B6E5C]">
                                  Ready now via fal.ai Hub. Add a direct{' '}
                                  {engine.shortName} key below only if you want to override hub routing.
                                </p>
                              )}

                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                                  {engine.shortName} Direct Key
                                </span>
                                <a
                                  href={engine.keyPortalUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex min-h-[44px] items-center gap-1 text-[11px] font-semibold text-[#191817] underline decoration-[#DCD9D0] underline-offset-2 hover:decoration-[#191817]"
                                >
                                  <span>Get Key</span>
                                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                                </a>
                              </div>

                              <div className="relative min-w-0">
                                <input
                                  type={isRevealed ? 'text' : 'password'}
                                  value={draftKey}
                                  onChange={(e) => {
                                    setEngineKeyDrafts((prev) => ({
                                      ...prev,
                                      [directSlug]: e.target.value,
                                    }));
                                    if (inlineErr) {
                                      setEngineInlineError((prev) => ({
                                        ...prev,
                                        [directSlug]: undefined,
                                      }));
                                    }
                                  }}
                                  autoComplete="off"
                                  spellCheck={false}
                                  aria-label={`${engine.displayName} API Key`}
                                  placeholder={
                                    hasDirectKey && conn.keyHint
                                      ? `Rotate key (${conn.keyHint})`
                                      : engine.keyPlaceholder
                                  }
                                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] pl-3 pr-12 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEngineKeyRevealed((prev) => ({
                                      ...prev,
                                      [directSlug]: !isRevealed,
                                    }))
                                  }
                                  aria-label={
                                    isRevealed
                                      ? `Hide ${engine.displayName} key`
                                      : `Reveal ${engine.displayName} key`
                                  }
                                  className="absolute right-0.5 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#57534E] hover:text-[#191817]"
                                >
                                  {isRevealed ? (
                                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                                  ) : (
                                    <Eye className="h-4 w-4" aria-hidden="true" />
                                  )}
                                </button>
                              </div>

                              {/* Seedance Direct Configuration Controls */}
                              {engine.platform === 'seedance' && (
                                <div className="space-y-2 pt-1 min-w-0">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 min-w-0">
                                    <div className="space-y-1 min-w-0">
                                      <label
                                        htmlFor="bifrost-seedance-tier"
                                        className="block text-[11px] font-semibold text-[#57534E]"
                                      >
                                        Model Tier
                                      </label>
                                      <select
                                        id="bifrost-seedance-tier"
                                        value={seedanceVariant}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          if (
                                            val === 'seedance_pro' ||
                                            val === 'seedance_lite'
                                          ) {
                                            setSeedanceVariant(val);
                                          }
                                        }}
                                        className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                                      >
                                        <option value="seedance_lite">
                                          Seedance Lite
                                        </option>
                                        <option value="seedance_pro">
                                          Seedance Pro
                                        </option>
                                      </select>
                                    </div>

                                    <div className="space-y-1 min-w-0">
                                      <label
                                        htmlFor="bifrost-seedance-region"
                                        className="block text-[11px] font-semibold text-[#57534E]"
                                      >
                                        Region
                                      </label>
                                      <select
                                        id="bifrost-seedance-region"
                                        value={seedanceRegion}
                                        onChange={(e) => {
                                          const val = e.target.value;
                                          if (
                                            val === 'ap-southeast' ||
                                            val === 'cn-beijing'
                                          ) {
                                            setSeedanceRegion(val);
                                          }
                                        }}
                                        className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                                      >
                                        <option value="ap-southeast">
                                          ap-southeast
                                        </option>
                                        <option value="cn-beijing">
                                          cn-beijing
                                        </option>
                                      </select>
                                    </div>
                                  </div>

                                  <div className="space-y-1 min-w-0">
                                    <label
                                      htmlFor="bifrost-seedance-endpoint"
                                      className="block text-[11px] font-semibold text-[#57534E]"
                                    >
                                      BytePlus Endpoint ID (Optional)
                                    </label>
                                    <input
                                      id="bifrost-seedance-endpoint"
                                      type="text"
                                      value={seedanceEndpointId}
                                      onChange={(e) => {
                                        setSeedanceEndpointId(e.target.value);
                                        if (seedanceConfigError) {
                                          setSeedanceConfigError(null);
                                        }
                                      }}
                                      placeholder="ep-202506..."
                                      autoComplete="off"
                                      spellCheck={false}
                                      className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                                    />
                                  </div>

                                  {seedanceConfigError && (
                                    <p className="text-[11px] font-medium text-[#A63A22]">
                                      {seedanceConfigError}
                                    </p>
                                  )}

                                  {hasDirectKey && !draftKey.trim() && (
                                    <button
                                      type="button"
                                      disabled={
                                        engineBusyProvider !== null ||
                                        engineVerifyingProvider !== null
                                      }
                                      onClick={() =>
                                        void handleSaveSeedanceConfigOnly()
                                      }
                                      className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45 transition-colors"
                                    >
                                      Save Seedance Config
                                    </button>
                                  )}
                                </div>
                              )}

                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <button
                                  type="button"
                                  disabled={
                                    engineBusyProvider !== null ||
                                    engineVerifyingProvider !== null ||
                                    !draftKey.trim()
                                  }
                                  onClick={() =>
                                    void handleSaveBifrostKey(
                                      directSlug,
                                      engine.displayName
                                    )
                                  }
                                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-45 transition-opacity"
                                >
                                  {engineBusyProvider === directSlug ? (
                                    <Loader2
                                      className="h-3.5 w-3.5 animate-spin"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <KeyRound
                                      className="h-3.5 w-3.5"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>Save Key</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={
                                    engineBusyProvider !== null ||
                                    engineVerifyingProvider !== null ||
                                    !verifyTargetProvider ||
                                    (!draftKey.trim() &&
                                      !hasDirectKey &&
                                      conn.mode !== 'connected_via_hub')
                                  }
                                  onClick={() => {
                                    if (!verifyTargetProvider) return;
                                    void handleVerifyBifrostKey(
                                      verifyTargetProvider,
                                      verifyTargetProvider === 'runware'
                                        ? 'Runware Wholesale Hub'
                                        : verifyTargetProvider === 'fal_ai'
                                          ? 'fal.ai Hub'
                                          : engine.displayName,
                                      verifyTargetProvider === 'runware'
                                        ? [...RUNWARE_HUB_UNLOCKED_ENGINES]
                                        : verifyTargetProvider === 'fal_ai'
                                          ? [...FAL_HUB_UNLOCKED_ENGINES]
                                          : [engine.platform]
                                    );
                                  }}
                                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45 transition-colors"
                                >
                                  {engineVerifyingProvider ===
                                  verifyTargetProvider ? (
                                    <Loader2
                                      className="h-3.5 w-3.5 animate-spin"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <ShieldCheck
                                      className="h-3.5 w-3.5 text-[#3B6E5C]"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span>Verify Connection</span>
                                </button>

                                {hasDirectKey &&
                                  engineConfirmRemove !== directSlug && (
                                    <button
                                      type="button"
                                      disabled={
                                        engineBusyProvider !== null ||
                                        engineVerifyingProvider !== null
                                      }
                                      onClick={() =>
                                        setEngineConfirmRemove(directSlug)
                                      }
                                      className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#57534E] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#A63A22] disabled:opacity-45 transition-colors"
                                    >
                                      <Trash2
                                        className="h-3.5 w-3.5"
                                        aria-hidden="true"
                                      />
                                      <span>Remove</span>
                                    </button>
                                  )}
                              </div>

                              {hasDirectKey &&
                                engineConfirmRemove === directSlug && (
                                  <div
                                    role="alert"
                                    className="space-y-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] p-2.5"
                                  >
                                    <p className="text-[11px] font-medium text-[#A63A22]">
                                      Remove direct {engine.shortName} key?
                                    </p>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void handleRemoveBifrostKey(
                                            directSlug,
                                            engine.displayName
                                          )
                                        }
                                        className="inline-flex min-h-[44px] items-center rounded-full border border-[#C84B31]/40 bg-[#FFFFFF] px-3 text-xs font-semibold text-[#A63A22] hover:bg-[#FBF1EE] transition-colors"
                                      >
                                        Confirm Remove
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setEngineConfirmRemove(null)
                                        }
                                        className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#57534E] hover:text-[#191817] transition-colors"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                )}

                              {inlineErr && (
                                <p
                                  role="alert"
                                  className="text-[11px] font-medium text-[#A63A22]"
                                >
                                  {inlineErr}
                                </p>
                              )}

                              {liveVerify && (
                                <div
                                  role={
                                    liveVerify.status === 'verified'
                                      ? 'status'
                                      : 'alert'
                                  }
                                  className={`rounded-xl border px-2.5 py-2 text-[11px] leading-relaxed ${
                                    liveVerify.status === 'verified'
                                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/80 text-[#3B6E5C]'
                                      : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                                  }`}
                                >
                                  <span className="font-semibold tabular-nums">
                                    {
                                      getBifrostHealthBadgeMeta(
                                        liveVerify.status,
                                        liveVerify.latencyMs
                                      ).label
                                    }
                                    {' · '}
                                  </span>
                                  <span>{liveVerify.message}</span>
                                </div>
                              )}
                            </div>
                          )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>

          <p className="rounded-2xl border border-[#E2DFD7] bg-[#ECE9E1] px-4 py-3 text-xs leading-relaxed text-[#57534E]">
            Saved prompt recipes live in{' '}
            <span className="font-semibold text-[#191817]">
              Armory · Presets &amp; Craft Kit
            </span>{' '}
            <span className="tabular-nums">({mergedCards.length} saved)</span>.
          </p>
        </div>
      )}

      {/* Armory View: Inline Custom Preset Form */}
      {isArmoryView && showCustomForm && (
        <form
          onSubmit={(e) => void handleCustomSubmit(e)}
          className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 space-y-3 min-w-0"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
            <div className="space-y-1 min-w-0">
              <label
                htmlFor="toolkit-custom-name"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]"
              >
                Preset or Tool Name
              </label>
              <input
                id="toolkit-custom-name"
                type="text"
                maxLength={80}
                value={toolNameInput}
                onChange={(e) => setToolNameInput(e.target.value)}
                placeholder="e.g. Halation 35mm Look"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label
                htmlFor="toolkit-custom-category"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]"
              >
                Category
              </label>
              <select
                id="toolkit-custom-category"
                value={categoryInput}
                onChange={(e) => {
                  if (isToolkitCategory(e.target.value)) {
                    setCategoryInput(e.target.value);
                  }
                }}
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
              >
                {CATEGORY_SELECT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1 min-w-0">
            <label
              htmlFor="toolkit-custom-url"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]"
            >
              Optional HTTPS Link
            </label>
            <input
              id="toolkit-custom-url"
              type="url"
              value={externalUrlInput}
              onChange={(e) => setExternalUrlInput(e.target.value)}
              placeholder="https://..."
              className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div className="space-y-1 min-w-0">
            <label
              htmlFor="toolkit-custom-notes"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]"
            >
              Prompt / Seed / SREF Notes
            </label>
            <textarea
              id="toolkit-custom-notes"
              rows={3}
              maxLength={2000}
              value={presetNotesInput}
              onChange={(e) => setPresetNotesInput(e.target.value)}
              placeholder="Paste camera cues, SREF code, seed lock, or voice direction..."
              className="w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 py-2.5 text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCustomForm(false)}
              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-medium text-[#191817] hover:bg-[#E2DFD7] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{submitting ? 'Saving...' : 'Save Preset'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Inline Feedback */}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3.5 py-2.5 text-xs text-[#A63A22]"
        >
          {errorMsg}
        </div>
      )}

      {toastMsg && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA] px-3.5 py-2 text-xs font-medium text-[#3B6E5C]"
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 truncate">{toastMsg}</span>
        </div>
      )}

      {/* Armory View: Quick-Add Stack, Category Filters & Preset Grid */}
      {isArmoryView && (
        <div className="flex flex-col gap-1.5 sm:gap-4 min-w-0">
          {/* 1-Tap Quick-Add Filmmaking Stack Rail (collapsed behind toggle on < sm; always shown on sm+) */}
          <section
            className={`order-1 space-y-1.5 sm:space-y-2.5 min-w-0 ${
              quickAddOpen ? 'block' : 'hidden sm:block'
            }`}
          >
            <div className="hidden sm:flex flex-wrap items-center justify-between gap-2 min-w-0">
              <h3 className="min-w-0 text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                1-TAP QUICK-ADD FILMMAKING STACK
              </h3>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 min-w-0">
              {QUICK_ADD_STACK.map((chip) => {
                const isAdded = chip.aliases.some((alias) =>
                  existingSignatures.has(alias.toLowerCase())
                );
                const isBusy = busyKey === chip.tool_slug;
                return (
                  <button
                    key={chip.tool_slug}
                    type="button"
                    disabled={isBusy}
                    aria-pressed={isAdded}
                    onClick={() => void handleQuickAdd(chip)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors disabled:opacity-60 ${
                      isAdded
                        ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                        : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:border-[#191817]/35 hover:bg-[#F1EFEA]'
                    }`}
                  >
                    {isAdded ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Plus className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
                    )}
                    <span>{chip.chipLabel}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Collapsible Built-In Cinema & Anime Style Gallery (below preset grid on < sm for fold budget) */}
          <section
            aria-label="Built-In Cinema and Anime Style Gallery"
            className="order-5 sm:order-2 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] px-3 py-2.5 sm:p-4 space-y-2.5 sm:space-y-3 min-w-0"
          >
            <button
              type="button"
              aria-expanded={styleGalleryOpen}
              onClick={() => setStyleGalleryOpen((prev) => !prev)}
              className="flex min-h-[44px] w-full flex-nowrap sm:flex-wrap items-center justify-between gap-2 text-left min-w-0"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Palette
                  className="h-4 w-4 shrink-0 text-[#C84B31]"
                  aria-hidden="true"
                />
                <span className="min-w-0">
                  <span className="block font-serif text-[16px] sm:text-[17px] font-medium leading-snug text-[#191817]">
                    Built-In Cinema &amp; Anime Style Gallery ({BUILTIN_ARMORY_STYLE_GALLERY.length})
                  </span>
                  <span className="hidden sm:block text-[11px] text-[#57534E]">
                    1-to-1 paired with finishing LUT grades &amp; grain defaults
                  </span>
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1 text-[11px] font-semibold text-[#191817]">
                <span>{styleGalleryOpen ? 'Hide' : 'Browse'}</span>
                {styleGalleryOpen ? (
                  <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
              </span>
            </button>

            {styleGalleryOpen && (
              <div className="space-y-3 border-t border-[#E2DFD7] pt-3 min-w-0">
                <div
                  role="tablist"
                  aria-label="Filter built-in style gallery"
                  className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 min-w-0"
                >
                  {ARMORY_STYLE_GROUPS.map((group) => {
                    const isActive = styleGalleryGroup === group.key;
                    return (
                      <button
                        key={group.key}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => setStyleGalleryGroup(group.key)}
                        className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full px-3.5 text-xs font-medium transition-colors ${
                          isActive
                            ? 'bg-[#191817] text-[#FAF9F6]'
                            : 'border border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E] hover:text-[#191817]'
                        }`}
                      >
                        {group.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                  {filteredStylePresets.map((preset) => {
                    const isSaved = existingSignatures.has(
                      preset.name.trim().toLowerCase()
                    );
                    const isAdding = busyKey === preset.id;
                    const isStyleStamped = stampedStyleId === preset.id;
                    const isStyleCopied = copiedStyleId === preset.id;
                    const lutLabel = preset.recommendedLutPreset.replace(/_/g, ' ');

                    return (
                      <article
                        key={preset.id}
                        className="flex min-w-0 flex-col justify-between rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF]/75 p-3.5"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="inline-flex items-center rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[10px] font-semibold text-[#191817]">
                              {preset.groupLabel}
                            </span>
                            <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 text-[10px] font-medium text-[#57534E]">
                              {preset.shortTag}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                                preset.recommendedGrainEnabled
                                  ? 'bg-[#ECE9E1] text-[#57534E]'
                                  : 'bg-[#E6EFEA] text-[#3B6E5C]'
                              }`}
                            >
                              {preset.recommendedGrainEnabled
                                ? 'Film Grain'
                                : 'Zero Grain'}
                            </span>
                          </div>

                          <h4 className="mt-2 font-serif text-[16px] font-medium leading-snug text-[#191817] break-words">
                            {preset.name}
                          </h4>

                          <p className="mt-1.5 text-xs leading-relaxed text-[#57534E] line-clamp-2">
                            {preset.promptSnippet}
                          </p>

                          <p className="mt-1.5 text-[11px] font-medium text-[#57534E] capitalize truncate">
                            LUT: {lutLabel}
                          </p>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleStampStylePreset(preset)}
                            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-full px-3.5 text-xs font-semibold transition-colors ${
                              isStyleStamped || isStyleCopied
                                ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                                : 'bg-[#FBF1EE] text-[#A63A22] hover:bg-[#F5E2DC]'
                            }`}
                          >
                            {isStyleStamped ? (
                              <>
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Stamped</span>
                              </>
                            ) : isStyleCopied ? (
                              <>
                                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <span>Stamp</span>
                            )}
                          </button>

                          {isSaved ? (
                            <span className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 text-xs font-semibold text-[#3B6E5C]">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span>Saved</span>
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isAdding || Boolean(busyKey) || submitting}
                              onClick={() => void handleAddStylePresetToArmory(preset)}
                              className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:opacity-55"
                            >
                              {isAdding ? (
                                <>
                                  <Loader2
                                    className="h-3.5 w-3.5 shrink-0 animate-spin"
                                    aria-hidden="true"
                                  />
                                  <span>Adding…</span>
                                </>
                              ) : (
                                <>
                                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>Add to My Armory</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          <div className="order-2 sm:order-3 flex items-center justify-between gap-2 min-w-0">
            <div
              role="tablist"
              aria-label="Armory categories"
              className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar min-w-0"
            >
              {CATEGORY_FILTER_PILLS.map((pill) => {
                const isActive = activeFilter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveFilter(pill.key)}
                    className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full px-3.5 text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'border border-[#E2DFD7] bg-[#FFFFFF] text-[#57534E] hover:text-[#191817]'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            {(localModeActive || activeShotLabel) && (
              <div className="hidden sm:flex items-center gap-2 text-[11px] text-[#57534E] min-w-0 shrink-0">
                {activeShotLabel && (
                  <span className="truncate rounded-full bg-[#FBF1EE] px-2.5 py-0.5 font-medium text-[#A63A22]">
                    Target: {activeShotLabel}
                  </span>
                )}
                {localModeActive && !usingStarters && (
                  <span className="shrink-0">Browser sync</span>
                )}
              </div>
            )}
          </div>

          {usingStarters && (
            <p className="order-3 sm:order-4 text-xs text-[#57534E]">
              Starter filmmaking recipes ready to copy, stamp, or pin into your Armory.
            </p>
          )}

          {visibleCards.length === 0 ? (
            <div className="order-4 sm:order-5 rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] px-4 py-8 text-center">
              <p className="font-serif text-lg font-medium text-[#191817]">
                No presets in this category yet
              </p>
              <p className="mt-1 text-xs text-[#57534E]">
                Add a custom recipe above or tap a quick-add engine above.
              </p>
            </div>
          ) : (
            <div className="order-4 sm:order-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 min-w-0">
              {visibleCards.map((item) => {
                const isStarter = usingStarters || item.id.startsWith('starter-');
                const isAuto = item.source === 'show_bible';
                const canDelete = !isStarter && !isAuto;
                const launchHref = resolveLaunchHref(item, creatorHandle);
                const isCopied = copiedId === item.id;
                const isStamped = stampedId === item.id;

                return (
                  <article
                    key={item.id}
                    className="bg-[#FFFFFF] rounded-2xl border border-[#E2DFD7] p-3.5 flex flex-col justify-between min-w-0"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="bg-[#F1EFEA] text-[#57534E] text-[11px] px-2.5 py-0.5 rounded-full truncate max-w-full">
                          {CATEGORY_SHORT_LABELS[item.category]}
                        </span>

                        {isStarter ? (
                          <span className="shrink-0 text-[11px] font-medium text-[#57534E]">
                            Starter
                          </span>
                        ) : isAuto ? (
                          <span className="shrink-0 rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                            Bible
                          </span>
                        ) : canDelete ? (
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => void handleDeleteItem(item)}
                            aria-label={`Remove ${item.tool_name}`}
                            className="inline-flex min-h-[44px] min-w-[44px] -my-2 -mr-2 shrink-0 items-center justify-center rounded-full text-[#57534E] hover:bg-[#FBF1EE] hover:text-[#A63A22] disabled:opacity-45 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>

                      <h4 className="font-serif text-[17px] leading-snug font-medium text-[#191817] mt-2 break-words">
                        {item.tool_name}
                      </h4>

                      <p className="text-xs text-[#57534E] line-clamp-2 mt-1.5">
                        {item.preset_notes?.trim() || 'Ready to stamp into your active shot prompt.'}
                      </p>
                    </div>

                    <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleCopy(item)}
                        className="inline-flex items-center gap-1 bg-[#ECE9E1] text-[#191817] rounded-full px-3 min-h-[44px] text-xs font-medium hover:bg-[#E2DFD7] transition-colors"
                      >
                        {isCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            <span>Copy</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleStamp(item)}
                        className={`inline-flex items-center justify-center gap-1 rounded-full px-3 min-h-[44px] min-w-[44px] text-xs font-semibold transition-colors ${
                          isStamped
                            ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'bg-[#FBF1EE] text-[#A63A22] hover:bg-[#F5E2DC]'
                        }`}
                      >
                        {isStamped ? (
                          <>
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Stamped</span>
                          </>
                        ) : (
                          <span>Stamp</span>
                        )}
                      </button>

                      {isStarter && (
                        <button
                          type="button"
                          disabled={busyKey === item.id}
                          onClick={() => void handlePinStarter(item)}
                          className="inline-flex items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] px-3 min-h-[44px] text-xs font-medium hover:bg-[#F1EFEA] disabled:opacity-50 transition-colors"
                        >
                          <Pin className="h-3 w-3 text-[#57534E]" aria-hidden="true" />
                          <span>Pin</span>
                        </button>
                      )}

                      {launchHref && (
                        <a
                          href={launchHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open ${item.tool_name}`}
                          title={`Open ${item.tool_name}`}
                          className="ml-auto min-h-[44px] min-w-[44px] shrink-0 rounded-full bg-[#191817] text-[#FAF9F6] inline-flex items-center justify-center hover:opacity-90 transition-opacity"
                        >
                          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Lazy-Loaded BYOK Vault Modal */}
      {byokVaultOpen && (
        <ByokProviderVaultModal
          isOpen={byokVaultOpen}
          isCurator={isCurator}
          onClose={() => setByokVaultOpen(false)}
          onVaultChanged={() => {
            syncDeviceVault();
            void fetchCloudByokConnections();
          }}
        />
      )}

      {/* Lazy-Loaded ComfyUI Bridge Modal */}
      {comfyBridgeOpen && (
        <ComfyBridgeModal
          isOpen={comfyBridgeOpen}
          onClose={() => {
            setComfyBridgeOpen(false);
            syncComfyEndpoint();
          }}
          canDispatchLocalGpu={canDispatchLocalGpu}
        />
      )}

      {/* Lazy-Loaded Spark Top-Up Modal */}
      {sparkModalOpen && (
        <SparkTopUpModal
          isOpen={sparkModalOpen}
          onClose={() => setSparkModalOpen(false)}
          onOpenByokVault={() => setByokVaultOpen(true)}
          paymentProvider={sparkPaymentProvider}
          isSandboxMode={sparkIsSandboxMode}
          checkoutNotice={sparkCheckoutNotice}
          onDismissCheckoutNotice={handleDismissSparkCheckoutNotice}
        />
      )}
    </div>
  );
}
