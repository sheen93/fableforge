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
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  KeyRound,
  Pin,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import { canDispatchLocalGpu as checkCanDispatchLocalGpu } from '@/lib/constants/classes';
import { validateComfyEndpointUrl } from '@/lib/forge/comfy-bridge-protocol';
import {
  COMFY_STATUS_EVENT,
  readDeviceByokVault,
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
  ByokConnectionRecord,
  ByokProviderSlug,
  DeviceByokEntry,
} from '@/lib/types/phase6-odin-bridge.types';
import type { ComfySystemStats } from '@/lib/types/phase7-comfy-xray.types';
import type {
  ForgeToolkitRackProps,
  ToolkitCategoryFilter,
} from '@/lib/types/phase11-ultimate-forge-ui.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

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

const LOCAL_TOOLKIT_STORAGE_KEY = 'fableforge_maker_toolkit_v1';

const BYOK_SUMMARY_LABELS: Record<ByokProviderSlug, string> = {
  gemini_veo: 'Gemini',
  higgsfield: 'Higgsfield',
  fal_ai: 'fal',
  runway: 'Runway',
  openrouter: 'OpenRouter',
  openai: 'OpenAI',
};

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

  const [comfyBridgeOpen, setComfyBridgeOpen] = useState(false);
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

  const fetchCloudByokConnections = useCallback(async () => {
    if (!isAuthenticated) {
      if (mountedRef.current) {
        setCloudByokConnections([]);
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
        }
        return;
      }
      const data = (await response.json()) as {
        connections?: ByokConnectionRecord[];
      };
      if (!mountedRef.current) return;
      setCloudByokConnections(
        Array.isArray(data.connections) ? data.connections : []
      );
    } catch (err) {
      console.warn('[ForgeToolkitRack] Failed syncing cloud BYOK badges:', err);
    }
  }, [isAuthenticated]);

  const syncDeviceVault = useCallback(() => {
    setDeviceVaultEntries(readDeviceByokVault());
  }, []);

  const syncComfyEndpoint = useCallback(() => {
    const endpoint = readComfyEndpointUrl();
    setComfyEndpointUrl(endpoint);
    return endpoint;
  }, []);

  useEffect(() => {
    syncDeviceVault();
    void fetchCloudByokConnections();
    syncComfyEndpoint();
    const handleVaultUpdated = () => {
      syncDeviceVault();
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
    window.addEventListener('fableforge:byok-updated', handleVaultUpdated);
    window.addEventListener('fableforge:comfy-updated', handleComfyUpdated);
    window.addEventListener(COMFY_STATUS_EVENT, handleComfyStatus);
    return () => {
      window.removeEventListener('fableforge:byok-updated', handleVaultUpdated);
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
  const showTwoTileStatus = makerLevel >= 2 || isCurator;

  const unionByokProviders = useMemo<ByokProviderSlug[]>(() => {
    const set = new Set<ByokProviderSlug>();
    for (const entry of deviceVaultEntries) {
      set.add(entry.provider);
    }
    for (const conn of cloudByokConnections) {
      if (conn.is_active) {
        set.add(conn.provider);
      }
    }
    return Array.from(set);
  }, [cloudByokConnections, deviceVaultEntries]);

  const unionByokCount = unionByokProviders.length;

  useEffect(() => {
    onActiveCountChange?.(unionByokCount + (comfyGpuStats ? 1 : 0));
  }, [comfyGpuStats, onActiveCountChange, unionByokCount]);

  const connectedByokSummary = useMemo(() => {
    if (unionByokProviders.length === 0) {
      return 'Gemini · Higgsfield · fal';
    }
    return unionByokProviders
      .map((provider) => BYOK_SUMMARY_LABELS[provider] ?? provider)
      .slice(0, 3)
      .join(' · ');
  }, [unionByokProviders]);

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
    <div className="space-y-4 min-w-0">
      {/* Split Mode Header */}
      {isArmoryView ? (
        <header className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] px-4 py-3.5 min-w-0">
          <div className="min-w-0 flex-1 space-y-0.5">
            <h2 className="font-serif text-[22px] font-medium leading-tight text-[#191817]">
              Armory · Presets &amp; Craft Kit
            </h2>
            <p className="text-xs leading-relaxed text-[#6E6A63]">
              Reusable prompt recipes, seed/SREF looks, LoRAs, and pinned tools ready to copy or stamp straight into your active shot.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCustomForm((prev) => !prev)}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            {showCustomForm ? (
              <>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cancel</span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Custom Preset</span>
              </>
            )}
          </button>
        </header>
      ) : (
        <header className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] px-4 py-3.5 min-w-0 space-y-0.5">
          <h2 className="font-serif text-[22px] font-medium leading-tight text-[#191817]">
            The Bifrost · Engines &amp; Keys
          </h2>
          <p className="text-xs leading-relaxed text-[#6E6A63]">
            Connect zero-markup AI studio keys (Desktop &amp; Phone), check your local ComfyUI GPU bridge, and quick-add filmmaking engines to your stack.
          </p>
        </header>
      )}

      {/* Bifrost View: Class-Aware Progressive Engine Status Header */}
      {isBifrostView && (
        <>
          {showTwoTileStatus ? (
            <div className="grid grid-cols-2 gap-2.5 min-w-0">
              {/* Tile 1: CLOUD BYOK */}
              <button
                type="button"
                onClick={() => setByokVaultOpen(true)}
                className="group flex min-h-[96px] flex-col justify-between rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 text-left transition-colors hover:border-[#191817]/30 min-w-0"
              >
                <div className="flex w-full items-center justify-between gap-2 min-w-0">
                  <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                    CLOUD BYOK
                  </span>
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      unionByokCount > 0 ? 'bg-[#3B6E5C]' : 'bg-[#6E6A63]/45'
                    }`}
                    aria-hidden="true"
                  />
                </div>
                <div className="mt-2 min-w-0">
                  <p className="font-serif text-[22px] font-medium leading-tight text-[#191817] tabular-nums">
                    {unionByokCount} Active
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[#6E6A63]">
                    {connectedByokSummary}
                    {unionByokCount > 3 ? '…' : ''}
                  </p>
                </div>
              </button>

              {/* Tile 2: LOCAL GPU */}
              {canDispatchLocalGpu ? (
                <div className="relative flex min-h-[96px] flex-col justify-between rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 transition-colors hover:border-[#191817]/30 min-w-0">
                  <button
                    type="button"
                    onClick={() => setComfyBridgeOpen(true)}
                    aria-label={`Open local ComfyUI bridge (${localGpuHeadline}, ${localGpuSubtitle})`}
                    className="absolute inset-0 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/25"
                  />
                  <div className="pointer-events-none relative flex items-center justify-between gap-1.5 min-w-0">
                    <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      LOCAL GPU
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void handleRefreshComfyStatus()}
                        disabled={comfyRefreshing}
                        aria-label="Refresh local ComfyUI GPU status"
                        title="Check local ComfyUI endpoint"
                        className="pointer-events-auto relative z-10 inline-flex min-h-[44px] min-w-[44px] -my-2 -mr-2 items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817] disabled:opacity-50 transition-colors"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${comfyRefreshing ? 'animate-spin' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          comfyGpuStats ? 'bg-[#3B6E5C]' : 'bg-[#6E6A63]/45'
                        }`}
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                  <div className="pointer-events-none relative mt-2 w-full min-w-0">
                    <p className="truncate font-serif text-[20px] font-medium leading-tight text-[#191817] tabular-nums">
                      {localGpuHeadline}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[#6E6A63] tabular-nums">
                      {localGpuSubtitle}
                    </p>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setComfyBridgeOpen(true)}
                  className="flex min-h-[96px] flex-col justify-between rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3.5 text-left transition-colors hover:border-[#191817]/30 min-w-0"
                >
                  <div className="flex w-full items-center justify-between gap-2 min-w-0">
                    <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      LOCAL GPU · Lv. 4
                    </span>
                    <Cpu
                      className="h-3.5 w-3.5 shrink-0 text-[#6E6A63]"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="mt-2 min-w-0">
                    <p className="truncate font-serif text-[20px] font-medium leading-tight text-[#191817]">
                      ComfyUI Bridge
                    </p>
                    <p className="mt-0.5 truncate text-xs text-[#6E6A63]">
                      Export .json workflows
                    </p>
                  </div>
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E2DFD7] bg-[#ECE9E1] px-4 py-2.5 min-w-0">
              <p className="min-w-0 flex-1 text-xs leading-relaxed text-[#6E6A63]">
                Using Web Subscriptions (Kling · Flow · Higgsfield) · Connect API keys later
              </p>
              <button
                type="button"
                onClick={() => setByokVaultOpen(true)}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#F1EFEA] transition-colors"
              >
                <KeyRound className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Keys</span>
              </button>
            </div>
          )}

          <p className="rounded-2xl border border-[#E2DFD7] bg-[#F1EFEA] px-4 py-3 text-xs leading-relaxed text-[#6E6A63]">
            Quick-added engines and saved prompt recipes live in{' '}
            <span className="font-semibold text-[#191817]">Armory · Presets &amp; Craft Kit</span>{' '}
            <span className="tabular-nums">({mergedCards.length} saved)</span>.
          </p>
        </>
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
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]"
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
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
              />
            </div>

            <div className="space-y-1 min-w-0">
              <label
                htmlFor="toolkit-custom-category"
                className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]"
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
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-xs text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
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
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]"
            >
              Optional HTTPS Link
            </label>
            <input
              id="toolkit-custom-url"
              type="url"
              value={externalUrlInput}
              onChange={(e) => setExternalUrlInput(e.target.value)}
              placeholder="https://..."
              className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
            />
          </div>

          <div className="space-y-1 min-w-0">
            <label
              htmlFor="toolkit-custom-notes"
              className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]"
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
              className="w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 py-2.5 text-xs leading-relaxed text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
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
          className="rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3.5 py-2.5 text-xs text-[#C84B31]"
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
        <>
          {/* 1-Tap Quick-Add Filmmaking Stack Rail */}
          <section className="space-y-2.5 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <h3 className="min-w-0 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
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
                      <Plus className="h-3.5 w-3.5 shrink-0 text-[#6E6A63]" aria-hidden="true" />
                    )}
                    <span>{chip.chipLabel}</span>
                  </button>
                );
              })}
            </div>
          </section>

          <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
            <div
              role="tablist"
              aria-label="Armory categories"
              className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5 min-w-0"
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
                    className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3.5 text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'border border-[#E2DFD7] bg-[#FFFFFF] text-[#6E6A63] hover:text-[#191817]'
                    }`}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            {(localModeActive || activeShotLabel) && (
              <div className="flex items-center gap-2 text-[11px] text-[#6E6A63] min-w-0">
                {activeShotLabel && (
                  <span className="truncate rounded-full bg-[#FBF1EE] px-2.5 py-0.5 font-medium text-[#C84B31]">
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
            <p className="text-xs text-[#6E6A63]">
              Starter filmmaking recipes ready to copy, stamp, or pin into your Armory.
            </p>
          )}

          {visibleCards.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] px-4 py-8 text-center">
              <p className="font-serif text-lg font-medium text-[#191817]">
                No presets in this category yet
              </p>
              <p className="mt-1 text-xs text-[#6E6A63]">
                Add a custom recipe above or tap a quick-add engine above.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 min-w-0">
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
                        <span className="bg-[#F1EFEA] text-[#6E6A63] text-[11px] px-2.5 py-0.5 rounded-full truncate max-w-full">
                          {CATEGORY_SHORT_LABELS[item.category]}
                        </span>

                        {isStarter ? (
                          <span className="shrink-0 text-[11px] font-medium text-[#6E6A63]">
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
                            className="inline-flex min-h-[44px] min-w-[44px] -my-2 -mr-2 shrink-0 items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#FBF1EE] hover:text-[#C84B31] disabled:opacity-45 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        ) : null}
                      </div>

                      <h4 className="font-serif text-[17px] leading-snug font-medium text-[#191817] mt-2 break-words">
                        {item.tool_name}
                      </h4>

                      <p className="text-xs text-[#6E6A63] line-clamp-2 mt-1.5">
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
                        className={`inline-flex items-center gap-1 rounded-full px-3 min-h-[44px] text-xs font-semibold transition-colors ${
                          isStamped
                            ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'bg-[#FBF1EE] text-[#C84B31] hover:bg-[#F5E2DC]'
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
                          <Pin className="h-3 w-3 text-[#6E6A63]" aria-hidden="true" />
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
        </>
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
    </div>
  );
}
