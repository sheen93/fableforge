'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { OdinIrisIcon } from '@/components/studio/forge/odin/OdinIrisIcon';
import { compileOdinCortexNativeExecutionPlan } from '@/lib/forge/odin-cortex-adapters';
import {
  BUILTIN_ODIN_MOTION_BLUEPRINTS,
  getMotionBlueprintBySlug,
} from '@/lib/forge/odin-motion-blueprints';
import {
  ODIN_PLATFORM_LIST,
  ODIN_PLATFORM_SPECS,
  compilePlatformDialectPacket,
  rankAllPlatformsForShot,
  recommendPlatformForShot,
} from '@/lib/forge/odin-platform-registry';
import { getBestOdinLlmByokHeader } from '@/lib/storage/byok-vault';
import type {
  ForgeCameraMotion,
  ForgeShotType,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  OdinDialectInspectorModalProps,
  OdinDialectPacket,
  OdinDirectiveResponse,
  OdinEngineSource,
  OdinPlatformSlug,
} from '@/lib/types/phase6-odin-bridge.types';

const PLATFORM_PILL_LABELS: Record<OdinPlatformSlug, string> = {
  seedance: 'Seedance',
  kling: 'Kling',
  higgsfield: 'Higgsfield',
  veo: 'Veo / Flow',
  runway: 'Runway',
  luma: 'Luma',
  hailuo: 'Hailuo / Wan',
  comfyui: 'ComfyUI',
  elevenlabs: 'ElevenLabs',
};

const SHOT_TYPE_LABELS: Record<ForgeShotType, string> = {
  establishing: 'Establishing',
  wide: 'Wide',
  medium: 'Medium',
  two_shot: 'Two-Shot',
  medium_close_up: 'Medium Close-Up',
  close_up: 'Close-Up',
  extreme_close_up: 'Extreme Close-Up',
  insert: 'Insert',
  over_shoulder: 'Over-the-Shoulder',
  pov: 'POV',
};

const CAMERA_MOTION_LABELS: Record<ForgeCameraMotion, string> = {
  static: 'Static',
  slow_push_in: 'Slow Push In',
  pull_back: 'Pull Back',
  pan_left: 'Pan Left',
  pan_right: 'Pan Right',
  tracking_dolly: 'Tracking Dolly',
  handheld: 'Handheld',
  crane_up: 'Crane Up',
  whip_pan: 'Whip Pan',
};

async function copyTextSafely(text: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) {
    return false;
  }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (err) {
    console.warn('[OdinDialectInspectorModal] Clipboard write failed:', err);
    return false;
  }
}

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch (err) {
    console.warn(
      '[OdinDialectInspectorModal] Failed parsing JSON response:',
      err
    );
    return null;
  }
}

export function OdinDialectInspectorModal({
  isOpen,
  seriesId,
  seriesSlug,
  creatorHandle,
  shot,
  initialPlatform,
  worldAssets,
  activeRunes,
  seriesGenres,
  motionBlueprints,
  matchedShotDna,
  onClose,
  onAdoptTargetModel,
  onUpdateShotPrompt,
  onLogLaunchpadTake,
}: OdinDialectInspectorModalProps) {
  const assetById = useMemo(
    () => new Map<string, ForgeWorldAsset>(worldAssets.map((a) => [a.id, a])),
    [worldAssets]
  );

  const shotCharacters = useMemo(() => {
    if (!shot) return [];
    return shot.character_asset_ids
      .map((id) => assetById.get(id))
      .filter((asset): asset is ForgeWorldAsset => Boolean(asset));
  }, [assetById, shot]);

  const shotLocation = useMemo(() => {
    if (!shot?.location_asset_id) return null;
    return assetById.get(shot.location_asset_id) ?? null;
  }, [assetById, shot]);

  const shotLens = useMemo(() => {
    if (!shot?.lens_asset_id) return null;
    return assetById.get(shot.lens_asset_id) ?? null;
  }, [assetById, shot]);

  const recommendation = useMemo(() => {
    if (!shot) return null;
    return recommendPlatformForShot(
      shot,
      shotCharacters,
      shotLocation,
      shotLens
    );
  }, [shot, shotCharacters, shotLens, shotLocation]);

  const rankedPlatforms = useMemo(() => {
    if (!shot) return [];
    return rankAllPlatformsForShot(
      shot,
      shotCharacters,
      shotLocation,
      shotLens
    );
  }, [shot, shotCharacters, shotLens, shotLocation]);

  const [selectedPlatform, setSelectedPlatform] = useState<OdinPlatformSlug>(
    initialPlatform ?? recommendation?.recommendedPlatform ?? 'kling'
  );

  const [refining, setRefining] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [copiedPositive, setCopiedPositive] = useState(false);
  const [copiedNegative, setCopiedNegative] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedExemplar, setCopiedExemplar] = useState(false);
  const [nativePayloadOpen, setNativePayloadOpen] = useState(false);
  const [exemplarOpen, setExemplarOpen] = useState(false);
  const [adoptedModelFeedback, setAdoptedModelFeedback] = useState(false);
  const [writtenPromptFeedback, setWrittenPromptFeedback] = useState(false);
  const [popupBlockedUrl, setPopupBlockedUrl] = useState<string | null>(null);
  const [strippedDisclosureOpen, setStrippedDisclosureOpen] = useState(true);
  const [statusMessage, setStatusMessage] = useState<{
    tone: 'info' | 'success' | 'warning';
    text: string;
  } | null>(null);

  const [refinedPacketEntry, setRefinedPacketEntry] = useState<{
    key: string;
    packet: OdinDialectPacket;
    engineSource: OdinEngineSource;
  } | null>(null);

  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const negFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const jsonFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const exemplarFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const wasOpenRef = useRef(false);
  const lastShotInitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
      if (negFeedbackTimerRef.current) {
        clearTimeout(negFeedbackTimerRef.current);
      }
      if (jsonFeedbackTimerRef.current) {
        clearTimeout(jsonFeedbackTimerRef.current);
      }
      if (exemplarFeedbackTimerRef.current) {
        clearTimeout(exemplarFeedbackTimerRef.current);
      }
    };
  }, []);

  // Sync platform selection only when modal opens or shot identity / initialPlatform changes
  useEffect(() => {
    if (!isOpen || !shot) {
      wasOpenRef.current = false;
      return;
    }

    const initKey = `${shot.id}:${initialPlatform ?? ''}`;
    const justOpened = !wasOpenRef.current;
    const identityChanged = lastShotInitKeyRef.current !== initKey;
    wasOpenRef.current = true;

    if (!justOpened && !identityChanged) {
      return;
    }

    lastShotInitKeyRef.current = initKey;
    const defaultSlug =
      initialPlatform ?? recommendation?.recommendedPlatform ?? 'kling';
    setSelectedPlatform(defaultSlug);
    setCopiedPositive(false);
    setCopiedNegative(false);
    setCopiedJson(false);
    setCopiedExemplar(false);
    setNativePayloadOpen(false);
    setExemplarOpen(false);
    setAdoptedModelFeedback(false);
    setWrittenPromptFeedback(false);
    setPopupBlockedUrl(null);
    setStatusMessage(null);
  }, [isOpen, shot, initialPlatform, recommendation?.recommendedPlatform]);

  // Body scroll lock & Escape handler
  useEffect(() => {
    if (!isOpen || !shot) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, shot]);

  const activeRunesSignature = useMemo(() => {
    if (!activeRunes || activeRunes.length === 0) return '';
    return activeRunes
      .map((rune) => `${rune.id}:${rune.version}:${rune.status}:${rune.scope}`)
      .join('|');
  }, [activeRunes]);

  const seriesGenresSignature = useMemo(() => {
    if (!seriesGenres || seriesGenres.length === 0) return '';
    return seriesGenres.join(',');
  }, [seriesGenres]);

  const shotPacketKey = useMemo(() => {
    if (!shot) return '';
    return `${shot.id}:${selectedPlatform}:${shot.updated_at}:${shot.visual_prompt.length}:${activeRunesSignature}:${seriesGenresSignature}`;
  }, [activeRunesSignature, selectedPlatform, seriesGenresSignature, shot]);

  const basePacket = useMemo<OdinDialectPacket | null>(() => {
    if (!shot) return null;
    const compiled = compilePlatformDialectPacket({
      platform: selectedPlatform,
      shot,
      seriesSlug,
      creatorHandle,
      characters: shotCharacters,
      location: shotLocation,
      lensLut: shotLens,
      activeRunes,
      seriesGenres,
    });
    const rankedMatch = rankedPlatforms.find(
      (r) => r.platform === selectedPlatform
    );
    return {
      ...compiled,
      recommendedReason: rankedMatch?.rationale,
    };
  }, [
    activeRunes,
    creatorHandle,
    rankedPlatforms,
    selectedPlatform,
    seriesGenres,
    seriesSlug,
    shot,
    shotCharacters,
    shotLens,
    shotLocation,
  ]);

  const activeRefinement =
    refinedPacketEntry && refinedPacketEntry.key === shotPacketKey
      ? refinedPacketEntry
      : null;

  const activePacket = activeRefinement?.packet ?? basePacket;

  const availableMotionBlueprints = useMemo(
    () =>
      motionBlueprints && motionBlueprints.length > 0
        ? motionBlueprints
        : BUILTIN_ODIN_MOTION_BLUEPRINTS,
    [motionBlueprints]
  );

  const motionBlueprint = useMemo(
    () =>
      shot?.motion_blueprint_slug
        ? getMotionBlueprintBySlug(
            shot.motion_blueprint_slug,
            availableMotionBlueprints
          )
        : null,
    [availableMotionBlueprints, shot?.motion_blueprint_slug]
  );

  const cortexPlan = useMemo(
    () =>
      shot
        ? compileOdinCortexNativeExecutionPlan({
            shot,
            worldAssets,
            motionBlueprint,
            matchedShotDna,
            activeRunes,
            targetEngine: selectedPlatform,
          })
        : null,
    [
      activeRunes,
      matchedShotDna,
      motionBlueprint,
      selectedPlatform,
      shot,
      worldAssets,
    ]
  );

  const serializedNativePayload = useMemo(
    () =>
      cortexPlan ? JSON.stringify(cortexPlan.nativePayload, null, 2) : '',
    [cortexPlan]
  );

  const exemplarPromptTemplate =
    cortexPlan?.exemplarPromptTemplate?.trim() ?? '';
  const exemplarSourceTitle = cortexPlan?.exemplarSourceTitle?.trim() ?? '';
  const seedanceLipSyncBufferNote =
    cortexPlan?.seedanceLipSyncBufferNote?.trim() ?? '';

  const handleCopyExemplar = useCallback(async () => {
    if (!exemplarPromptTemplate) return;
    const ok = await copyTextSafely(exemplarPromptTemplate);
    if (ok) {
      setCopiedExemplar(true);
      if (exemplarFeedbackTimerRef.current) {
        clearTimeout(exemplarFeedbackTimerRef.current);
      }
      exemplarFeedbackTimerRef.current = setTimeout(() => {
        setCopiedExemplar(false);
        exemplarFeedbackTimerRef.current = null;
      }, 2200);
    } else {
      setStatusMessage({
        tone: 'warning',
        text: 'Clipboard access was blocked by browser permissions. Select and copy the exemplar prompt manually.',
      });
    }
  }, [exemplarPromptTemplate]);

  const handleCopyNativePayload = useCallback(async () => {
    if (!serializedNativePayload) return;
    const ok = await copyTextSafely(serializedNativePayload);
    if (ok) {
      setCopiedJson(true);
      if (jsonFeedbackTimerRef.current) {
        clearTimeout(jsonFeedbackTimerRef.current);
      }
      jsonFeedbackTimerRef.current = setTimeout(() => {
        setCopiedJson(false);
        jsonFeedbackTimerRef.current = null;
      }, 2200);
    } else {
      setStatusMessage({
        tone: 'warning',
        text: 'Clipboard access was blocked by browser permissions. Select and copy the JSON payload manually.',
      });
    }
  }, [serializedNativePayload]);

  const handleRefineWithOdin = useCallback(async () => {
    if (!shot || !basePacket) return;

    setRefining(true);
    setStatusMessage(null);

    try {
      const response = await fetch('/api/forge/odin', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getBestOdinLlmByokHeader(),
        },
        body: JSON.stringify({
          seriesId,
          seriesSlug,
          creatorHandle,
          directiveMode: 'dialect_compile',
          episodePlanId: shot.episode_plan_id,
          shotId: shot.id,
          platform: selectedPlatform,
          shot,
          shotCards: [shot],
          worldAssets,
        }),
      });

      const payload = await readJsonSafe<OdinDirectiveResponse>(response);

      if (response.ok && payload?.ok && payload.dialectPacket) {
        setRefinedPacketEntry({
          key: shotPacketKey,
          packet: payload.dialectPacket,
          engineSource: payload.engineSource,
        });
        setStatusMessage({
          tone: 'success',
          text:
            payload.notice?.trim() ||
            payload.summaryHeadline ||
            `Refined ${PLATFORM_PILL_LABELS[selectedPlatform]} formatted prompt via ${payload.engineSource === 'heuristic' ? 'Odin Compiler' : 'Odin LLM'}.`,
        });
        return;
      }

      throw new Error(
        payload?.notice ||
          `Server prompt formatting refinement unavailable (HTTP ${response.status}).`
      );
    } catch (err) {
      console.warn(
        '[OdinDialectInspectorModal] Falling back to live deterministic dialect packet:',
        err
      );
      setStatusMessage({
        tone: 'info',
        text: 'Using live deterministic Prompt Formatter (configure Gemini or BYOK key for LLM polish).',
      });
    } finally {
      setRefining(false);
    }
  }, [
    basePacket,
    creatorHandle,
    selectedPlatform,
    seriesId,
    seriesSlug,
    shot,
    shotPacketKey,
    worldAssets,
  ]);

  const handleCopyPrompt = useCallback(async () => {
    if (!activePacket) return;
    const ok = await copyTextSafely(activePacket.formattedPrompt);
    if (ok) {
      setCopiedPositive(true);
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = setTimeout(() => {
        setCopiedPositive(false);
      }, 2200);
    } else {
      setStatusMessage({
        tone: 'warning',
        text: 'Clipboard access was blocked by browser permissions. Select and copy the prompt manually.',
      });
    }
  }, [activePacket]);

  const handleCopyNegativePrompt = useCallback(async () => {
    if (!activePacket?.negativePrompt) return;
    const ok = await copyTextSafely(activePacket.negativePrompt);
    if (ok) {
      setCopiedNegative(true);
      if (negFeedbackTimerRef.current) {
        clearTimeout(negFeedbackTimerRef.current);
      }
      negFeedbackTimerRef.current = setTimeout(() => {
        setCopiedNegative(false);
      }, 2000);
    } else {
      setStatusMessage({
        tone: 'warning',
        text: 'Clipboard access was blocked by browser permissions. Copy the negative prompt manually.',
      });
    }
  }, [activePacket]);

  const handleAdoptModel = useCallback(() => {
    const label = ODIN_PLATFORM_SPECS[selectedPlatform].targetModelLabel;
    onAdoptTargetModel(label);
    setAdoptedModelFeedback(true);
    setStatusMessage({
      tone: 'success',
      text: `Adopted "${label}" as the target engine on Shot ${shot ? String(shot.shot_number).padStart(2, '0') : ''}.`,
    });
  }, [onAdoptTargetModel, selectedPlatform, shot]);

  const handleWritePromptToShot = useCallback(() => {
    if (!activePacket) return;
    onUpdateShotPrompt(
      activePacket.formattedPrompt,
      activePacket.negativePrompt
    );
    setWrittenPromptFeedback(true);
    setStatusMessage({
      tone: 'success',
      text: `Wrote ${activePacket.platformDisplayName} formatted prompt onto Shot ${shot ? String(shot.shot_number).padStart(2, '0') : ''}.`,
    });
  }, [activePacket, onUpdateShotPrompt, shot]);

  const handleCopyAndLaunch = useCallback(async () => {
    if (!activePacket) return;
    setLaunching(true);
    setPopupBlockedUrl(null);
    setStatusMessage(null);

    try {
      const copied = await copyTextSafely(activePacket.formattedPrompt);
      await onLogLaunchpadTake(activePacket);

      const opened = window.open(
        activePacket.launchpadOutUrl,
        '_blank',
        'noopener,noreferrer'
      );

      if (!opened) {
        setPopupBlockedUrl(activePacket.launchpadOutUrl);
      }

      setStatusMessage({
        tone: 'success',
        text: copied
          ? `Copied prompt, logged Take (awaiting external render), and launched ${activePacket.platformDisplayName}.`
          : `Logged Take (awaiting external render) and launched ${activePacket.platformDisplayName}.`,
      });
    } catch (err) {
      console.error(
        '[OdinDialectInspectorModal] Copy & Launch failed:',
        err
      );
      setStatusMessage({
        tone: 'warning',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to log launchpad take right now. Please try again.',
      });
    } finally {
      setLaunching(false);
    }
  }, [activePacket, onLogLaunchpadTake]);

  if (!isOpen || !shot || !activePacket || !recommendation) {
    return null;
  }

  const selectedSpec = ODIN_PLATFORM_SPECS[selectedPlatform];
  const selectedRank = rankedPlatforms.find(
    (item) => item.platform === selectedPlatform
  );
  const structuredEntries = Object.entries(activePacket.structuredParameters);
  const isLlmRefined =
    activeRefinement?.engineSource === 'gemini_server' ||
    activeRefinement?.engineSource === 'byok_llm';
  const strippedClauses = activePacket.strippedNegativeClauses ?? [];
  const suppressedLookTokens = activePacket.suppressedLookTokens ?? [];
  const appliedRunes = activePacket.appliedRunes ?? [];
  const hasCompactI2vMode = Boolean(activePacket.isCompactI2vMode);
  const isClosedMouthTelepathy =
    activePacket.dialogueDeliveryMode === 'telepathy_closed_mouth';
  const hasTransparencyPills =
    strippedClauses.length > 0 ||
    hasCompactI2vMode ||
    isClosedMouthTelepathy ||
    suppressedLookTokens.length > 0 ||
    appliedRunes.length > 0 ||
    Boolean(seedanceLipSyncBufferNote);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-[#F6F4EF]/85 p-3 backdrop-blur-sm sm:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="odin-dialect-modal-title"
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] shadow-[0_24px_64px_rgba(25,24,23,0.16)]"
      >
        {/* Modal Header */}
        <header className="shrink-0 border-b border-[#E2DFD7] bg-[#FFFFFF] px-4 py-3.5 sm:px-6">
          <div className="flex flex-nowrap items-start justify-between gap-3">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]">
                <OdinIrisIcon size={20} />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center rounded-full bg-[#191817] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#FAF9F6]">
                    Sh. {String(shot.shot_number).padStart(2, '0')}
                  </span>
                  <h2
                    id="odin-dialect-modal-title"
                    className="font-serif text-lg font-medium text-[#191817] sm:text-xl"
                  >
                    Odin Prompt Formatter
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      isLlmRefined
                        ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                        : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                    }`}
                  >
                    <Sparkles className="h-3 w-3" aria-hidden="true" />
                    {isLlmRefined
                      ? 'Odin LLM Refined'
                      : 'Live Prompt Formatter'}
                  </span>
                </div>

                <p className="mt-1 truncate text-xs text-[#6E6A63]">
                  <span className="font-semibold text-[#191817]">
                    {shot.scene_slugline || 'Untitled Scene'}
                  </span>{' '}
                  · {SHOT_TYPE_LABELS[shot.shot_type]} ·{' '}
                  {CAMERA_MOTION_LABELS[shot.camera_motion]} ·{' '}
                  <span className="tabular-nums">
                    {shot.duration_seconds}s · {shot.aspect_ratio}
                  </span>{' '}
                  · Current: {shot.target_model || 'Unassigned'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Odin Prompt Formatter"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {/* Horizontal 7-Platform Pill Switcher */}
          <div
            role="tablist"
            aria-label="Target Video & Audio Platforms"
            className="no-scrollbar mt-3.5 flex items-center gap-2 overflow-x-auto pb-1"
          >
            {ODIN_PLATFORM_LIST.map((spec) => {
              const isSelected = selectedPlatform === spec.slug;
              const isOdinTopPick =
                recommendation.recommendedPlatform === spec.slug;

              return (
                <button
                  key={spec.slug}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => {
                    setSelectedPlatform(spec.slug);
                    setCopiedJson(false);
                    setCopiedExemplar(false);
                    setExemplarOpen(false);
                    setAdoptedModelFeedback(false);
                    setWrittenPromptFeedback(false);
                    setStatusMessage(null);
                    setPopupBlockedUrl(null);
                  }}
                  className={`inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                    isSelected
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                  }`}
                >
                  <span>{PLATFORM_PILL_LABELS[spec.slug]}</span>
                  {isOdinTopPick && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        isSelected
                          ? 'bg-[#3B6E5C] text-[#FAF9F6]'
                          : 'border border-[#3B6E5C]/25 bg-[#E6EFEA] text-[#3B6E5C]'
                      }`}
                    >
                      Odin Pick · Best Engine
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </header>

        {/* Scrollable Modal Body */}
        <div className="flex-1 overflow-y-auto bg-[#F6F4EF] px-4 py-4 sm:px-6 sm:py-5 space-y-4">
          {/* Platform Rationale & Refine Trigger */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-serif text-base font-medium text-[#191817]">
                  {activePacket.platformDisplayName}
                </span>
                {selectedRank && (
                  <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                    {selectedRank.shortReason} · Score {selectedRank.score}/100
                  </span>
                )}
              </div>
              <p className="text-xs leading-relaxed text-[#6E6A63]">
                {activePacket.recommendedReason ||
                  selectedRank?.rationale ||
                  selectedSpec.shortTagline}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {activeRefinement && (
                <button
                  type="button"
                  onClick={() => {
                    setRefinedPacketEntry(null);
                    setStatusMessage({
                      tone: 'info',
                      text: 'Reverted to live deterministic formatted prompt.',
                    });
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Reset Live</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleRefineWithOdin}
                disabled={refining}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-60 transition-colors"
              >
                {refining ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {refining ? 'Refining Prompt...' : 'Refine with Odin LLM'}
                </span>
              </button>
            </div>
          </div>

          {statusMessage && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                statusMessage.tone === 'success'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : statusMessage.tone === 'warning'
                    ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                    : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
              }`}
            >
              {statusMessage.tone === 'warning' ? (
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
              ) : (
                <CheckCircle2
                  className="mt-0.5 h-4 w-4 shrink-0"
                  aria-hidden="true"
                />
              )}
              <div className="space-y-1">
                <p>{statusMessage.text}</p>
                {popupBlockedUrl && (
                  <a
                    href={popupBlockedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1 font-semibold underline"
                  >
                    <span>
                      Popup blocked — open {activePacket.platformDisplayName}{' '}
                      manually
                    </span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Copyable Formatted Prompt Box (Positioned First Above Rig & Checklist) */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2DFD7] pb-2.5">
              <div>
                <h3 className="font-serif text-base font-medium text-[#191817]">
                  Compiled {PLATFORM_PILL_LABELS[selectedPlatform]} Prompt
                </h3>
                <p className="text-xs tabular-nums text-[#6E6A63]">
                  Est. Cost: ${activePacket.estimatedCostUsd.toFixed(2)} USD ·{' '}
                  {shot.duration_seconds}s · {shot.aspect_ratio}
                </p>
              </div>

              <button
                type="button"
                onClick={handleCopyPrompt}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
              >
                {copiedPositive ? (
                  <ClipboardCheck
                    className="h-3.5 w-3.5 text-[#3B6E5C]"
                    aria-hidden="true"
                  />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{copiedPositive ? 'Copied Prompt' : 'Copy Prompt'}</span>
              </button>
            </div>

            {hasTransparencyPills && (
              <div
                className="space-y-2 min-w-0"
                aria-label="Compiler Safety and Transparency Guards"
              >
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  {strippedClauses.length > 0 && (
                    <button
                      type="button"
                      aria-expanded={strippedDisclosureOpen}
                      onClick={() =>
                        setStrippedDisclosureOpen((prev) => !prev)
                      }
                      className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1.5 text-left text-[11px] font-semibold text-[#3B6E5C] hover:bg-[#DCE8E2] transition-colors"
                    >
                      <ShieldCheck
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="tabular-nums break-words">
                        Negative Collisions Stripped ({strippedClauses.length})
                      </span>
                      {strippedDisclosureOpen ? (
                        <ChevronUp
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  )}

                  {hasCompactI2vMode && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                      <ShieldCheck
                        className="h-3 w-3 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Compact I2V Motion Mode</span>
                    </span>
                  )}

                  {isClosedMouthTelepathy && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                      <ShieldCheck
                        className="h-3 w-3 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Closed-Mouth Telepathy Lock</span>
                    </span>
                  )}

                  {seedanceLipSyncBufferNote && (
                    <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#FBF1EE] px-2.5 py-1 text-[11px] font-semibold text-[#A63A22]">
                      <AlertCircle
                        className="h-3 w-3 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="break-words [overflow-wrap:anywhere]">
                        {seedanceLipSyncBufferNote}
                      </span>
                    </span>
                  )}

                  {suppressedLookTokens.length > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                      <ShieldCheck
                        className="h-3 w-3 shrink-0"
                        aria-hidden="true"
                      />
                      <span>Calm Setup · Climax Tokens Scrubbed</span>
                    </span>
                  )}

                  {appliedRunes.map((rune) => (
                    <span
                      key={rune.id}
                      className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]"
                    >
                      <ShieldCheck
                        className="h-3 w-3 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="break-words [overflow-wrap:anywhere]">
                        {rune.title} · {rune.scope}
                      </span>
                    </span>
                  ))}
                </div>

                {((strippedDisclosureOpen && strippedClauses.length > 0) ||
                  suppressedLookTokens.length > 0) && (
                  <div className="rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA]/60 px-3 py-2 text-[11px] leading-relaxed text-[#3B6E5C] space-y-1 min-w-0">
                    {strippedDisclosureOpen &&
                      strippedClauses.map((entry, idx) => (
                        <p
                          key={`${entry.sourceCharacterName}-${entry.collidedWithCharacterName}-${entry.clause}-${idx}`}
                          className="break-words [overflow-wrap:anywhere]"
                        >
                          <span className="font-semibold">
                            &ldquo;{entry.clause}&rdquo;
                          </span>{' '}
                          ({entry.sourceCharacterName} →{' '}
                          {entry.collidedWithCharacterName})
                        </p>
                      ))}
                    {suppressedLookTokens.length > 0 && (
                      <p className="break-words [overflow-wrap:anywhere]">
                        <span className="font-semibold">Scrubbed tokens:</span>{' '}
                        {suppressedLookTokens.join(', ')}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 font-sans text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[#191817]">
              {activePacket.formattedPrompt}
            </div>

            {activePacket.negativePrompt && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                    Negative Prompt Guardrails
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyNegativePrompt}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-[11px] font-semibold text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors"
                  >
                    {copiedNegative ? (
                      <Check
                        className="h-3 w-3 shrink-0 text-[#3B6E5C]"
                        aria-hidden="true"
                      />
                    ) : (
                      <Copy className="h-3 w-3 shrink-0" aria-hidden="true" />
                    )}
                    <span>{copiedNegative ? 'Copied' : 'Copy Negative'}</span>
                  </button>
                </div>
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F1EFEA] px-3.5 py-2.5 font-sans text-xs leading-relaxed break-words [overflow-wrap:anywhere] text-[#57534E]">
                  {activePacket.negativePrompt}
                </div>
              </div>
            )}
          </section>

          {/* Phase 19: Odin Cortex Native Execution Plan */}
          {cortexPlan && (() => {
            const statusMeta =
              cortexPlan.supportStatus === 'active_today'
                ? {
                    label: 'Active Today',
                    className:
                      'border border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
                  }
                : cortexPlan.supportStatus === 'multi_ref_ready'
                  ? {
                      label: 'Multi-Ref Ready',
                      className:
                        'border border-[#191817] bg-[#191817] text-[#FAF9F6]',
                    }
                  : {
                      label: 'Rig JSON',
                      className:
                        'border border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
                    };

            return (
              <section
                aria-label="Odin Cortex Native Execution Plan"
                className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 space-y-3 min-w-0"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#E2DFD7] pb-2.5 min-w-0">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                      Odin Cortex Native Execution Plan
                    </p>
                    <h3 className="font-serif text-base font-medium text-[#191817] break-words [overflow-wrap:anywhere]">
                      {cortexPlan.adapterLabel}
                    </h3>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusMeta.className}`}
                  >
                    {statusMeta.label}
                  </span>
                </div>

                {/* Sage Telemetry Badges */}
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                    <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>
                      @Element Sheets: {cortexPlan.boundElements.length}
                    </span>
                  </span>

                  <span className="inline-flex max-w-full items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                    <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span className="break-words [overflow-wrap:anywhere]">
                      {cortexPlan.motionBlueprintTitle
                        ? `Rig: ${cortexPlan.motionBlueprintTitle}`
                        : 'Motion Rig: None'}
                    </span>
                  </span>

                  <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                    {cortexPlan.wordCount} / {cortexPlan.wordBudgetMax} words
                  </span>

                  <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                    Shot DNA: {cortexPlan.appliedShotDnaSlugs.length}
                  </span>

                  <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                    Sig {cortexPlan.compilerSignature}
                  </span>
                </div>

                {/* Bound Character @Element Chips */}
                {cortexPlan.boundElements.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {cortexPlan.boundElements.map((el) => (
                      <span
                        key={el.characterId}
                        className="inline-flex max-w-full items-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#191817]"
                      >
                        <span className="break-words [overflow-wrap:anywhere]">
                          {el.elementTag} · {el.name} ·{' '}
                          {el.referenceImageUrls.length}{' '}
                          {el.referenceImageUrls.length === 1 ? 'ref' : 'refs'}
                        </span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Collapsible Matched Golden Shot DNA Exemplar Reference Card */}
                {exemplarPromptTemplate && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2.5 min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                      <button
                        type="button"
                        aria-expanded={exemplarOpen}
                        onClick={() => setExemplarOpen((prev) => !prev)}
                        className="inline-flex min-h-[44px] min-w-0 flex-1 basis-[210px] items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                      >
                        <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <Sparkles
                            className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                            aria-hidden="true"
                          />
                          <span className="break-words">
                            Matched Golden Shot DNA Exemplar
                          </span>
                          {exemplarSourceTitle && (
                            <span
                              title={exemplarSourceTitle}
                              className="inline-flex max-w-full sm:max-w-[260px] min-w-0 items-center overflow-hidden rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]"
                            >
                              <span className="truncate">
                                {exemplarSourceTitle}
                              </span>
                            </span>
                          )}
                        </span>
                        {exemplarOpen ? (
                          <ChevronUp
                            className="h-4 w-4 shrink-0 text-[#6E6A63]"
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronDown
                            className="h-4 w-4 shrink-0 text-[#6E6A63]"
                            aria-hidden="true"
                          />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={handleCopyExemplar}
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                      >
                        {copiedExemplar ? (
                          <ClipboardCheck
                            className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                            aria-hidden="true"
                          />
                        ) : (
                          <Copy
                            className="h-3.5 w-3.5 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {copiedExemplar ? 'Copied Exemplar' : 'Copy Exemplar'}
                        </span>
                      </button>
                    </div>

                    {exemplarOpen && (
                      <div className="rounded-lg border border-[#E2DFD7] bg-[#FFFFFF] p-3 font-sans text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] text-[#191817]">
                        {exemplarPromptTemplate}
                      </div>
                    )}
                  </div>
                )}

                {/* Expandable Native JSON Payload */}
                <div className="space-y-2.5 pt-0.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      aria-expanded={nativePayloadOpen}
                      onClick={() => setNativePayloadOpen((prev) => !prev)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                    >
                      <SlidersHorizontal
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        {nativePayloadOpen
                          ? 'Hide Native Payload JSON'
                          : 'Inspect Native Payload JSON'}
                      </span>
                      {nativePayloadOpen ? (
                        <ChevronUp
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      ) : (
                        <ChevronDown
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleCopyNativePayload}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                    >
                      {copiedJson ? (
                        <Check
                          className="h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                          aria-hidden="true"
                        />
                      ) : (
                        <Copy
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                      )}
                      <span>{copiedJson ? 'Copied JSON' : 'Copy JSON'}</span>
                    </button>
                  </div>

                  {nativePayloadOpen && (
                    <pre className="overflow-x-auto whitespace-pre-wrap break-words rounded-xl bg-[#161514] p-3.5 font-sans text-xs leading-relaxed text-[#FAF9F6] tabular-nums">
                      {serializedNativePayload}
                    </pre>
                  )}
                </div>
              </section>
            );
          })()}

          {/* Structured Rig Parameter Cards */}
          {structuredEntries.length > 0 && (
            <section className="space-y-2" aria-label="Structured Rig Parameters">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Platform Rig &amp; Formatted Prompt</span>
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3 min-w-0">
                {structuredEntries.map(([paramKey, paramValue]) => (
                  <div
                    key={paramKey}
                    className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 py-2.5 min-w-0"
                  >
                    <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                      {paramKey}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold tabular-nums text-[#191817] break-words">
                      {paramValue}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Reference Image / Seed Checklist */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
              <ImageIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reference Plates &amp; Seed Checklist</span>
            </div>
            <ul className="space-y-1.5">
              {activePacket.referenceChecklist.map((item) => (
                <li
                  key={item}
                  className="flex items-start gap-2 text-xs text-[#191817]"
                >
                  <CheckCircle2
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B6E5C]"
                    aria-hidden="true"
                  />
                  <span className="break-words [overflow-wrap:anywhere]">{item}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        {/* Sticky Bottom Action Strip */}
        <footer className="shrink-0 border-t border-[#E2DFD7] bg-[#FFFFFF] px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleAdoptModel}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                {adoptedModelFeedback && (
                  <Check
                    className="h-3.5 w-3.5 text-[#3B6E5C]"
                    aria-hidden="true"
                  />
                )}
                <span>
                  Adopt {selectedSpec.targetModelLabel} on Shot Card
                </span>
              </button>

              <button
                type="button"
                onClick={handleWritePromptToShot}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                {writtenPromptFeedback && (
                  <Check
                    className="h-3.5 w-3.5 text-[#3B6E5C]"
                    aria-hidden="true"
                  />
                )}
                <span>Write Prompt to Shot Card</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopyAndLaunch}
              disabled={launching}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:opacity-60 transition-colors"
            >
              {launching ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                Copy &amp; Launch {PLATFORM_PILL_LABELS[selectedPlatform]} ↗
              </span>
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
