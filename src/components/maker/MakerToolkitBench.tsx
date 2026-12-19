'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Film,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Mic,
  Pin,
  Plus,
  RefreshCw,
  Scissors,
  Sparkles,
  Trash2,
  Wand2,
  Wrench,
} from 'lucide-react';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import {
  STARTER_COMFY_WORKFLOWS,
  validateComfyEndpointUrl,
} from '@/lib/forge/comfy-bridge-protocol';
import { readDeviceByokVault } from '@/lib/storage/byok-vault';
import {
  DEFAULT_COMFY_ENDPOINT,
  readComfyEndpointUrl,
  readLocalComfyWorkflows,
  writeLocalComfyWorkflows,
} from '@/lib/storage/comfy-bridge-storage';
import type {
  MakerToolkitCategory,
  MakerToolkitItem,
} from '@/lib/types/phase4-bounties-maker.types';
import type {
  ByokProviderSlug,
  DeviceByokEntry,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  ComfySystemStats,
  ComfyWorkflowKind,
  ComfyWorkflowTemplate,
} from '@/lib/types/phase7-comfy-xray.types';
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

const MakerAffiliateOverridesCard = dynamic(
  () =>
    import('@/components/maker/MakerAffiliateOverridesCard').then(
      (m) => m.MakerAffiliateOverridesCard
    ),
  { ssr: false }
);

const BYOK_DISPLAY_PROVIDERS: ReadonlyArray<{
  provider: ByokProviderSlug;
  label: string;
}> = [
  { provider: 'gemini_veo', label: 'Gemini / Veo' },
  { provider: 'higgsfield', label: 'Higgsfield' },
  { provider: 'fal_ai', label: 'fal.ai' },
  { provider: 'runway', label: 'Runway' },
  { provider: 'openrouter', label: 'OpenRouter' },
];

const LOCAL_TOOLKIT_STORAGE_KEY = 'fableforge_maker_toolkit_v1';

const WORKFLOW_KIND_LABELS: Record<ComfyWorkflowKind, string> = {
  txt2img_keyframe: 'Keyframe Graph',
  img2vid_motion: 'Img2Vid Motion',
  custom_api_graph: 'Custom API Graph',
};

function parseComfySystemStats(raw: unknown): ComfySystemStats {
  const root =
    typeof raw === 'object' && raw !== null && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const sys =
    typeof root.system === 'object' && root.system !== null && !Array.isArray(root.system)
      ? (root.system as Record<string, unknown>)
      : {};
  const rawDevices = Array.isArray(root.devices) ? root.devices : [];

  const devices = rawDevices
    .filter(
      (d): d is Record<string, unknown> =>
        typeof d === 'object' && d !== null && !Array.isArray(d)
    )
    .map((d, idx) => ({
      name: typeof d.name === 'string' && d.name.trim() ? d.name.trim() : `GPU ${idx}`,
      type: typeof d.type === 'string' ? d.type : 'cuda',
      index: typeof d.index === 'number' && Number.isFinite(d.index) ? d.index : idx,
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
    primaryGpuName: primary?.name ?? 'Local ComfyUI GPU',
    vramFreeGb: primary
      ? Number((primary.vramFreeBytes / bytesPerGb).toFixed(1))
      : 0,
    vramTotalGb: primary
      ? Number((primary.vramTotalBytes / bytesPerGb).toFixed(1))
      : 0,
  };
}

function mergeComfyTemplates(
  serverTemplates: ComfyWorkflowTemplate[],
  localTemplates: ComfyWorkflowTemplate[]
): ComfyWorkflowTemplate[] {
  const seenIds = new Set<string>();
  const combined: ComfyWorkflowTemplate[] = [];
  for (const tpl of [...serverTemplates, ...localTemplates, ...STARTER_COMFY_WORKFLOWS]) {
    if (!tpl || typeof tpl.id !== 'string' || seenIds.has(tpl.id)) continue;
    seenIds.add(tpl.id);
    combined.push(tpl);
  }
  return combined;
}

function downloadComfyTemplateJson(template: ComfyWorkflowTemplate): void {
  const slugBase = template.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const filename = `${slugBase || 'comfy-workflow'}.comfy-api.json`;
  const payload = JSON.stringify(template.api_graph_json ?? {}, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(objectUrl);
}

type ToolkitFilterKey =
  | 'all'
  | 'video'
  | 'image_lora'
  | 'audio'
  | 'editing'
  | 'prompt';

interface FilterOption {
  key: ToolkitFilterKey;
  label: string;
}

const FILTER_OPTIONS: FilterOption[] = [
  { key: 'all', label: 'All' },
  { key: 'video', label: 'Video Models' },
  { key: 'image_lora', label: 'Image & LoRAs' },
  { key: 'audio', label: 'Voice & Sound' },
  { key: 'editing', label: 'Editing' },
  { key: 'prompt', label: 'Prompt Presets' },
];

const CATEGORY_LABELS: Record<MakerToolkitCategory, string> = {
  video_model: 'Video Model',
  image_model: 'Image Model',
  lora_checkpoint: 'LoRA / ComfyUI',
  audio_voice: 'Voice & Sound',
  editing_nle: 'Editing & NLE',
  prompt_preset: 'Prompt Preset',
};

interface QuickAddCatalogItem {
  chipLabel: string;
  tool_name: string;
  category: MakerToolkitCategory;
  tool_slug: string;
  external_url: string;
  default_notes: string;
}

const QUICK_ADD_CATALOG: QuickAddCatalogItem[] = [
  {
    chipLabel: 'Kling',
    tool_name: AFFILIATE_TOOLS['kling-1-6']?.name ?? 'Kling AI',
    category: 'video_model',
    tool_slug: 'kling-1-6',
    external_url: AFFILIATE_TOOLS['kling-1-6']?.baseUrl ?? 'https://klingai.com/',
    default_notes: 'Kling cinema image-to-video & motion brush workflow',
  },
  {
    chipLabel: 'Higgsfield',
    tool_name: AFFILIATE_TOOLS.higgsfield?.name ?? 'Higgsfield Cinema Studio',
    category: 'video_model',
    tool_slug: 'higgsfield',
    external_url: AFFILIATE_TOOLS.higgsfield?.baseUrl ?? 'https://higgsfield.ai/',
    default_notes: 'Cinema Studio lens stock, aperture & physical camera rig choreography',
  },
  {
    chipLabel: 'Veo / Flow',
    tool_name: AFFILIATE_TOOLS.veo?.name ?? 'Google Veo / Flow',
    category: 'video_model',
    tool_slug: 'veo',
    external_url:
      AFFILIATE_TOOLS.veo?.baseUrl ?? 'https://labs.google/fx/tools/flow',
    default_notes: 'Veo 3.1 native quoted dialogue, foley & Flow scene ingredient transitions',
  },
  {
    chipLabel: 'Runway',
    tool_name: AFFILIATE_TOOLS.runway?.name ?? 'Runway',
    category: 'video_model',
    tool_slug: 'runway',
    external_url: AFFILIATE_TOOLS.runway?.baseUrl ?? 'https://runwayml.com/',
    default_notes: 'Runway Gen-4 director camera control & Act-One',
  },
  {
    chipLabel: 'Luma',
    tool_name: AFFILIATE_TOOLS.luma?.name ?? 'Luma Dream Machine',
    category: 'video_model',
    tool_slug: 'luma',
    external_url:
      AFFILIATE_TOOLS.luma?.baseUrl ?? 'https://lumalabs.ai/dream-machine',
    default_notes: 'Keyframed start/end shot interpolation in Ray/Dream Machine',
  },
  {
    chipLabel: 'ComfyUI',
    tool_name: 'ComfyUI',
    category: 'lora_checkpoint',
    tool_slug: 'comfyui',
    external_url: 'https://www.comfy.org/',
    default_notes: 'Node graph workflow — export PNG metadata directly into Forge',
  },
  {
    chipLabel: 'Flux',
    tool_name: 'Flux',
    category: 'image_model',
    tool_slug: 'flux',
    external_url: 'https://blackforestlabs.ai/',
    default_notes: 'Photorealistic keyframe stills & LoRA consistency passes',
  },
  {
    chipLabel: 'Midjourney',
    tool_name: AFFILIATE_TOOLS.midjourney?.name ?? 'Midjourney',
    category: 'image_model',
    tool_slug: 'midjourney',
    external_url: AFFILIATE_TOOLS.midjourney?.baseUrl ?? 'https://www.midjourney.com/',
    default_notes: '--ar 21:9 --style raw --sref locked character lookbook',
  },
  {
    chipLabel: 'ElevenLabs',
    tool_name: AFFILIATE_TOOLS.elevenlabs?.name ?? 'ElevenLabs',
    category: 'audio_voice',
    tool_slug: 'elevenlabs',
    external_url: AFFILIATE_TOOLS.elevenlabs?.baseUrl ?? 'https://elevenlabs.io/',
    default_notes: 'Character dialogue synthesis & foley sound effects',
  },
  {
    chipLabel: 'DaVinci Resolve',
    tool_name: 'DaVinci Resolve',
    category: 'editing_nle',
    tool_slug: 'davinci-resolve',
    external_url: 'https://www.blackmagicdesign.com/products/davinciresolve',
    default_notes: '2.35:1 anamorphic timeline cut, Fairlight mix & 16mm film grain grade',
  },
];

function matchesFilter(category: MakerToolkitCategory, filter: ToolkitFilterKey): boolean {
  if (filter === 'all') return true;
  if (filter === 'video') return category === 'video_model';
  if (filter === 'image_lora') {
    return category === 'image_model' || category === 'lora_checkpoint';
  }
  if (filter === 'audio') return category === 'audio_voice';
  if (filter === 'editing') return category === 'editing_nle';
  return category === 'prompt_preset';
}

function getCategoryIcon(category: MakerToolkitCategory) {
  switch (category) {
    case 'video_model':
      return Film;
    case 'image_model':
      return ImageIcon;
    case 'lora_checkpoint':
      return Layers;
    case 'audio_voice':
      return Mic;
    case 'editing_nle':
      return Scissors;
    case 'prompt_preset':
      return Wand2;
  }
}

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

function readLocalToolkitItems(): MakerToolkitItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_TOOLKIT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: MakerToolkitItem[] = [];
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
      valid.push({
        id: obj.id,
        user_id: typeof obj.user_id === 'string' ? obj.user_id : null,
        creator_id: typeof obj.creator_id === 'string' ? obj.creator_id : null,
        tool_name: obj.tool_name,
        category: obj.category,
        tool_slug: typeof obj.tool_slug === 'string' ? obj.tool_slug : null,
        external_url: typeof obj.external_url === 'string' ? obj.external_url : null,
        preset_notes: typeof obj.preset_notes === 'string' ? obj.preset_notes : null,
        is_pinned: typeof obj.is_pinned === 'boolean' ? obj.is_pinned : true,
        created_at:
          typeof obj.created_at === 'string'
            ? obj.created_at
            : new Date().toISOString(),
        source: 'local',
      });
    }
    return valid;
  } catch (err) {
    console.warn('[MakerToolkitBench] failed reading localStorage toolkit:', err);
    return [];
  }
}

function writeLocalToolkitItems(items: MakerToolkitItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    const localOnly = items.filter(
      (item) => item.source === 'local' || item.id.startsWith('local-')
    );
    window.localStorage.setItem(LOCAL_TOOLKIT_STORAGE_KEY, JSON.stringify(localOnly));
  } catch (err) {
    console.warn('[MakerToolkitBench] failed writing localStorage toolkit:', err);
  }
}

interface MakerToolkitBenchProps {
  initialItems: MakerToolkitItem[];
  autoDetectedTools: MakerToolkitItem[];
  schema0004Applied: boolean;
  isAuthenticated: boolean;
  creatorHandle?: string | null;
  canUseMonetization?: boolean;
  makerLevel?: number;
  isCurator?: boolean;
}

export function MakerToolkitBench({
  initialItems,
  autoDetectedTools,
  schema0004Applied,
  isAuthenticated,
  creatorHandle = null,
  canUseMonetization = false,
  makerLevel = 1,
  isCurator = false,
}: MakerToolkitBenchProps) {
  const [items, setItems] = useState<MakerToolkitItem[]>(initialItems);
  const [activeFilter, setActiveFilter] = useState<ToolkitFilterKey>('all');
  const [showCustomForm, setShowCustomForm] = useState(false);
  const [toolNameInput, setToolNameInput] = useState('');
  const [categoryInput, setCategoryInput] =
    useState<MakerToolkitCategory>('video_model');
  const [externalUrlInput, setExternalUrlInput] = useState('');
  const [presetNotesInput, setPresetNotesInput] = useState('');
  const [pinInput, setPinInput] = useState(true);

  const [submitting, setSubmitting] = useState(false);
  const [busySlug, setBusySlug] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [localFallbackActive, setLocalFallbackActive] = useState(!schema0004Applied);
  const [byokVaultOpen, setByokVaultOpen] = useState(false);
  const [deviceVaultEntries, setDeviceVaultEntries] = useState<DeviceByokEntry[]>([]);

  // Phase 7 Local ComfyUI Desktop GPU Bridge state
  const [comfyBridgeOpen, setComfyBridgeOpen] = useState(false);
  const [comfyEndpointUrl, setComfyEndpointUrl] = useState(DEFAULT_COMFY_ENDPOINT);
  const [comfyTemplates, setComfyTemplates] = useState<ComfyWorkflowTemplate[]>(
    STARTER_COMFY_WORKFLOWS
  );
  const [comfyServerIds, setComfyServerIds] = useState<Set<string>>(() => new Set());
  const [comfyLoadingTemplates, setComfyLoadingTemplates] = useState(false);
  const [comfyTestingGpu, setComfyTestingGpu] = useState(false);
  const [comfyGpuStats, setComfyGpuStats] = useState<ComfySystemStats | null>(null);
  const [comfyGpuError, setComfyGpuError] = useState<string | null>(null);
  const [comfyDeletingId, setComfyDeletingId] = useState<string | null>(null);

  const syncDeviceVault = useCallback(() => {
    setDeviceVaultEntries(readDeviceByokVault());
  }, []);

  const syncComfyBridge = useCallback(async () => {
    setComfyEndpointUrl(readComfyEndpointUrl());
    const localTemplates = readLocalComfyWorkflows();
    setComfyTemplates(mergeComfyTemplates([], localTemplates));

    if (!isAuthenticated) {
      setComfyServerIds(new Set());
      return;
    }

    setComfyLoadingTemplates(true);
    try {
      const response = await fetch('/api/maker/comfy-workflows', {
        cache: 'no-store',
      });
      if (!response.ok) {
        return;
      }
      const data = (await response.json()) as {
        workflows?: ComfyWorkflowTemplate[];
        templates?: ComfyWorkflowTemplate[];
      };
      const serverList = Array.isArray(data.workflows)
        ? data.workflows
        : Array.isArray(data.templates)
          ? data.templates
          : [];
      setComfyServerIds(new Set(serverList.map((item) => item.id)));
      setComfyTemplates(mergeComfyTemplates(serverList, localTemplates));
    } catch (err) {
      console.warn('[MakerToolkitBench] comfy workflows load warning:', err);
    } finally {
      setComfyLoadingTemplates(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    syncDeviceVault();
    void syncComfyBridge();
    const handleVaultUpdated = () => syncDeviceVault();
    const handleComfyUpdated = () => {
      void syncComfyBridge();
    };
    window.addEventListener('fableforge:byok-updated', handleVaultUpdated);
    window.addEventListener('fableforge:comfy-updated', handleComfyUpdated);
    return () => {
      window.removeEventListener('fableforge:byok-updated', handleVaultUpdated);
      window.removeEventListener('fableforge:comfy-updated', handleComfyUpdated);
    };
  }, [syncComfyBridge, syncDeviceVault]);

  useEffect(() => {
    setItems((prev) => {
      const serverIds = new Set(initialItems.map((item) => item.id));
      const localStored = readLocalToolkitItems().filter(
        (localItem) => !serverIds.has(localItem.id)
      );
      if (localStored.length > 0) {
        setLocalFallbackActive(true);
      }
      const existingTemp = prev.filter((item) => item.id.startsWith('temp-'));
      return [...existingTemp, ...initialItems, ...localStored];
    });
  }, [initialItems]);

  const sortedPersonalItems = useMemo(() => {
    return [...items].sort((a, b) => {
      if (a.is_pinned !== b.is_pinned) return a.is_pinned ? -1 : 1;
      return b.created_at.localeCompare(a.created_at);
    });
  }, [items]);

  const filteredPersonalItems = useMemo(
    () =>
      sortedPersonalItems.filter((item) =>
        matchesFilter(item.category, activeFilter)
      ),
    [sortedPersonalItems, activeFilter]
  );

  const filteredAutoTools = useMemo(
    () =>
      autoDetectedTools.filter((item) =>
        matchesFilter(item.category, activeFilter)
      ),
    [autoDetectedTools, activeFilter]
  );

  const existingToolSignatures = useMemo(() => {
    const set = new Set<string>();
    for (const item of items) {
      if (item.tool_slug) set.add(item.tool_slug.toLowerCase());
      set.add(item.tool_name.trim().toLowerCase());
    }
    return set;
  }, [items]);

  const persistItem = async (payload: {
    tool_name: string;
    category: MakerToolkitCategory;
    tool_slug?: string | null;
    external_url?: string | null;
    preset_notes?: string | null;
    is_pinned?: boolean;
  }) => {
    setErrorMsg(null);
    setStatusNotice(null);

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const optimisticItem: MakerToolkitItem = {
      id: tempId,
      tool_name: payload.tool_name,
      category: payload.category,
      tool_slug: payload.tool_slug ?? null,
      external_url: payload.external_url ?? null,
      preset_notes: payload.preset_notes ?? null,
      is_pinned: payload.is_pinned ?? true,
      created_at: new Date().toISOString(),
      source: schema0004Applied ? 'manual' : 'local',
    };

    setItems((prev) => [optimisticItem, ...prev]);

    try {
      const response = await fetch('/api/maker/toolkit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as {
        ok?: boolean;
        persistedToServer?: boolean;
        migrationRequired?: boolean;
        item?: MakerToolkitItem;
        error?: string;
      };

      if (!response.ok || !data.item) {
        if (response.status >= 400 && response.status < 500) {
          setItems((prev) => prev.filter((item) => item.id !== tempId));
          setErrorMsg(data.error ?? 'Unable to add toolkit item.');
          return false;
        }
        throw new Error(data.error ?? 'Server error saving toolkit item.');
      }

      const savedItem: MakerToolkitItem = {
        ...data.item,
        source: data.persistedToServer ? 'manual' : 'local',
      };

      setItems((prev) => {
        const next = prev.map((entry) => (entry.id === tempId ? savedItem : entry));
        if (!data.persistedToServer) {
          writeLocalToolkitItems(next);
          setLocalFallbackActive(true);
        }
        return next;
      });

      setStatusNotice(
        data.persistedToServer
          ? `Added "${savedItem.tool_name}" to your AI Toolkit.`
          : `Saved "${savedItem.tool_name}" locally in this browser (Migration 0004 local mode).`
      );
      return true;
    } catch (err) {
      console.warn('[MakerToolkitBench] falling back to localStorage:', err);
      const localItem: MakerToolkitItem = {
        ...optimisticItem,
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        source: 'local',
      };
      setItems((prev) => {
        const next = prev.map((entry) => (entry.id === tempId ? localItem : entry));
        writeLocalToolkitItems(next);
        return next;
      });
      setLocalFallbackActive(true);
      setStatusNotice(`Saved "${localItem.tool_name}" locally in browser storage.`);
      return true;
    }
  };

  const handleQuickAdd = async (catalogItem: QuickAddCatalogItem) => {
    if (busySlug || submitting) return;
    setBusySlug(catalogItem.tool_slug);
    await persistItem({
      tool_name: catalogItem.tool_name,
      category: catalogItem.category,
      tool_slug: catalogItem.tool_slug,
      external_url: catalogItem.external_url,
      preset_notes: catalogItem.default_notes,
      is_pinned: true,
    });
    setBusySlug(null);
  };

  const handleCustomSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;
    const trimmedName = toolNameInput.trim();
    if (!trimmedName) {
      setErrorMsg('Please enter a tool, LoRA, or prompt preset name.');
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
      is_pinned: pinInput,
    });
    setSubmitting(false);

    if (ok) {
      setToolNameInput('');
      setExternalUrlInput('');
      setPresetNotesInput('');
      setShowCustomForm(false);
    }
  };

  const handleDelete = async (target: MakerToolkitItem) => {
    if (deletingId) return;
    setErrorMsg(null);
    setStatusNotice(null);
    setDeletingId(target.id);

    const previous = items;
    const nextItems = items.filter((item) => item.id !== target.id);
    setItems(nextItems);
    writeLocalToolkitItems(nextItems);

    const isServerItem =
      target.source !== 'local' &&
      !target.id.startsWith('local-') &&
      !target.id.startsWith('temp-');

    if (isServerItem) {
      try {
        const response = await fetch(
          `/api/maker/toolkit?id=${encodeURIComponent(target.id)}`,
          { method: 'DELETE' }
        );
        if (!response.ok) {
          const data = (await response.json()) as { error?: string };
          setItems(previous);
          writeLocalToolkitItems(previous);
          setErrorMsg(data.error ?? 'Unable to remove toolkit item.');
        }
      } catch (err) {
        console.error('[MakerToolkitBench] delete request error:', err);
        setItems(previous);
        writeLocalToolkitItems(previous);
        setErrorMsg('Network error removing toolkit item.');
      }
    }

    setDeletingId(null);
  };

  const handleCopyPreset = async (item: MakerToolkitItem) => {
    if (!item.preset_notes) return;
    try {
      await navigator.clipboard.writeText(item.preset_notes);
      setCopiedId(item.id);
      setTimeout(() => {
        setCopiedId((current) => (current === item.id ? null : current));
      }, 2000);
    } catch (err) {
      console.warn('[MakerToolkitBench] clipboard copy failed:', err);
      setErrorMsg('Clipboard access was blocked. Select and copy the preset notes manually.');
    }
  };

  const handleTestLocalComfyGpu = async () => {
    if (comfyTestingGpu) return;
    setComfyGpuError(null);
    const validation = validateComfyEndpointUrl(comfyEndpointUrl);
    if (!validation.valid) {
      setComfyGpuStats(null);
      setComfyGpuError(validation.error ?? 'Invalid ComfyUI endpoint URL.');
      return;
    }

    setComfyTestingGpu(true);
    try {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3500);
      const response = await fetch(`${validation.httpBaseUrl}/system_stats`, {
        method: 'GET',
        signal: controller.signal,
      });
      window.clearTimeout(timer);

      if (!response.ok) {
        throw new Error(`Endpoint returned HTTP ${response.status}`);
      }
      const rawStats: unknown = await response.json();
      setComfyGpuStats(parseComfySystemStats(rawStats));
    } catch (err) {
      console.warn('[MakerToolkitBench] ComfyUI system_stats check failed:', err);
      setComfyGpuStats(null);
      setComfyGpuError(
        validation.requiresCorsFlag
          ? 'Could not reach local ComfyUI. Start desktop ComfyUI with --enable-cors-header or open ComfyUI Bridge for setup help.'
          : 'Could not reach ComfyUI endpoint. Verify the GPU server is online and CORS headers allow this origin.'
      );
    } finally {
      setComfyTestingGpu(false);
    }
  };

  const handleDeleteComfyTemplate = async (template: ComfyWorkflowTemplate) => {
    if (template.isStarter || comfyDeletingId) return;
    setComfyDeletingId(template.id);
    setErrorMsg(null);

    try {
      const isServerManaged = comfyServerIds.has(template.id);
      if (isServerManaged) {
        const res = await fetch(
          `/api/maker/comfy-workflows?id=${encodeURIComponent(template.id)}`,
          { method: 'DELETE' }
        );
        if (!res.ok) {
          const errPayload = (await res.json()) as { error?: string };
          throw new Error(
            errPayload.error ?? 'Unable to delete ComfyUI workflow template.'
          );
        }
        setComfyServerIds((prev) => {
          const next = new Set(prev);
          next.delete(template.id);
          return next;
        });
      }

      const nextLocal = readLocalComfyWorkflows().filter(
        (item) => item.id !== template.id
      );
      writeLocalComfyWorkflows(nextLocal);
      setComfyTemplates((prev) => prev.filter((item) => item.id !== template.id));
      setStatusNotice(`Removed ComfyUI workflow "${template.name}".`);
    } catch (err) {
      console.warn('[MakerToolkitBench] failed removing ComfyUI workflow:', err);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to delete ComfyUI workflow template.'
      );
    } finally {
      setComfyDeletingId(null);
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      {/* Header & Custom Add Trigger */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5 min-w-0 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              <Wrench className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              <span>AI Filmmaking Stack &amp; Prompt Presets</span>
            </div>
            <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.01em] text-[#191817]">
              My AI Toolkit Bench
            </h2>
            <p className="text-xs sm:text-sm text-[#6E6A63]">
              Pin your go-to video generators, ComfyUI checkpoints, NLEs, and reusable SREF/seed
              presets alongside tools auto-detected from your Show Bibles.
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowCustomForm((prev) => !prev)}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{showCustomForm ? 'Close Form' : 'Add Custom Tool / Preset'}</span>
          </button>
        </div>

        {/* Connected BYOK Engines + Local ComfyUI Desktop GPU Bridge Strip */}
        <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-2 min-w-0">
          {/* Connected BYOK Engines Card */}
          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 sm:px-4 py-3.5 flex flex-col justify-between gap-3 min-w-0 w-full overflow-hidden">
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <KeyRound className="mt-0.5 h-3.5 w-3.5 text-[#C84B31] shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold leading-snug text-[#191817] break-words">
                    Connected BYOK Engines (Eye of Odin &amp; Direct Render)
                  </span>
                </div>
                <span className="shrink-0 rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
                  {deviceVaultEntries.length} active on device
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                {BYOK_DISPLAY_PROVIDERS.map((item) => {
                  const entry = deviceVaultEntries.find(
                    (v) => v.provider === item.provider
                  );
                  return (
                    <span
                      key={item.provider}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                        entry
                          ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                          : 'border-[#E2DFD7] bg-white text-[#6E6A63]'
                      }`}
                    >
                      {entry && (
                        <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      )}
                      <span>{item.label}</span>
                      {entry?.keyHint && (
                        <span className="tabular-nums opacity-85">{entry.keyHint}</span>
                      )}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1 min-w-0">
              <span className="text-[11px] leading-relaxed text-[#6E6A63]">
                Keys stay encrypted on-device unless cloud sync is enabled.
              </span>
              <button
                type="button"
                onClick={() => setByokVaultOpen(true)}
                className="inline-flex min-h-[44px] w-full sm:w-auto shrink-0 items-center justify-center gap-2 rounded-full border border-[#191817] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <KeyRound className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Manage BYOK Vault</span>
              </button>
            </div>
          </div>

          {/* Local ComfyUI Desktop GPU Bridge Card */}
          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 sm:px-4 py-3.5 flex flex-col justify-between gap-3 min-w-0 w-full overflow-hidden">
            <div className="space-y-2.5 min-w-0">
              <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                <div className="flex items-start gap-2 min-w-0 flex-1">
                  <Cpu className="mt-0.5 h-3.5 w-3.5 text-[#C84B31] shrink-0" aria-hidden="true" />
                  <span className="text-xs font-semibold leading-snug text-[#191817] break-words">
                    Local ComfyUI Desktop GPU Bridge (127.0.0.1:8188)
                  </span>
                </div>
                <span
                  className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums truncate ${
                    comfyGpuStats
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'border-[#E2DFD7] bg-white text-[#6E6A63]'
                  }`}
                >
                  {comfyGpuStats
                    ? `${comfyGpuStats.primaryGpuName} · ${comfyGpuStats.vramFreeGb}/${comfyGpuStats.vramTotalGb} GB VRAM`
                    : comfyEndpointUrl}
                </span>
              </div>

              {comfyGpuError && (
                <p className="rounded-lg border border-[#C84B31]/25 bg-[#F9ECE8] px-3 py-2 text-[11px] leading-relaxed text-[#C84B31]">
                  {comfyGpuError}
                </p>
              )}

              {comfyGpuStats && (
                <p className="rounded-lg border border-[#3B6E5C]/25 bg-[#E6EFEA] px-3 py-2 text-[11px] font-medium text-[#3B6E5C] tabular-nums">
                  Connected to {comfyGpuStats.primaryGpuName}
                  {comfyGpuStats.comfyVersion ? ` (ComfyUI v${comfyGpuStats.comfyVersion})` : ''}
                  {' · '}
                  {comfyGpuStats.vramFreeGb} GB free / {comfyGpuStats.vramTotalGb} GB total VRAM
                </p>
              )}

              {/* Saved ComfyUI API Workflow Templates */}
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                    Saved ComfyUI API Templates
                  </span>
                  <span className="shrink-0 text-[11px] font-medium text-[#6E6A63] tabular-nums">
                    {comfyLoadingTemplates
                      ? 'Syncing...'
                      : `${comfyTemplates.length} ${
                          comfyTemplates.length === 1 ? 'graph' : 'graphs'
                        }`}
                  </span>
                </div>

                <div className="max-h-40 overflow-y-auto space-y-1.5 min-w-0">
                  {comfyTemplates.map((tpl) => {
                    const isUserSaved = !tpl.isStarter;
                    const isServerSynced = comfyServerIds.has(tpl.id);
                    return (
                      <div
                        key={tpl.id}
                        className="flex items-center justify-between gap-2.5 rounded-lg border border-[#E2DFD7] bg-white px-2.5 sm:px-3 py-2 min-w-0"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="truncate text-xs font-semibold text-[#191817]">
                            {tpl.name}
                          </p>
                          <div className="flex items-center gap-1.5 min-w-0 text-[10px] text-[#6E6A63]">
                            <span className="shrink-0">
                              {WORKFLOW_KIND_LABELS[tpl.workflow_kind]}
                            </span>
                            {tpl.preferred_checkpoint && (
                              <span className="min-w-0 truncate">
                                · {tpl.preferred_checkpoint}
                              </span>
                            )}
                            <span className="shrink-0 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-1.5 py-0.5 text-[10px] font-semibold">
                              {tpl.isStarter
                                ? 'Starter'
                                : isServerSynced
                                  ? 'Synced'
                                  : 'Local'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => downloadComfyTemplateJson(tpl)}
                            aria-label={`Download ${tpl.name} API JSON`}
                            title="Download API .json"
                            className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 sm:px-3 text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                          >
                            <Download className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                            <span>.json</span>
                          </button>

                          {isUserSaved && (
                            <button
                              type="button"
                              disabled={comfyDeletingId === tpl.id}
                              onClick={() => void handleDeleteComfyTemplate(tpl)}
                              aria-label={`Remove ${tpl.name}`}
                              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#6E6A63] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#C84B31] disabled:opacity-50 transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-end gap-2 pt-1 min-w-0">
              <button
                type="button"
                disabled={comfyTestingGpu}
                onClick={() => void handleTestLocalComfyGpu()}
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-full border border-[#191817] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-55 transition-colors"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[#C84B31] ${
                    comfyTestingGpu ? 'animate-spin' : ''
                  }`}
                  aria-hidden="true"
                />
                <span>{comfyTestingGpu ? 'Testing GPU...' : 'Test GPU / VRAM'}</span>
              </button>

              <button
                type="button"
                onClick={() => setComfyBridgeOpen(true)}
                className="inline-flex min-h-[44px] w-full sm:w-auto items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <Cpu className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Open ComfyUI Bridge</span>
              </button>
            </div>
          </div>
        </div>

        {/* Phase 10: Creator-First Affiliate Overrides & Weekly Hooked Digest */}
        {isAuthenticated && (
          <div className="min-w-0 w-full">
            <MakerAffiliateOverridesCard
              creatorHandle={creatorHandle}
              canUseMonetization={canUseMonetization}
              makerLevel={makerLevel}
              isCurator={isCurator}
            />
          </div>
        )}

        {/* Local Mode Notice when pre-0004 */}
        {(!schema0004Applied || localFallbackActive) && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-4 py-3 text-xs text-[#6E6A63]">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
            <p className="leading-relaxed">
              {schema0004Applied
                ? 'Offline or browser-local items are synced in this browser alongside your Supabase toolkit.'
                : 'Browser Local Mode active: custom tools and prompt presets save immediately to this browser until Migration 0004 is applied in Supabase.'}
            </p>
          </div>
        )}

        {!isAuthenticated && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-4 py-3 text-xs text-[#6E6A63]">
            <span>Sign in to sync your personal AI toolkit across devices.</span>
            <Link
              href="/login?next=/maker"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6]"
            >
              Sign In
            </Link>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-4 py-3 text-xs text-[#C84B31]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusNotice && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 py-3 text-xs text-[#3B6E5C]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{statusNotice}</span>
          </div>
        )}

        {/* 1-Tap Quick-Add Chips */}
        <div className="space-y-2.5 pt-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
            1-Tap Quick-Add Filmmaking Stack
          </p>
          <div className="flex flex-wrap gap-2">
            {QUICK_ADD_CATALOG.map((catalogItem) => {
              const alreadyAdded =
                existingToolSignatures.has(catalogItem.tool_slug.toLowerCase()) ||
                existingToolSignatures.has(catalogItem.tool_name.toLowerCase());
              const isBusy = busySlug === catalogItem.tool_slug;

              return (
                <button
                  key={catalogItem.tool_slug}
                  type="button"
                  disabled={alreadyAdded || Boolean(busySlug) || submitting}
                  onClick={() => void handleQuickAdd(catalogItem)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-xs font-semibold transition-colors ${
                    alreadyAdded
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C] cursor-default'
                      : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-60'
                  }`}
                >
                  {alreadyAdded ? (
                    <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <Plus className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                  )}
                  <span>{isBusy ? 'Adding...' : catalogItem.chipLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Tool / LoRA / Prompt Preset Form */}
        {showCustomForm && (
          <form
            onSubmit={handleCustomSubmit}
            className="rounded-xl border border-[#DCD9D0] bg-[#F6F4EF]/85 p-4 sm:p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-medium text-[#191817]">
                Add Custom Tool, LoRA, or Prompt Preset
              </h3>
              <span className="text-[11px] font-medium text-[#6E6A63]">
                1–80 chars · Safe HTTPS links
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
              <div className="space-y-1.5">
                <label
                  htmlFor="toolkit-tool-name"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Tool or Preset Name *
                </label>
                <input
                  id="toolkit-tool-name"
                  type="text"
                  required
                  maxLength={80}
                  value={toolNameInput}
                  onChange={(e) => setToolNameInput(e.target.value)}
                  placeholder="e.g. Tungsten Rain 2.35:1 Lookbook"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="toolkit-category"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Category *
                </label>
                <select
                  id="toolkit-category"
                  value={categoryInput}
                  onChange={(e) =>
                    setCategoryInput(e.target.value as MakerToolkitCategory)
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3.5 text-sm text-[#191817] focus:border-[#191817] focus:outline-none"
                >
                  <option value="video_model">Video Models</option>
                  <option value="image_model">Image Models</option>
                  <option value="lora_checkpoint">LoRA &amp; ComfyUI Checkpoints</option>
                  <option value="audio_voice">Voice &amp; Sound</option>
                  <option value="editing_nle">Editing &amp; NLE</option>
                  <option value="prompt_preset">Prompt Presets</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="toolkit-external-url"
                className="block text-xs font-semibold text-[#191817]"
              >
                External Launch URL (Optional)
              </label>
              <input
                id="toolkit-external-url"
                type="url"
                value={externalUrlInput}
                onChange={(e) => setExternalUrlInput(e.target.value)}
                placeholder="https://civitai.com/... or https://runwayml.com/..."
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="toolkit-preset-notes"
                className="block text-xs font-semibold text-[#191817]"
              >
                Saved Prompt Notes, Seeds, or SREF Codes (1-Click Copyable)
              </label>
              <textarea
                id="toolkit-preset-notes"
                rows={3}
                maxLength={2000}
                value={presetNotesInput}
                onChange={(e) => setPresetNotesInput(e.target.value)}
                placeholder="Seed 384920194 · --sref 4920194 · 35mm anamorphic sodium-vapor rain lighting, CFG 6.5"
                className="w-full rounded-xl border border-[#DCD9D0] bg-white p-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 text-xs font-medium text-[#191817]">
                <input
                  type="checkbox"
                  checked={pinInput}
                  onChange={(e) => setPinInput(e.target.checked)}
                  className="h-4 w-4 rounded border-[#DCD9D0] accent-[#191817]"
                />
                <span>Pin to top of Maker bench</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowCustomForm(false)}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#6E6A63] hover:text-[#191817]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{submitting ? 'Saving...' : 'Save to Bench'}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Category Filter Pills */}
        <div
          role="group"
          aria-label="Filter toolkit by category"
          className="flex flex-wrap items-center gap-2 border-t border-[#E2DFD7] pt-4"
        >
          {FILTER_OPTIONS.map((opt) => {
            const active = activeFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                onClick={() => setActiveFilter(opt.key)}
                className={`inline-flex min-h-[44px] items-center rounded-full px-4 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#191817] text-[#FAF9F6]'
                    : 'border border-[#E2DFD7] bg-[#F1EFEA] text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </section>

      {/* Personal Pinned Tools & Prompt Presets */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
            Personal Bench &amp; Prompt Presets
          </h3>
          <span className="text-xs font-medium text-[#6E6A63] tabular-nums">
            {filteredPersonalItems.length}{' '}
            {filteredPersonalItems.length === 1 ? 'item' : 'items'}
          </span>
        </div>

        {filteredPersonalItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-white p-6 sm:p-8 text-center space-y-3">
            <p className="font-serif text-lg font-medium text-[#191817]">
              {items.length === 0
                ? 'Your personal AI bench is empty'
                : 'No personal tools match this category filter'}
            </p>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-[#6E6A63]">
              {items.length === 0
                ? 'Use the 1-Tap Quick-Add chips above or add custom LoRA weights, seeds, and prompt notes to keep your production stack ready.'
                : 'Select "All" above or add a new tool inside this category.'}
            </p>
            {items.length > 0 && activeFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setActiveFilter('all')}
                className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
              >
                Show All Categories
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 min-w-0">
            {filteredPersonalItems.map((item) => {
              const Icon = getCategoryIcon(item.category);
              const safeLaunchUrl = isSafeExternalHttpUrl(item.external_url)
                ? item.external_url!
                : null;
              const isCopied = copiedId === item.id;

              return (
                <article
                  key={item.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_4px_16px_rgba(25,24,23,0.04)] space-y-4 min-w-0"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817]">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <h4 className="font-serif text-base font-medium text-[#191817] break-words">
                            {item.tool_name}
                          </h4>
                          <p className="text-[11px] font-medium text-[#6E6A63]">
                            {CATEGORY_LABELS[item.category]}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.is_pinned && (
                          <span
                            title="Pinned"
                            className="inline-flex items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#191817]"
                          >
                            <Pin className="h-2.5 w-2.5 text-[#C84B31]" aria-hidden="true" />
                            <span>Pinned</span>
                          </span>
                        )}
                        {item.source === 'local' && (
                          <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#6E6A63]">
                            Local
                          </span>
                        )}
                      </div>
                    </div>

                    {item.preset_notes && (
                      <p className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/85 p-3 text-xs leading-relaxed text-[#191817] whitespace-pre-wrap break-words tabular-nums">
                        {item.preset_notes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DFD7] pt-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {item.preset_notes && (
                        <button
                          type="button"
                          onClick={() => void handleCopyPreset(item)}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                            isCopied
                              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                              : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                          }`}
                        >
                          {isCopied ? (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                          <span>{isCopied ? 'Copied!' : 'Copy'}</span>
                        </button>
                      )}

                      {safeLaunchUrl && (
                        <a
                          href={safeLaunchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                        >
                          <span>Launch</span>
                          <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                        </a>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={deletingId === item.id}
                      onClick={() => void handleDelete(item)}
                      aria-label={`Remove ${item.tool_name}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#6E6A63] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#C84B31] disabled:opacity-50 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Auto-Detected Stack Tools from Show Bibles */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
              Auto-Detected from Your Show Bibles
            </h3>
            <p className="text-xs text-[#6E6A63]">
              Tools extracted automatically from the generation stacks of your published series.
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            <span>{filteredAutoTools.length} detected</span>
          </span>
        </div>

        {filteredAutoTools.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 text-xs sm:text-sm text-[#6E6A63]">
            {autoDetectedTools.length === 0
              ? 'No Show Bible generation stack tools detected yet. Document tools in Forge Show Bibles to see them aggregated here automatically.'
              : 'No Show Bible tools match the selected category filter.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3 min-w-0">
            {filteredAutoTools.map((tool) => {
              const Icon = getCategoryIcon(tool.category);
              const safeLaunchUrl = isSafeExternalHttpUrl(tool.external_url)
                ? tool.external_url!
                : null;
              const alreadyPinned =
                (tool.tool_slug &&
                  existingToolSignatures.has(tool.tool_slug.toLowerCase())) ||
                existingToolSignatures.has(tool.tool_name.trim().toLowerCase());
              const isCopied = copiedId === tool.id;

              return (
                <article
                  key={tool.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#3B6E5C]/25 bg-[#E6EFEA]/30 p-4 sm:p-5 space-y-3 min-w-0"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#3B6E5C]/25 bg-white text-[#3B6E5C]">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0">
                          <h4 className="font-serif text-base font-medium text-[#191817] break-words">
                            {tool.tool_name}
                          </h4>
                          <p className="text-[11px] font-medium text-[#6E6A63]">
                            {CATEGORY_LABELS[tool.category]}
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                        Show Bible
                      </span>
                    </div>

                    {tool.preset_notes && (
                      <p className="rounded-xl border border-[#E2DFD7] bg-white p-3 text-xs leading-relaxed text-[#191817] break-words tabular-nums">
                        {tool.preset_notes}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {!alreadyPinned ? (
                      <button
                        type="button"
                        disabled={Boolean(busySlug) || submitting}
                        onClick={() =>
                          void persistItem({
                            tool_name: tool.tool_name,
                            category: tool.category,
                            tool_slug: tool.tool_slug,
                            external_url: safeLaunchUrl,
                            preset_notes: tool.preset_notes,
                            is_pinned: true,
                          })
                        }
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
                      >
                        <Pin className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Pin to Bench</span>
                      </button>
                    ) : (
                      <span className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-white px-3.5 text-xs font-semibold text-[#3B6E5C]">
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>In Bench</span>
                      </span>
                    )}

                    {tool.preset_notes && (
                      <button
                        type="button"
                        onClick={() => void handleCopyPreset(tool)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                      >
                        {isCopied ? (
                          <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>{isCopied ? 'Copied!' : 'Copy'}</span>
                      </button>
                    )}

                    {safeLaunchUrl && (
                      <a
                        href={safeLaunchUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                      >
                        <span>Launch</span>
                        <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {byokVaultOpen && (
        <ByokProviderVaultModal
          isOpen={byokVaultOpen}
          onClose={() => setByokVaultOpen(false)}
          onVaultChanged={syncDeviceVault}
        />
      )}

      {comfyBridgeOpen && (
        <ComfyBridgeModal
          isOpen={comfyBridgeOpen}
          onClose={() => {
            setComfyBridgeOpen(false);
            void syncComfyBridge();
          }}
          canDispatchLocalGpu={isAuthenticated}
        />
      )}
    </div>
  );
}
