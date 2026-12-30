'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Cpu,
  Download,
  FileCode2,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Save,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { TierUnlockCard } from '@/components/shared/TierUnlockCard';
import { parseComfyPngFile } from '@/lib/comfy-png-parser';
import {
  STARTER_COMFY_WORKFLOWS,
  detectComfyApiNodeBindings,
  injectShotIntoComfyApiGraph,
  mapAspectRatioToComfyDimensions,
} from '@/lib/forge/comfy-bridge-protocol';
import { compilePlatformDialectPacket } from '@/lib/forge/odin-platform-registry';
import { useComfyLocalBridge } from '@/lib/forge/use-comfy-local-bridge';
import {
  readLocalComfyWorkflows,
  writeLocalComfyWorkflows,
} from '@/lib/storage/comfy-bridge-storage';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ComfyBridgeModalProps,
  ComfyOutputArtifact,
  ComfyWorkflowKind,
  ComfyWorkflowTemplate,
} from '@/lib/types/phase7-comfy-xray.types';

function getLaunchCorsCommand(): string {
  const origin =
    typeof window !== 'undefined'
      ? window.location.origin
      : 'https://fableforge-gamma.vercel.app';
  return `python main.py --listen 127.0.0.1 --port 8188 --enable-cors-header ${origin}`;
}

const ASPECT_RATIO_OPTIONS: AspectRatio[] = ['16:9', '2.35:1', '4:3', '9:16', '1:1'];

const WORKFLOW_KIND_LABELS: Record<ComfyWorkflowKind, string> = {
  txt2img_keyframe: 'Keyframe Plate (txt2img)',
  img2vid_motion: 'Motion / Video Graph',
  custom_api_graph: 'Custom API Graph',
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseNumericSeed(raw: string | null | undefined, fallback = 448102): number {
  if (!raw) return fallback;
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return fallback;
  const parsed = Number.parseInt(digits.slice(0, 12), 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function parseSamplerCfgHint(raw: string | null | undefined): {
  steps?: number;
  cfg?: number;
} {
  if (!raw) return {};
  const stepsMatch = raw.match(/(\d{1,3})\s*steps/i);
  const cfgMatch = raw.match(/cfg\s*([0-9]+(?:\.[0-9]+)?)/i);
  const steps = stepsMatch ? Number.parseInt(stepsMatch[1], 10) : undefined;
  const cfg = cfgMatch ? Number.parseFloat(cfgMatch[1]) : undefined;
  return {
    steps: steps && Number.isFinite(steps) ? steps : undefined,
    cfg: cfg && Number.isFinite(cfg) ? cfg : undefined,
  };
}

async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    console.warn('[ComfyBridgeModal] Clipboard copy failed:', err);
    return false;
  }
}

function normalizeWorkflowTemplateRecord(raw: unknown): ComfyWorkflowTemplate | null {
  if (!isPlainRecord(raw)) return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const graph = isPlainRecord(raw.api_graph_json)
    ? raw.api_graph_json
    : isPlainRecord(raw.apiGraphJson)
      ? raw.apiGraphJson
      : null;

  if (!id || !name || !graph) return null;

  const rawKind = raw.workflow_kind ?? raw.workflowKind;
  const workflowKind: ComfyWorkflowKind =
    rawKind === 'img2vid_motion' || rawKind === 'custom_api_graph'
      ? rawKind
      : 'txt2img_keyframe';

  const nowIso = new Date().toISOString();
  return {
    id,
    name,
    workflow_kind: workflowKind,
    description: typeof raw.description === 'string' ? raw.description : '',
    api_graph_json: graph,
    node_bindings: detectComfyApiNodeBindings(graph),
    preferred_checkpoint:
      typeof raw.preferred_checkpoint === 'string'
        ? raw.preferred_checkpoint
        : typeof raw.preferredCheckpoint === 'string'
          ? raw.preferredCheckpoint
          : null,
    gpu_label:
      typeof raw.gpu_label === 'string'
        ? raw.gpu_label
        : typeof raw.gpuLabel === 'string'
          ? raw.gpuLabel
          : null,
    created_at: typeof raw.created_at === 'string' ? raw.created_at : nowIso,
    updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : nowIso,
    isStarter: Boolean(raw.isStarter),
  };
}

function mergeWorkflowTemplates(
  serverTemplates: ComfyWorkflowTemplate[],
  localTemplates: ComfyWorkflowTemplate[]
): ComfyWorkflowTemplate[] {
  const byId = new Map<string, ComfyWorkflowTemplate>();
  for (const tpl of STARTER_COMFY_WORKFLOWS) {
    byId.set(tpl.id, tpl);
  }
  for (const tpl of localTemplates) {
    if (!tpl.isStarter) {
      byId.set(tpl.id, tpl);
    }
  }
  for (const tpl of serverTemplates) {
    if (!tpl.isStarter) {
      byId.set(tpl.id, tpl);
    }
  }
  return Array.from(byId.values());
}

export function ComfyBridgeModal({
  isOpen,
  onClose,
  seriesTitle,
  activeShot = null,
  characters = [],
  location = null,
  lensLut = null,
  defaultAspectRatio = '16:9',
  canDispatchLocalGpu,
  onLogComfyTakeToShot,
}: ComfyBridgeModalProps) {
  const bridge = useComfyLocalBridge();

  const [templates, setTemplates] = useState<ComfyWorkflowTemplate[]>(() =>
    mergeWorkflowTemplates([], [])
  );
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    STARTER_COMFY_WORKFLOWS[0].id
  );
  const [rawGraphText, setRawGraphText] = useState<string>(() =>
    JSON.stringify(STARTER_COMFY_WORKFLOWS[0].api_graph_json, null, 2)
  );

  const [templateNameInput, setTemplateNameInput] = useState('');
  const [templateKindInput, setTemplateKindInput] =
    useState<ComfyWorkflowKind>('txt2img_keyframe');
  const [savingTemplate, setSavingTemplate] = useState(false);

  const [positivePrompt, setPositivePrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [seedInput, setSeedInput] = useState('448102');
  const [stepsInput, setStepsInput] = useState('24');
  const [cfgInput, setCfgInput] = useState('6.5');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>(defaultAspectRatio);
  const [checkpointOverride, setCheckpointOverride] = useState('');

  const [showLaunchCommand, setShowLaunchCommand] = useState(false);
  const [endpointDetailsOpen, setEndpointDetailsOpen] = useState(false);
  const [workflowDetailsOpen, setWorkflowDetailsOpen] = useState(false);
  const [overridesDetailsOpen, setOverridesDetailsOpen] = useState(false);
  const [copiedLaunchCmd, setCopiedLaunchCmd] = useState(false);
  const launchCorsCommand = useMemo(() => getLaunchCorsCommand(), []);
  const [copiedSha, setCopiedSha] = useState(false);
  const [copiedGraph, setCopiedGraph] = useState(false);

  const [pngDragActive, setPngDragActive] = useState(false);
  const [parsingPng, setParsingPng] = useState(false);
  const [modalNotice, setModalNotice] = useState<{
    tone: 'sage' | 'error';
    message: string;
  } | null>(null);

  const [selectedOutputIndex, setSelectedOutputIndex] = useState(0);
  const [loggingTake, setLoggingTake] = useState(false);
  const [loggedTakeSuccess, setLoggedTakeSuccess] = useState(false);

  const pngInputRef = useRef<HTMLInputElement | null>(null);
  const mountedRef = useRef(true);
  const copyTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    mountedRef.current = true;
    const timers = copyTimersRef.current;
    return () => {
      mountedRef.current = false;
      for (const timer of timers) {
        clearTimeout(timer);
      }
      timers.length = 0;
    };
  }, []);

  // Load saved workflows from localStorage + /api/maker/comfy-workflows when modal opens
  const loadSavedWorkflows = useCallback(async () => {
    const localStored = readLocalComfyWorkflows();
    setTemplates(mergeWorkflowTemplates([], localStored));

    try {
      const response = await fetch('/api/maker/comfy-workflows', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!response.ok) return;
      const payload = (await response.json()) as unknown;
      if (!isPlainRecord(payload)) return;
      const rawList = Array.isArray(payload.workflows)
        ? payload.workflows
        : Array.isArray(payload.templates)
          ? payload.templates
          : [];
      const parsedServer = rawList
        .map(normalizeWorkflowTemplateRecord)
        .filter((item): item is ComfyWorkflowTemplate => item !== null);
      if (mountedRef.current) {
        setTemplates(mergeWorkflowTemplates(parsedServer, localStored));
      }
    } catch (err) {
      console.warn('[ComfyBridgeModal] Saved ComfyUI workflows fetch skipped:', err);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    void loadSavedWorkflows();
  }, [isOpen, loadSavedWorkflows]);

  useEffect(() => {
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      setEndpointDetailsOpen(true);
      setWorkflowDetailsOpen(true);
      setOverridesDetailsOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!bridge.connectionError) return;
    const lower = bridge.connectionError.toLowerCase();
    if (
      lower.includes('cors') ||
      lower.includes('network') ||
      lower.includes('failed to fetch') ||
      lower.includes('blocked') ||
      lower.includes('offline')
    ) {
      setEndpointDetailsOpen(true);
      setShowLaunchCommand(true);
    }
  }, [bridge.connectionError]);

  // Synchronize shot prompt, seed, aspect ratio, and checkpoint defaults when opening or changing shot
  useEffect(() => {
    if (!isOpen) return;
    setModalNotice(null);
    setLoggedTakeSuccess(false);
    setSelectedOutputIndex(0);

    if (activeShot) {
      const packet = compilePlatformDialectPacket({
        platform: 'comfyui',
        shot: activeShot,
        characters,
        location,
        lensLut,
      });
      setPositivePrompt(packet.formattedPrompt);
      setNegativePrompt(
        packet.negativePrompt ||
          'blurry, deformed anatomy, flickering texture, watermark, text overlay'
      );
      setSeedInput(String(parseNumericSeed(activeShot.seed_used, 448102)));
      setAspectRatio(activeShot.aspect_ratio);

      const samplerHint = parseSamplerCfgHint(activeShot.sampler_cfg);
      if (samplerHint.steps !== undefined) {
        setStepsInput(String(samplerHint.steps));
      }
      if (samplerHint.cfg !== undefined) {
        setCfgInput(String(samplerHint.cfg));
      }

      const shotCkpt =
        characters.find((c) => c.model_checkpoint?.trim())?.model_checkpoint?.trim() ?? '';
      setCheckpointOverride(shotCkpt);
    } else {
      setAspectRatio(defaultAspectRatio);
      setPositivePrompt((prev) =>
        prev.trim()
          ? prev
          : 'Medium cinema shot, dramatic natural lighting, 35mm film texture, balanced composition'
      );
      setNegativePrompt((prev) =>
        prev.trim()
          ? prev
          : 'blurry, low resolution, deformed hands, watermark, overexposed highlights'
      );
    }
  }, [activeShot, characters, defaultAspectRatio, isOpen, lensLut, location]);

  // Accessible Escape & scroll lock handling (capture phase so parent drawers stay open)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [isOpen, onClose]);

  const parsedGraphResult = useMemo<{
    graph: Record<string, unknown> | null;
    parseError: string | null;
  }>(() => {
    const trimmed = rawGraphText.trim();
    if (!trimmed) {
      return { graph: null, parseError: 'Paste or select a ComfyUI API JSON workflow.' };
    }
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (!isPlainRecord(parsed)) {
        return { graph: null, parseError: 'Workflow JSON must be an object keyed by node IDs.' };
      }
      return { graph: parsed, parseError: null };
    } catch (err) {
      return {
        graph: null,
        parseError:
          err instanceof Error
            ? `Invalid JSON syntax: ${err.message}`
            : 'Invalid JSON syntax.',
      };
    }
  }, [rawGraphText]);

  const parsedSeedNumber = useMemo(
    () => parseNumericSeed(seedInput, 448102),
    [seedInput]
  );

  const parsedStepsNumber = useMemo(() => {
    const n = Number.parseInt(stepsInput, 10);
    return Number.isFinite(n) && n >= 1 ? Math.min(100, n) : undefined;
  }, [stepsInput]);

  const parsedCfgNumber = useMemo(() => {
    const n = Number.parseFloat(cfgInput);
    return Number.isFinite(n) && n >= 1 ? Math.min(30, n) : undefined;
  }, [cfgInput]);

  const targetDimensions = useMemo(
    () => mapAspectRatioToComfyDimensions(aspectRatio),
    [aspectRatio]
  );

  const injectionResult = useMemo(() => {
    if (!parsedGraphResult.graph) return null;
    return injectShotIntoComfyApiGraph({
      apiGraph: parsedGraphResult.graph,
      positivePrompt: positivePrompt.trim(),
      negativePrompt: negativePrompt.trim(),
      seed: parsedSeedNumber,
      steps: parsedStepsNumber,
      cfg: parsedCfgNumber,
      aspectRatio,
      checkpointName: checkpointOverride.trim() || null,
    });
  }, [
    aspectRatio,
    checkpointOverride,
    negativePrompt,
    parsedCfgNumber,
    parsedGraphResult.graph,
    parsedSeedNumber,
    parsedStepsNumber,
    positivePrompt,
  ]);

  const canDispatchCurrentGraph = Boolean(
    canDispatchLocalGpu &&
      injectionResult &&
      !injectionResult.appliedBindings.isUiOnlyGraph &&
      !injectionResult.appliedBindings.error &&
      bridge.endpointValidation.valid &&
      !bridge.isBusy
  );

  const activeArtifact: ComfyOutputArtifact | null = useMemo(() => {
    if (bridge.progress.outputs.length === 0) return null;
    const idx = Math.min(selectedOutputIndex, bridge.progress.outputs.length - 1);
    return bridge.progress.outputs[idx] ?? null;
  }, [bridge.progress.outputs, selectedOutputIndex]);

  useEffect(() => {
    if (bridge.progress.outputs.length > 0) {
      setSelectedOutputIndex(bridge.progress.outputs.length - 1);
    }
  }, [bridge.progress.outputs.length]);

  if (!isOpen) {
    return null;
  }

  const handleSelectTemplate = (templateId: string) => {
    setSelectedTemplateId(templateId);
    const found = templates.find((t) => t.id === templateId);
    if (!found) return;
    setRawGraphText(JSON.stringify(found.api_graph_json, null, 2));
    if (found.preferred_checkpoint && !checkpointOverride.trim()) {
      setCheckpointOverride(found.preferred_checkpoint);
    }
    setModalNotice({
      tone: 'sage',
      message: `Loaded workflow "${found.name}".`,
    });
  };

  const handlePngFileImport = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') {
      setModalNotice({
        tone: 'error',
        message: 'Drop or select a ComfyUI-rendered .png file.',
      });
      return;
    }

    setParsingPng(true);
    setModalNotice(null);

    try {
      const parsed = await parseComfyPngFile(file);
      if (!parsed) {
        setModalNotice({
          tone: 'error',
          message: 'No ComfyUI prompt or workflow chunks found inside that PNG.',
        });
        return;
      }

      if (parsed.rawChunks.prompt) {
        try {
          const promptGraph = JSON.parse(parsed.rawChunks.prompt) as unknown;
          if (isPlainRecord(promptGraph)) {
            setSelectedTemplateId('custom-png-import');
            setRawGraphText(JSON.stringify(promptGraph, null, 2));
            if (parsed.seed) setSeedInput(String(parseNumericSeed(parsed.seed, parsedSeedNumber)));
            if (parsed.steps) setStepsInput(String(parsed.steps));
            if (parsed.cfg) setCfgInput(String(parsed.cfg));
            if (parsed.model) setCheckpointOverride(parsed.model);
            setModalNotice({
              tone: 'sage',
              message: `Extracted embedded ComfyUI API prompt graph from "${file.name}" (${Object.keys(promptGraph).length} nodes).`,
            });
            return;
          }
        } catch (parseErr) {
          console.warn('[ComfyBridgeModal] Failed parsing PNG prompt chunk:', parseErr);
        }
      }

      if (parsed.rawChunks.workflow) {
        try {
          const uiWorkflow = JSON.parse(parsed.rawChunks.workflow) as unknown;
          if (isPlainRecord(uiWorkflow)) {
            setSelectedTemplateId('custom-png-import');
            setRawGraphText(JSON.stringify(uiWorkflow, null, 2));
            setModalNotice({
              tone: 'error',
              message:
                'PNG contained only a UI workflow chunk without an embedded API prompt graph. Re-export using "Save (API Format)" in ComfyUI Dev Mode.',
            });
            return;
          }
        } catch (parseErr) {
          console.warn('[ComfyBridgeModal] Failed parsing PNG workflow chunk:', parseErr);
        }
      }

      setModalNotice({
        tone: 'error',
        message: 'PNG metadata did not contain a valid ComfyUI API prompt graph.',
      });
    } catch (err) {
      console.warn('[ComfyBridgeModal] PNG import error:', err);
      setModalNotice({
        tone: 'error',
        message: 'Unable to read PNG metadata from that file.',
      });
    } finally {
      if (mountedRef.current) {
        setParsingPng(false);
      }
    }
  };

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) {
      void handlePngFileImport(file);
    }
  };

  const handleDropPng = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setPngDragActive(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void handlePngFileImport(file);
    }
  };

  const handleSaveTemplate = async () => {
    if (!parsedGraphResult.graph || savingTemplate) return;
    const cleanName = templateNameInput.trim();
    if (!cleanName) {
      setModalNotice({
        tone: 'error',
        message: 'Enter a template name before saving.',
      });
      return;
    }

    const bindings = detectComfyApiNodeBindings(parsedGraphResult.graph);
    if (bindings.isUiOnlyGraph || bindings.error) {
      setModalNotice({
        tone: 'error',
        message:
          bindings.error ??
          'Fix graph errors or export using Save (API Format) before saving a template.',
      });
      return;
    }

    setSavingTemplate(true);
    setModalNotice(null);

    const nowIso = new Date().toISOString();
    const localTemplate: ComfyWorkflowTemplate = {
      id: `local-tpl-${Date.now()}`,
      name: cleanName,
      workflow_kind: templateKindInput,
      description: `Saved from FableForge Bridge (${WORKFLOW_KIND_LABELS[templateKindInput]})`,
      api_graph_json: parsedGraphResult.graph,
      node_bindings: bindings,
      preferred_checkpoint: checkpointOverride.trim() || null,
      gpu_label: bridge.systemStats?.primaryGpuName ?? null,
      created_at: nowIso,
      updated_at: nowIso,
      isStarter: false,
    };

    const existingCustom = readLocalComfyWorkflows().filter(
      (t) => t.name.toLowerCase() !== cleanName.toLowerCase()
    );
    const updatedLocal = [localTemplate, ...existingCustom];
    writeLocalComfyWorkflows(updatedLocal);
    setTemplates((prev) => mergeWorkflowTemplates(prev.filter((t) => !t.isStarter), updatedLocal));
    setSelectedTemplateId(localTemplate.id);

    try {
      const response = await fetch('/api/maker/comfy-workflows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          workflowKind: templateKindInput,
          workflow_kind: templateKindInput,
          description: localTemplate.description,
          apiGraphJson: parsedGraphResult.graph,
          api_graph_json: parsedGraphResult.graph,
          nodeBindings: bindings,
          node_bindings: bindings,
          preferredCheckpoint: localTemplate.preferred_checkpoint,
          preferred_checkpoint: localTemplate.preferred_checkpoint,
          gpuLabel: localTemplate.gpu_label,
          gpu_label: localTemplate.gpu_label,
        }),
      });

      if (response.ok) {
        const data = (await response.json()) as unknown;
        const candidate = isPlainRecord(data) ? data.workflow ?? data.template : null;
        const normalized = normalizeWorkflowTemplateRecord(candidate);
        if (normalized && mountedRef.current) {
          const syncedLocal = [normalized, ...existingCustom];
          writeLocalComfyWorkflows(syncedLocal);
          setTemplates((prev) =>
            mergeWorkflowTemplates(
              [normalized, ...prev.filter((t) => !t.isStarter && t.id !== localTemplate.id)],
              syncedLocal
            )
          );
          setSelectedTemplateId(normalized.id);
          setTemplateNameInput('');
          setModalNotice({
            tone: 'sage',
            message: `Saved workflow "${normalized.name}" to your cloud Maker library & browser cache.`,
          });
          return;
        }
      }

      if (mountedRef.current) {
        setTemplateNameInput('');
        setModalNotice({
          tone: 'sage',
          message: `Saved workflow "${cleanName}" to your browser library.`,
        });
      }
    } catch (err) {
      console.warn('[ComfyBridgeModal] Cloud workflow save fallback to localStorage:', err);
      if (mountedRef.current) {
        setTemplateNameInput('');
        setModalNotice({
          tone: 'sage',
          message: `Saved workflow "${cleanName}" to your local browser library.`,
        });
      }
    } finally {
      if (mountedRef.current) {
        setSavingTemplate(false);
      }
    }
  };

  const handleDeleteTemplate = async (templateId: string) => {
    const target = templates.find((t) => t.id === templateId && !t.isStarter);
    if (!target) return;

    const nextLocal = readLocalComfyWorkflows().filter((t) => t.id !== templateId);
    writeLocalComfyWorkflows(nextLocal);
    setTemplates((prev) => prev.filter((t) => t.id !== templateId));
    setSelectedTemplateId(STARTER_COMFY_WORKFLOWS[0].id);
    setRawGraphText(JSON.stringify(STARTER_COMFY_WORKFLOWS[0].api_graph_json, null, 2));

    if (!templateId.startsWith('local-')) {
      try {
        await fetch(
          `/api/maker/comfy-workflows?id=${encodeURIComponent(templateId)}`,
          { method: 'DELETE' }
        );
      } catch (err) {
        console.warn('[ComfyBridgeModal] Delete cloud template warning:', err);
      }
    }

    setModalNotice({
      tone: 'sage',
      message: `Removed saved workflow "${target.name}".`,
    });
  };

  const handleFormatJson = () => {
    if (!parsedGraphResult.graph) return;
    setRawGraphText(JSON.stringify(parsedGraphResult.graph, null, 2));
  };

  const handleDownloadPatchedWorkflow = () => {
    if (!injectionResult) return;
    const jsonString = JSON.stringify(injectionResult.patchedGraph, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const shotPrefix = activeShot
      ? `sh${String(activeShot.shot_number).padStart(2, '0')}`
      : 'workflow';
    const link = document.createElement('a');
    link.href = url;
    link.download = `fableforge-${shotPrefix}-${injectionResult.shortHash}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setModalNotice({
      tone: 'sage',
      message: `Downloaded patched ComfyUI API workflow (${injectionResult.shortHash}).`,
    });
  };

  const handleCopyPatchedGraph = async () => {
    if (!injectionResult) return;
    const ok = await copyTextSafely(
      JSON.stringify(injectionResult.patchedGraph, null, 2)
    );
    if (ok) {
      setCopiedGraph(true);
      const t = setTimeout(() => {
        if (mountedRef.current) setCopiedGraph(false);
      }, 1800);
      copyTimersRef.current.push(t);
    }
  };

  const handleCopySha = async () => {
    if (!injectionResult) return;
    const ok = await copyTextSafely(injectionResult.workflowSha256);
    if (ok) {
      setCopiedSha(true);
      const t = setTimeout(() => {
        if (mountedRef.current) setCopiedSha(false);
      }, 1800);
      copyTimersRef.current.push(t);
    }
  };

  const handleCopyLaunchCommand = async () => {
    const ok = await copyTextSafely(launchCorsCommand);
    if (ok) {
      setCopiedLaunchCmd(true);
      const t = setTimeout(() => {
        if (mountedRef.current) setCopiedLaunchCmd(false);
      }, 1800);
      copyTimersRef.current.push(t);
    }
  };

  const handleDispatchToLocalGpu = async () => {
    if (!canDispatchLocalGpu || !injectionResult) return;
    setModalNotice(null);
    setLoggedTakeSuccess(false);
    await bridge.dispatchWorkflow({
      patchedGraph: injectionResult.patchedGraph,
      onArtifactReady: () => {
        if (mountedRef.current) {
          setLoggedTakeSuccess(false);
        }
      },
    });
  };

  const handleSaveMetadataToTakeBin = async () => {
    if (!activeShot || !onLogComfyTakeToShot || !injectionResult || loggingTake) {
      return;
    }

    setLoggingTake(true);
    setModalNotice(null);

    const gpuName = bridge.systemStats?.primaryGpuName ?? 'Local ComfyUI GPU';
    const outputs = bridge.progress.outputs;
    const primary = activeArtifact ?? outputs[0] ?? null;
    const artifactSummary = primary
      ? `${primary.filename} · ${targetDimensions.width}×${targetDimensions.height}`
      : `Patched API Graph (${targetDimensions.width}×${targetDimensions.height})`;

    try {
      await onLogComfyTakeToShot({
        shotCardId: activeShot.id,
        episodePlanId: activeShot.episode_plan_id,
        compiledPrompt: positivePrompt.trim() || activeShot.visual_prompt,
        workflowSha256: injectionResult.workflowSha256,
        gpuName,
        seed: String(parsedSeedNumber),
        checkpointName: checkpointOverride.trim() || null,
        artifactSummary,
        // Metadata + loopback /view reference only; never upload raw PNG/MP4 binaries to Supabase Storage.
        previewMediaUrl: primary?.viewUrl ?? null,
      });

      if (mountedRef.current) {
        setLoggedTakeSuccess(true);
        setModalNotice({
          tone: 'sage',
          message: `Render metadata & SHA-256 (${injectionResult.shortHash}) saved to Shot Take Bin (zero binary upload).`,
        });
      }
    } catch (err) {
      console.warn('[ComfyBridgeModal] Failed saving render metadata to Take Bin:', err);
      if (mountedRef.current) {
        setModalNotice({
          tone: 'error',
          message:
            err instanceof Error
              ? err.message
              : 'Unable to save ComfyUI render metadata to Take Bin.',
        });
      }
    } finally {
      if (mountedRef.current) {
        setLoggingTake(false);
      }
    }
  };

  const selectedTemplateIsCustom = Boolean(
    templates.find((t) => t.id === selectedTemplateId && !t.isStarter)
  );

  const bindings = injectionResult?.appliedBindings ?? null;

  return (
    <div className="fixed inset-0 z-[60] flex items-start sm:items-center justify-center p-2 pt-2 sm:p-5">
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close ComfyUI Local Bridge"
        onClick={onClose}
        className="fixed inset-0 bg-[#191817]/45 backdrop-blur-[2px] cursor-default"
      />

      {/* Accessible Warm Gallery Modal */}
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="comfy-bridge-modal-title"
        className="relative z-10 flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] shadow-2xl"
      >
        {/* Modal Header */}
        <header className="flex items-center justify-between gap-2.5 sm:gap-3 border-b border-[#E2DFD7] bg-white px-4 py-2.5 sm:px-5 sm:py-4">
          <div className="space-y-0.5 sm:space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                <Cpu className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
                <span>ComfyUI Local Bridge</span>
              </span>
              {activeShot && (
                <span className="rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817] tabular-nums">
                  Sh. {String(activeShot.shot_number).padStart(2, '0')} · {aspectRatio}
                </span>
              )}
              {seriesTitle && (
                <span className="hidden sm:inline text-[11px] font-medium text-[#57534E] truncate">
                  {seriesTitle}
                </span>
              )}
            </div>
            <h2
              id="comfy-bridge-modal-title"
              className="font-serif text-lg sm:text-2xl font-medium text-[#191817] tracking-[-0.01em] truncate"
            >
              Browser-Direct Local GPU &amp; Workflow Studio
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close ComfyUI Bridge Modal"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-3 sm:py-5 space-y-3.5 sm:space-y-5">
          {/* Modal Feedback Notice */}
          {modalNotice && (
            <div
              role={modalNotice.tone === 'error' ? 'alert' : 'status'}
              className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                modalNotice.tone === 'error'
                  ? 'border-[#C84B31]/35 bg-[#F9ECE8] text-[#A63A22]'
                  : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
              }`}
            >
              {modalNotice.tone === 'error' ? (
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <span>{modalNotice.message}</span>
            </div>
          )}

          {/* Responsive Layout: Preview Stage & Dispatch pinned top on < lg; full 2-col deck on lg+ */}
          <div className="flex flex-col lg:grid lg:grid-cols-12 gap-3.5 sm:gap-5">
            {/* Live Local GPU Execution & Preview Stage (Top on Mobile, Right Col Row 2 on Desktop) */}
            <section className="order-1 lg:order-none lg:col-span-5 lg:col-start-8 lg:row-start-2 rounded-2xl border border-[#E2DFD7] bg-white p-3 sm:p-4 space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <h3 className="font-serif text-base font-medium text-[#191817] whitespace-nowrap">
                    Live Local GPU Execution
                  </h3>
                  {bridge.connectionStatus === 'connected' && bridge.systemStats ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C] tabular-nums whitespace-nowrap">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#3B6E5C]" aria-hidden="true" />
                      <span>{bridge.systemStats.vramFreeGb.toFixed(1)} GB Free</span>
                    </span>
                  ) : null}
                </div>
                <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#57534E] whitespace-nowrap">
                  {canDispatchLocalGpu ? 'Lv. 4+ Auteur' : 'Lv. 4 Gate'}
                </span>
              </div>

              {!canDispatchLocalGpu ? (
                <TierUnlockCard
                  requiredLevel={4}
                  requiredTitle="Auteur"
                  featureName="Local ComfyUI GPU Bridge"
                  description="Apprentices, Artisans, and Directors (Lv. 1–3) can still inject shot prompts, verify workflow SHA-256 hashes, and download patched workflows below."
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
                <div className="space-y-3">
                  {/* #161514 Matte Warm Espresso Output Preview Frame (pinned above fold on mobile) */}
                  <div
                    data-primary-work-stage="true"
                    className="rounded-2xl border border-[#DCD9D0] bg-[#161514] p-2.5 sm:p-3 text-[#FAF9F6] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="h-2 w-2 shrink-0 rounded-full bg-[#C84B31]" aria-hidden="true" />
                        <span className="text-xs font-semibold truncate">
                          {activeArtifact
                            ? activeArtifact.filename
                            : 'Local ComfyUI Output Stage'}
                        </span>
                      </div>
                      {bridge.progress.outputs.length > 1 && (
                        <div className="flex items-center gap-1 shrink-0">
                          {bridge.progress.outputs.map((art, idx) => (
                            <button
                              key={art.viewUrl}
                              type="button"
                              onClick={() => setSelectedOutputIndex(idx)}
                              className={`min-h-[44px] min-w-[44px] rounded-full px-3 text-[11px] font-semibold tabular-nums transition-colors ${
                                idx === selectedOutputIndex
                                  ? 'bg-[#FAF9F6] text-[#191817]'
                                  : 'bg-[#FAF9F6]/15 text-[#FAF9F6] hover:bg-[#FAF9F6]/25'
                              }`}
                            >
                              #{idx + 1}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="relative aspect-video w-full max-h-[210px] sm:max-h-[280px] overflow-hidden rounded-xl border border-[#FAF9F6]/12 bg-[#161514] flex items-center justify-center">
                      {activeArtifact ? (
                        activeArtifact.mediaKind === 'video' ? (
                          <video
                            key={activeArtifact.viewUrl}
                            src={activeArtifact.viewUrl}
                            controls
                            playsInline
                            loop
                            className="h-full w-full object-contain bg-[#161514]"
                          />
                        ) : (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={activeArtifact.viewUrl}
                            alt={`ComfyUI output ${activeArtifact.filename}`}
                            className="h-full w-full object-contain bg-[#161514]"
                          />
                        )
                      ) : bridge.isBusy ? (
                        <div className="flex flex-col items-center gap-2 p-4 text-center">
                          <Loader2
                            className="h-6 w-6 animate-spin text-[#C84B31]"
                            aria-hidden="true"
                          />
                          <p className="text-xs font-medium text-[#FAF9F6]/85">
                            {bridge.progress.message}
                          </p>
                        </div>
                      ) : (
                        <p className="px-4 text-center text-xs text-[#FAF9F6]/70 leading-relaxed">
                          Rendered keyframes or video plates stream directly from your local ComfyUI /view endpoint — zero binary upload to cloud storage.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Dispatch & Interrupt Buttons */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={!canDispatchCurrentGraph}
                      onClick={() => void handleDispatchToLocalGpu()}
                      className="inline-flex min-h-[44px] flex-1 whitespace-nowrap items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-45 transition-opacity"
                    >
                      {bridge.isBusy ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
                          <span>Executing on GPU...</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5 shrink-0 text-[#C84B31] fill-current" aria-hidden="true" />
                          <span>Dispatch Shot to Local GPU</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={!bridge.isBusy}
                      onClick={() => void bridge.interruptExecution()}
                      className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#A63A22] hover:bg-[#F9ECE8] disabled:opacity-40 transition-colors"
                    >
                      <Square className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
                      <span>Interrupt</span>
                    </button>
                  </div>

                  {/* Smooth #C84B31 Terracotta Progress Bar */}
                  <div className="space-y-1.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#191817] truncate">
                        {bridge.progress.stepMax > 0
                          ? `Step ${bridge.progress.stepValue} / ${bridge.progress.stepMax}${
                              bridge.progress.currentNodeLabel
                                ? ` · ${bridge.progress.currentNodeLabel}`
                                : ''
                            }`
                          : bridge.progress.message}
                      </span>
                      <span className="font-semibold text-[#A63A22] tabular-nums shrink-0">
                        {bridge.progress.progressPct}%
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2DFD7]">
                      <div
                        className="h-full rounded-full bg-[#C84B31] transition-all duration-200"
                        style={{
                          width: `${Math.max(
                            bridge.progress.phase === 'connecting' ||
                              bridge.progress.phase === 'queued'
                              ? 8
                              : 0,
                            bridge.progress.progressPct
                          )}%`,
                        }}
                      />
                    </div>
                    {bridge.progress.error && (
                      <p className="text-xs font-medium text-[#A63A22] pt-1">
                        {bridge.progress.error}
                      </p>
                    )}
                  </div>

                  {/* Save Render Metadata to Take Bin */}
                  {activeShot && onLogComfyTakeToShot ? (
                    <button
                      type="button"
                      disabled={
                        loggingTake ||
                        !injectionResult ||
                        Boolean(bindings?.isUiOnlyGraph)
                      }
                      onClick={() => void handleSaveMetadataToTakeBin()}
                      className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full px-5 text-xs font-semibold transition-colors disabled:opacity-45 ${
                        loggedTakeSuccess
                          ? 'border border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                          : 'bg-[#3B6E5C] text-[#FAF9F6] hover:opacity-90'
                      }`}
                    >
                      {loggingTake ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Saving Metadata to Take Bin...</span>
                        </>
                      ) : loggedTakeSuccess ? (
                        <>
                          <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Metadata Saved to Take Bin</span>
                        </>
                      ) : (
                        <>
                          <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Save Render Metadata to Take Bin</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <p className="text-[11px] text-[#57534E]">
                      Open this Bridge from a Shot Card in the Sequencer or Take Bin to log render metadata directly as a Shot Take.
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Connection & Live GPU Telemetry Bar (Collapsible <details> on mobile, Row 1 on desktop) */}
            <details
              open={endpointDetailsOpen}
              onToggle={(e) => setEndpointDetailsOpen(e.currentTarget.open)}
              className="group order-2 lg:order-none lg:col-span-12 lg:col-start-1 lg:row-start-1 rounded-2xl border border-[#E2DFD7] bg-white overflow-hidden"
            >
              <summary className="flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-[#F6F4EF]/60 transition-colors [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2 min-w-0">
                  <Wifi className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                  <span className="font-serif text-base font-medium text-[#191817] truncate">
                    Endpoint &amp; CORS Setup
                  </span>
                </span>
                <span className="flex items-center gap-2 shrink-0">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                      bridge.connectionStatus === 'connected'
                        ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                        : 'bg-[#ECE9E1] text-[#57534E]'
                    }`}
                  >
                    {bridge.connectionStatus === 'connected' ? 'Connected' : 'Configure'}
                  </span>
                  <ChevronDown
                    className="h-4 w-4 shrink-0 text-[#57534E] transition-transform group-open:rotate-180"
                    aria-hidden="true"
                  />
                </span>
              </summary>

              <div className="border-t border-[#E2DFD7] p-4 space-y-3">
                <div className="flex flex-col lg:flex-row lg:items-end gap-3">
                  <label className="flex-1 block space-y-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      Local Loopback or HTTPS Tunnel Endpoint
                    </span>
                    <input
                      type="text"
                      value={bridge.endpointUrl}
                      onChange={(e) => bridge.setEndpointUrl(e.target.value)}
                      placeholder="http://127.0.0.1:8188"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3.5 text-base sm:text-sm font-medium text-[#191817] tabular-nums placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </label>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={bridge.connectionStatus === 'connecting'}
                      onClick={() => void bridge.testConnection()}
                      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-55 transition-opacity whitespace-nowrap"
                    >
                      {bridge.connectionStatus === 'connecting' ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          <span>Testing GPU...</span>
                        </>
                      ) : (
                        <>
                          <Wifi className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                          <span>Connect Local GPU</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowLaunchCommand((prev) => !prev)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors whitespace-nowrap"
                    >
                      <Terminal className="h-3.5 w-3.5 text-[#57534E]" aria-hidden="true" />
                      <span>CORS Launch Command</span>
                      {showLaunchCommand ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                <p className="text-[11px] leading-relaxed text-[#57534E]">
                  Mobile note: <span className="font-semibold text-[#191817]">127.0.0.1</span> requires a desktop PC running ComfyUI, or a verified HTTPS tunnel such as Cloudflare/RunPod.
                </p>

                {/* Live Telemetry / Validation Status Strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  {bridge.connectionStatus === 'connected' && bridge.systemStats ? (
                    <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 py-1.5 text-xs font-semibold text-[#3B6E5C] tabular-nums">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        Connected · {bridge.systemStats.primaryGpuName} ·{' '}
                        {bridge.systemStats.vramFreeGb.toFixed(1)} GB Free
                        {bridge.systemStats.vramTotalGb > 0
                          ? ` / ${bridge.systemStats.vramTotalGb.toFixed(1)} GB`
                          : ''}
                      </span>
                      {bridge.systemStats.comfyVersion && (
                        <span className="text-[11px] opacity-80">
                          (ComfyUI {bridge.systemStats.comfyVersion})
                        </span>
                      )}
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold text-[#57534E]">
                      <ShieldCheck className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                      <span>Direct Browser-to-GPU Socket · Zero Server Relay</span>
                    </span>
                  )}

                  {bridge.availableCheckpoints.length > 0 && (
                    <span className="text-[11px] font-medium text-[#57534E] tabular-nums">
                      {bridge.availableCheckpoints.length} local{' '}
                      {bridge.availableCheckpoints.length === 1
                        ? 'checkpoint'
                        : 'checkpoints'}{' '}
                      detected
                    </span>
                  )}
                </div>

                {!bridge.endpointValidation.valid && bridge.endpointValidation.error && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] p-3 text-xs text-[#A63A22]"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>{bridge.endpointValidation.error}</span>
                  </div>
                )}

                {bridge.connectionError && bridge.endpointValidation.valid && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] p-3 text-xs text-[#A63A22]"
                  >
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-semibold">Local GPU Connection Blocked or Offline</p>
                      <p className="leading-relaxed">{bridge.connectionError}</p>
                    </div>
                  </div>
                )}

                {showLaunchCommand && (
                  <div className="rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#191817]">
                        Start ComfyUI with browser CORS enabled for FableForge:
                      </p>
                      <button
                        type="button"
                        onClick={() => void handleCopyLaunchCommand()}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors whitespace-nowrap"
                      >
                        {copiedLaunchCmd ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                            <span>Copied Command</span>
                          </>
                        ) : (
                          <>
                            <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>1-Click Copy Launch Command</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="rounded-lg border border-[#DCD9D0] bg-white px-3 py-2.5 text-xs font-medium text-[#191817] select-all break-all tabular-nums">
                      {launchCorsCommand}
                    </div>
                    <p className="text-[11px] text-[#57534E] leading-relaxed">
                      Local dev tip: when testing on localhost, replace the origin flag with{' '}
                      <span className="font-semibold text-[#191817]">
                        --enable-cors-header http://localhost:3000
                      </span>{' '}
                      or use <span className="font-semibold text-[#191817]">*</span> on a private trusted machine.
                    </p>
                  </div>
                )}
              </div>
            </details>

            {/* Left Column: Workflow Template, PNG Importer, JSON & Shot Inputs (Collapsible <details> on mobile) */}
            <div className="order-3 lg:order-none lg:col-span-7 lg:col-start-1 lg:row-start-2 lg:row-span-2 space-y-3.5 sm:space-y-5 min-w-0">
              {/* Workflow Template & .png Graph Importer */}
              <details
                open={workflowDetailsOpen}
                onToggle={(e) => setWorkflowDetailsOpen(e.currentTarget.open)}
                className="group rounded-2xl border border-[#E2DFD7] bg-white overflow-hidden"
              >
                <summary className="flex min-h-[44px] cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-[#F6F4EF]/60 transition-colors [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2 min-w-0">
                    <FileCode2 className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                    <span className="font-serif text-base font-medium text-[#191817] truncate">
                      API Workflow Graph &amp; .png Importer
                    </span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        parsedGraphResult.parseError || bindings?.isUiOnlyGraph
                          ? 'bg-[#F9ECE8] text-[#A63A22]'
                          : 'bg-[#E6EFEA] text-[#3B6E5C]'
                      }`}
                    >
                      {parsedGraphResult.parseError
                        ? 'Invalid JSON'
                        : bindings?.isUiOnlyGraph
                          ? 'UI Graph Only'
                          : 'API Format Ready'}
                    </span>
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-[#57534E] transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </span>
                </summary>

                <div className="border-t border-[#E2DFD7] p-4 space-y-3.5">
                  {/* Template Selector + Delete Custom */}
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <label className="flex-1 block space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                        Starter &amp; Saved Workflow Templates
                      </span>
                      <select
                        value={selectedTemplateId}
                        onChange={(e) => handleSelectTemplate(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-semibold text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                      >
                        <optgroup label="FableForge Starter Graphs">
                          {templates
                            .filter((t) => t.isStarter)
                            .map((tpl) => (
                              <option key={tpl.id} value={tpl.id}>
                                {tpl.name}
                              </option>
                            ))}
                        </optgroup>
                        {templates.some((t) => !t.isStarter) && (
                          <optgroup label="My Saved Workflows">
                            {templates
                              .filter((t) => !t.isStarter)
                              .map((tpl) => (
                                <option key={tpl.id} value={tpl.id}>
                                  {tpl.name}
                                </option>
                              ))}
                          </optgroup>
                        )}
                        {selectedTemplateId === 'custom-png-import' && (
                          <option value="custom-png-import">
                            Imported ComfyUI .png Graph
                          </option>
                        )}
                      </select>
                    </label>

                    {selectedTemplateIsCustom && (
                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => void handleDeleteTemplate(selectedTemplateId)}
                          aria-label="Delete selected saved template"
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#57534E] hover:border-[#C84B31]/40 hover:bg-[#F9ECE8] hover:text-[#A63A22] transition-colors whitespace-nowrap"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Drag & Drop ComfyUI PNG Importer */}
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setPngDragActive(true);
                    }}
                    onDragLeave={() => setPngDragActive(false)}
                    onDrop={handleDropPng}
                    className={`flex flex-col sm:flex-row items-center justify-between gap-3 rounded-xl border border-dashed p-3.5 transition-colors ${
                      pngDragActive
                        ? 'border-[#C84B31] bg-[#F9ECE8]/60'
                        : 'border-[#DCD9D0] bg-[#F1EFEA]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 text-left">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#DCD9D0] bg-white text-[#191817]">
                        {parsingPng ? (
                          <Loader2 className="h-4 w-4 animate-spin text-[#C84B31]" aria-hidden="true" />
                        ) : (
                          <ImageIcon className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                        )}
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-[#191817]">
                          Drop a ComfyUI-rendered .png here
                        </p>
                        <p className="text-[11px] text-[#57534E]">
                          Extracts embedded API prompt graph, seed, steps &amp; checkpoint locally in browser.
                        </p>
                      </div>
                    </div>

                    <input
                      ref={pngInputRef}
                      type="file"
                      accept="image/png,.png"
                      onChange={handleFileInputChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={parsingPng}
                      onClick={() => pngInputRef.current?.click()}
                      className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Import .png</span>
                    </button>
                  </div>

                  {/* Raw ComfyUI API JSON Editor (Lv. 4+ Auteur) */}
                  {canDispatchLocalGpu && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E] min-w-0 truncate">
                          ComfyUI API Format JSON
                        </span>
                        <button
                          type="button"
                          disabled={!parsedGraphResult.graph}
                          onClick={handleFormatJson}
                          className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1 rounded-full px-3 text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45"
                        >
                          <span>Format JSON</span>
                        </button>
                      </div>
                      <textarea
                        value={rawGraphText}
                        onChange={(e) => setRawGraphText(e.target.value)}
                        rows={8}
                        spellCheck={false}
                        aria-label="ComfyUI API Format JSON"
                        className="w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] p-3 text-base sm:text-xs leading-relaxed text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                      />
                      {parsedGraphResult.parseError && (
                        <p className="text-xs font-medium text-[#A63A22]">
                          {parsedGraphResult.parseError}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Save Workflow Template Row */}
                  <div className="flex flex-col sm:flex-row gap-2 pt-1 border-t border-[#E2DFD7]">
                    <input
                      type="text"
                      value={templateNameInput}
                      onChange={(e) => setTemplateNameInput(e.target.value)}
                      placeholder="Save graph as template (e.g. Flux Anamorphic Keyframe)"
                      className="min-h-[44px] flex-1 rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                    <select
                      value={templateKindInput}
                      onChange={(e) =>
                        setTemplateKindInput(e.target.value as ComfyWorkflowKind)
                      }
                      aria-label="Workflow template type"
                      className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-semibold text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                    >
                      <option value="txt2img_keyframe">Keyframe</option>
                      <option value="img2vid_motion">Motion / Video</option>
                      <option value="custom_api_graph">Custom API</option>
                    </select>
                    <button
                      type="button"
                      disabled={
                        savingTemplate ||
                        !parsedGraphResult.graph ||
                        Boolean(bindings?.isUiOnlyGraph)
                      }
                      onClick={() => void handleSaveTemplate()}
                      className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                    >
                      {savingTemplate ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Save Template</span>
                    </button>
                  </div>
                </div>
              </details>

              {/* Shot Parameter Injection Overrides */}
              <details
                open={overridesDetailsOpen}
                onToggle={(e) => setOverridesDetailsOpen(e.currentTarget.open)}
                className="group rounded-2xl border border-[#E2DFD7] bg-white overflow-hidden"
              >
                <summary className="flex min-h-[44px] cursor-pointer list-none flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-[#F6F4EF]/60 transition-colors [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2 min-w-0">
                    <Layers className="h-4 w-4 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                    <span className="font-serif text-base font-medium text-[#191817] truncate">
                      Shot Injection Parameters
                    </span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-medium text-[#57534E] tabular-nums">
                      {targetDimensions.width} × {targetDimensions.height}px
                    </span>
                    <ChevronDown
                      className="h-4 w-4 shrink-0 text-[#57534E] transition-transform group-open:rotate-180"
                      aria-hidden="true"
                    />
                  </span>
                </summary>

                <div className="border-t border-[#E2DFD7] p-4 space-y-3.5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <label className="block space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                        Aspect Ratio
                      </span>
                      <select
                        value={aspectRatio}
                        onChange={(e) => setAspectRatio(e.target.value as AspectRatio)}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-semibold text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                      >
                        {ASPECT_RATIO_OPTIONS.map((ar) => (
                          <option key={ar} value={ar}>
                            {ar}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="col-span-2 sm:col-span-1 block space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                        Seed
                      </span>
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={seedInput}
                          onChange={(e) => setSeedInput(e.target.value)}
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-semibold text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          aria-label="Randomize seed"
                          onClick={() =>
                            setSeedInput(
                              String(Math.floor(100000 + Math.random() * 899999))
                            )
                          }
                          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]"
                        >
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </label>

                    <label className="block space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                        Steps
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        value={stepsInput}
                        onChange={(e) => setStepsInput(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-semibold text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                        CFG
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={30}
                        step="0.5"
                        value={cfgInput}
                        onChange={(e) => setCfgInput(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-semibold text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                      />
                    </label>
                  </div>

                  {/* Checkpoint Selector (Installed Dropdown when connected + Custom Input) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {bridge.availableCheckpoints.length > 0 && (
                      <label className="block space-y-1">
                        <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                          Installed Checkpoints (Live GPU)
                        </span>
                        <select
                          value={
                            bridge.availableCheckpoints.includes(checkpointOverride)
                              ? checkpointOverride
                              : ''
                          }
                          onChange={(e) => setCheckpointOverride(e.target.value)}
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm font-semibold text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                        >
                          <option value="">Keep workflow graph default</option>
                          {bridge.availableCheckpoints.map((ckpt) => (
                            <option key={ckpt} value={ckpt}>
                              {ckpt}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label
                      className={`block space-y-1 ${
                        bridge.availableCheckpoints.length === 0 ? 'sm:col-span-2' : ''
                      }`}
                    >
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                        Custom Checkpoint / UNET Filename
                      </span>
                      <input
                        type="text"
                        value={checkpointOverride}
                        onChange={(e) => setCheckpointOverride(e.target.value)}
                        placeholder="Leave blank to keep graph default (e.g. flux1-dev-fp8.safetensors)"
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                      />
                    </label>
                  </div>

                  <div className="space-y-2.5">
                    <label className="block space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                        Injected Positive Prompt
                      </span>
                      <textarea
                        value={positivePrompt}
                        onChange={(e) => setPositivePrompt(e.target.value)}
                        rows={3}
                        className="w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] p-3 text-base sm:text-sm leading-relaxed text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                        Injected Negative Prompt
                      </span>
                      <input
                        type="text"
                        value={negativePrompt}
                        onChange={(e) => setNegativePrompt(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                      />
                    </label>
                  </div>
                </div>
              </details>
            </div>

            {/* Auto-Bound Shot Injection Preview + Workflow SHA-256 (Row 4 Mobile, Right Col Row 3 Desktop) */}
            <section className="order-4 lg:order-none lg:col-span-5 lg:col-start-8 lg:row-start-3 rounded-2xl border border-[#E2DFD7] bg-white p-4 space-y-3.5 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-serif text-base font-medium text-[#191817]">
                  Auto-Bound Shot Injection
                </h3>
                {injectionResult && (
                  <button
                    type="button"
                    onClick={() => void handleCopySha()}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 text-[11px] font-semibold text-[#3B6E5C] tabular-nums hover:bg-[#DCE9E2] transition-colors whitespace-nowrap"
                  >
                    {copiedSha ? (
                      <>
                        <Check className="h-3 w-3" aria-hidden="true" />
                        <span>SHA Copied</span>
                      </>
                    ) : (
                      <>
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        <span>SHA-256 · {injectionResult.shortHash}</span>
                        <Copy className="h-3 w-3 opacity-75" aria-hidden="true" />
                      </>
                    )}
                  </button>
                )}
              </div>

              {bindings?.error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#C84B31]/35 bg-[#F9ECE8] p-3 text-xs text-[#A63A22]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{bindings.error}</span>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      KSampler
                    </span>
                    <span className="font-semibold text-[#191817] tabular-nums">
                      {bindings?.samplerNodeId
                        ? `Node #${bindings.samplerNodeId} · Seed ${parsedSeedNumber}`
                        : 'Unbound'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      EmptyLatentImage
                    </span>
                    <span className="font-semibold text-[#191817] tabular-nums">
                      {bindings?.latentNodeId
                        ? `Node #${bindings.latentNodeId} · ${targetDimensions.width}×${targetDimensions.height}`
                        : 'Unbound'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      CLIPTextEncode (+)
                    </span>
                    <span className="font-semibold text-[#191817] tabular-nums">
                      {bindings?.positiveNodeId
                        ? `Node #${bindings.positiveNodeId} Patched`
                        : 'Unbound'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      CLIPTextEncode (-)
                    </span>
                    <span className="font-semibold text-[#191817] tabular-nums">
                      {bindings?.negativeNodeId
                        ? `Node #${bindings.negativeNodeId} Patched`
                        : 'Optional'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      CheckpointLoader
                    </span>
                    <span className="font-semibold text-[#191817] tabular-nums truncate block">
                      {bindings?.checkpointNodeId
                        ? `Node #${bindings.checkpointNodeId}${
                            checkpointOverride.trim() ? ' (Override)' : ''
                          }`
                        : 'Unbound'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5">
                    <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      Save Output
                    </span>
                    <span className="font-semibold text-[#191817] tabular-nums">
                      {bindings?.saveNodeId ? `Node #${bindings.saveNodeId}` : 'Auto'}
                    </span>
                  </div>
                </div>
              )}

              {/* All Levels (Lv. 1–5): Download & Copy Patched Workflow */}
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
                <button
                  type="button"
                  disabled={!injectionResult || Boolean(bindings?.isUiOnlyGraph)}
                  onClick={handleDownloadPatchedWorkflow}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-45 transition-colors sm:whitespace-nowrap text-center"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Download Patched API Workflow (.json)</span>
                </button>

                <button
                  type="button"
                  disabled={!injectionResult || Boolean(bindings?.isUiOnlyGraph)}
                  onClick={() => void handleCopyPatchedGraph()}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-45 transition-colors whitespace-nowrap"
                >
                  {copiedGraph ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copy API Graph</span>
                    </>
                  )}
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ComfyBridgeModal;
