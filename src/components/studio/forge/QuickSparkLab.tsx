'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Copy,
  ImageUp,
  Loader2,
  X,
  Zap,
} from 'lucide-react';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import { parseComfyPngFile } from '@/lib/comfy-png-parser';
import {
  ODIN_PLATFORM_SPECS,
  compilePlatformDialectPacket,
} from '@/lib/forge/odin-platform-registry';
import {
  formatSparkCredits,
  WELCOME_SPARK_GRANT,
} from '@/lib/forge/spark-credit-pricing';
import { useSparkWallet } from '@/lib/forge/use-spark-wallet';

const SparkTopUpModal = dynamic(
  () =>
    import('@/components/maker/SparkTopUpModal').then(
      (mod) => mod.SparkTopUpModal
    ),
  { ssr: false }
);
import type { AspectRatio } from '@/lib/types/database.types';
import type { MakerToolkitItem } from '@/lib/types/phase4-bounties-maker.types';
import type { ForgeShotCard } from '@/lib/types/phase5-episodic-forge.types';
import type { OdinPlatformSlug } from '@/lib/types/phase6-odin-bridge.types';
import type { QuickSparkLabProps } from '@/lib/types/phase11-ultimate-forge-ui.types';

const ASPECT_RATIO_OPTIONS: ReadonlyArray<AspectRatio> = [
  '2.35:1',
  '16:9',
  '9:16',
  '4:3',
  '1:1',
];

type SparkPlatformSlug = Extract<
  OdinPlatformSlug,
  | 'seedance'
  | 'kling'
  | 'higgsfield'
  | 'veo'
  | 'runway'
  | 'luma'
  | 'hailuo'
  | 'comfyui'
>;

const SPARK_PLATFORMS: ReadonlyArray<{
  slug: SparkPlatformSlug;
  label: string;
}> = [
  { slug: 'seedance', label: 'Seedance' },
  { slug: 'kling', label: 'Kling' },
  { slug: 'higgsfield', label: 'Higgsfield' },
  { slug: 'veo', label: 'Veo / Flow' },
  { slug: 'runway', label: 'Runway' },
  { slug: 'luma', label: 'Luma' },
  { slug: 'hailuo', label: 'Hailuo / Wan' },
  { slug: 'comfyui', label: 'ComfyUI' },
];

interface FeedbackBanner {
  tone: 'success' | 'info' | 'error';
  message: string;
}

interface ToolkitApiResponse {
  ok?: boolean;
  persistedToServer?: boolean;
  migrationRequired?: boolean;
  item?: MakerToolkitItem;
  error?: string;
}

function buildSmartSeriesTitle(prompt: string): string {
  const cleaned = prompt
    .replace(/\s+/g, ' ')
    .replace(/^[.,;:!?\-—\s]+/, '')
    .trim();
  if (!cleaned) return 'Untitled Spark';
  const words = cleaned.split(' ').slice(0, 6);
  let candidate = words.join(' ').replace(/[.,;:!?—-]+$/, '').trim();
  if (candidate.length > 52) {
    candidate = candidate.slice(0, 52).replace(/\s+\S*$/, '').trim();
  }
  if (!candidate) return 'Untitled Spark';
  return candidate.charAt(0).toUpperCase() + candidate.slice(1);
}

function buildLocalFallbackItem(params: {
  toolName: string;
  toolSlug: string | null;
  presetNotes: string;
}): MakerToolkitItem {
  const randomSuffix =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    id: `local-spark-${randomSuffix}`,
    user_id: null,
    creator_id: null,
    tool_name: params.toolName,
    category: 'prompt_preset',
    tool_slug: params.toolSlug,
    external_url: null,
    preset_notes: params.presetNotes,
    is_pinned: true,
    created_at: new Date().toISOString(),
    source: 'local',
  };
}

function resolveValidAffiliateSlug(slug: string): string | null {
  return Object.prototype.hasOwnProperty.call(AFFILIATE_TOOLS, slug)
    ? slug
    : null;
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      console.warn('[QuickSparkLab] Clipboard API failed, falling back:', err);
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch (err) {
    console.warn('[QuickSparkLab] ExecCommand copy fallback failed:', err);
    return false;
  }
}

export function QuickSparkLab({
  mode,
  isOpen = false,
  onClose,
  isAuthenticated,
  creatorHandle = null,
  onSavedToToolkit,
  onPromoteSparkToSeries,
}: QuickSparkLabProps) {
  const headingId = useId();
  const promptFieldId = useId();
  const negativeFieldId = useId();
  const seedFieldId = useId();
  const seriesTitleFieldId = useId();
  const fileInputId = useId();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const launchTimerRef = useRef<number | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const [visualPrompt, setVisualPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [seedUsed, setSeedUsed] = useState('');
  const [samplerCfg, setSamplerCfg] = useState('');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('16:9');
  const [selectedPlatform, setSelectedPlatform] =
    useState<SparkPlatformSlug>('kling');
  const [seriesTitleDraft, setSeriesTitleDraft] = useState('');
  const [isDraggingPng, setIsDraggingPng] = useState(false);
  const [isParsingPng, setIsParsingPng] = useState(false);
  const [pngSummary, setPngSummary] = useState<string | null>(null);
  const [copiedState, setCopiedState] = useState<'idle' | 'copied' | 'launched'>(
    'idle'
  );
  const [isSavingPreset, setIsSavingPreset] = useState(false);
  const [isPromoting, setIsPromoting] = useState(false);
  const [advancedAiOpen, setAdvancedAiOpen] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackBanner | null>(null);
  const [sparkModalOpen, setSparkModalOpen] = useState(false);

  const isDrawerVisible = mode === 'drawer' && isOpen;
  const { wallet: sparkWallet } = useSparkWallet({
    enabled: mode === 'inline' || isOpen,
  });
  const sparkAvailableCredits = sparkWallet?.availableCredits ?? 0;
  const sparkWelcomeReady = Boolean(
    sparkWallet &&
      sparkWallet.schemaApplied &&
      sparkWallet.welcomeEligible &&
      !sparkWallet.welcomeGrantClaimed
  );

  const scheduleFeedback = useCallback(
    (banner: FeedbackBanner, autoClearMs = 4500) => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
      setFeedback(banner);
      if (autoClearMs > 0) {
        feedbackTimerRef.current = window.setTimeout(() => {
          setFeedback(null);
          feedbackTimerRef.current = null;
        }, autoClearMs);
      }
    },
    []
  );

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      if (launchTimerRef.current !== null) {
        window.clearTimeout(launchTimerRef.current);
        launchTimerRef.current = null;
      }
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isDrawerVisible) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (sparkModalOpen) return;
        onClose?.();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [isDrawerVisible, onClose, sparkModalOpen]);

  const activeSpec = ODIN_PLATFORM_SPECS[selectedPlatform];

  const syntheticShot = useMemo<ForgeShotCard>(
    () => ({
      id: 'spark-synthetic',
      episode_plan_id: 'spark-episode',
      series_id: 'spark-series',
      shot_number: 1,
      scene_slugline: '',
      shot_type: 'medium',
      camera_motion: 'slow_push_in',
      aspect_ratio: aspectRatio,
      duration_seconds: 5,
      target_model: activeSpec.targetModelLabel,
      visual_prompt: visualPrompt,
      negative_prompt: negativePrompt,
      seed_used: seedUsed.trim() || null,
      sampler_cfg: samplerCfg.trim() || null,
      dialogue_line: '',
      speaker_name: '',
      sfx_ambient_note: '',
      first_frame_url: null,
      last_frame_url: null,
      links_from_prev_end_frame: false,
      character_asset_ids: [],
      wardrobe_variant_label: null,
      location_asset_id: null,
      lens_asset_id: null,
      human_craft_note: '',
      render_status: 'planned',
      created_at: '',
      updated_at: '',
    }),
    [
      activeSpec.targetModelLabel,
      aspectRatio,
      negativePrompt,
      samplerCfg,
      seedUsed,
      visualPrompt,
    ]
  );

  const compiledPacket = useMemo(
    () =>
      compilePlatformDialectPacket({
        platform: selectedPlatform,
        shot: syntheticShot,
        creatorHandle: creatorHandle ?? undefined,
        characters: [],
      }),
    [creatorHandle, selectedPlatform, syntheticShot]
  );

  const fullClipboardText = useMemo(() => {
    const blocks = [compiledPacket.formattedPrompt];
    if (compiledPacket.negativePrompt.trim()) {
      blocks.push(`Negative Prompt: ${compiledPacket.negativePrompt.trim()}`);
    }
    return blocks.join('\n\n');
  }, [compiledPacket.formattedPrompt, compiledPacket.negativePrompt]);

  const smartDefaultTitle = useMemo(
    () => buildSmartSeriesTitle(visualPrompt),
    [visualPrompt]
  );

  const processPngFile = useCallback(
    async (file: File) => {
      const lowerName = file.name.toLowerCase();
      if (file.type !== 'image/png' && !lowerName.endsWith('.png')) {
        scheduleFeedback({
          tone: 'error',
          message: 'Please drop or select a .png image exported from ComfyUI or A1111.',
        });
        return;
      }

      setIsParsingPng(true);
      setPngSummary(null);
      try {
        const parsed = await parseComfyPngFile(file);
        if (!parsed) {
          scheduleFeedback({
            tone: 'info',
            message:
              'No embedded ComfyUI or Automatic1111 prompt metadata found in that PNG.',
          });
          return;
        }

        if (parsed.positivePrompt) {
          setVisualPrompt(parsed.positivePrompt);
        }
        if (parsed.negativePrompt) {
          setNegativePrompt(parsed.negativePrompt);
        }
        if (parsed.seed) {
          setSeedUsed(parsed.seed);
        }

        const samplerParts: string[] = [];
        if (parsed.sampler) samplerParts.push(parsed.sampler);
        if (typeof parsed.steps === 'number') {
          samplerParts.push(`${parsed.steps} steps`);
        }
        if (typeof parsed.cfg === 'number') {
          samplerParts.push(`CFG ${parsed.cfg}`);
        }
        if (samplerParts.length > 0) {
          setSamplerCfg(samplerParts.join(' · '));
        }

        if (parsed.source === 'comfyui') {
          setSelectedPlatform('comfyui');
        }

        const sourceLabel =
          parsed.source === 'comfyui'
            ? 'ComfyUI PNG'
            : parsed.source === 'automatic1111'
              ? 'A1111 PNG'
              : 'PNG Metadata';
        const detailParts = [
          sourceLabel,
          parsed.seed ? `Seed ${parsed.seed}` : '',
          parsed.sampler ? parsed.sampler : '',
          parsed.model ? parsed.model : '',
        ].filter(Boolean);

        setPngSummary(detailParts.join(' · '));
        scheduleFeedback({
          tone: 'success',
          message: `Imported prompt metadata from ${sourceLabel}.`,
        });
      } catch (err) {
        console.warn('[QuickSparkLab] Failed reading PNG metadata:', err);
        scheduleFeedback({
          tone: 'error',
          message: 'Could not read metadata from that PNG file.',
        });
      } finally {
        setIsParsingPng(false);
      }
    },
    [scheduleFeedback]
  );

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      void processPngFile(file);
    }
    event.target.value = '';
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isDraggingPng) {
      setIsDraggingPng(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    ) {
      return;
    }
    setIsDraggingPng(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDraggingPng(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      void processPngFile(file);
    }
  };

  const handleCopyDialect = async () => {
    const ok = await copyTextWithFallback(fullClipboardText);
    if (!ok) {
      scheduleFeedback({
        tone: 'error',
        message: 'Clipboard access blocked. Select and copy the formatted prompt manually.',
      });
      return;
    }

    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    setCopiedState('copied');
    scheduleFeedback({
      tone: 'success',
      message: `${activeSpec.displayName} formatted prompt copied to clipboard.`,
    });
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedState('idle');
      copyTimerRef.current = null;
    }, 2200);
  };

  const handleCopyAndLaunch = async () => {
    const copied = await copyTextWithFallback(fullClipboardText);
    const validSlug = resolveValidAffiliateSlug(activeSpec.affiliateToolSlug);
    if (!validSlug) {
      scheduleFeedback({
        tone: 'error',
        message: `Studio link for ${activeSpec.displayName} is unavailable right now.`,
      });
      return;
    }

    const params = new URLSearchParams({ tool: validSlug });
    if (creatorHandle && creatorHandle.trim().length > 0) {
      params.set('creator', creatorHandle.trim());
    }
    const targetUrl = `/api/out?${params.toString()}`;
    window.open(targetUrl, '_blank', 'noopener,noreferrer');

    if (launchTimerRef.current !== null) {
      window.clearTimeout(launchTimerRef.current);
      launchTimerRef.current = null;
    }
    setCopiedState('launched');
    scheduleFeedback({
      tone: copied ? 'success' : 'info',
      message: copied
        ? `Copied formatted prompt & opened ${activeSpec.displayName} in a new tab.`
        : `Opened ${activeSpec.displayName}. Clipboard copy was unavailable.`,
    });
    launchTimerRef.current = window.setTimeout(() => {
      setCopiedState('idle');
      launchTimerRef.current = null;
    }, 2400);
  };

  const handleSaveAsPreset = async () => {
    const trimmedPrompt = visualPrompt.trim();
    if (!trimmedPrompt) {
      scheduleFeedback({
        tone: 'info',
        message: 'Write a quick visual prompt before saving it as an Armory preset.',
      });
      return;
    }

    const rawLabel = `${activeSpec.targetModelLabel} · ${smartDefaultTitle}`;
    const toolName = rawLabel.slice(0, 80).trim();
    const validSlug = resolveValidAffiliateSlug(activeSpec.affiliateToolSlug);
    const notesParts = [
      `Aspect: ${aspectRatio}`,
      seedUsed.trim() ? `Seed: ${seedUsed.trim()}` : '',
      samplerCfg.trim() ? `Sampler: ${samplerCfg.trim()}` : '',
      `Prompt: ${trimmedPrompt}`,
      negativePrompt.trim() ? `Negative: ${negativePrompt.trim()}` : '',
    ].filter(Boolean);
    const presetNotes = notesParts.join('\n').slice(0, 2000);

    setIsSavingPreset(true);
    try {
      if (!isAuthenticated) {
        const localItem = buildLocalFallbackItem({
          toolName,
          toolSlug: validSlug,
          presetNotes,
        });
        onSavedToToolkit?.(localItem);
        scheduleFeedback({
          tone: 'info',
          message:
            'Added to your local session Armory. Sign in to sync presets across devices.',
        });
        return;
      }

      const response = await fetch('/api/maker/toolkit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tool_name: toolName,
          category: 'prompt_preset',
          tool_slug: validSlug,
          preset_notes: presetNotes,
          is_pinned: true,
        }),
      });

      const payload = (await response.json().catch((err: unknown) => {
        console.warn('[QuickSparkLab] Failed parsing toolkit response:', err);
        return {} as ToolkitApiResponse;
      })) as ToolkitApiResponse;

      if (!response.ok || !payload.item) {
        const fallbackItem = buildLocalFallbackItem({
          toolName,
          toolSlug: validSlug,
          presetNotes,
        });
        onSavedToToolkit?.(fallbackItem);
        scheduleFeedback({
          tone: 'info',
          message: payload.error
            ? `${payload.error} Saved locally for this session.`
            : 'Saved locally to your Armory for this session.',
        });
        return;
      }

      onSavedToToolkit?.(payload.item);
      scheduleFeedback({
        tone: payload.persistedToServer ? 'success' : 'info',
        message: payload.persistedToServer
          ? `Saved "${toolName}" to your Maker Armory.`
          : 'Saved locally to your Armory for this session.',
      });
    } catch (err) {
      console.warn('[QuickSparkLab] Network fallback saving preset:', err);
      const fallbackItem = buildLocalFallbackItem({
        toolName,
        toolSlug: validSlug,
        presetNotes,
      });
      onSavedToToolkit?.(fallbackItem);
      scheduleFeedback({
        tone: 'info',
        message: 'Could not reach server — preset saved locally for this session.',
      });
    } finally {
      setIsSavingPreset(false);
    }
  };

  const handlePromoteToSeries = async () => {
    if (!onPromoteSparkToSeries) return;
    const trimmedPrompt = visualPrompt.trim();
    if (!trimmedPrompt) {
      scheduleFeedback({
        tone: 'info',
        message: 'Add a visual prompt first to create Shot 01 of your new series.',
      });
      return;
    }

    const finalTitle = (seriesTitleDraft.trim() || smartDefaultTitle).slice(0, 80);
    setIsPromoting(true);
    try {
      await onPromoteSparkToSeries({
        title: finalTitle,
        aspectRatio,
        visualPrompt: trimmedPrompt,
        targetModel: activeSpec.targetModelLabel,
        seedUsed: seedUsed.trim(),
        negativePrompt: negativePrompt.trim(),
      });
      scheduleFeedback({
        tone: 'success',
        message: `Promoted "${finalTitle}" to Shot 01.`,
      });
    } catch (err) {
      console.warn('[QuickSparkLab] Promote to series failed:', err);
      scheduleFeedback({
        tone: 'error',
        message:
          err instanceof Error && err.message
            ? err.message
            : 'Could not promote this spark right now. Please try again.',
      });
    } finally {
      setIsPromoting(false);
    }
  };

  if (mode === 'drawer' && !isOpen) {
    return null;
  }

  const labContent = (
    <div className="space-y-4 sm:space-y-5 min-w-0">
      <div className="flex items-start justify-between gap-3 min-w-0">
        <div className="min-w-0 space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/25 bg-[#FBF1EE] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
            <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>Quick Spark Lab</span>
          </div>
          <h2
            id={headingId}
            className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.015em] text-[#191817]"
          >
            Draft a single shot in seconds
          </h2>
          <p className="text-[13px] leading-relaxed text-[#57534E]">
            Write in plain English or drop a ComfyUI PNG to compile studio-ready syntax across video engines.
          </p>
        </div>

        {mode === 'drawer' && onClose ? (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quick Spark Lab"
            className="min-h-[44px] min-w-[44px] shrink-0 rounded-full border border-[#E2DFD7] bg-white text-[#191817] inline-flex items-center justify-center hover:bg-[#ECE9E1] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>

      {/* Compact Warm Gallery Spark Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 min-w-0">
        <div className="min-w-0 flex items-center gap-2.5">
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold tabular-nums text-[#191817]">
            <Zap className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
            <span>{formatSparkCredits(sparkAvailableCredits)} Spark</span>
          </span>
          <p className="text-xs leading-snug text-[#57534E] min-w-0">
            Render Gemini &amp; Seedance with zero API keys — failed renders auto-refund
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSparkModalOpen(true)}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity whitespace-nowrap"
        >
          <span>
            {sparkWelcomeReady ? `Claim ${WELCOME_SPARK_GRANT} Free` : 'Top Up'}
          </span>
        </button>
      </div>

      {mode === 'inline' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5">
          <p className="text-xs text-[#57534E] min-w-0">
            No series on your desk yet. Test a shot here or practice on a shared canon brief.
          </p>
          <Link
            href="/bounties"
            className="inline-flex items-center gap-1 min-h-[44px] text-xs font-semibold text-[#A63A22] hover:opacity-80 transition-opacity whitespace-nowrap shrink-0"
          >
            <span>Try an Open-Canon Apprentice Bounty →</span>
          </Link>
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 min-w-0">
        <div
          className={
            mode === 'inline'
              ? 'lg:col-span-6 space-y-4 min-w-0'
              : 'lg:col-span-12 space-y-4 min-w-0'
          }
        >
          <div className="space-y-1.5 min-w-0">
            <label
              htmlFor={promptFieldId}
              className="block text-xs font-semibold text-[#191817]"
            >
              Visual prompt
            </label>
            <textarea
              id={promptFieldId}
              value={visualPrompt}
              onChange={(event) => setVisualPrompt(event.target.value)}
              rows={4}
              placeholder="Rain-slicked lantern alley at dusk, a tired courier turns toward a brass payphone ringing once..."
              className="w-full min-h-[108px] rounded-xl border border-[#DCD9D0] bg-[#FFFFFF] px-3.5 py-2.5 text-base sm:text-[14px] leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none focus:ring-2 focus:ring-[#191817]/10 resize-y"
            />
          </div>

          <div className="space-y-1.5 min-w-0">
            <label
              htmlFor={negativeFieldId}
              className="block text-xs font-semibold text-[#191817]"
            >
              Negative prompt <span className="font-normal text-[#57534E]">(optional)</span>
            </label>
            <input
              id={negativeFieldId}
              type="text"
              value={negativePrompt}
              onChange={(event) => setNegativePrompt(event.target.value)}
              placeholder="blur, watermark, extra limbs"
              className="w-full min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-base sm:text-[13px] text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none focus:ring-2 focus:ring-[#191817]/10"
            />
          </div>

          <div className="space-y-1.5 min-w-0">
            <span className="block text-xs font-semibold text-[#191817]">
              Aspect ratio
            </span>
            <div
              role="group"
              aria-label="Aspect ratio"
              className="flex flex-wrap items-center gap-1.5"
            >
              {ASPECT_RATIO_OPTIONS.map((ratio) => {
                const isSelected = aspectRatio === ratio;
                return (
                  <button
                    key={ratio}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setAspectRatio(ratio)}
                    className={`min-h-[44px] sm:min-h-[38px] px-3 rounded-full border text-xs font-medium tabular-nums transition-colors ${
                      isSelected
                        ? 'bg-[#191817] text-[#FAF9F6] border-[#191817]'
                        : 'bg-[#F1EFEA] text-[#191817] border-[#E2DFD7] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    {ratio}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 px-3 py-1.5 space-y-2.5 min-w-0">
            <button
              type="button"
              aria-expanded={advancedAiOpen}
              onClick={() => setAdvancedAiOpen((prev) => !prev)}
              className="flex min-h-[44px] w-full items-center justify-between gap-2 text-left text-xs font-semibold text-[#191817]"
            >
              <span>Advanced AI Parameters</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#57534E]">
                <span>Seed &amp; ComfyUI PNG</span>
                {advancedAiOpen ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </button>

            {advancedAiOpen && (
              <div className="space-y-3 border-t border-[#E2DFD7] pb-2 pt-3 min-w-0">
                <div className="space-y-1.5 min-w-0">
                  <label
                    htmlFor={seedFieldId}
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Seed <span className="font-normal text-[#57534E]">(optional)</span>
                  </label>
                  <input
                    id={seedFieldId}
                    type="text"
                    value={seedUsed}
                    onChange={(event) => setSeedUsed(event.target.value)}
                    placeholder="4815162342"
                    className="w-full min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-base sm:text-[13px] tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none focus:ring-2 focus:ring-[#191817]/10"
                  />
                </div>

                <div
                  onDragEnter={handleDragOver}
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  className={`rounded-xl border border-dashed p-3.5 transition-colors ${
                    isDraggingPng
                      ? 'border-[#C84B31] bg-[#FBF1EE]'
                      : 'border-[#DCD9D0] bg-white'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    id={fileInputId}
                    type="file"
                    accept="image/png,.png"
                    onChange={handleFileInputChange}
                    className="sr-only"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="h-9 w-9 rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] inline-flex items-center justify-center shrink-0 text-[#57534E]">
                        {isParsingPng ? (
                          <Loader2 className="h-4 w-4 animate-spin text-[#C84B31]" aria-hidden="true" />
                        ) : (
                          <ImageUp className="h-4 w-4" aria-hidden="true" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#191817]">
                          Drop ComfyUI or A1111 .png
                        </p>
                        <p className="text-[11px] text-[#57534E] truncate">
                          Auto-fills prompt, negative prompt, seed &amp; sampler
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[44px] sm:min-h-[38px] px-3 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-xs font-semibold text-[#191817] inline-flex items-center justify-center hover:bg-[#ECE9E1] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#191817]/30"
                    >
                      Choose PNG
                    </button>
                  </div>

                  {pngSummary ? (
                    <div className="mt-2.5 inline-flex max-w-full items-center gap-1.5 rounded-full bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-medium text-[#3B6E5C]">
                      <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate tabular-nums">{pngSummary}</span>
                    </div>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>

        <div
          className={
            mode === 'inline'
              ? 'lg:col-span-6 space-y-4 min-w-0 flex flex-col'
              : 'lg:col-span-12 space-y-4 min-w-0 flex flex-col'
          }
        >
          <div className="space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span className="text-xs font-semibold text-[#191817]">
                Target engine format
              </span>
              <span className="text-[11px] text-[#57534E] tabular-nums shrink-0">
                Est. ${compiledPacket.estimatedCostUsd.toFixed(2)} / 5s
              </span>
            </div>

            <div
              role="group"
              aria-label="Target platform format"
              className="flex flex-wrap items-center gap-1.5 rounded-2xl bg-[#ECE9E1] p-1 border border-[#E2DFD7]/70"
            >
              {SPARK_PLATFORMS.map((platform) => {
                const isSelected = selectedPlatform === platform.slug;
                return (
                  <button
                    key={platform.slug}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedPlatform(platform.slug)}
                    className={`min-h-[44px] min-w-[44px] sm:min-h-[34px] px-2.5 sm:px-3 rounded-full text-xs font-medium transition-colors whitespace-nowrap inline-flex items-center justify-center ${
                      isSelected
                        ? 'bg-[#FFFFFF] text-[#191817] shadow-xs'
                        : 'text-[#57534E] hover:text-[#191817]'
                    }`}
                  >
                    {platform.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex-1 rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 sm:p-4 space-y-3 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#191817]">
                  {compiledPacket.platformDisplayName}
                </p>
                <p className="text-[11px] text-[#57534E]">
                  {activeSpec.shortTagline}
                </p>
              </div>
              <span className="rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#57534E] tabular-nums shrink-0">
                {aspectRatio}
              </span>
            </div>

            <div className="rounded-xl border border-[#E2DFD7] bg-white p-3 text-[13px] leading-relaxed text-[#191817] whitespace-pre-wrap break-words">
              {compiledPacket.formattedPrompt}
            </div>

            {compiledPacket.negativePrompt.trim() ? (
              <div className="rounded-xl border border-[#E2DFD7]/80 bg-[#FFFFFF]/70 px-3 py-2 text-[12px] text-[#57534E] break-words">
                <span className="font-semibold text-[#191817]">Negative: </span>
                <span>{compiledPacket.negativePrompt}</span>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-1.5">
              {Object.entries(compiledPacket.structuredParameters).map(
                ([key, value]) => (
                  <span
                    key={key}
                    className="inline-flex items-center gap-1 rounded-full bg-[#ECE9E1] px-2.5 py-1 text-[11px] text-[#191817] min-w-0 max-w-full"
                  >
                    <span className="text-[#57534E] shrink-0">{key}:</span>
                    <span className="font-medium tabular-nums truncate">
                      {value}
                    </span>
                  </span>
                )
              )}
            </div>
          </div>

          <div className="space-y-2.5 min-w-0">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCopyDialect()}
                className="min-h-[44px] px-4 rounded-full border border-[#E2DFD7] bg-white text-[#191817] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#ECE9E1] transition-colors"
              >
                {copiedState === 'copied' ? (
                  <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedState === 'copied' ? 'Copied' : 'Copy Prompt'}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyAndLaunch()}
                className="min-h-[44px] px-4 rounded-full border border-[#191817] bg-white text-[#191817] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#ECE9E1] transition-colors"
              >
                {copiedState === 'launched' ? (
                  <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                ) : null}
                <span>
                  {copiedState === 'launched'
                    ? 'Copied & Opened'
                    : `Copy & Open ${activeSpec.displayName} ↗`}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleSaveAsPreset()}
              disabled={isSavingPreset}
              className="w-full min-h-[44px] px-4 rounded-full border border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[#F7E5DF] transition-colors disabled:opacity-60"
            >
              {isSavingPreset ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>Save as Armory Preset</span>
            </button>

            {onPromoteSparkToSeries ? (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2 min-w-0">
                <div className="space-y-1 min-w-0">
                  <label
                    htmlFor={seriesTitleFieldId}
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-[#57534E]"
                  >
                    <Clapperboard className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>Optional series title</span>
                  </label>
                  <input
                    id={seriesTitleFieldId}
                    type="text"
                    value={seriesTitleDraft}
                    onChange={(event) => setSeriesTitleDraft(event.target.value)}
                    placeholder={smartDefaultTitle}
                    className="w-full min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-[13px] text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none focus:ring-2 focus:ring-[#191817]/10"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handlePromoteToSeries()}
                  disabled={isPromoting || visualPrompt.trim().length === 0}
                  className="w-full min-h-[44px] px-4 rounded-full bg-[#191817] text-[#FAF9F6] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {isPromoting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : null}
                  <span>Promote to Shot 01 of New Series →</span>
                </button>
              </div>
            ) : null}
          </div>

          {feedback ? (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                feedback.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : feedback.tone === 'error'
                    ? 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
                    : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]'
              }`}
            >
              {feedback.message}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );

  if (mode === 'inline') {
    return (
      <>
        <section
          aria-labelledby={headingId}
          className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-6 shadow-xs min-w-0"
        >
          {labContent}
        </section>
        {sparkModalOpen && (
          <SparkTopUpModal
            isOpen={sparkModalOpen}
            onClose={() => setSparkModalOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex justify-end"
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
      >
        <div
          className="absolute inset-0 bg-[#191817]/35 backdrop-blur-[2px]"
          aria-hidden="true"
          onClick={() => onClose?.()}
        />
        <div className="relative z-10 h-full w-full max-w-xl overflow-y-auto bg-[#FFFFFF] border-l border-[#E2DFD7] shadow-2xl p-4 sm:p-6">
          {labContent}
        </div>
      </div>
      {sparkModalOpen && (
        <SparkTopUpModal
          isOpen={sparkModalOpen}
          onClose={() => setSparkModalOpen(false)}
        />
      )}
    </>
  );
}
