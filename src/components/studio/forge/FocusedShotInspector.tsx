'use client';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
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
  Copy,
  Crosshair,
  Download,
  KeyRound,
  Loader2,
  MapPin,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { parseComfyPngFile, type ParsedPngMetadata } from '@/lib/comfy-png-parser';
import {
  capturePosterFromVideoElement,
  findRecoverableGeminiTake,
  persistTakePosterToServer,
  selectPrimaryTakeForShot,
  setCachedShotPoster,
} from '@/lib/forge/gemini-media-preview-cache';
import { ODIN_PLATFORM_SPECS } from '@/lib/forge/odin-platform-registry';
import { assembleMasterShotPrompt } from '@/lib/forge/script-breakdown';
import {
  useForgeTakeMedia,
  useShotPosterUrl,
} from '@/lib/forge/use-forge-take-media';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeRenderStatus,
  ForgeShotCard,
  ForgeShotType,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  ForgeShotTake,
  OdinTakeStatus,
} from '@/lib/types/phase6-odin-bridge.types';
import type {
  FocusedShotInspectorProps,
  ShotInspectorMicroTab,
} from '@/lib/types/phase11-ultimate-forge-ui.types';
import {
  getPreviewEmbedUrl,
  isSafeExternalHttpUrl,
} from '@/lib/video/providers';
import { ShotPlatformBridgeBar } from '@/components/studio/forge/bridge/ShotPlatformBridgeBar';

const SHOT_TYPE_OPTIONS: ReadonlyArray<{ value: ForgeShotType; label: string }> = [
  { value: 'establishing', label: 'Establishing' },
  { value: 'wide', label: 'Wide' },
  { value: 'medium', label: 'Medium' },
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
        className: 'border-[#C84B31]/25 bg-[#FBF1EE] text-[#C84B31]',
        showStar: false,
      };
    case 'planned':
    default:
      return {
        label: 'Planned',
        className: 'border-[#DCD9D0] bg-[#F1EFEA] text-[#6E6A63]',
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
        className: 'border-[#C84B31]/25 bg-[#FBF1EE] text-[#C84B31]',
      };
    case 'queued':
      return {
        label: 'Queued',
        className: 'border-[#C84B31]/25 bg-[#FBF1EE] text-[#C84B31]',
      };
    case 'failed':
      return {
        label: 'Failed',
        className: 'border-[#C84B31]/40 bg-[#FBF1EE] text-[#C84B31]',
      };
    case 'awaiting_external':
    default:
      return {
        label: 'Awaiting',
        className: 'border-[#DCD9D0] bg-[#F1EFEA] text-[#6E6A63]',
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
}: FocusedShotInspectorProps) {
  const [durationDraft, setDurationDraft] = useState<string>(
    String(shot.duration_seconds)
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
  const [inlineVideoError, setInlineVideoError] = useState<boolean>(false);
  const [monitorCollapsed, setMonitorCollapsed] = useState<boolean>(false);
  const capturedPosterTakeIdsRef = useRef<Set<string>>(new Set());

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

  useEffect(() => {
    setInlineVideoError(false);
    setCrownError(null);
  }, [primaryTake?.id]);

  const pngInputRef = useRef<HTMLInputElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setDurationDraft(String(shot.duration_seconds));
  }, [shot.id, shot.duration_seconds]);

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
          hint: variant.episodeRange ? `${char.name} · ${variant.episodeRange}` : char.name,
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
    if (shot.target_model && !TARGET_ENGINES.includes(shot.target_model)) {
      return [...TARGET_ENGINES, shot.target_model];
    }
    return TARGET_ENGINES;
  }, [shot.target_model]);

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
    patchShot({ character_asset_ids: nextIds });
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

  const hasSecondaryNotes = Boolean(
    shot.speaker_name.trim() ||
      shot.dialogue_line.trim() ||
      shot.sfx_ambient_note.trim() ||
      shot.human_craft_note.trim()
  );

  const firstFrameTrimmed = shot.first_frame_url?.trim() ?? '';
  const showFirstFrameThumb =
    Boolean(firstFrameTrimmed) &&
    isSafeExternalHttpUrl(firstFrameTrimmed) &&
    !failedPreviewUrls[firstFrameTrimmed];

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
      className={`min-w-0 space-y-3.5 rounded-2xl border bg-white p-4 shadow-[0_4px_16px_rgba(25,24,23,0.04)] transition-colors ${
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

      {/* Inspector Header */}
      <header className="flex flex-wrap items-start justify-between gap-2.5 min-w-0">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {shotPosterUrl && !failedPreviewUrls[shotPosterUrl] && (
            <button
              type="button"
              onClick={() => onMicroTabChange('takes')}
              aria-label={`Open rendered take preview for Shot ${shotNumberPadded}`}
              className="group relative h-11 w-16 min-h-[44px] min-w-[44px] shrink-0 overflow-hidden rounded-lg border border-[#DCD9D0] bg-[#161514] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C84B31]"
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
            <h3 className="font-serif text-lg sm:text-xl font-medium leading-snug tabular-nums text-[#191817]">
              Shot {shotNumberPadded} · {shotTypeLabel} · {safeDurationText}s
            </h3>
            <p className="truncate text-xs tabular-nums text-[#6E6A63]">
              {metadataParts.join(' · ')}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusPill.className}`}
          >
            {statusPill.showStar && (
              <Star className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
            )}
            <span>{statusPill.label}</span>
          </span>

          <div className="flex flex-wrap items-center justify-end gap-1" role="group" aria-label={`Actions for Shot ${shotNumberPadded}`}>
            <button
              type="button"
              disabled={shotIndex === 0}
              onClick={() => onMoveShot(shotIndex, -1)}
              aria-label={`Move Shot ${shotNumberPadded} up`}
              title="Move shot earlier"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              disabled={shotIndex >= totalShots - 1}
              onClick={() => onMoveShot(shotIndex, 1)}
              aria-label={`Move Shot ${shotNumberPadded} down`}
              title="Move shot later"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-40"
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
                className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border transition-colors ${
                  shot.links_from_prev_end_frame
                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6] hover:opacity-90'
                    : 'border-[#E2DFD7] bg-[#FAF9F6] text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817]'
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
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] text-[#191817] transition-colors hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <div className="ml-1.5 border-l border-[#E2DFD7] pl-1.5">
              <button
                type="button"
                onClick={() => onDeleteShot(shot.id)}
                aria-label={`Delete Shot ${shotNumberPadded}`}
                title="Delete shot"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] text-[#C84B31] transition-colors hover:bg-[#FBF1EE]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {isAtGuidedLimit && (
            <p className="text-[11px] text-[#6E6A63]">
              6/6 Guided limit · Duplicate unlocks at Lv. 2
            </p>
          )}
        </div>
      </header>

      {/* Persistent Main-Desk Cinema Shot Monitor (always mounted above the 3 tabs) */}
      {primaryTake && (() => {
        const primaryPlatformLabel =
          ODIN_PLATFORM_SPECS[primaryTake.platform_slug]?.targetModelLabel ??
          primaryTake.platform_slug;
        const hasPrimaryEmbed = Boolean(
          primaryTake.embed_provider && primaryTake.embed_external_id
        );
        const isCrowningPrimary = crowningTakeId === primaryTake.id;
        const downloadFilename = `fableforge-s${shotNumberPadded}-t${String(primaryTake.take_number).padStart(2, '0')}.mp4`;
        const isKeyRelatedError = Boolean(
          primaryMedia.errorMessage &&
            /(key|auth|connect|vault|api|401|403)/i.test(primaryMedia.errorMessage)
        );
        const statusLabel = primaryTake.is_winning_take
          ? '★ Winning Take'
          : primaryTake.status === 'succeeded'
            ? 'Draft Ready'
            : 'Recovering Preview';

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
            className="min-w-0 space-y-2 rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-2.5 sm:p-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
              <span
                className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tabular-nums ${
                  primaryTake.is_winning_take
                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#C84B31]'
                }`}
              >
                {primaryTake.is_winning_take && (
                  <Star className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
                )}
                <span className="truncate">
                  Take #{String(primaryTake.take_number).padStart(2, '0')} · {primaryPlatformLabel} · {statusLabel}
                </span>
              </span>

              <div className="flex flex-wrap items-center gap-1.5">
                {!primaryTake.is_winning_take &&
                  primaryTake.status === 'succeeded' &&
                  onCrownWinningTake && (
                    <button
                      type="button"
                      disabled={isCrowningPrimary}
                      onClick={() => void handleCrownPrimary()}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] transition-opacity hover:opacity-90 disabled:opacity-50"
                    >
                      {isCrowningPrimary ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Star className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                      )}
                      <span>{isCrowningPrimary ? 'Crowning…' : '★ Crown Winner'}</span>
                    </button>
                  )}

                {primaryMedia.playableUrl && !hasPrimaryEmbed && (
                  <a
                    href={primaryMedia.playableUrl}
                    download={downloadFilename}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#ECE9E1]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Download .mp4</span>
                  </a>
                )}

                <button
                  type="button"
                  aria-expanded={!monitorCollapsed}
                  onClick={() => setMonitorCollapsed((prev) => !prev)}
                  className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#6E6A63] transition-colors hover:bg-[#ECE9E1] hover:text-[#191817]"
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
              <div className="relative flex aspect-video max-h-[280px] w-full items-center justify-center overflow-hidden rounded-xl border border-[#2B2927] bg-[#161514]">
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
                    key={primaryTake.id}
                    controls
                    playsInline
                    preload="metadata"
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
                      className="h-6 w-6 animate-spin text-[#C84B31]"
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
                      className="h-5 w-5 text-[#C84B31]"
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
              <p role="alert" className="text-xs text-[#C84B31]">
                {crownError}
              </p>
            )}
          </section>
        );
      })()}

      {/* 3-Tab Micro-Switcher */}
      <div
        role="tablist"
        aria-label={`Shot ${shotNumberPadded} sections`}
        className="grid grid-cols-3 gap-1 rounded-xl bg-[#ECE9E1] p-1"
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
              className={`min-h-[44px] min-w-0 truncate rounded-lg px-2 text-xs font-semibold tabular-nums transition-all ${
                isActive
                  ? 'bg-white text-[#191817] shadow-[0_1px_3px_rgba(25,24,23,0.08)]'
                  : 'text-[#6E6A63] hover:text-[#191817]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Panel 1: Prompt & Cast */}
      {activeMicroTab === 'prompt_cast' && (
        <div role="tabpanel" aria-label="Prompt and Cast" className="min-w-0 space-y-3">
          {/* Character Pills */}
          <div className="min-w-0 space-y-1.5">
            {characters.length > 0 ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {characters.map((char) => {
                  const isActive = shot.character_asset_ids.includes(char.id);
                  const matchingVariantLabel =
                    isActive &&
                    shot.wardrobe_variant_label &&
                    char.state_variants.some(
                      (v) =>
                        v.label.toLowerCase() ===
                        shot.wardrobe_variant_label?.toLowerCase()
                    )
                      ? shot.wardrobe_variant_label
                      : null;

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
                      {matchingVariantLabel && (
                        <span className="min-w-0 truncate text-[10px] text-[#FAF9F6]/75">
                          · {matchingVariantLabel}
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

            {selectedCharacters.length > 0 &&
              (wardrobeOptions.length > 0 || shot.wardrobe_variant_label) && (
                <label className="inline-flex max-w-full items-center gap-2 pt-0.5 text-[11px] font-medium text-[#6E6A63]">
                  <span className="shrink-0">Wardrobe</span>
                  <select
                    value={shot.wardrobe_variant_label ?? ''}
                    onChange={(event) =>
                      patchShot({
                        wardrobe_variant_label: event.target.value || null,
                      })
                    }
                    className="min-h-[44px] min-w-0 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                  >
                    <option value="">Base Look</option>
                    {wardrobeOptions.map((opt) => (
                      <option key={opt.label} value={opt.label}>
                        {opt.label} ({opt.hint})
                      </option>
                    ))}
                    {shot.wardrobe_variant_label &&
                      !wardrobeOptions.some(
                        (opt) =>
                          opt.label.toLowerCase() ===
                          shot.wardrobe_variant_label?.toLowerCase()
                      ) && (
                        <option value={shot.wardrobe_variant_label}>
                          {shot.wardrobe_variant_label}
                        </option>
                      )}
                  </select>
                </label>
              )}
          </div>

          {/* Compact Location & Lens/LUT Selectors */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 min-w-0">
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3 text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3 text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                <span className="text-[#C84B31] normal-case tracking-normal font-medium">
                  Release .png to import metadata
                </span>
              )}
            </span>
            <textarea
              rows={4}
              value={shot.visual_prompt}
              onChange={(event) => patchShot({ visual_prompt: event.target.value })}
              placeholder="Describe subject blocking, lighting contrast, and focal beat — or drop a ComfyUI / A1111 .png anywhere on this card..."
              className={`min-h-[112px] w-full resize-y rounded-xl border p-3 text-sm leading-relaxed text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none ${
                dropActive
                  ? 'border-dashed border-[#C84B31] bg-[#FBF1EE]/60'
                  : 'border-[#E2DFD7] bg-[#FAF9F6]'
              }`}
            />
          </label>

          {/* PNG Drop Feedback */}
          {pngFeedback && (
            <div
              role={pngFeedback.tone === 'error' ? 'alert' : 'status'}
              className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                pngFeedback.tone === 'sage'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#C84B31]'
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
                      onChange={(event) =>
                        patchShot({ speaker_name: event.target.value })
                      }
                      placeholder="e.g. KAI"
                      className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
                    />
                  </label>

                  <label className="block min-w-0 sm:col-span-2 space-y-1">
                    <span className="block text-[11px] font-medium text-[#6E6A63]">
                      Dialogue Line
                    </span>
                    <input
                      type="text"
                      value={shot.dialogue_line}
                      onChange={(event) =>
                        patchShot({ dialogue_line: event.target.value })
                      }
                      placeholder="Spoken line for animatic & native lip-sync..."
                      className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
                    />
                  </label>
                </div>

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
                    className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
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
                    className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/50 px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#3B6E5C] focus:bg-white focus:outline-none"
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
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#FBF1EE] px-3.5 text-xs font-semibold text-[#C84B31] transition-colors hover:bg-[#F4DFD8]"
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
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-white px-3.5 text-xs font-semibold text-[#C84B31] transition-colors hover:bg-[#FBF1EE]"
              >
                <Clapperboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Render / Take Bin</span>
              </button>
            )}
          </div>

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
        <div role="tabpanel" aria-label="Frame and Formatted Prompt" className="min-w-0 space-y-3.5">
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs font-medium text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs font-medium tabular-nums text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs font-semibold tabular-nums text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                {RENDER_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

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
                      className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs tabular-nums text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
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
                      className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-xs tabular-nums text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
                    />
                  </label>
                </div>
              )}
            </div>

            <label className="block min-w-0 space-y-1">
              <span className="flex items-center justify-between gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                <span>First Frame URL</span>
                {showFirstFrameThumb && (
                  <span className="text-[10px] normal-case tracking-normal text-[#3B6E5C]">
                    Preview ready
                  </span>
                )}
              </span>
              <div className="flex items-center gap-2 min-w-0">
                {showFirstFrameThumb && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={firstFrameTrimmed}
                    alt={`Shot ${shotNumberPadded} first frame`}
                    loading="lazy"
                    onError={() =>
                      setFailedPreviewUrls((prev) => ({
                        ...prev,
                        [firstFrameTrimmed]: true,
                      }))
                    }
                    className="h-11 w-16 shrink-0 rounded-lg border border-[#E2DFD7] bg-[#161514] object-cover"
                  />
                )}
                <input
                  type="url"
                  value={shot.first_frame_url ?? ''}
                  onChange={(event) =>
                    patchShot({
                      first_frame_url: event.target.value.trim()
                        ? event.target.value
                        : null,
                    })
                  }
                  placeholder="https://... start keyframe"
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>
            </label>

            <label className="block min-w-0 space-y-1">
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
                  className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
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
                className="min-h-[44px] w-full min-w-0 rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          {/* Frame & Block Action Strip */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenKeyframeCanvas?.(shot.id)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#FBF1EE] px-4 text-xs font-semibold text-[#C84B31] transition-colors hover:bg-[#F4DFD8]"
            >
              <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Frame &amp; Block</span>
            </button>

            {blockingShapesCount > 0 && (
              <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 text-xs font-semibold tabular-nums text-[#3B6E5C]">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Blocked ({blockingShapesCount})</span>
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
        <div role="tabpanel" aria-label={`Takes (${takes.length})`} className="min-w-0 space-y-3">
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
              <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-[#ECE9E1] text-[#6E6A63]">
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
                      : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#6E6A63]'
                  }`}
                >
                  {matchCutLabel}
                </span>
                <span
                  className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                    hasNegativePrompt
                      ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#6E6A63]'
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
    </article>
  );
}
