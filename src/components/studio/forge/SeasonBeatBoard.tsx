'use client';

import { useEffect, useMemo, useRef, useState, type FocusEvent } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  Clock,
  Film,
  Lock,
  Plus,
  Save,
  Scissors,
  Send,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import {
  estimateScriptRuntimeSeconds,
  parseScriptToShotDrafts,
} from '@/lib/forge/script-breakdown';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeEpisodePlan,
  ForgeEpisodePlanUpsertInput,
  ForgeEpisodeStatus,
  ForgeShotDraft,
  ForgeShotType,
  SeasonBeatBoardProps,
} from '@/lib/types/phase5-episodic-forge.types';

const STATUS_ORDER: ForgeEpisodeStatus[] = [
  'concept',
  'scripted',
  'boarding',
  'rendering',
  'published',
];

const STATUS_META: Record<
  ForgeEpisodeStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  concept: {
    label: 'Concept',
    badgeClass: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E]',
    dotClass: 'bg-[#57534E]',
  },
  scripted: {
    label: 'Scripted',
    badgeClass: 'border-[#DCD9D0] bg-[#F1EFEA] text-[#191817]',
    dotClass: 'bg-[#191817]',
  },
  boarding: {
    label: 'Boarding',
    badgeClass: 'border-[#C84B31]/25 bg-[#F9ECE8] text-[#A63A22]',
    dotClass: 'bg-[#C84B31]',
  },
  rendering: {
    label: 'Rendering',
    badgeClass: 'border-[#191817] bg-[#191817] text-[#FAF9F6]',
    dotClass: 'bg-[#C84B31]',
  },
  published: {
    label: 'Published',
    badgeClass: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
    dotClass: 'bg-[#3B6E5C]',
  },
};

const ASPECT_RATIO_OPTIONS: AspectRatio[] = [
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
];

const SHOT_TYPE_LABELS: Record<ForgeShotType, string> = {
  establishing: 'Establishing',
  wide: 'Wide',
  medium: 'Medium',
  two_shot: 'Two-Shot',
  medium_close_up: 'MCU',
  close_up: 'Close-Up',
  extreme_close_up: 'Extreme CU',
  insert: 'Insert',
  over_shoulder: 'OTS',
  pov: 'POV',
};

const CAMERA_MOTION_LABELS: Record<ForgeCameraMotion, string> = {
  static: 'Static',
  slow_push_in: 'Push-In',
  pull_back: 'Pull-Back',
  pan_left: 'Pan Left',
  pan_right: 'Pan Right',
  tracking_dolly: 'Tracking Dolly',
  handheld: 'Handheld',
  crane_up: 'Crane Up',
  whip_pan: 'Whip Pan',
};

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const rand = Math.floor(Math.random() * 16);
    const val = char === 'x' ? rand : (rand & 0x3) | 0x8;
    return val.toString(16);
  });
}

function formatEpisodeCode(seasonNumber: number, episodeNumber: number): string {
  return `S${String(Math.max(1, seasonNumber)).padStart(2, '0')}E${String(
    Math.max(1, episodeNumber)
  ).padStart(2, '0')}`;
}

function formatRuntimeDisplay(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${hours}h ${String(mins).padStart(2, '0')}m`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

interface EpisodeFormState {
  id: string;
  linked_episode_id: string | null;
  season_number: number;
  episode_number: number;
  title: string;
  status: ForgeEpisodeStatus;
  logline_beat: string;
  a_plot_beat: string;
  b_plot_beat: string;
  cliffhanger_hook: string;
  continuity_notes: string;
  script_markdown: string;
  target_duration_seconds: number;
  target_aspect_ratio: AspectRatio;
}

function toFormState(plan: ForgeEpisodePlan): EpisodeFormState {
  return {
    id: plan.id,
    linked_episode_id: plan.linked_episode_id,
    season_number: plan.season_number,
    episode_number: plan.episode_number,
    title: plan.title,
    status: plan.status,
    logline_beat: plan.logline_beat,
    a_plot_beat: plan.a_plot_beat,
    b_plot_beat: plan.b_plot_beat,
    cliffhanger_hook: plan.cliffhanger_hook,
    continuity_notes: plan.continuity_notes,
    script_markdown: plan.script_markdown,
    target_duration_seconds: plan.target_duration_seconds,
    target_aspect_ratio: plan.target_aspect_ratio,
  };
}

function createBlankDraftForm(
  existingPlans: ForgeEpisodePlan[],
  defaultAspectRatio: AspectRatio
): EpisodeFormState {
  const maxSeason =
    existingPlans.length > 0
      ? Math.max(...existingPlans.map((p) => p.season_number))
      : 1;
  const seasonPlans = existingPlans.filter((p) => p.season_number === maxSeason);
  const nextEpisodeNumber =
    seasonPlans.length > 0
      ? Math.max(...seasonPlans.map((p) => p.episode_number)) + 1
      : 1;

  return {
    id: generateClientUuid(),
    linked_episode_id: null,
    season_number: maxSeason,
    episode_number: nextEpisodeNumber,
    title: `Episode ${nextEpisodeNumber}`,
    status: 'concept',
    logline_beat: '',
    a_plot_beat: '',
    b_plot_beat: '',
    cliffhanger_hook: '',
    continuity_notes: '',
    script_markdown: '',
    target_duration_seconds: 120,
    target_aspect_ratio: defaultAspectRatio,
  };
}

export function SeasonBeatBoard({
  seriesId,
  defaultAspectRatio,
  episodePlans,
  shotCards,
  worldAssets,
  selectedEpisodePlanId,
  canUseAdvancedForge,
  busyAction,
  onSelectEpisodePlan,
  onSaveEpisodePlan,
  onDeleteEpisodePlan,
  onSeedSeasonArc,
  onGenerateShotsFromScript,
}: SeasonBeatBoardProps) {
  const sortedPlans = useMemo(
    () =>
      [...episodePlans].sort((a, b) =>
        a.season_number !== b.season_number
          ? a.season_number - b.season_number
          : a.episode_number - b.episode_number
      ),
    [episodePlans]
  );

  const activePlan = useMemo(() => {
    if (sortedPlans.length === 0) return null;
    if (selectedEpisodePlanId) {
      const match = sortedPlans.find((p) => p.id === selectedEpisodePlanId);
      if (match) return match;
    }
    return sortedPlans[0];
  }, [sortedPlans, selectedEpisodePlanId]);

  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [formState, setFormState] = useState<EpisodeFormState>(() =>
    activePlan
      ? toFormState(activePlan)
      : createBlankDraftForm(sortedPlans, defaultAspectRatio)
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [localBusy, setLocalBusy] = useState<
    'save' | 'delete' | 'seed' | 'send-shots' | null
  >(null);
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);

  const [parsedDrafts, setParsedDrafts] = useState<ForgeShotDraft[] | null>(null);
  const [breakdownOpen, setBreakdownOpen] = useState(false);
  const [replaceExistingShots, setReplaceExistingShots] = useState(true);
  const [lastParsedScript, setLastParsedScript] = useState('');

  const inspectorRef = useRef<HTMLDivElement | null>(null);
  const lastSyncMarkerRef = useRef<string | null>(null);
  const focusScrollRafRef = useRef<number | null>(null);
  const [isEditorFocused, setIsEditorFocused] = useState(false);

  useEffect(() => {
    return () => {
      if (focusScrollRafRef.current !== null) {
        window.cancelAnimationFrame(focusScrollRafRef.current);
      }
    };
  }, []);

  const handleEditorFocus = (
    e: FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const target = e.currentTarget;
    setIsEditorFocused(true);
    target.scrollIntoView({ block: 'center', behavior: 'instant' });
    if (focusScrollRafRef.current !== null) {
      window.cancelAnimationFrame(focusScrollRafRef.current);
    }
    focusScrollRafRef.current = window.requestAnimationFrame(() => {
      focusScrollRafRef.current = null;
      if (document.activeElement === target) {
        target.scrollIntoView({ block: 'center', behavior: 'instant' });
      }
    });
  };

  const handleEditorBlur = (
    e: FocusEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const nextTarget = e.relatedTarget as Node | null;
    if (!nextTarget || !inspectorRef.current?.contains(nextTarget)) {
      setIsEditorFocused(false);
    }
  };
  const pendingCreatedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (!pendingCreatedIdRef.current) return;
    const pendingId = pendingCreatedIdRef.current;
    const hasPendingId = sortedPlans.some((p) => p.id === pendingId);
    if (hasPendingId) {
      pendingCreatedIdRef.current = null;
      if (selectedEpisodePlanId !== pendingId) {
        onSelectEpisodePlan(pendingId);
      }
      return;
    }
    if (
      selectedEpisodePlanId &&
      sortedPlans.some((p) => p.id === selectedEpisodePlanId)
    ) {
      pendingCreatedIdRef.current = null;
    }
  }, [sortedPlans, selectedEpisodePlanId, onSelectEpisodePlan]);

  useEffect(() => {
    if (isCreatingNew) return;
    if (!activePlan) {
      lastSyncMarkerRef.current = null;
      return;
    }
    const marker = `${activePlan.id}:${activePlan.updated_at}`;
    if (lastSyncMarkerRef.current === marker) return;

    lastSyncMarkerRef.current = marker;
    setFormState(toFormState(activePlan));
    setConfirmDeleteId(null);
    setParsedDrafts(null);
    setBreakdownOpen(false);
    setLastParsedScript('');
  }, [activePlan, isCreatingNew]);

  const assetNameById = useMemo(
    () => new Map(worldAssets.map((asset) => [asset.id, asset])),
    [worldAssets]
  );

  const shotCountByEpisodeId = useMemo(() => {
    const counts = new Map<string, number>();
    for (const shot of shotCards) {
      counts.set(shot.episode_plan_id, (counts.get(shot.episode_plan_id) ?? 0) + 1);
    }
    return counts;
  }, [shotCards]);

  const statusCounts = useMemo(() => {
    const map: Record<ForgeEpisodeStatus, number> = {
      concept: 0,
      scripted: 0,
      boarding: 0,
      rendering: 0,
      published: 0,
    };
    for (const plan of sortedPlans) {
      map[plan.status] += 1;
    }
    return map;
  }, [sortedPlans]);

  const totalSeasonTargetSeconds = useMemo(
    () =>
      sortedPlans.reduce(
        (sum, plan) => sum + (Number.isFinite(plan.target_duration_seconds) ? plan.target_duration_seconds : 0),
        0
      ),
    [sortedPlans]
  );

  const completedRatioPercent = useMemo(() => {
    if (sortedPlans.length === 0) return 0;
    const weighted =
      statusCounts.published * 1 +
      statusCounts.rendering * 0.75 +
      statusCounts.boarding * 0.5 +
      statusCounts.scripted * 0.25;
    return Math.min(100, Math.round((weighted / sortedPlans.length) * 100));
  }, [sortedPlans.length, statusCounts]);

  const activeEpisodeShots = useMemo(() => {
    if (isCreatingNew || !activePlan) return [];
    return shotCards.filter((s) => s.episode_plan_id === activePlan.id);
  }, [isCreatingNew, activePlan, shotCards]);

  const runtimeEstimate = useMemo(
    () => estimateScriptRuntimeSeconds(formState.script_markdown, activeEpisodeShots),
    [formState.script_markdown, activeEpisodeShots]
  );

  const isAnyBusy = Boolean(busyAction) || localBusy !== null;

  const handleStartNewEpisode = () => {
    setFeedback(null);
    setConfirmDeleteId(null);
    setParsedDrafts(null);
    setBreakdownOpen(false);
    setIsCreatingNew(true);
    lastSyncMarkerRef.current = null;
    setFormState(createBlankDraftForm(sortedPlans, defaultAspectRatio));
    inspectorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleSelectCard = (planId: string) => {
    setFeedback(null);
    setConfirmDeleteId(null);
    setIsCreatingNew(false);
    lastSyncMarkerRef.current = null;
    onSelectEpisodePlan(planId);
  };

  const handleCancelDraft = () => {
    setIsCreatingNew(false);
    setFeedback(null);
    lastSyncMarkerRef.current = null;
    if (activePlan) {
      setFormState(toFormState(activePlan));
    }
  };

  const handleSeedArc = async (count: 6 | 10 | 12) => {
    setFeedback(null);
    setLocalBusy('seed');
    try {
      await onSeedSeasonArc(count);
      setIsCreatingNew(false);
      setFeedback({
        type: 'success',
        message: `Scaffolded ${count}-episode season arc into your Beat Matrix.`,
      });
    } catch (err) {
      console.error('[SeasonBeatBoard] Failed to seed season arc:', err);
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to scaffold season arc right now.',
      });
    } finally {
      setLocalBusy(null);
    }
  };

  const handleSavePlan = async () => {
    setFeedback(null);
    const trimmedTitle = formState.title.trim();
    if (!trimmedTitle) {
      setFeedback({
        type: 'error',
        message: 'Please provide an episode title before saving.',
      });
      return;
    }

    const clampedSeason = Math.max(1, Math.min(99, Math.round(formState.season_number || 1)));
    const clampedEpisode = Math.max(1, Math.min(999, Math.round(formState.episode_number || 1)));
    const clampedDuration = Math.max(
      15,
      Math.min(3600, Math.round(formState.target_duration_seconds || 120))
    );

    const payload: ForgeEpisodePlanUpsertInput = {
      id: formState.id,
      series_id: seriesId,
      linked_episode_id: formState.linked_episode_id,
      season_number: clampedSeason,
      episode_number: clampedEpisode,
      title: trimmedTitle,
      status: formState.status,
      logline_beat: formState.logline_beat.trim(),
      a_plot_beat: formState.a_plot_beat.trim(),
      b_plot_beat: formState.b_plot_beat.trim(),
      cliffhanger_hook: formState.cliffhanger_hook.trim(),
      continuity_notes: formState.continuity_notes.trim(),
      script_markdown: formState.script_markdown,
      target_duration_seconds: clampedDuration,
      target_aspect_ratio: formState.target_aspect_ratio,
    };

    setLocalBusy('save');
    try {
      const wasNew = isCreatingNew;
      if (wasNew) {
        pendingCreatedIdRef.current = payload.id;
      }
      await onSaveEpisodePlan(payload);
      setIsCreatingNew(false);
      lastSyncMarkerRef.current = null;
      setFeedback({
        type: 'success',
        message: `Saved ${formatEpisodeCode(clampedSeason, clampedEpisode)} — ${trimmedTitle}.`,
      });
    } catch (err) {
      pendingCreatedIdRef.current = null;
      console.error('[SeasonBeatBoard] Failed to save episode plan:', err);
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to save episode plan. Please retry.',
      });
    } finally {
      setLocalBusy(null);
    }
  };

  const handleConfirmDelete = async (episodePlanId: string) => {
    setFeedback(null);
    setLocalBusy('delete');
    try {
      await onDeleteEpisodePlan(episodePlanId);
      setConfirmDeleteId(null);
      setParsedDrafts(null);
      setBreakdownOpen(false);
      lastSyncMarkerRef.current = null;
      setFeedback({
        type: 'success',
        message: 'Episode plan removed from season beat board.',
      });
    } catch (err) {
      console.error('[SeasonBeatBoard] Failed to delete episode plan:', err);
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to delete episode plan right now.',
      });
    } finally {
      setLocalBusy(null);
    }
  };

  const handlePopulateScriptFromBeats = () => {
    const code = formatEpisodeCode(formState.season_number, formState.episode_number);
    const lines: string[] = [
      `## ${code} · ${formState.title.trim() || 'OPENING SEQUENCE'}`,
    ];
    if (formState.logline_beat.trim()) {
      lines.push(formState.logline_beat.trim());
    }
    if (formState.a_plot_beat.trim()) {
      lines.push('', 'SCENE 02 · CORE ESCALATION', formState.a_plot_beat.trim());
    }
    if (canUseAdvancedForge && formState.b_plot_beat.trim()) {
      lines.push('', 'SCENE 03 · PARALLEL B-PLOT', formState.b_plot_beat.trim());
    }
    if (formState.cliffhanger_hook.trim()) {
      lines.push('', 'SCENE 04 · CLOSING HOOK', formState.cliffhanger_hook.trim());
    }
    const drafted = lines.join('\n').trim();
    setFormState((prev) => ({
      ...prev,
      script_markdown: drafted,
    }));
    setFeedback(null);
  };

  const handleBreakScriptIntoShots = () => {
    setFeedback(null);
    if (!formState.script_markdown.trim()) {
      setFeedback({
        type: 'error',
        message:
          'Write scene beats or screenplay lines first (or click "Draft Script from Beats") before breaking into shot cards.',
      });
      return;
    }

    const drafts = parseScriptToShotDrafts({
      scriptMarkdown: formState.script_markdown,
      defaultAspectRatio: formState.target_aspect_ratio,
      worldAssets,
      maxShots: canUseAdvancedForge ? undefined : 6,
    });

    if (drafts.length === 0) {
      setFeedback({
        type: 'error',
        message:
          'No shot beats could be extracted from the current script text. Add action lines or sluglines like INT. STUDIO - NIGHT.',
      });
      return;
    }

    setParsedDrafts(drafts);
    setBreakdownOpen(true);
    setReplaceExistingShots(activeEpisodeShots.length === 0);
    setLastParsedScript(formState.script_markdown);
  };

  const handleSendShotsToSequencer = async () => {
    if (!parsedDrafts || parsedDrafts.length === 0) return;
    if (isCreatingNew || !activePlan) {
      setFeedback({
        type: 'error',
        message:
          'Save this new episode plan first before sending shot drafts to Shots Sequencer.',
      });
      return;
    }

    setFeedback(null);
    setLocalBusy('send-shots');
    try {
      await onGenerateShotsFromScript(
        activePlan.id,
        parsedDrafts,
        replaceExistingShots
      );
      setFeedback({
        type: 'success',
        message: `Sent ${parsedDrafts.length} shot card${parsedDrafts.length === 1 ? '' : 's'} to Shots Sequencer (${replaceExistingShots ? 'replaced episode sequence' : 'appended after existing shots'}).`,
      });
    } catch (err) {
      console.error('[SeasonBeatBoard] Failed to send shots to Shots:', err);
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Unable to send shots to Shots Sequencer.',
      });
    } finally {
      setLocalBusy(null);
    }
  };

  const showInspector = isCreatingNew || activePlan !== null;
  const parsedDraftsTotalSeconds = useMemo(() => {
    if (!parsedDrafts) return 0;
    return Number(
      parsedDrafts
        .reduce((acc, draft) => acc + (Number.isFinite(draft.duration_seconds) ? draft.duration_seconds : 0), 0)
        .toFixed(1)
    );
  }, [parsedDrafts]);

  const scriptEditedSinceParse =
    parsedDrafts !== null && formState.script_markdown !== lastParsedScript;

  return (
    <div className="space-y-3 sm:space-y-6">
      {/* Top Arc Toolbar */}
      <section
        aria-label="Season Arc Toolbar"
        className={`rounded-2xl border border-[#E2DFD7] bg-white p-3 sm:p-5 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-2.5 sm:space-y-4 ${
          isEditorFocused ? 'hidden sm:block' : ''
        }`}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[#ECE9E1] text-[#191817]">
                <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <h2 className="font-serif text-lg sm:text-xl font-medium tracking-[-0.015em] text-[#191817]">
                Arc · Season Beat Board &amp; Writers&apos; Room
              </h2>
            </div>
            <p className="text-xs text-[#57534E]">
              Architect multi-episode arcs, lock A/B-plot continuity, and break screenplay beats into Shots cards.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleStartNewEpisode}
              disabled={isAnyBusy}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Episode Plan</span>
            </button>

            {canUseAdvancedForge ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleSeedArc(10)}
                  disabled={isAnyBusy}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-50 transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  <span>
                    {localBusy === 'seed' ? 'Scaffolding…' : 'Scaffold 10-Ep Arc'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleSeedArc(12)}
                  disabled={isAnyBusy}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors tabular-nums"
                >
                  <span>12-Ep</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void handleSeedArc(6)}
                disabled={isAnyBusy}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-50 transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>
                  {localBusy === 'seed' ? 'Scaffolding…' : 'Scaffold 6-Ep Starter'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Season Progression Summary Pill Bar */}
        <div className="space-y-2.5 pt-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {STATUS_ORDER.map((statusKey) => {
                const meta = STATUS_META[statusKey];
                const count = statusCounts[statusKey];
                return (
                  <span
                    key={statusKey}
                    className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold tabular-nums ${meta.badgeClass}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`}
                      aria-hidden="true"
                    />
                    <span>{meta.label}</span>
                    <span>{count}</span>
                  </span>
                );
              })}
            </div>

            <div className="flex items-center gap-3 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-1.5 text-[11px] font-semibold text-[#191817] tabular-nums">
              <span className="inline-flex items-center gap-1.5 text-[#57534E]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Season Target Runtime</span>
              </span>
              <span>
                {sortedPlans.length} ep{sortedPlans.length === 1 ? '' : 's'} ·{' '}
                {formatRuntimeDisplay(totalSeasonTargetSeconds)}
              </span>
            </div>
          </div>

          <div
            className="h-[2px] w-full overflow-hidden rounded-full bg-[#ECE9E1]"
            aria-label={`Season progression ${completedRatioPercent}%`}
          >
            <div
              className="h-full bg-[#C84B31] transition-all duration-300"
              style={{ width: `${completedRatioPercent}%` }}
            />
          </div>
        </div>
      </section>

      {/* Visual Multi-Episode Beat Matrix */}
      {sortedPlans.length === 0 && !isCreatingNew ? (
        <section className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#F1EFEA] p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#E2DFD7] bg-white text-[#191817]">
            <Film className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="mx-auto max-w-md space-y-1.5">
            <h3 className="font-serif text-lg font-medium text-[#191817]">
              No Episode Plans Yet
            </h3>
            <p className="text-xs leading-relaxed text-[#57534E]">
              Start your season beat sheet with a single pilot plan, or scaffold a full multi-episode arc in one click.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={handleStartNewEpisode}
              disabled={isAnyBusy}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Add Episode Plan</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSeedArc(canUseAdvancedForge ? 10 : 6)}
              disabled={isAnyBusy}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
            >
              <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              <span>
                {canUseAdvancedForge ? 'Scaffold 10-Ep Arc' : 'Scaffold 6-Ep Starter'}
              </span>
            </button>
          </div>
        </section>
      ) : (
        <section aria-label="Multi-Episode Beat Matrix" className="space-y-2 sm:space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4">
            {sortedPlans.map((plan) => {
              const isSelected = !isCreatingNew && activePlan?.id === plan.id;
              const statusMeta = STATUS_META[plan.status];
              const epShotCount = shotCountByEpisodeId.get(plan.id) ?? 0;

              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={() => handleSelectCard(plan.id)}
                  aria-pressed={isSelected}
                  className={`group flex-col justify-between rounded-xl border bg-white p-3 sm:p-4 sm:min-h-[144px] min-h-[44px] text-left transition-all ${
                    isEditorFocused && !isSelected ? 'hidden sm:flex' : 'flex'
                  } ${
                    isSelected
                      ? 'border-[#191817] shadow-[0_6px_24px_rgba(25,24,23,0.08)]'
                      : 'border-[#E2DFD7] hover:border-[#57534E]/60 hover:shadow-[0_4px_16px_rgba(25,24,23,0.05)]'
                  }`}
                >
                  <div className="space-y-1.5 sm:space-y-2.5 w-full">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide text-[#191817] tabular-nums">
                        {isSelected && (
                          <span
                            className="h-1 w-1 rounded-full bg-[#C84B31]"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          {formatEpisodeCode(plan.season_number, plan.episode_number)}
                        </span>
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                    </div>

                    <div className="space-y-0.5 sm:space-y-1">
                      <h3 className="font-serif text-base font-medium leading-snug text-[#191817] line-clamp-1">
                        {plan.title || 'Untitled Episode'}
                      </h3>
                      <p className="text-xs leading-relaxed text-[#57534E] line-clamp-1 sm:line-clamp-2">
                        {plan.logline_beat.trim() ||
                          'Open in Writers’ Room to draft the episode logline beat.'}
                      </p>
                    </div>

                    {plan.cliffhanger_hook.trim() && (
                      <p className="hidden sm:block rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-1.5 text-[11px] text-[#191817] line-clamp-1">
                        <span className="font-semibold text-[#A63A22]">Hook: </span>
                        {plan.cliffhanger_hook.trim()}
                      </p>
                    )}
                  </div>

                  <div className="mt-2 sm:mt-3 flex w-full items-center justify-between border-t border-[#ECE9E1] pt-2 sm:pt-2.5 text-[11px] font-medium text-[#57534E] tabular-nums">
                    <span>
                      {epShotCount} shot{epShotCount === 1 ? '' : 's'}
                    </span>
                    <span>
                      {plan.target_aspect_ratio} ·{' '}
                      {formatRuntimeDisplay(plan.target_duration_seconds)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Writers' Room Inspector & Script-to-Shot Breakdown */}
      {showInspector && (
        <section
          ref={inspectorRef}
          aria-label="Writers' Room Inspector"
          className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6"
        >
          {/* Inspector Header */}
          <div className="flex flex-col gap-4 border-b border-[#E2DFD7] pb-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1 text-[11px] font-semibold text-[#191817] tabular-nums">
                  {isCreatingNew && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[#C84B31]"
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    {isCreatingNew
                      ? `New Episode Draft · ${formatEpisodeCode(formState.season_number, formState.episode_number)}`
                      : `Inspecting ${formatEpisodeCode(formState.season_number, formState.episode_number)}`}
                  </span>
                </span>
                {!canUseAdvancedForge && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-semibold text-[#57534E]">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>Guided Apprentice Mode</span>
                  </span>
                )}
              </div>
              <h3 className="font-serif text-xl font-medium tracking-[-0.015em] text-[#191817]">
                {formState.title.trim() || 'Untitled Episode Plan'}
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isCreatingNew ? (
                <button
                  type="button"
                  onClick={handleCancelDraft}
                  disabled={isAnyBusy}
                  className="inline-flex min-h-[44px] items-center rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
                >
                  Cancel Draft
                </button>
              ) : activePlan && confirmDeleteId === activePlan.id ? (
                <div className="flex flex-wrap items-center gap-2 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8] px-2 py-1">
                  <span className="pl-2 text-[11px] font-semibold text-[#A63A22] whitespace-nowrap">
                    Delete episode?
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleConfirmDelete(activePlan.id)}
                    disabled={isAnyBusy}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#C84B31]/40 bg-[#FBF1EE] px-3 text-xs font-semibold text-[#A63A22] hover:bg-[#F9ECE8] disabled:opacity-50 whitespace-nowrap"
                  >
                    {localBusy === 'delete' ? 'Deleting…' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    disabled={isAnyBusy}
                    className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                activePlan && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(activePlan.id)}
                    disabled={isAnyBusy}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#57534E] hover:border-[#C84B31]/40 hover:text-[#A63A22] disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                )
              )}

              <button
                type="button"
                onClick={() => void handleSavePlan()}
                disabled={isAnyBusy}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {localBusy === 'save' ? 'Saving Plan…' : 'Save Episode Plan'}
                </span>
              </button>
            </div>
          </div>

          {/* Feedback Banner */}
          {feedback && (
            <div
              role={feedback.type === 'error' ? 'alert' : 'status'}
              className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
                feedback.type === 'error'
                  ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                  : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
              }`}
            >
              {feedback.type === 'error' ? (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="font-medium leading-relaxed">{feedback.message}</span>
            </div>
          )}

          {/* Core Episode Metadata Controls */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <label className="space-y-1.5">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                Season #
              </span>
              <input
                type="number"
                min={1}
                max={99}
                value={formState.season_number}
                onFocus={handleEditorFocus}
                onBlur={handleEditorBlur}
                onChange={(e) =>
                  setFormState((prev) => ({
                    ...prev,
                    season_number: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                  }))
                }
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-sm font-medium text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </label>

            <label className="space-y-1.5">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                Episode #
              </span>
              <input
                type="number"
                min={1}
                max={999}
                value={formState.episode_number}
                onFocus={handleEditorFocus}
                onBlur={handleEditorBlur}
                onChange={(e) =>
                  setFormState((prev) => ({
                    ...prev,
                    episode_number: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                  }))
                }
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-sm font-medium text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </label>

            <label className="space-y-1.5 sm:col-span-2">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                Episode Title
              </span>
              <input
                type="text"
                value={formState.title}
                onFocus={handleEditorFocus}
                onBlur={handleEditorBlur}
                onChange={(e) =>
                  setFormState((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="e.g. Glass Rain Over Sector 4"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-base sm:text-sm font-medium text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </label>

            <label className="space-y-1.5">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                Status
              </span>
              <select
                value={formState.status}
                onFocus={handleEditorFocus}
                onBlur={handleEditorBlur}
                onChange={(e) =>
                  setFormState((prev) => ({
                    ...prev,
                    status: e.target.value as ForgeEpisodeStatus,
                  }))
                }
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                {STATUS_ORDER.map((statusKey) => (
                  <option key={statusKey} value={statusKey}>
                    {STATUS_META[statusKey].label}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                  Aspect
                </span>
                <select
                  value={formState.target_aspect_ratio}
                  onFocus={handleEditorFocus}
                  onBlur={handleEditorBlur}
                  onChange={(e) =>
                    setFormState((prev) => ({
                      ...prev,
                      target_aspect_ratio: e.target.value as AspectRatio,
                    }))
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 text-base sm:text-xs font-semibold text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                >
                  {ASPECT_RATIO_OPTIONS.map((ratio) => (
                    <option key={ratio} value={ratio}>
                      {ratio}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                  Target (s)
                </span>
                <input
                  type="number"
                  min={15}
                  max={3600}
                  value={formState.target_duration_seconds}
                  onFocus={handleEditorFocus}
                  onChange={(e) => {
                    const raw = Number.parseInt(e.target.value, 10);
                    setFormState((prev) => ({
                      ...prev,
                      target_duration_seconds: Number.isFinite(raw) ? raw : 120,
                    }));
                  }}
                  onBlur={(e) => {
                    handleEditorBlur(e);
                    setFormState((prev) => ({
                      ...prev,
                      target_duration_seconds: Math.max(
                        15,
                        Math.min(3600, prev.target_duration_seconds || 120)
                      ),
                    }));
                  }}
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-2.5 text-base sm:text-xs font-semibold text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>
            </div>
          </div>

          {/* Story Beats: Apprentice Guided Mode vs Maker Advanced Mode */}
          {!canUseAdvancedForge ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 sm:p-5 space-y-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h4 className="font-serif text-base font-medium text-[#191817]">
                    3-Beat Guided Outline
                  </h4>
                  <p className="text-xs text-[#57534E]">
                    Apprentice practice mode keeps story structure clear and focused. Script breakdown caps at 6 shots per episode.{' '}
                    <Link
                      href="/maker?tab=guild"
                      className="inline-flex min-h-[44px] items-center font-semibold text-[#191817] underline decoration-[#C84B31]/60 underline-offset-2 hover:text-[#A63A22]"
                    >
                      Unlock unlimited shots at Lv. 2 Artisan →
                    </Link>
                  </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3 py-1 text-[11px] font-semibold text-[#57534E] tabular-nums">
                  Cap: 6 shots / episode
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <label className="rounded-xl border border-[#E2DFD7] bg-white p-3.5 space-y-2">
                  <span className="block text-xs font-semibold text-[#191817]">
                    1. Opening Hook
                  </span>
                  <textarea
                    rows={3}
                    value={formState.logline_beat}
                    onFocus={handleEditorFocus}
                    onBlur={handleEditorBlur}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        logline_beat: e.target.value,
                      }))
                    }
                    placeholder="Where does the scene begin, and what visual question pulls the viewer in?"
                    className="min-h-[72px] sm:min-h-[96px] w-full resize-y rounded-lg border border-[#DCD9D0] bg-[#F6F4EF] p-2.5 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="rounded-xl border border-[#E2DFD7] bg-white p-3.5 space-y-2">
                  <span className="block text-xs font-semibold text-[#191817]">
                    2. Core Escalation
                  </span>
                  <textarea
                    rows={3}
                    value={formState.a_plot_beat}
                    onFocus={handleEditorFocus}
                    onBlur={handleEditorBlur}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        a_plot_beat: e.target.value,
                      }))
                    }
                    placeholder="What turning point raises the stakes for your lead character?"
                    className="min-h-[72px] sm:min-h-[96px] w-full resize-y rounded-lg border border-[#DCD9D0] bg-[#F6F4EF] p-2.5 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="rounded-xl border border-[#E2DFD7] bg-white p-3.5 space-y-2">
                  <span className="block text-xs font-semibold text-[#191817]">
                    3. Closing Cliffhanger Hook
                  </span>
                  <textarea
                    rows={3}
                    value={formState.cliffhanger_hook}
                    onFocus={handleEditorFocus}
                    onBlur={handleEditorBlur}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        cliffhanger_hook: e.target.value,
                      }))
                    }
                    placeholder="What final image or reveal propels the audience into the next episode?"
                    className="min-h-[72px] sm:min-h-[96px] w-full resize-y rounded-lg border border-[#DCD9D0] bg-[#F6F4EF] p-2.5 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <label className="block space-y-1.5">
                <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                  Episode Logline Beat
                </span>
                <input
                  type="text"
                  value={formState.logline_beat}
                  onFocus={handleEditorFocus}
                  onBlur={handleEditorBlur}
                  onChange={(e) =>
                    setFormState((prev) => ({ ...prev, logline_beat: e.target.value }))
                  }
                  placeholder="One-sentence dramatic spine for the episode beat card..."
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                    A-Plot Beat
                  </span>
                  <textarea
                    rows={3}
                    value={formState.a_plot_beat}
                    onFocus={handleEditorFocus}
                    onBlur={handleEditorBlur}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, a_plot_beat: e.target.value }))
                    }
                    placeholder="Primary protagonist arc, confrontation, and structural turn..."
                    className="min-h-[72px] sm:min-h-[96px] w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                    B-Plot Beat
                  </span>
                  <textarea
                    rows={3}
                    value={formState.b_plot_beat}
                    onFocus={handleEditorFocus}
                    onBlur={handleEditorBlur}
                    onChange={(e) =>
                      setFormState((prev) => ({ ...prev, b_plot_beat: e.target.value }))
                    }
                    placeholder="Secondary subplot, foil perspective, or thematic mirror..."
                    className="min-h-[72px] sm:min-h-[96px] w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                    Cliffhanger Hook
                  </span>
                  <textarea
                    rows={2}
                    value={formState.cliffhanger_hook}
                    onFocus={handleEditorFocus}
                    onBlur={handleEditorBlur}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        cliffhanger_hook: e.target.value,
                      }))
                    }
                    placeholder="Final revelation or visual stinger carrying into next episode..."
                    className="min-h-[72px] sm:min-h-[96px] w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="space-y-1.5">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                    Continuity Notes
                  </span>
                  <textarea
                    rows={2}
                    value={formState.continuity_notes}
                    onFocus={handleEditorFocus}
                    onBlur={handleEditorBlur}
                    onChange={(e) =>
                      setFormState((prev) => ({
                        ...prev,
                        continuity_notes: e.target.value,
                      }))
                    }
                    placeholder="Wardrobe state, prop handoffs, time-of-day, or seed overrides..."
                    className="min-h-[72px] sm:min-h-[96px] w-full resize-y rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 text-base sm:text-xs leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Screenplay / Scene Beat Markdown & Live Runtime Readout */}
          <div className="space-y-3 rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 sm:p-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h4 className="font-serif text-base font-medium text-[#191817]">
                  {canUseAdvancedForge
                    ? 'Screenplay & Scene Beat Markdown'
                    : 'Guided Episode Script'}
                </h4>
                <p className="text-[11px] text-[#57534E]">
                  Use <span className="font-semibold text-[#191817]">INT./EXT.</span> sluglines,{' '}
                  <span className="font-semibold text-[#191817]">CHARACTER: line</span> for dialogue, and{' '}
                  <span className="font-semibold text-[#191817]">SFX: cue</span> to auto-map World Vault characters and shots.
                </p>
              </div>

              <button
                type="button"
                onClick={handlePopulateScriptFromBeats}
                disabled={isAnyBusy}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50"
              >
                <Wand2 className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Draft Script from Beats</span>
              </button>
            </div>

            <textarea
              rows={canUseAdvancedForge ? 9 : 6}
              value={formState.script_markdown}
              onFocus={handleEditorFocus}
              onBlur={handleEditorBlur}
              onChange={(e) =>
                setFormState((prev) => ({ ...prev, script_markdown: e.target.value }))
              }
              placeholder={
                'INT. ARCHIVE CORRIDOR - NIGHT\nKAI walks slowly under flickering sodium lamps. Slow push in on his weathered coat.\nKAI: We only get one take before the archive locks.\nSFX: Distant rain hiss and low analog tape hum.'
              }
              className="min-h-[72px] max-sm:h-[112px] sm:min-h-[96px] sm:h-auto w-full resize-y rounded-xl border border-[#DCD9D0] bg-white p-3.5 text-base sm:text-sm leading-relaxed text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
            />

            {/* Live estimateScriptRuntimeSeconds Readout + Break Script CTA */}
            <div className="flex flex-col gap-3 pt-1 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold tabular-nums">
                <span className="rounded-full border border-[#DCD9D0] bg-white px-3 py-1.5 text-[#191817]">
                  {runtimeEstimate.wordCount} words
                </span>
                <span className="rounded-full border border-[#DCD9D0] bg-white px-3 py-1.5 text-[#191817]">
                  {runtimeEstimate.dialogueLineCount} dialogue line
                  {runtimeEstimate.dialogueLineCount === 1 ? '' : 's'}
                </span>
                <span className="rounded-full border border-[#DCD9D0] bg-white px-3 py-1.5 text-[#191817]">
                  Est. pacing: {formatRuntimeDisplay(runtimeEstimate.scriptEstimatedSeconds)}
                </span>
                <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 py-1.5 text-[#57534E]">
                  Storyboard: {formatRuntimeDisplay(runtimeEstimate.storyboardTotalSeconds)} / Target{' '}
                  {formatRuntimeDisplay(formState.target_duration_seconds)}
                </span>
              </div>

              <button
                type="button"
                onClick={handleBreakScriptIntoShots}
                disabled={isAnyBusy}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
              >
                <Scissors className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Break Script Into Shot Cards &rarr;</span>
              </button>
            </div>
          </div>

          {/* Inline Collapsible Script-to-Shot Breakdown Preview */}
          {parsedDrafts && (
            <div className="rounded-2xl border border-[#191817]/20 bg-white overflow-hidden shadow-[0_4px_16px_rgba(25,24,23,0.05)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] bg-[#ECE9E1]/65 px-4 py-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#C84B31]" aria-hidden="true" />
                    <h4 className="font-serif text-base font-medium text-[#191817]">
                      Parsed Shot Drafts ({parsedDrafts.length})
                    </h4>
                    <span className="rounded-full border border-[#DCD9D0] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#191817] tabular-nums">
                      {formatRuntimeDisplay(parsedDraftsTotalSeconds)} total
                    </span>
                  </div>
                  <p className="text-[11px] text-[#57534E]">
                    {!canUseAdvancedForge ? (
                      <>
                        Apprentice mode caps script extraction at 6 shots per episode.{' '}
                        <Link
                          href="/maker?tab=guild"
                          className="inline-flex min-h-[44px] items-center font-semibold text-[#191817] underline decoration-[#C84B31]/60 underline-offset-2 hover:text-[#A63A22]"
                        >
                          Unlock unlimited shots at Lv. 2 Artisan →
                        </Link>
                      </>
                    ) : (
                      'World Vault characters, locations, and virtual lenses matched automatically.'
                    )}
                    {scriptEditedSinceParse ? ' Script changed since last parse — re-break to update.' : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setBreakdownOpen((prev) => !prev)}
                  aria-expanded={breakdownOpen}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF]"
                >
                  <span>{breakdownOpen ? 'Collapse Preview' : 'Expand Preview'}</span>
                  {breakdownOpen ? (
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              {breakdownOpen && (
                <div className="p-4 space-y-4">
                  <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                    {parsedDrafts.map((draft) => {
                      const matchedChars = draft.character_asset_ids
                        .map((id) => assetNameById.get(id))
                        .filter((asset): asset is NonNullable<typeof asset> => Boolean(asset));
                      const matchedLocation = draft.location_asset_id
                        ? assetNameById.get(draft.location_asset_id)
                        : undefined;

                      return (
                        <div
                          key={draft.shot_number}
                          className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-md bg-[#191817] px-2 py-0.5 text-[11px] font-semibold text-[#FAF9F6] tabular-nums">
                                #{String(draft.shot_number).padStart(2, '0')}
                              </span>
                              <span className="text-xs font-semibold text-[#191817]">
                                {draft.scene_slugline}
                              </span>
                              <span className="rounded-full border border-[#DCD9D0] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#191817]">
                                {SHOT_TYPE_LABELS[draft.shot_type]}
                              </span>
                              <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                                {CAMERA_MOTION_LABELS[draft.camera_motion]}
                              </span>
                            </div>

                            <span className="text-xs font-semibold text-[#191817] tabular-nums">
                              {draft.duration_seconds.toFixed(1)}s · {draft.aspect_ratio}
                            </span>
                          </div>

                          <p className="text-xs leading-relaxed text-[#191817]">
                            {draft.visual_prompt}
                          </p>

                          {(matchedChars.length > 0 || matchedLocation || draft.sfx_ambient_note) && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {matchedChars.map((charAsset) => (
                                <span
                                  key={charAsset.id}
                                  className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]"
                                >
                                  Char: {charAsset.name}
                                </span>
                              ))}
                              {matchedLocation && (
                                <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#191817]">
                                  Set: {matchedLocation.name}
                                </span>
                              )}
                              {draft.sfx_ambient_note && (
                                <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                                  SFX: {draft.sfx_ambient_note}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Replace vs Append Toggle + Send to Shots CTA */}
                  <div className="flex flex-col gap-3 border-t border-[#E2DFD7] pt-3 sm:flex-row sm:items-center sm:justify-between">
                    <div
                      role="radiogroup"
                      aria-label="Shot insertion mode"
                      className="flex flex-wrap items-center gap-2"
                    >
                      <button
                        type="button"
                        role="radio"
                        aria-checked={replaceExistingShots}
                        onClick={() => setReplaceExistingShots(true)}
                        className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                          replaceExistingShots
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        Replace existing episode shots
                        {activeEpisodeShots.length > 0 ? ` (${activeEpisodeShots.length})` : ''}
                      </button>
                      <button
                        type="button"
                        role="radio"
                        aria-checked={!replaceExistingShots}
                        onClick={() => setReplaceExistingShots(false)}
                        className={`inline-flex min-h-[44px] items-center rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                          !replaceExistingShots
                            ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                            : 'border-[#DCD9D0] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        Append after existing shots
                      </button>
                    </div>

                    <div className="flex flex-col items-stretch sm:items-end gap-1">
                      <button
                        type="button"
                        onClick={() => void handleSendShotsToSequencer()}
                        disabled={isAnyBusy || isCreatingNew || !activePlan}
                        className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {localBusy === 'send-shots'
                            ? 'Sending to Shots…'
                            : 'Send Shots to Sequencer'}
                        </span>
                      </button>
                      {isCreatingNew && (
                        <span className="text-[11px] font-medium text-[#A63A22]">
                          Save this new episode plan first to unlock Shots handoff.
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
