'use client';

import dynamic from 'next/dynamic';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clapperboard,
  ExternalLink,
  Film,
  GitCompareArrows,
  HelpCircle,
  History,
  ImagePlus,
  KeyRound,
  Layers,
  Loader2,
  MapPin,
  Mic,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { OdinIrisIcon } from '@/components/studio/forge/odin/OdinIrisIcon';
import { GUIDE_OPEN_EVENT } from '@/lib/guide/field-guide-schema';

const OdinCounselChatPanel = dynamic(
  () =>
    import('./OdinCounselChatPanel').then((m) => m.OdinCounselChatPanel),
  {
    ssr: false,
    loading: () => (
      <div className="flex flex-1 items-center justify-center bg-[#F6F4EF] p-6 text-xs font-semibold text-[#57534E]">
        <Loader2
          className="mr-2 h-4 w-4 animate-spin text-[#C84B31]"
          aria-hidden="true"
        />
        <span>Opening Odin Counsel…</span>
      </div>
    ),
  }
);
import { resolveEffectiveEngineConnections } from '@/lib/forge/bifrost-engines';
import {
  auditWorkspaceContinuity,
  expandDirectiveToShotDraftsHeuristic,
} from '@/lib/forge/odin-continuity-auditor';
import {
  ODIN_RESEARCH_SPARK_COST,
  buildMakerPromotionDiff,
  canManualOverrideQuarantinedRune,
  inferSeriesMediumTag,
  isSafeOdinCitationHttpsUrl,
  type OdinAuditEventType,
  type OdinDirectoryAuditEntry,
  type OdinKnowledgeRune,
  type OdinMakerPromotionDiff,
  type OdinMediumTag,
  type OdinResearchApiResponse,
  type OdinRuneScope,
  type OdinRuneType,
} from '@/lib/forge/odin-directory-guardrails';
import {
  BUILTIN_ODIN_MOTION_BLUEPRINTS,
  getMotionBlueprintBySlug,
  getOrderedMotionBlueprintsForMedium,
  isAnimeMediumFromGenres,
  type OdinMotionBlueprint,
  type OdinMotionBlueprintCategory,
} from '@/lib/forge/odin-motion-blueprints';
import {
  ODIN_PLATFORM_LIST,
  ODIN_PLATFORM_SPECS,
  normalizeTargetModelToPlatformSlug,
  platformSlugToTargetModelLabel,
  rankAllPlatformsForShot,
  recommendConnectedEngineForShot,
} from '@/lib/forge/odin-platform-registry';
import {
  dispatchSparkWalletUpdated,
  useSparkWallet,
} from '@/lib/forge/use-spark-wallet';
import {
  BYOK_UPDATED_EVENT,
  getBestOdinLlmByokHeader,
  readDeviceByokVault,
} from '@/lib/storage/byok-vault';
import type {
  ForgeCameraMotion,
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeShotDraft,
  ForgeShotType,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  BifrostRoutingPreference,
  ByokConnectionRecord,
  ByokProviderSlug,
  DeviceByokEntry,
  EyeOfOdinDrawerProps,
  OdinContinuityCategory,
  OdinContinuityIssue,
  OdinContinuitySeverity,
  OdinDirectiveResponse,
  OdinEngineSource,
  OdinPlatformSlug,
  OdinSemanticLintRuleCode,
  OdinShotPlatformRecommendation,
  VideoPlatformSlug,
} from '@/lib/types/phase6-odin-bridge.types';

const BIFROST_ROUTING_PREF_KEY = 'fableforge_bifrost_routing_pref_v1';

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
    console.warn('[EyeOfOdinDrawer] Unable to read routing pref:', err);
    return 'odin_auto_connected';
  }
}

type OdinTopTabId =
  | 'counsel'
  | 'director_audit'
  | 'research_learn'
  | 'directory_runes';

type OdinTabId =
  | 'continuity_watchdog'
  | 'direct_scene'
  | 'platform_router'
  | 'platform_matrix';

type PreferredPlatformOption =
  | 'auto'
  | 'seedance'
  | 'kling'
  | 'higgsfield'
  | 'veo'
  | 'runway'
  | 'luma'
  | 'hailuo'
  | 'comfyui';

type ResearchEngineOption =
  | 'all'
  | 'veo'
  | 'seedance'
  | 'kling'
  | 'higgsfield'
  | 'runway'
  | 'luma'
  | 'hailuo'
  | 'comfyui';

type ResearchMediumOption = Exclude<OdinMediumTag, 'all'>;

const TOP_TABS: ReadonlyArray<{
  id: OdinTopTabId;
  label: string;
  shortLabel: string;
}> = [
  { id: 'counsel', label: 'Counsel', shortLabel: 'Counsel' },
  { id: 'director_audit', label: 'Director Audit', shortLabel: 'Audit' },
  { id: 'research_learn', label: 'Research & Learn', shortLabel: 'Learn' },
  { id: 'directory_runes', label: 'Directory (Runes)', shortLabel: 'Runes' },
];

const TABS: ReadonlyArray<{ id: OdinTabId; label: string }> = [
  { id: 'continuity_watchdog', label: 'Audit' },
  { id: 'direct_scene', label: 'Direct' },
  { id: 'platform_router', label: 'Router' },
  { id: 'platform_matrix', label: 'Engines' },
];

const RESEARCH_ENGINE_OPTIONS: ReadonlyArray<{
  value: ResearchEngineOption;
  label: string;
}> = [
  { value: 'all', label: 'All Engines' },
  { value: 'veo', label: 'Veo / Flow' },
  { value: 'seedance', label: 'Seedance' },
  { value: 'kling', label: 'Kling' },
  { value: 'higgsfield', label: 'Higgsfield' },
  { value: 'runway', label: 'Runway' },
  { value: 'luma', label: 'Luma' },
  { value: 'hailuo', label: 'Hailuo / Wan' },
  { value: 'comfyui', label: 'ComfyUI' },
];

const RESEARCH_MEDIUM_OPTIONS: ReadonlyArray<{
  value: ResearchMediumOption;
  label: string;
}> = [
  { value: '2d_anime', label: '2D Anime' },
  { value: '2_5d_illustrated', label: '2.5D Illustrated' },
  { value: '3d_cgi', label: '3D CGI' },
  { value: 'live_action_cinema', label: 'Live-Action Cinema' },
  { value: 'archival_documentary', label: 'Archival Documentary' },
];

const RESEARCH_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  query: string;
  targetEngine: ResearchEngineOption;
  mediumTag: ResearchMediumOption;
}> = [
  {
    id: 'seedance-sakuga',
    label: 'Seedance 9:16 Sakuga',
    query:
      'Best Seedance 9:16 2D sakuga sword-clash camera motion & impact pacing',
    targetEngine: 'seedance',
    mediumTag: '2d_anime',
  },
  {
    id: 'veo-ots-lipsync',
    label: 'Veo 3.1 OTS Lip-Sync',
    query:
      'Google Veo 3.1 over-the-shoulder dialogue lip-sync framing and closed-mouth telepathy cues',
    targetEngine: 'veo',
    mediumTag: 'live_action_cinema',
  },
  {
    id: 'kling-tracking-action',
    label: 'Kling Tracking Action',
    query:
      'Kling multi-element character consistency during whip-pan and tracking dolly takes',
    targetEngine: 'kling',
    mediumTag: '2_5d_illustrated',
  },
];

const RUNE_TYPE_LABELS: Record<OdinRuneType, string> = {
  dialect_rule: 'Dialect Rule',
  lint_heuristic: 'Lint Heuristic',
  cinematography_recipe: 'Camera Recipe',
  take_autopsy_lesson: 'Take Autopsy',
};

const MEDIUM_TAG_LABELS: Record<OdinMediumTag, string> = {
  '2d_anime': '2D Anime',
  '2_5d_illustrated': '2.5D Illustrated',
  '3d_cgi': '3D CGI',
  live_action_cinema: 'Live-Action',
  archival_documentary: 'Archival Doc',
  all: 'All Mediums',
};

const AUDIT_EVENT_LABELS: Record<OdinAuditEventType, string> = {
  auto_activate_series: 'Auto-Activated in Series',
  quarantine_failed_gate: 'Quarantined (Gate Failed)',
  promote_to_maker: 'Promoted to Account Directory',
  promote_to_global: 'Promoted to Platform Canon',
  revert_quarantine: 'Reverted to Quarantine',
  auto_demote_low_winrate: 'Auto-Demoted (Low Win Rate)',
};

const AUDIT_EVENT_BADGE_CLASSES: Record<OdinAuditEventType, string> = {
  auto_activate_series: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
  quarantine_failed_gate: 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]',
  promote_to_maker: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
  promote_to_global: 'border-[#191817]/20 bg-[#191817] text-[#FAF9F6]',
  revert_quarantine: 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]',
  auto_demote_low_winrate: 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]',
};

interface DirectoryActionResponse {
  ok?: boolean;
  rune?: OdinKnowledgeRune;
  auditEntry?: OdinDirectoryAuditEntry;
  schema0016Applied?: boolean;
  message?: string;
  error?: string;
}

const PREFERRED_PLATFORM_OPTIONS: ReadonlyArray<{
  value: PreferredPlatformOption;
  label: string;
}> = [
  { value: 'auto', label: 'Auto Best-Per-Shot' },
  { value: 'seedance', label: 'Seedance' },
  { value: 'kling', label: 'Kling' },
  { value: 'higgsfield', label: 'Higgsfield' },
  { value: 'veo', label: 'Veo' },
  { value: 'runway', label: 'Runway' },
  { value: 'luma', label: 'Luma' },
  { value: 'hailuo', label: 'Hailuo / Wan' },
  { value: 'comfyui', label: 'ComfyUI / Flux' },
];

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

const CATEGORY_LABELS: Record<OdinContinuityCategory, string> = {
  wardrobe: 'Wardrobe & Tagging',
  seed_lock: 'Seed / Turnaround Lock',
  match_cut: 'Match-Cut Bridge',
  aspect_ratio: 'Aspect Ratio',
  dialogue_audio: 'Dialogue & Audio',
  camera_axis: 'Camera Axis',
};

const SEMANTIC_RULE_LABELS: Record<OdinSemanticLintRuleCode, string> = {
  CROSS_CHAR_NEGATIVE_COLLISION: 'Negative Collision',
  OTS_LIPSYNC_PARADOX: 'OTS Lip-Sync',
  INTERNAL_EDITORIAL_CUT_TRAP: 'Mid-Clip Cut',
  GLOBAL_LOOK_CLIMAX_CONTAMINATION: 'Climax Look Leak',
  VERTICAL_360P_DEEP_TWOSHOT: '9:16 Two-Shot',
  ANIME_T2V_MISSING_KEYFRAME: 'Anime Keyframe',
  SPEECH_RATE_CUTOFF: 'Speech Pace',
};

const SEVERITY_ORDER: Record<OdinContinuitySeverity, number> = {
  high: 0,
  medium: 1,
  tip: 2,
};

const SEVERITY_STYLES: Record<
  OdinContinuitySeverity,
  {
    label: string;
    cardClass: string;
    badgeClass: string;
  }
> = {
  high: {
    label: 'High Priority',
    cardClass: 'border-[#C84B31]/35 bg-[#F9ECE8]/55',
    badgeClass: 'border border-[#C84B31]/35 bg-[#FBF1EE] text-[#A63A22]',
  },
  medium: {
    label: 'Medium',
    cardClass: 'border-[#191817]/20 bg-[#FFFFFF]',
    badgeClass: 'bg-[#191817] text-[#FAF9F6]',
  },
  tip: {
    label: 'Craft Tip',
    cardClass: 'border-[#3B6E5C]/30 bg-[#E6EFEA]/55',
    badgeClass: 'bg-[#3B6E5C] text-[#FAF9F6]',
  },
};

function formatEpisodeCode(plan: ForgeEpisodePlan): string {
  return `S${String(plan.season_number).padStart(2, '0')}E${String(plan.episode_number).padStart(2, '0')}`;
}

function buildBeatBriefFromEpisode(plan: ForgeEpisodePlan): string {
  const parts: string[] = [];
  if (plan.logline_beat.trim()) {
    parts.push(`Logline: ${plan.logline_beat.trim()}`);
  }
  if (plan.a_plot_beat.trim()) {
    parts.push(`A-Plot: ${plan.a_plot_beat.trim()}`);
  }
  if (plan.b_plot_beat.trim()) {
    parts.push(`B-Plot: ${plan.b_plot_beat.trim()}`);
  }
  if (plan.cliffhanger_hook.trim()) {
    parts.push(`Cliffhanger: ${plan.cliffhanger_hook.trim()}`);
  }
  if (parts.length === 0 && plan.script_markdown.trim()) {
    const snippet = plan.script_markdown
      .trim()
      .split(/\r?\n+/)
      .slice(0, 6)
      .join(' ');
    parts.push(snippet);
  }
  if (parts.length === 0) {
    parts.push(`${formatEpisodeCode(plan)} · ${plan.title}`);
  }
  return parts.join('\n');
}

function resolveScoreColors(score: number): {
  pillClass: string;
  barClass: string;
  label: string;
} {
  if (score >= 85) {
    return {
      pillClass: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
      barClass: 'bg-[#3B6E5C]',
      label: 'Production Ready',
    };
  }
  if (score >= 65) {
    return {
      pillClass: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
      barClass: 'bg-[#191817]',
      label: 'Needs Review',
    };
  }
  return {
    pillClass: 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]',
    barClass: 'bg-[#C84B31]',
    label: 'Continuity Risk',
  };
}

function resolveEnginePill(source: OdinEngineSource): {
  label: string;
  className: string;
  isLlm: boolean;
} {
  if (source === 'gemini_server') {
    return {
      label: 'Odin LLM Active · Gemini',
      className: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
      isLlm: true,
    };
  }
  if (source === 'byok_llm') {
    return {
      label: 'Odin LLM Active · BYOK',
      className: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
      isLlm: true,
    };
  }
  return {
    label: 'Odin Deterministic Core · Instant',
    className: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
    isLlm: false,
  };
}

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch (err) {
    console.warn('[EyeOfOdinDrawer] Failed parsing JSON response:', err);
    return null;
  }
}

function formatShortSha(hash: string): string {
  const clean = hash.trim();
  if (!clean) return 'unhashed';
  return clean.slice(0, 10);
}

function formatShortTimestamp(iso: string): string {
  if (!iso) return 'Just now';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Recent';
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const RUNE_SCOPE_LABELS: Record<OdinRuneScope, string> = {
  series: 'Series Sandbox',
  maker: 'Account',
  global: 'Platform Canon',
};

type OdinDirectoryMutationAction =
  | 'promote_to_maker'
  | 'revert_quarantine'
  | 'approve_quarantined_to_series';

const MANUAL_OVERRIDE_NOTE =
  'Passed Gate 1 safety & Gate 3 regression — citation missing only. Activates solely for this series.';

function formatRuneEngineLabel(engineSlug: string): string {
  const clean = engineSlug.trim().toLowerCase();
  if (!clean || clean === 'all') return 'All Engines';
  const matched = RESEARCH_ENGINE_OPTIONS.find((opt) => opt.value === clean);
  return matched ? matched.label : engineSlug;
}

function formatCortexMediumLabel(mediumTag: string): string {
  const clean = mediumTag.trim().toLowerCase();
  if (!clean) return 'All Mediums';
  if (Object.prototype.hasOwnProperty.call(MEDIUM_TAG_LABELS, clean)) {
    return MEDIUM_TAG_LABELS[clean as OdinMediumTag];
  }
  return clean
    .split('_')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function formatBlueprintCategoryMeta(category: OdinMotionBlueprintCategory): {
  label: string;
  className: string;
} {
  if (category === 'anime_sakuga') {
    return {
      label: 'Anime Sakuga',
      className: 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]',
    };
  }
  if (category === 'action_choreography') {
    return {
      label: 'Action Rig',
      className: 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]',
    };
  }
  if (category === 'commercial_product') {
    return {
      label: 'Product Rig',
      className: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
    };
  }
  return {
    label: 'Cinema DoP',
    className: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
  };
}

function pickRecommendedMotionBlueprint(input: {
  catalog: ReadonlyArray<OdinMotionBlueprint>;
  targetShot: ForgeShotCard | null;
  isAnime: boolean;
}): OdinMotionBlueprint | null {
  const ordered = getOrderedMotionBlueprintsForMedium(
    input.catalog,
    input.isAnime
  );
  const pool =
    ordered.length > 0 ? ordered : BUILTIN_ODIN_MOTION_BLUEPRINTS.slice();
  const targetShot = input.targetShot;
  if (!targetShot) return pool[0] ?? null;

  if (targetShot.motion_blueprint_slug) {
    const bound = getMotionBlueprintBySlug(
      targetShot.motion_blueprint_slug,
      pool
    );
    if (bound) return bound;
  }

  const promptBlob =
    `${targetShot.scene_slugline} ${targetShot.visual_prompt} ${targetShot.dialogue_line}`.toLowerCase();

  let preferredSlug: string | null = null;

  if (targetShot.dialogue_delivery_mode === 'telepathy_closed_mouth') {
    preferredSlug = input.isAnime
      ? 'sakuga_telepathy_glint'
      : 'dop_anamorphic_rack_push';
  } else if (input.isAnime) {
    if (/\b(barrier|shield|impact|clash|block|explosion|shockwave)\b/.test(promptBlob)) {
      preferredSlug = 'sakuga_barrier_impact';
    } else if (/\b(punch|fist|strike|blow|slam)\b/.test(promptBlob)) {
      preferredSlug = 'sakuga_foreshortened_punch';
    } else if (
      /\b(dash|run|sprint|speed|smear|chase)\b/.test(promptBlob) ||
      targetShot.camera_motion === 'whip_pan' ||
      targetShot.camera_motion === 'tracking_dolly'
    ) {
      preferredSlug = 'sakuga_speedline_dash';
    } else if (/\b(aura|power|eruption|energy|glow|transform)\b/.test(promptBlob)) {
      preferredSlug = 'sakuga_twin_aura_eruption';
    } else if (/\b(smoke|dust|reveal|smirk|grin|clear)\b/.test(promptBlob)) {
      preferredSlug = 'sakuga_dust_clear_grin';
    } else if (
      targetShot.shot_type === 'close_up' ||
      targetShot.shot_type === 'extreme_close_up'
    ) {
      preferredSlug = 'sakuga_telepathy_glint';
    }
  } else if (targetShot.camera_motion === 'whip_pan') {
    preferredSlug = 'dop_whip_pan_reveal';
  } else if (
    targetShot.camera_motion === 'crane_up' ||
    targetShot.shot_type === 'establishing'
  ) {
    preferredSlug = 'dop_low_hero_crane';
  } else if (
    targetShot.camera_motion === 'tracking_dolly' ||
    targetShot.camera_motion === 'handheld'
  ) {
    preferredSlug = 'dop_handheld_street_track';
  } else if (
    targetShot.shot_type === 'close_up' ||
    targetShot.shot_type === 'extreme_close_up'
  ) {
    preferredSlug =
      targetShot.camera_motion === 'slow_push_in' ||
      targetShot.shot_type === 'extreme_close_up'
        ? 'dop_anamorphic_rack_push'
        : 'dop_crash_zoom_reaction';
  } else if (
    targetShot.camera_motion === 'pan_left' ||
    targetShot.camera_motion === 'pan_right'
  ) {
    preferredSlug = 'dop_360_orbit_lock';
  } else if (
    targetShot.shot_type === 'over_shoulder' ||
    targetShot.shot_type === 'medium'
  ) {
    preferredSlug = 'dop_anamorphic_rack_push';
  }

  return (
    (preferredSlug ? getMotionBlueprintBySlug(preferredSlug, pool) : null) ??
    pool[0] ??
    null
  );
}

function OdinPromptDiffPanel({ diff }: { diff: OdinMakerPromotionDiff }) {
  return (
    <div className="space-y-2.5 rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[#191817]">
          <GitCompareArrows className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
          <span>Before vs. After Prompt Diff</span>
        </span>
        <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#57534E]">
          SHA {formatShortSha(diff.diffSha256)}
        </span>
      </div>

      {diff.diffSummary && (
        <p className="text-[11px] leading-relaxed text-[#57534E] break-words [overflow-wrap:anywhere]">
          {diff.diffSummary}
        </p>
      )}

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 min-w-0">
        <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-1 min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
            Before (Baseline)
          </p>
          <p className="text-xs leading-relaxed text-[#57534E] whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            {diff.beforePrompt}
          </p>
        </div>

        <div className="rounded-xl border border-[#3B6E5C]/30 bg-[#F6F4EF] p-3 space-y-1 min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#3B6E5C]">
            After (With Rune)
          </p>
          <p className="text-xs leading-relaxed text-[#191817] whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
            {diff.afterPrompt}
          </p>
        </div>
      </div>
    </div>
  );
}

interface OdinDirectoryRuneCardProps {
  rune: OdinKnowledgeRune;
  diffExpanded: boolean;
  mutatingAction: OdinDirectoryMutationAction | null;
  onToggleDiff: (runeId: string) => void;
  onPromote?: (rune: OdinKnowledgeRune, diff: OdinMakerPromotionDiff) => void;
  onRevert?: (rune: OdinKnowledgeRune) => void;
  onApproveOverride?: (rune: OdinKnowledgeRune) => void;
}

function OdinDirectoryRuneCard({
  rune,
  diffExpanded,
  mutatingAction,
  onToggleDiff,
  onPromote,
  onRevert,
  onApproveOverride,
}: OdinDirectoryRuneCardProps) {
  const diff = useMemo(() => buildMakerPromotionDiff(rune), [rune]);
  const passedCount = rune.golden_eval_report?.passedCount ?? (rune.golden_eval_passed ? 10 : 0);
  const totalCount = rune.golden_eval_report?.totalCount ?? 10;
  const safeCitations = useMemo(
    () =>
      (rune.source_citations ?? []).filter((citation) =>
        isSafeOdinCitationHttpsUrl(citation.uri)
      ),
    [rune.source_citations]
  );

  const isQuarantined = rune.status === 'quarantined';
  const canOverrideQuarantine = Boolean(
    onApproveOverride && rune.series_id && canManualOverrideQuarantinedRune(rune)
  );
  const isBusy = mutatingAction !== null;

  return (
    <article
      className={`rounded-2xl border p-4 space-y-3 min-w-0 shadow-[0_2px_10px_rgba(25,24,23,0.03)] ${
        isQuarantined
          ? 'border-[#C84B31]/35 bg-[#FBF1EE]/65'
          : 'border-[#E2DFD7] bg-[#FFFFFF]'
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
        <div className="space-y-1.5 min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                rune.golden_eval_passed && !isQuarantined
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#C84B31]/35 bg-[#FBF1EE] text-[#A63A22]'
              }`}
            >
              {rune.golden_eval_passed && !isQuarantined ? (
                <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
              )}
              <span>
                Golden Eval {passedCount}/{totalCount}
              </span>
            </span>

            <span className="inline-flex items-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
              {RUNE_TYPE_LABELS[rune.rune_type]}
            </span>

            <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
              {formatRuneEngineLabel(rune.target_engine)}
            </span>

            <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#57534E]">
              v{rune.version} · SHA {formatShortSha(rune.sha256_hash)}
            </span>
          </div>

          <h4 className="font-serif text-base font-medium text-[#191817] break-words [overflow-wrap:anywhere]">
            {rune.title}
          </h4>
        </div>

        <span className="shrink-0 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#191817]">
          Crowned {rune.crowned_count} / {rune.applied_count} takes
        </span>
      </div>

      {rune.medium_tags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {rune.medium_tags.map((tag) => (
            <span
              key={`${rune.id}-${tag}`}
              className="rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-2 py-0.5 text-[10px] font-semibold text-[#57534E]"
            >
              {MEDIUM_TAG_LABELS[tag]}
            </span>
          ))}
          {rune.aspect_ratios.map((ratio) => (
            <span
              key={`${rune.id}-ar-${ratio}`}
              className="rounded-md border border-[#E2DFD7] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#191817]"
            >
              {ratio}
            </span>
          ))}
        </div>
      )}

      {isQuarantined && rune.quarantine_reason && (
        <div className="rounded-xl border border-[#C84B31]/30 bg-[#FBF1EE] px-3 py-2 text-xs text-[#A63A22] break-words [overflow-wrap:anywhere]">
          <span className="font-semibold">Quarantine reason: </span>
          {rune.quarantine_reason}
        </div>
      )}

      {canOverrideQuarantine && (
        <p className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-xs leading-relaxed text-[#57534E] break-words [overflow-wrap:anywhere]">
          {MANUAL_OVERRIDE_NOTE}
        </p>
      )}

      {safeCitations.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {safeCitations.slice(0, 4).map((citation, idx) => (
            <a
              key={`${rune.id}-cite-${idx}`}
              href={citation.uri}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3 py-1.5 text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <span className="truncate max-w-[190px] sm:max-w-[260px]">
                {citation.title || 'Grounded Source'}
              </span>
              <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
            </a>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => onToggleDiff(rune.id)}
          aria-expanded={diffExpanded}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
        >
          <GitCompareArrows className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{diffExpanded ? 'Hide Prompt Diff' : 'Prompt Diff'}</span>
          {diffExpanded ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
        </button>

        {canOverrideQuarantine && onApproveOverride && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onApproveOverride(rune)}
            className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border border-[#C84B31]/40 bg-[#FFFFFF] px-4 py-2 text-left text-xs font-semibold text-[#A63A22] hover:bg-[#FBF1EE] disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
          >
            {mutatingAction === 'approve_quarantined_to_series' ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="break-words">
              Activate in Series Sandbox (Manual Override)
            </span>
          </button>
        )}

        {onPromote && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onPromote(rune, diff)}
            className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
          >
            {mutatingAction === 'promote_to_maker' ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="break-words">Approve for Account Directory</span>
          </button>
        )}

        {onRevert && (
          <button
            type="button"
            disabled={isBusy}
            onClick={() => onRevert(rune)}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/35 bg-[#FBF1EE] px-3.5 text-xs font-semibold text-[#A63A22] hover:bg-[#F9ECE8] disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
          >
            {mutatingAction === 'revert_quarantine' ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
            ) : (
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>Revert</span>
          </button>
        )}
      </div>

      {diffExpanded && <OdinPromptDiffPanel diff={diff} />}
    </article>
  );
}

export interface CleanCharacterNegativesSummary {
  removedClausesCount: number;
  savedAssetsCount: number;
  savedShotsCount: number;
}

type EyeOfOdinDrawerComponentProps = Omit<
  EyeOfOdinDrawerProps,
  'onCleanCharacterNegatives'
> & {
  onCleanCharacterNegatives?: (
    shotId: string
  ) => Promise<CleanCharacterNegativesSummary | void>;
};

export function EyeOfOdinDrawer({
  isOpen,
  seriesId,
  seriesSlug,
  seriesTitle,
  defaultAspectRatio,
  episodePlans,
  activeEpisodePlan,
  shotCards,
  worldAssets,
  canUseAdvancedForge,
  schema0005Applied,
  onClose,
  onAppendShots,
  onApplyPlatformRouting,
  onOpenByokVault,
  onOpenShotDialect,
  onSplitShot,
  onPatchShot,
  onCleanGlobalLookClimax,
  onCleanCharacterNegatives,
  onJumpToShotKeyframe,
  seriesGenres,
  activeRunes = [],
  seriesRunes = [],
  makerRunes = [],
  globalRunes = [],
  quarantinedRunes = [],
  auditLog = [],
  schema0016Applied = true,
  initialOdinTab,
  displayMode = 'drawer',
  onToggleDockMode,
  takes = [],
  finishingProfile = null,
  makerLevel = 1,
  isCurator = false,
  counselFocus = null,
  onClearCounselFocus,
  onSelectCounselShot,
  onExecuteCounselAction,
  onRefreshDirectory,
  onRuneLearned,
  motionBlueprints,
  matchedShotDna = [],
  onApplyMotionBlueprint,
}: EyeOfOdinDrawerComponentProps) {
  const isDocked = displayMode === 'docked';
  const currentPathname = usePathname() || '/forge';
  const handleOpenFieldGuide = useCallback(() => {
    onClose();
    window.dispatchEvent(new CustomEvent(GUIDE_OPEN_EVENT));
  }, [onClose]);
  const { wallet: sparkWallet } = useSparkWallet({ enabled: isOpen });

  const [activeTopTab, setActiveTopTab] = useState<OdinTopTabId>(
    initialOdinTab ?? 'counsel'
  );
  const [isCounselKeyboardCompact, setIsCounselKeyboardCompact] =
    useState<boolean>(false);
  const [isShortMobileViewport, setIsShortMobileViewport] =
    useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<OdinTabId>('continuity_watchdog');
  const [engineSource, setEngineSource] = useState<OdinEngineSource>('heuristic');
  const [deviceEntries, setDeviceEntries] = useState<DeviceByokEntry[]>([]);
  const [cloudConnections, setCloudConnections] = useState<ByokConnectionRecord[]>(
    []
  );
  const [routingPref, setRoutingPref] = useState<BifrostRoutingPreference>(
    'odin_auto_connected'
  );

  // Tab: Research & Learn state
  const [researchQuery, setResearchQuery] = useState('');
  const [researchEngine, setResearchEngine] =
    useState<ResearchEngineOption>('seedance');
  const [researchMedium, setResearchMedium] = useState<ResearchMediumOption>(() =>
    inferSeriesMediumTag({ seriesGenres, worldAssets })
  );
  const [runningResearch, setRunningResearch] = useState(false);
  const [researchResult, setResearchResult] =
    useState<OdinResearchApiResponse | null>(null);
  const [researchDiffOpen, setResearchDiffOpen] = useState(true);
  const [researchNotice, setResearchNotice] = useState<{
    tone: 'info' | 'success' | 'warning';
    text: string;
  } | null>(null);

  // Tab: Directory (Runes) state
  const [expandedDiffIds, setExpandedDiffIds] = useState<Record<string, boolean>>({});
  const [directoryActionKey, setDirectoryActionKey] = useState<{
    runeId: string;
    action: OdinDirectoryMutationAction;
  } | null>(null);
  const [refreshingDirectory, setRefreshingDirectory] = useState(false);
  const [directoryNotice, setDirectoryNotice] = useState<{
    tone: 'info' | 'success' | 'warning';
    text: string;
  } | null>(null);
  const [localRuneUpdates, setLocalRuneUpdates] = useState<
    Record<string, OdinKnowledgeRune>
  >({});
  const [localSchema0016Applied, setLocalSchema0016Applied] = useState<
    boolean | null
  >(null);

  const wasOpenRef = useRef(false);
  const userPickedMediumRef = useRef(false);
  const prevSeriesIdRef = useRef(seriesId);

  // Tab 1: Direct Scene state
  const [directorBrief, setDirectorBrief] = useState('');
  const [preferredPlatform, setPreferredPlatform] =
    useState<PreferredPlatformOption>('auto');
  const [shotCount, setShotCount] = useState<number>(
    canUseAdvancedForge ? 5 : 4
  );
  const [generatedShots, setGeneratedShots] = useState<ForgeShotDraft[]>([]);
  const [summoningBreakdown, setSummoningBreakdown] = useState(false);
  const [appendingShots, setAppendingShots] = useState(false);
  const [breakdownNotice, setBreakdownNotice] = useState<{
    tone: 'info' | 'success' | 'warning';
    text: string;
  } | null>(null);

  // Tab 2: Platform Router state
  const [auditingRouting, setAuditingRouting] = useState(false);
  const [applyingRouting, setApplyingRouting] = useState(false);
  const [routingNotice, setRoutingNotice] = useState<{
    tone: 'info' | 'success' | 'warning';
    text: string;
  } | null>(null);
  const [serverRoutingCache, setServerRoutingCache] = useState<{
    signature: string;
    recommendations: OdinShotPlatformRecommendation[];
    summaryHeadline?: string;
  } | null>(null);

  // Tab 3: Continuity Watchdog state
  const [auditingContinuity, setAuditingContinuity] = useState(false);
  const [applyingFixId, setApplyingFixId] = useState<string | null>(null);
  const [recentlySavedFix, setRecentlySavedFix] = useState<{
    id: string;
    badge: string;
  } | null>(null);
  const savedFixTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedBlueprintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const [cortexTargetShotId, setCortexTargetShotId] = useState<string>('');
  const [applyingBlueprint, setApplyingBlueprint] = useState(false);
  const [appliedBlueprintShotId, setAppliedBlueprintShotId] = useState<
    string | null
  >(null);
  const [blueprintNotice, setBlueprintNotice] = useState<string | null>(null);
  const [continuityNotice, setContinuityNotice] = useState<{
    tone: 'info' | 'success' | 'warning';
    text: string;
  } | null>(null);
  const [serverAuditCache, setServerAuditCache] = useState<{
    signature: string;
    score: number;
    issues: OdinContinuityIssue[];
    summaryHeadline?: string;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (savedFixTimerRef.current) {
        clearTimeout(savedFixTimerRef.current);
        savedFixTimerRef.current = null;
      }
      if (appliedBlueprintTimerRef.current) {
        clearTimeout(appliedBlueprintTimerRef.current);
        appliedBlueprintTimerRef.current = null;
      }
    };
  }, []);

  // Sync device & encrypted cloud BYOK provider flags client-side
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const syncConnectedProviders = async () => {
      if (!cancelled) {
        setDeviceEntries(readDeviceByokVault());
        setRoutingPref(readRoutingPref());
      }

      try {
        const response = await fetch('/api/maker/byok', {
          method: 'GET',
          cache: 'no-store',
        });
        if (!response.ok || cancelled) return;
        const payload = await readJsonSafe<{
          connections?: ByokConnectionRecord[];
        }>(response);
        if (cancelled || !Array.isArray(payload?.connections)) return;
        setCloudConnections(payload.connections);
      } catch (err) {
        console.warn('[EyeOfOdinDrawer] Non-fatal BYOK cloud sync warning:', err);
      }
    };

    const handleVaultSync = () => {
      void syncConnectedProviders();
    };

    void syncConnectedProviders();
    window.addEventListener(BYOK_UPDATED_EVENT, handleVaultSync);
    window.addEventListener('focus', handleVaultSync);

    return () => {
      cancelled = true;
      window.removeEventListener(BYOK_UPDATED_EVENT, handleVaultSync);
      window.removeEventListener('focus', handleVaultSync);
    };
  }, [isOpen]);

  // Sync top-level tab when drawer transitions closed -> open
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;
    if (justOpened) {
      setActiveTopTab(initialOdinTab ?? 'counsel');
    }
  }, [initialOdinTab, isOpen]);

  // Jump straight to Counsel tab when user triggers "Ask Odin" from desk
  useEffect(() => {
    if (isOpen && counselFocus) {
      setActiveTopTab('counsel');
    }
  }, [counselFocus, isOpen]);

  // Clear local session state when switching series; auto-detect medium until user picks one
  useEffect(() => {
    if (prevSeriesIdRef.current !== seriesId) {
      prevSeriesIdRef.current = seriesId;
      userPickedMediumRef.current = false;
      setLocalRuneUpdates({});
      setLocalSchema0016Applied(null);
      setResearchResult(null);
      setResearchNotice(null);
      setDirectoryNotice(null);
      setExpandedDiffIds({});
    }
    if (!userPickedMediumRef.current) {
      setResearchMedium(inferSeriesMediumTag({ seriesGenres, worldAssets }));
    }
  }, [seriesId, seriesGenres, worldAssets]);

  // Clamp shot count if user capability changes
  useEffect(() => {
    const maxAllowed = canUseAdvancedForge ? 8 : 6;
    setShotCount((prev) => Math.min(maxAllowed, Math.max(3, prev)));
  }, [canUseAdvancedForge]);

  // Track short mobile viewports (e.g. virtual keyboard open) in Counsel drawer mode
  useEffect(() => {
    if (!isOpen || isDocked || activeTopTab !== 'counsel') {
      setIsShortMobileViewport(false);
      setIsCounselKeyboardCompact(false);
      return;
    }

    const syncViewportHeight = () => {
      const vv = window.visualViewport;
      const vh = vv ? vv.height : window.innerHeight;
      setIsShortMobileViewport(vh > 0 && vh < 500);
    };

    syncViewportHeight();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', syncViewportHeight);
    window.addEventListener('resize', syncViewportHeight);
    return () => {
      vv?.removeEventListener('resize', syncViewportHeight);
      window.removeEventListener('resize', syncViewportHeight);
    };
  }, [activeTopTab, isDocked, isOpen]);

  // Body scroll lock & Escape key handler (floating drawer mode only)
  useEffect(() => {
    if (!isOpen || isDocked) return;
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
  }, [isDocked, isOpen, onClose]);

  const assetById = useMemo(
    () => new Map<string, ForgeWorldAsset>(worldAssets.map((a) => [a.id, a])),
    [worldAssets]
  );

  const scopedShots = useMemo(() => {
    const filtered = activeEpisodePlan
      ? shotCards.filter((s) => s.episode_plan_id === activeEpisodePlan.id)
      : shotCards;
    return filtered.slice().sort((a, b) => a.shot_number - b.shot_number);
  }, [activeEpisodePlan, shotCards]);

  const isAnimeSeries = useMemo(
    () => isAnimeMediumFromGenres(seriesGenres, worldAssets),
    [seriesGenres, worldAssets]
  );

  const cortexMotionCatalog = useMemo<ReadonlyArray<OdinMotionBlueprint>>(
    () =>
      motionBlueprints && motionBlueprints.length > 0
        ? motionBlueprints
        : BUILTIN_ODIN_MOTION_BLUEPRINTS,
    [motionBlueprints]
  );

  const cortexTargetShot = useMemo(() => {
    if (scopedShots.length === 0) return null;
    if (cortexTargetShotId) {
      const matched = scopedShots.find((s) => s.id === cortexTargetShotId);
      if (matched) return matched;
    }
    return scopedShots[0];
  }, [cortexTargetShotId, scopedShots]);

  const recommendedBlueprint = useMemo(
    () =>
      pickRecommendedMotionBlueprint({
        catalog: cortexMotionCatalog,
        targetShot: cortexTargetShot,
        isAnime: isAnimeSeries,
      }),
    [cortexMotionCatalog, cortexTargetShot, isAnimeSeries]
  );

  const activeCortexShotDna = useMemo(
    () =>
      matchedShotDna.filter((entry) => entry.status === 'active').slice(0, 3),
    [matchedShotDna]
  );

  const handleApplyRecommendedBlueprint = useCallback(async () => {
    if (!cortexTargetShot || !recommendedBlueprint || !onApplyMotionBlueprint) {
      return;
    }
    setApplyingBlueprint(true);
    setBlueprintNotice(null);
    try {
      await onApplyMotionBlueprint(
        cortexTargetShot.id,
        recommendedBlueprint.slug,
        recommendedBlueprint.recommendedTempo
      );
      setAppliedBlueprintShotId(cortexTargetShot.id);
      if (appliedBlueprintTimerRef.current) {
        clearTimeout(appliedBlueprintTimerRef.current);
      }
      appliedBlueprintTimerRef.current = setTimeout(() => {
        setAppliedBlueprintShotId(null);
        appliedBlueprintTimerRef.current = null;
      }, 2600);
    } catch (err) {
      console.warn('[EyeOfOdinDrawer] Failed to apply motion blueprint:', err);
      setBlueprintNotice(
        err instanceof Error
          ? err.message
          : 'Unable to apply this motion rig right now. Please try again.'
      );
    } finally {
      setApplyingBlueprint(false);
    }
  }, [cortexTargetShot, onApplyMotionBlueprint, recommendedBlueprint]);

  const workspaceSignature = useMemo(
    () =>
      JSON.stringify({
        epId: activeEpisodePlan?.id ?? 'all',
        shots: scopedShots.map((s) => ({
          id: s.id,
          n: s.shot_number,
          st: s.shot_type,
          tm: s.target_model,
          vp: s.visual_prompt,
          dl: s.dialogue_line,
          dm: s.dialogue_delivery_mode ?? 'lip_sync',
          pd: s.prompt_density_mode ?? 'auto',
          cm: s.camera_motion,
          ar: s.aspect_ratio,
          d: s.duration_seconds,
          np: s.negative_prompt,
          ff: s.first_frame_url,
          lf: s.last_frame_url,
          lp: s.links_from_prev_end_frame,
          csm: s.character_state_map,
          wv: s.wardrobe_variant_label,
          sfx: s.sfx_ambient_note,
          ch: s.character_asset_ids,
          loc: s.location_asset_id,
          lens: s.lens_asset_id,
        })),
        assets: worldAssets.map(
          (a) => `${a.id}:${a.updated_at}:${a.negative_prompt}:${a.visual_prompt}`
        ),
      }),
    [activeEpisodePlan?.id, scopedShots, worldAssets]
  );

  const effectiveSchema0016Applied =
    localSchema0016Applied ?? schema0016Applied;

  const hasGeminiByokKey = useMemo(
    () =>
      deviceEntries.some(
        (entry) =>
          entry.provider === 'gemini_veo' && entry.apiKey.trim().length > 0
      ),
    [deviceEntries]
  );

  const mergedDirectory = useMemo(() => {
    const byId = new Map<string, OdinKnowledgeRune>();
    const seed = (list: ReadonlyArray<OdinKnowledgeRune>) => {
      for (const rune of list) {
        byId.set(rune.id, rune);
      }
    };
    seed(globalRunes);
    seed(makerRunes);
    seed(seriesRunes);
    seed(quarantinedRunes);

    for (const localRune of Object.values(localRuneUpdates)) {
      const existing = byId.get(localRune.id);
      if (!existing) {
        byId.set(localRune.id, localRune);
        continue;
      }
      const existingTime = Date.parse(existing.updated_at) || 0;
      const localTime = Date.parse(localRune.updated_at) || 0;
      if (localTime >= existingTime) {
        byId.set(localRune.id, localRune);
      }
    }

    const nextSeries: OdinKnowledgeRune[] = [];
    const nextMaker: OdinKnowledgeRune[] = [];
    const nextGlobal: OdinKnowledgeRune[] = [];
    const nextQuarantined: OdinKnowledgeRune[] = [];

    for (const rune of byId.values()) {
      if (rune.status === 'quarantined') {
        nextQuarantined.push(rune);
      } else if (rune.status === 'active') {
        if (rune.scope === 'series') nextSeries.push(rune);
        else if (rune.scope === 'maker') nextMaker.push(rune);
        else if (rune.scope === 'global') nextGlobal.push(rune);
      }
    }

    const activeMap = new Map<string, OdinKnowledgeRune>();
    for (const rune of activeRunes) {
      if (rune.status === 'active') activeMap.set(rune.id, rune);
    }
    for (const localRune of Object.values(localRuneUpdates)) {
      if (localRune.status === 'active') {
        const existing = activeMap.get(localRune.id);
        const existingTime = existing ? Date.parse(existing.updated_at) || 0 : -1;
        const localTime = Date.parse(localRune.updated_at) || 0;
        if (localTime >= existingTime) {
          activeMap.set(localRune.id, localRune);
        }
      } else {
        activeMap.delete(localRune.id);
      }
    }
    for (const rune of [...nextSeries, ...nextMaker, ...nextGlobal]) {
      if (!activeMap.has(rune.id)) {
        activeMap.set(rune.id, rune);
      }
    }

    return {
      seriesRunes: nextSeries,
      makerRunes: nextMaker,
      globalRunes: nextGlobal,
      quarantinedRunes: nextQuarantined,
      effectiveActiveRunes: Array.from(activeMap.values()),
    };
  }, [
    activeRunes,
    globalRunes,
    localRuneUpdates,
    makerRunes,
    quarantinedRunes,
    seriesRunes,
  ]);

  const activeSeriesRuneCount = useMemo(() => {
    if (mergedDirectory.seriesRunes.length > 0) {
      return mergedDirectory.seriesRunes.length;
    }
    return mergedDirectory.effectiveActiveRunes.filter(
      (rune) => rune.scope === 'series' && rune.status === 'active'
    ).length;
  }, [mergedDirectory.effectiveActiveRunes, mergedDirectory.seriesRunes.length]);

  const liveAudit = useMemo(
    () =>
      auditWorkspaceContinuity({
        episodePlans,
        activeEpisodePlan,
        shotCards,
        worldAssets,
        activeRunes: mergedDirectory.effectiveActiveRunes,
        seriesGenres,
      }),
    [
      activeEpisodePlan,
      episodePlans,
      mergedDirectory.effectiveActiveRunes,
      seriesGenres,
      shotCards,
      worldAssets,
    ]
  );

  const activeAudit = useMemo(() => {
    if (
      serverAuditCache &&
      serverAuditCache.signature ===
        `${workspaceSignature}::runes:${mergedDirectory.effectiveActiveRunes
          .map((rune) => `${rune.id}:${rune.version}:${rune.status}`)
          .join('|')}`
    ) {
      return {
        score: serverAuditCache.score,
        issues: serverAuditCache.issues,
        summaryHeadline: serverAuditCache.summaryHeadline ?? null,
        isFromServer: true,
      };
    }
    return {
      score: liveAudit.score,
      issues: liveAudit.issues,
      summaryHeadline: null,
      isFromServer: false,
    };
  }, [
    liveAudit,
    mergedDirectory.effectiveActiveRunes,
    serverAuditCache,
    workspaceSignature,
  ]);

  const engineStates = useMemo(
    () =>
      resolveEffectiveEngineConnections({
        deviceEntries,
        connections: cloudConnections,
      }),
    [cloudConnections, deviceEntries]
  );

  const connectedProviders = useMemo(() => {
    const merged = new Set<ByokProviderSlug>();
    for (const entry of deviceEntries) {
      if (entry.apiKey.trim().length > 0) {
        merged.add(entry.provider);
      }
    }
    for (const conn of cloudConnections) {
      if (conn.is_active) {
        merged.add(conn.provider);
      }
    }
    return Array.from(merged);
  }, [cloudConnections, deviceEntries]);

  const connectedPlatformSlugs = useMemo(() => {
    const set = new Set<VideoPlatformSlug>();
    for (const slug of Object.keys(engineStates) as VideoPlatformSlug[]) {
      if (engineStates[slug]?.isReady) {
        set.add(slug);
      }
    }
    return set;
  }, [engineStates]);

  const localRoutingRows = useMemo(() => {
    return scopedShots.map((shot) => {
      const chars = shot.character_asset_ids
        .map((id) => assetById.get(id))
        .filter((asset): asset is ForgeWorldAsset => Boolean(asset));
      const loc = shot.location_asset_id
        ? assetById.get(shot.location_asset_id) ?? null
        : null;
      const lens = shot.lens_asset_id
        ? assetById.get(shot.lens_asset_id) ?? null
        : null;
      const connectedRec = recommendConnectedEngineForShot(
        shot,
        connectedPlatformSlugs,
        routingPref,
        { characters: chars, location: loc, lensLut: lens }
      );
      const ranked = rankAllPlatformsForShot(shot, chars, loc, lens);
      return {
        shot,
        rec: connectedRec.effectiveRecommendation,
        isConnectedReady: connectedRec.isConnectedReady,
        ranked,
      };
    });
  }, [assetById, connectedPlatformSlugs, routingPref, scopedShots]);

  const activeRoutingRows = useMemo(() => {
    const serverMatched =
      serverRoutingCache && serverRoutingCache.signature === workspaceSignature
        ? serverRoutingCache.recommendations
        : null;

    return localRoutingRows.map((row) => {
      if (!serverMatched) return row;
      const match =
        serverMatched.find((r) => r.shotId && r.shotId === row.shot.id) ??
        serverMatched.find(
          (r) =>
            typeof r.shotNumber === 'number' &&
            r.shotNumber === row.shot.shot_number
        );
      return match
        ? {
            ...row,
            rec: match,
            isConnectedReady: connectedPlatformSlugs.has(
              match.recommendedPlatform
            ),
          }
        : row;
    });
  }, [connectedPlatformSlugs, localRoutingRows, serverRoutingCache, workspaceSignature]);

  const routingSummary = useMemo(() => {
    let totalBudgetUsd = 0;
    let totalDurationSec = 0;
    const platformCounts: Partial<Record<OdinPlatformSlug, number>> = {};

    for (const row of activeRoutingRows) {
      totalBudgetUsd += row.rec.estimatedCostUsd;
      totalDurationSec += Number(row.shot.duration_seconds) || 0;
      const slug = row.rec.recommendedPlatform;
      platformCounts[slug] = (platformCounts[slug] ?? 0) + 1;
    }

    return {
      totalBudgetUsd: Number(totalBudgetUsd.toFixed(2)),
      totalDurationSec: Number(totalDurationSec.toFixed(1)),
      platformCounts,
    };
  }, [activeRoutingRows]);

  const sortedAuditIssues = useMemo(() => {
    return activeAudit.issues.slice().sort((a, b) => {
      const aSemantic = a.ruleCode ? 0 : 1;
      const bSemantic = b.ruleCode ? 0 : 1;
      if (aSemantic !== bSemantic) return aSemantic - bSemantic;
      return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    });
  }, [activeAudit.issues]);

  const issueCounts = useMemo(() => {
    let high = 0;
    let medium = 0;
    let tip = 0;
    for (const issue of activeAudit.issues) {
      if (issue.severity === 'high') high += 1;
      else if (issue.severity === 'medium') medium += 1;
      else tip += 1;
    }
    return { high, medium, tip };
  }, [activeAudit.issues]);

  const handleLoadActiveBeat = useCallback(() => {
    if (!activeEpisodePlan) {
      setBreakdownNotice({
        tone: 'warning',
        text: 'Select or create an episode plan in Arc (Season Beat Board) first.',
      });
      return;
    }
    setDirectorBrief(buildBeatBriefFromEpisode(activeEpisodePlan));
    setBreakdownNotice({
      tone: 'info',
      text: `Loaded ${formatEpisodeCode(activeEpisodePlan)} ("${activeEpisodePlan.title}") into the Director Brief.`,
    });
  }, [activeEpisodePlan]);

  const handleSummonBreakdown = useCallback(async () => {
    const cleanBrief = directorBrief.trim();
    if (!cleanBrief && !activeEpisodePlan) {
      setBreakdownNotice({
        tone: 'warning',
        text: 'Enter a scene brief or load an active episode beat before summoning Odin.',
      });
      return;
    }

    const effectiveBrief =
      cleanBrief ||
      (activeEpisodePlan ? buildBeatBriefFromEpisode(activeEpisodePlan) : '');
    if (!cleanBrief && effectiveBrief) {
      setDirectorBrief(effectiveBrief);
    }

    setSummoningBreakdown(true);
    setBreakdownNotice(null);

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
          seriesTitle,
          directiveMode: 'scene_expansion',
          episodePlanId: activeEpisodePlan?.id ?? null,
          episodePlan: activeEpisodePlan,
          directorBrief: effectiveBrief,
          preferredPlatform,
          maxShots: shotCount,
          defaultAspectRatio,
          episodePlans,
          shotCards,
          worldAssets,
        }),
      });

      const payload = await readJsonSafe<OdinDirectiveResponse>(response);

      if (
        response.ok &&
        payload?.ok &&
        Array.isArray(payload.generatedShots) &&
        payload.generatedShots.length > 0
      ) {
        const normalizedDrafts = payload.generatedShots.map((draft) => ({
          ...draft,
          target_model: platformSlugToTargetModelLabel(
            normalizeTargetModelToPlatformSlug(draft.target_model)
          ),
        }));
        setGeneratedShots(normalizedDrafts);
        setEngineSource(payload.engineSource);
        setBreakdownNotice({
          tone: 'success',
          text:
            payload.notice?.trim() ||
            payload.summaryHeadline ||
            `Prepared ${normalizedDrafts.length} shots for ${activeEpisodePlan ? formatEpisodeCode(activeEpisodePlan) : 'sequence'}.`,
        });
        return;
      }

      throw new Error(
        payload?.notice ||
          `Server Odin breakdown unavailable (HTTP ${response.status}).`
      );
    } catch (err) {
      console.warn(
        '[EyeOfOdinDrawer] Falling back to deterministic scene expansion:',
        err
      );
      const fallbackDrafts = expandDirectiveToShotDraftsHeuristic({
        directorBrief: effectiveBrief,
        episodePlan: activeEpisodePlan,
        worldAssets,
        maxShots: shotCount,
        defaultAspectRatio,
        preferredPlatform:
          preferredPlatform === 'auto'
            ? 'auto'
            : platformSlugToTargetModelLabel(preferredPlatform),
      });
      setGeneratedShots(fallbackDrafts);
      setEngineSource('heuristic');
      setBreakdownNotice({
        tone: 'info',
        text: `Compiled ${fallbackDrafts.length} deterministic shots locally with World Vault locks.`,
      });
    } finally {
      setSummoningBreakdown(false);
    }
  }, [
    activeEpisodePlan,
    defaultAspectRatio,
    directorBrief,
    episodePlans,
    preferredPlatform,
    seriesId,
    seriesSlug,
    seriesTitle,
    shotCards,
    shotCount,
    worldAssets,
  ]);

  const handleAppendGeneratedShots = useCallback(async () => {
    if (!activeEpisodePlan) {
      setBreakdownNotice({
        tone: 'warning',
        text: 'Select an active episode plan in Arc before appending shots.',
      });
      return;
    }
    if (generatedShots.length === 0) return;

    setAppendingShots(true);
    setBreakdownNotice(null);
    try {
      await onAppendShots(activeEpisodePlan.id, generatedShots);
      const count = generatedShots.length;
      setGeneratedShots([]);
      setBreakdownNotice({
        tone: 'success',
        text: `Appended ${count} Odin-directed shots to ${formatEpisodeCode(activeEpisodePlan)} in Shot Sequencer.`,
      });
    } catch (err) {
      console.error('[EyeOfOdinDrawer] Failed appending generated shots:', err);
      setBreakdownNotice({
        tone: 'warning',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to append shots right now. Please retry.',
      });
    } finally {
      setAppendingShots(false);
    }
  }, [activeEpisodePlan, generatedShots, onAppendShots]);

  const handleRunApiRoutingAudit = useCallback(async () => {
    if (scopedShots.length === 0) {
      setRoutingNotice({
        tone: 'warning',
        text: 'Add at least one shot card in Shots to run Cross-Platform Routing.',
      });
      return;
    }

    setAuditingRouting(true);
    setRoutingNotice(null);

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
          seriesTitle,
          directiveMode: 'platform_routing',
          episodePlanId: activeEpisodePlan?.id ?? null,
          episodePlan: activeEpisodePlan,
          defaultAspectRatio,
          episodePlans,
          shotCards: scopedShots,
          worldAssets,
        }),
      });

      const payload = await readJsonSafe<OdinDirectiveResponse>(response);

      if (
        response.ok &&
        payload?.ok &&
        Array.isArray(payload.recommendations)
      ) {
        setEngineSource(payload.engineSource);
        setServerRoutingCache({
          signature: workspaceSignature,
          recommendations: payload.recommendations,
          summaryHeadline: payload.summaryHeadline,
        });
        setRoutingNotice({
          tone: 'success',
          text:
            payload.summaryHeadline ||
            `Smart Odin routing completed for ${scopedShots.length} shots.`,
        });
        return;
      }

      throw new Error(
        payload?.notice ||
          `Server routing audit unavailable (HTTP ${response.status}).`
      );
    } catch (err) {
      console.warn(
        '[EyeOfOdinDrawer] Falling back to local deterministic platform router:',
        err
      );
      setEngineSource('heuristic');
      setRoutingNotice({
        tone: 'info',
        text: 'Showing instant deterministic platform routing computed from shot motion, dialogue, and World Vault anchors.',
      });
    } finally {
      setAuditingRouting(false);
    }
  }, [
    activeEpisodePlan,
    defaultAspectRatio,
    episodePlans,
    scopedShots,
    seriesId,
    seriesSlug,
    seriesTitle,
    worldAssets,
    workspaceSignature,
  ]);

  const handleApplyAllPlatformRouting = useCallback(async () => {
    if (activeRoutingRows.length === 0) return;

    const updatesByShotId: Record<string, string> = {};
    for (const row of activeRoutingRows) {
      updatesByShotId[row.shot.id] = row.rec.targetModelLabel;
    }

    setApplyingRouting(true);
    setRoutingNotice(null);
    try {
      await onApplyPlatformRouting(updatesByShotId);
      setRoutingNotice({
        tone: 'success',
        text: `Applied Eye of Odin platform routing across ${activeRoutingRows.length} shot${activeRoutingRows.length === 1 ? '' : 's'}.`,
      });
    } catch (err) {
      console.error('[EyeOfOdinDrawer] Failed applying platform routing:', err);
      setRoutingNotice({
        tone: 'warning',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to update shot target models. Please retry.',
      });
    } finally {
      setApplyingRouting(false);
    }
  }, [activeRoutingRows, onApplyPlatformRouting]);

  const handleRunDeepContinuityAudit = useCallback(async () => {
    setAuditingContinuity(true);
    setContinuityNotice(null);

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
          seriesTitle,
          directiveMode: 'continuity_audit',
          episodePlanId: activeEpisodePlan?.id ?? null,
          episodePlan: activeEpisodePlan,
          defaultAspectRatio,
          episodePlans,
          shotCards,
          worldAssets,
        }),
      });

      const payload = await readJsonSafe<OdinDirectiveResponse>(response);

      if (
        response.ok &&
        payload?.ok &&
        typeof payload.continuityScore === 'number' &&
        Array.isArray(payload.issues)
      ) {
        setEngineSource(payload.engineSource);
        setServerAuditCache({
          signature: `${workspaceSignature}::runes:${mergedDirectory.effectiveActiveRunes
            .map((rune) => `${rune.id}:${rune.version}:${rune.status}`)
            .join('|')}`,
          score: payload.continuityScore,
          issues: payload.issues,
          summaryHeadline: payload.summaryHeadline,
        });
        setContinuityNotice({
          tone: 'success',
          text:
            payload.summaryHeadline ||
            `Deep Odin audit complete — ${payload.continuityScore}/100 readiness.`,
        });
        return;
      }

      throw new Error(
        payload?.notice ||
          `Server continuity audit unavailable (HTTP ${response.status}).`
      );
    } catch (err) {
      console.warn(
        '[EyeOfOdinDrawer] Falling back to live deterministic continuity audit:',
        err
      );
      setEngineSource('heuristic');
      setContinuityNotice({
        tone: 'info',
        text: 'Using live deterministic Continuity Watchdog across World Vault & Sequencer.',
      });
    } finally {
      setAuditingContinuity(false);
    }
  }, [
    activeEpisodePlan,
    defaultAspectRatio,
    episodePlans,
    mergedDirectory.effectiveActiveRunes,
    seriesId,
    seriesSlug,
    seriesTitle,
    shotCards,
    worldAssets,
    workspaceSignature,
  ]);

  const markFixSaved = useCallback((issueId: string, badge: string) => {
    setServerAuditCache(null);
    setRecentlySavedFix({ id: issueId, badge });
    if (savedFixTimerRef.current) {
      clearTimeout(savedFixTimerRef.current);
    }
    savedFixTimerRef.current = setTimeout(() => {
      setRecentlySavedFix((prev) => (prev?.id === issueId ? null : prev));
      savedFixTimerRef.current = null;
    }, 3200);
  }, []);

  const handleApplyIssueFix = useCallback(
    async (issue: OdinContinuityIssue) => {
      if (applyingFixId) return;

      if (issue.autoFixKind === 'generate_keyframe') {
        if (!issue.shotId || !onJumpToShotKeyframe) return;
        onJumpToShotKeyframe(issue.shotId);
        setContinuityNotice({
          tone: 'success',
          text: 'Opened shot keyframe controls so you can generate a start keyframe.',
        });
        return;
      }

      setApplyingFixId(issue.id);
      setContinuityNotice(null);

      try {
        if (issue.autoFixKind === 'split_shot') {
          if (!issue.shotId || !onSplitShot) return;
          await onSplitShot(issue.shotId);
          markFixSaved(issue.id, 'Split & Saved');
          setContinuityNotice({
            tone: 'success',
            text: 'Split shot into A + B inside Shot Sequencer.',
          });
          return;
        }

        if (issue.autoFixKind === 'switch_3q_profile') {
          if (!issue.shotId || !onPatchShot) return;
          await onPatchShot(issue.shotId, { shot_type: 'medium' });
          markFixSaved(issue.id, 'Applied & Saved');
          setContinuityNotice({
            tone: 'success',
            text: 'Switched shot framing to 3/4 Profile Two-Shot (Medium).',
          });
          return;
        }

        if (issue.autoFixKind === 'scrub_look_climax') {
          if (!issue.targetAssetId || !onCleanGlobalLookClimax) return;
          await onCleanGlobalLookClimax(issue.targetAssetId);
          markFixSaved(issue.id, 'Cleaned & Saved');
          setContinuityNotice({
            tone: 'success',
            text: 'Cleaned climax tokens from the Global Look preset.',
          });
          return;
        }

        if (issue.autoFixKind === 'clean_char_negatives') {
          if (!issue.shotId || !onCleanCharacterNegatives) return;
          const summary = await onCleanCharacterNegatives(issue.shotId);
          markFixSaved(issue.id, 'Cleaned & Saved');
          setContinuityNotice({
            tone: 'success',
            text:
              summary && summary.removedClausesCount > 0
                ? `Cleaned & Saved — removed ${summary.removedClausesCount} colliding clause(s) across ${summary.savedAssetsCount} character sheet(s) & ${summary.savedShotsCount} shot(s).`
                : summary && summary.removedClausesCount === 0
                  ? 'Cleaned & Saved — no colliding negative clauses remained.'
                  : 'Cleaned & Saved conflicting negative clauses across character sheets and shots.',
          });
          return;
        }
      } catch (err) {
        console.error('[EyeOfOdinDrawer] Continuity remediation failed:', err);
        setContinuityNotice({
          tone: 'warning',
          text:
            err instanceof Error
              ? err.message
              : 'Unable to apply this continuity fix right now. Please retry.',
        });
      } finally {
        setApplyingFixId(null);
      }
    },
    [
      applyingFixId,
      markFixSaved,
      onCleanCharacterNegatives,
      onCleanGlobalLookClimax,
      onJumpToShotKeyframe,
      onPatchShot,
      onSplitShot,
    ]
  );

  const handleToggleDiff = useCallback((runeId: string) => {
    setExpandedDiffIds((prev) => ({
      ...prev,
      [runeId]: !prev[runeId],
    }));
  }, []);

  const handleRefreshDirectoryClick = useCallback(async () => {
    if (!onRefreshDirectory || refreshingDirectory) return;
    setRefreshingDirectory(true);
    setDirectoryNotice(null);
    try {
      await onRefreshDirectory();
      setDirectoryNotice({
        tone: 'success',
        text: 'Refreshed Eye of Odin Rune Directory.',
      });
    } catch (err) {
      console.warn('[EyeOfOdinDrawer] Directory refresh failed:', err);
      setDirectoryNotice({
        tone: 'warning',
        text:
          err instanceof Error
            ? err.message
            : 'Unable to refresh the Rune Directory right now.',
      });
    } finally {
      setRefreshingDirectory(false);
    }
  }, [onRefreshDirectory, refreshingDirectory]);

  const handleRunResearch = useCallback(
    async (options?: { forceRefresh?: boolean }) => {
      const cleanQuery = researchQuery.trim();
      if (!cleanQuery) {
        setResearchNotice({
          tone: 'warning',
          text: 'Enter a cinematography, pacing, or engine question before starting grounded research.',
        });
        return;
      }

      const forceRefresh = options?.forceRefresh === true;
      setRunningResearch(true);
      setResearchNotice(null);

      try {
        const latestVault = readDeviceByokVault();
        const geminiEntry = latestVault.find(
          (entry) =>
            entry.provider === 'gemini_veo' && entry.apiKey.trim().length > 0
        );
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        // Omit billingMode when no device-local key exists so the server auto-resolves
        // encrypted cloud BYOK keys at $0 before falling back to Spark Credits.
        if (geminiEntry) {
          headers['x-ff-byok-provider'] = 'gemini_veo';
          headers['x-ff-byok-key'] = geminiEntry.apiKey.trim();
        }

        const response = await fetch('/api/forge/odin/research', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            seriesId,
            seriesSlug,
            seriesTitle,
            query: cleanQuery,
            targetEngine: researchEngine,
            mediumTag: researchMedium,
            ...(forceRefresh ? { forceRefresh: true } : {}),
            ...(geminiEntry ? { billingMode: 'byok' as const } : {}),
          }),
        });

        const payload = await readJsonSafe<OdinResearchApiResponse>(response);

        if (!response.ok || !payload?.ok) {
          const message =
            typeof payload?.error === 'string' && payload.error.trim()
              ? payload.error.trim()
              : `Grounded research could not complete right now (HTTP ${response.status}).`;
          setResearchNotice({
            tone: 'warning',
            text: message,
          });
          return;
        }

        setResearchResult(payload);
        setResearchDiffOpen(true);

        if (payload.schema0016Applied === false) {
          setLocalSchema0016Applied(false);
        }

        if (payload.rune) {
          const learnedRune = payload.rune;
          setLocalRuneUpdates((prev) => ({
            ...prev,
            [learnedRune.id]: learnedRune,
          }));
        }

        setResearchNotice({
          tone:
            payload.cacheHit === true
              ? 'success'
              : payload.gateReport?.placement.status === 'quarantined' ||
                  payload.rune?.status === 'quarantined'
                ? 'warning'
                : 'success',
          text:
            payload.cacheHit === true
              ? payload.message?.trim() ||
                'Already learned in your Odin Directory — 0 ⚡ charged.'
              : payload.rune?.status === 'active'
                ? 'Grounded research complete — Rune passed 5-Gate checks and auto-activated in this series sandbox.'
                : payload.rune?.status === 'quarantined'
                  ? 'Research complete — candidate Rune was placed in quarantine after failing one or more gates.'
                  : 'Grounded research complete.',
        });

        dispatchSparkWalletUpdated();
        onRuneLearned?.();
        if (onRefreshDirectory) {
          try {
            await onRefreshDirectory();
          } catch (refreshErr) {
            console.warn(
              '[EyeOfOdinDrawer] Post-research directory refresh warning:',
              refreshErr
            );
          }
        }
      } catch (err) {
        console.warn('[EyeOfOdinDrawer] Research request failed:', err);
        setResearchNotice({
          tone: 'warning',
          text:
            err instanceof Error
              ? err.message
              : 'Unable to reach grounded research service right now. Please try again.',
        });
      } finally {
        setRunningResearch(false);
      }
    },
    [
      onRefreshDirectory,
      onRuneLearned,
      researchEngine,
      researchMedium,
      researchQuery,
      seriesId,
      seriesSlug,
      seriesTitle,
    ]
  );

  const handleDirectoryAction = useCallback(
    async (
      rune: OdinKnowledgeRune,
      action: OdinDirectoryMutationAction,
      confirmedDiffSha256?: string,
      surface: 'research' | 'directory' = 'directory'
    ) => {
      if (directoryActionKey) return;
      setDirectoryActionKey({ runeId: rune.id, action });
      if (surface === 'research') {
        setResearchNotice(null);
      } else {
        setDirectoryNotice(null);
      }

      try {
        const computedSha =
          confirmedDiffSha256 || buildMakerPromotionDiff(rune).diffSha256;

        const bodyPayload =
          action === 'promote_to_maker'
            ? {
                action: 'promote_to_maker',
                runeId: rune.id,
                confirmedDiffSha256: computedSha,
                seriesId,
              }
            : action === 'approve_quarantined_to_series'
              ? {
                  action: 'approve_quarantined_to_series',
                  runeId: rune.id,
                  seriesId,
                }
              : {
                  action: 'revert_quarantine',
                  runeId: rune.id,
                  seriesId,
                };

        const response = await fetch('/api/forge/odin/directory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload),
        });

        const payload = await readJsonSafe<DirectoryActionResponse>(response);

        if (!response.ok || !payload?.ok) {
          const message =
            typeof payload?.error === 'string' && payload.error.trim()
              ? payload.error.trim()
              : action === 'promote_to_maker'
                ? 'Unable to promote Rune to your account directory right now.'
                : action === 'approve_quarantined_to_series'
                  ? 'Unable to activate this quarantined Rune in the series sandbox right now.'
                  : 'Unable to quarantine Rune right now.';
          if (surface === 'research') {
            setResearchNotice({ tone: 'warning', text: message });
          } else {
            setDirectoryNotice({ tone: 'warning', text: message });
          }
          return;
        }

        if (payload.schema0016Applied === false) {
          setLocalSchema0016Applied(false);
        }

        const nextRune: OdinKnowledgeRune = payload.rune ?? {
          ...rune,
          scope:
            action === 'promote_to_maker'
              ? 'maker'
              : action === 'approve_quarantined_to_series'
                ? 'series'
                : rune.scope,
          status: action === 'revert_quarantine' ? 'quarantined' : 'active',
          quarantine_reason:
            action === 'revert_quarantine'
              ? 'Manually reverted to quarantine by creator.'
              : null,
          updated_at: new Date().toISOString(),
        };

        setLocalRuneUpdates((prev) => ({
          ...prev,
          [nextRune.id]: nextRune,
        }));

        setResearchResult((prev) =>
          prev && prev.rune?.id === nextRune.id
            ? {
                ...prev,
                rune: nextRune,
                ...(prev.gateReport && action === 'approve_quarantined_to_series'
                  ? {
                      gateReport: {
                        ...prev.gateReport,
                        placement: {
                          ...prev.gateReport.placement,
                          scope: nextRune.scope,
                          status: nextRune.status,
                          quarantineReason: nextRune.quarantine_reason,
                        },
                      },
                    }
                  : {}),
              }
            : prev
        );

        const successMessage =
          payload.message?.trim() ||
          (action === 'promote_to_maker'
            ? `Promoted "${nextRune.title}" to My Account Directory (all shows).`
            : action === 'approve_quarantined_to_series'
              ? `Activated "${nextRune.title}" in this series sandbox (manual override).`
              : `Moved "${nextRune.title}" to quarantine.`);

        if (surface === 'research') {
          setResearchNotice({ tone: 'success', text: successMessage });
        } else {
          setDirectoryNotice({ tone: 'success', text: successMessage });
        }

        if (action === 'approve_quarantined_to_series') {
          onRuneLearned?.();
        }

        if (onRefreshDirectory) {
          try {
            await onRefreshDirectory();
          } catch (refreshErr) {
            console.warn(
              '[EyeOfOdinDrawer] Post-action directory refresh warning:',
              refreshErr
            );
          }
        }
      } catch (err) {
        console.warn('[EyeOfOdinDrawer] Directory action failed:', err);
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to update Rune status right now.';
        if (surface === 'research') {
          setResearchNotice({ tone: 'warning', text: message });
        } else {
          setDirectoryNotice({ tone: 'warning', text: message });
        }
      } finally {
        setDirectoryActionKey(null);
      }
    },
    [directoryActionKey, onRefreshDirectory, onRuneLearned, seriesId]
  );

  if (!isOpen) {
    return null;
  }

  const enginePill = resolveEnginePill(engineSource);
  const scorePalette = resolveScoreColors(activeAudit.score);
  const shotCountChoices = canUseAdvancedForge
    ? [3, 4, 5, 6, 7, 8]
    : [3, 4, 5, 6];
  const activeEpisodeLabel = activeEpisodePlan
    ? `${formatEpisodeCode(activeEpisodePlan)} · ${activeEpisodePlan.title}`
    : `${seriesTitle} · Series Scope`;
  const effectiveCounselKeyboardCompact =
    !isDocked &&
    activeTopTab === 'counsel' &&
    (isCounselKeyboardCompact || isShortMobileViewport);

  const innerShell = (
    <>
      {/* Top Command Header */}
      <header
        className={
          effectiveCounselKeyboardCompact
            ? 'sr-only'
            : `sticky top-0 z-10 shrink-0 border-b border-[#E2DFD7] bg-[#FFFFFF] ${
                isDocked ? 'px-3 py-2' : 'px-3 py-1 sm:px-6 sm:py-3'
              }`
        }
      >
        {effectiveCounselKeyboardCompact ? (
          <h2 id="eye-of-odin-drawer-title" className="sr-only">
            Eye of Odin
          </h2>
        ) : (
        <div className="flex flex-nowrap items-center justify-between gap-1.5 sm:items-start sm:gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:items-start">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E2DFD7] bg-[#F6F4EF] sm:mt-0.5 sm:h-9 sm:w-9 sm:rounded-xl">
              <OdinIrisIcon size={18} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-nowrap items-center gap-x-1.5 sm:flex-wrap sm:gap-x-2 sm:gap-y-1">
                <h2
                  id="eye-of-odin-drawer-title"
                  className={`font-serif font-medium tracking-tight text-[#191817] truncate ${
                    isDocked ? 'text-base' : 'text-sm sm:text-xl'
                  }`}
                >
                  Eye of Odin
                  {!isDocked && activeEpisodePlan && (
                    <span className="ml-1 font-sans text-[11px] font-medium text-[#57534E] tabular-nums sm:hidden">
                      · {formatEpisodeCode(activeEpisodePlan)}
                    </span>
                  )}
                </h2>
                <span
                  className={`items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                    isDocked ? 'inline-flex' : 'hidden sm:inline-flex sm:text-[11px]'
                  } ${enginePill.className}`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      enginePill.isLlm ? 'bg-[#3B6E5C]' : 'bg-[#C84B31]'
                    }`}
                  />
                  <span className={isDocked ? '' : 'sm:hidden'}>
                    {enginePill.isLlm ? 'LLM Active' : 'Instant Core'}
                  </span>
                  {!isDocked && (
                    <span className="hidden sm:inline">{enginePill.label}</span>
                  )}
                </span>
              </div>
              <p
                className={`text-[11px] font-medium text-[#57534E] ${
                  isDocked ? 'block' : 'hidden sm:block'
                }`}
              >
                {isDocked
                  ? 'Co-Director · Written Counsel'
                  : 'Eye of Odin · AI Director & Continuity Check'}
              </p>
              <div
                className={`mt-0.5 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-[#57534E] ${
                  isDocked ? 'flex' : 'hidden sm:flex'
                }`}
              >
                <span
                  className={`truncate font-medium text-[#191817] ${
                    isDocked ? 'max-w-[180px]' : 'max-w-[200px] sm:max-w-none'
                  }`}
                >
                  {activeEpisodeLabel}
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {scopedShots.length} shot
                  {scopedShots.length === 1 ? '' : 's'} ·{' '}
                  {worldAssets.length} asset
                  {worldAssets.length === 1 ? '' : 's'}
                </span>
                {!schema0005Applied && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#57534E]">
                      Local Draft
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {/* Compact Mobile Score Badge (hidden < 380px so 360px header stays single-row with ? Guide + Key + X) */}
            {!isDocked && (
              <span
                className={`hidden min-[380px]:inline-flex sm:hidden min-h-[28px] shrink-0 items-center rounded-full border px-2 text-[11px] font-semibold tabular-nums ${
                  scopedShots.length > 0
                    ? scorePalette.pillClass
                    : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E]'
                }`}
                title={
                  scopedShots.length > 0
                    ? `Continuity Readiness: ${scorePalette.label}`
                    : 'No Shots Yet'
                }
              >
                {scopedShots.length > 0 ? activeAudit.score : '—'}
              </span>
            )}

            {/* Quick 4-Card Field Guide Flip Button */}
            <button
              type="button"
              data-testid="odin-open-field-guide-btn"
              onClick={handleOpenFieldGuide}
              aria-label="Open 4-Card Quick Field Guide"
              title="Open 4-Card Quick Field Guide"
              className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors ${
                isDocked ? 'px-0' : 'px-0 sm:px-3'
              }`}
            >
              <HelpCircle className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
              {!isDocked && <span className="hidden sm:inline">Guide</span>}
            </button>

            {/* Desktop Score Badge */}
            {!isDocked &&
              (scopedShots.length > 0 ? (
                <span
                  className={`hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold tabular-nums ${scorePalette.pillClass}`}
                  title={`Continuity Readiness: ${scorePalette.label}`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Readiness {activeAudit.score}/100</span>
                </span>
              ) : (
                <span className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-semibold text-[#57534E]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>No Shots</span>
                </span>
              ))}

            {/* Compact Mobile BYOK Icon Button */}
            {!isDocked && (
              <button
                type="button"
                onClick={onOpenByokVault}
                aria-label={`Manage BYOK Keys${
                  connectedProviders.length > 0
                    ? ` (${connectedProviders.length} connected)`
                    : ''
                }`}
                className="relative inline-flex sm:hidden min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7] transition-colors"
              >
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                {connectedProviders.length > 0 && (
                  <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#3B6E5C] px-1 text-[10px] font-semibold tabular-nums text-[#FAF9F6]">
                    {connectedProviders.length}
                  </span>
                )}
              </button>
            )}

            {!isDocked && (
              <button
                type="button"
                onClick={onOpenByokVault}
                className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Manage BYOK Keys</span>
                {connectedProviders.length > 0 && (
                  <span className="rounded-full bg-[#3B6E5C] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#FAF9F6]">
                    {connectedProviders.length}
                  </span>
                )}
              </button>
            )}

            {onToggleDockMode && (
              <button
                type="button"
                onClick={onToggleDockMode}
                title={isDocked ? 'Float Drawer' : 'Dock Beside Desk'}
                className="hidden lg:inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                {isDocked ? (
                  <PanelRightOpen className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <PanelRightClose className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{isDocked ? 'Float Drawer' : 'Dock Beside Desk'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="Close Eye of Odin Drawer"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        )}

        {/* Compact Status & BYOK Trigger Row (Docked Rail Only) */}
        {isDocked && (
          <div className="mt-1.5 flex items-center justify-between gap-2">
            {scopedShots.length > 0 ? (
              <span
                className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold tabular-nums ${scorePalette.pillClass}`}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Readiness {activeAudit.score}/100</span>
              </span>
            ) : (
              <span className="inline-flex min-h-[32px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 text-[11px] font-semibold text-[#57534E]">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>No Shots</span>
              </span>
            )}

            <button
              type="button"
              onClick={onOpenByokVault}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>BYOK</span>
              {connectedProviders.length > 0 && (
                <span className="rounded-full bg-[#3B6E5C] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#FAF9F6]">
                  {connectedProviders.length}
                </span>
              )}
            </button>
          </div>
        )}

      </header>

      {/* Top-Level Single-Row 4-Tab Warm Gallery Segmented Capsule */}
      <nav
        aria-label="Eye of Odin Modes"
        className={`z-10 shrink-0 flex min-w-0 flex-nowrap items-center gap-1.5 border-b border-[#E2DFD7] bg-[#FFFFFF] ${
          effectiveCounselKeyboardCompact
            ? 'sticky top-0 px-2.5 py-0'
            : isDocked
              ? 'relative px-3 py-px'
              : 'relative px-3 py-px sm:px-6 sm:py-2'
        }`}
      >
        <div
          role="tablist"
          data-testid="odin-primary-tabs"
          aria-label="Eye of Odin Command Center"
          className="flex flex-1 min-w-0 flex-nowrap items-center gap-0.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden rounded-full bg-[#ECE9E1] p-0.5 ring-1 ring-inset ring-[#E2DFD7]"
        >
          {TOP_TABS.map((tab) => {
            const isActive = activeTopTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTopTab(tab.id)}
                className={`inline-flex flex-1 min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-full px-1.5 text-center text-[11px] font-semibold leading-none whitespace-nowrap transition-colors ${
                  isDocked ? '' : 'sm:px-3 sm:text-xs'
                } ${
                  isActive
                    ? 'bg-[#191817] text-[#FAF9F6] shadow-[0_1px_4px_rgba(25,24,23,0.12)]'
                    : 'text-[#191817] hover:bg-[#FFFFFF]/75'
                }`}
              >
                <span className={isDocked ? '' : 'sm:hidden'}>
                  {tab.shortLabel}
                </span>
                {!isDocked && (
                  <span className="hidden sm:inline">{tab.label}</span>
                )}
                {tab.id === 'director_audit' &&
                  scopedShots.length > 0 &&
                  activeAudit.issues.length > 0 && (
                    <span
                      className={`shrink-0 rounded-full px-1 py-0.5 text-[10px] font-semibold leading-none tabular-nums ${
                        isActive
                          ? 'bg-[#FBF1EE] text-[#A63A22]'
                          : 'bg-[#F9ECE8] text-[#A63A22]'
                      }`}
                    >
                      {activeAudit.issues.length}
                    </span>
                  )}
                {tab.id === 'directory_runes' &&
                  activeSeriesRuneCount > 0 && (
                    <span
                      className={`shrink-0 rounded-full px-1 py-0.5 text-[10px] font-semibold leading-none tabular-nums ${
                        isActive
                          ? 'bg-[#3B6E5C] text-[#FAF9F6]'
                          : 'bg-[#E6EFEA] text-[#3B6E5C]'
                      }`}
                    >
                      {activeSeriesRuneCount}
                    </span>
                  )}
              </button>
            );
          })}
        </div>

        {effectiveCounselKeyboardCompact && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Eye of Odin Drawer"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </nav>

      {/* TOP TAB 0: ODIN COUNSEL (WRITTEN CO-DIRECTOR CHAT) */}
      {activeTopTab === 'counsel' ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <OdinCounselChatPanel
            seriesId={seriesId}
            seriesSlug={seriesSlug}
            seriesTitle={seriesTitle}
            defaultAspectRatio={defaultAspectRatio}
            seriesGenres={seriesGenres}
            episodePlans={episodePlans}
            activeEpisodePlan={activeEpisodePlan}
            shotCards={shotCards}
            worldAssets={worldAssets}
            takes={takes}
            finishingProfile={finishingProfile}
            activeRunes={mergedDirectory.effectiveActiveRunes}
            motionBlueprints={[...cortexMotionCatalog]}
            matchedShotDna={matchedShotDna}
            makerLevel={makerLevel}
            isCurator={isCurator}
            isDocked={isDocked}
            initialLensMode="project_focused"
            lockedToForgeSeries={false}
            currentPathname={currentPathname}
            onRequestCloseShell={() => {
              if (!isDocked) {
                onClose();
              }
            }}
            counselFocus={counselFocus}
            onClearCounselFocus={onClearCounselFocus}
            onSelectCounselShot={onSelectCounselShot}
            onOpenByokVault={onOpenByokVault}
            onKeyboardCompactChange={setIsCounselKeyboardCompact}
            onExecuteCounselAction={onExecuteCounselAction}
          />
        </div>
      ) : (
        /* Scrollable Workspace Body */
        <div
          className={`flex-1 min-h-0 overflow-y-auto pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] space-y-5 ${
            isDocked ? 'px-3' : 'px-3.5 sm:px-6'
          }`}
        >
          {/* TOP TAB 1: DIRECTOR AUDIT */}
          {activeTopTab === 'director_audit' && (
            <div className="space-y-4">
              {/* Active Series Sandbox Indicator & Sub-Pill Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveTopTab('directory_runes')}
                  className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 text-xs font-semibold text-[#3B6E5C] hover:bg-[#DCE8E2] transition-colors"
                >
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="tabular-nums break-words">
                    {activeSeriesRuneCount} Active{' '}
                    {activeSeriesRuneCount === 1 ? 'Rune' : 'Runes'} in Series
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                </button>

                <div
                  role="tablist"
                  aria-label="Director Audit Views"
                  className={`grid w-full gap-1 border border-[#E2DFD7] bg-[#FFFFFF] p-1 ${
                    isDocked
                      ? 'grid-cols-2 rounded-2xl'
                      : 'grid-cols-2 rounded-2xl sm:w-auto sm:min-w-[330px] sm:grid-cols-4 sm:rounded-full'
                  }`}
                >
                  {TABS.map((tab) => {
                    const isSubActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isSubActive}
                        onClick={() => setActiveTab(tab.id)}
                        className={`inline-flex min-h-[44px] w-full min-w-0 items-center justify-center gap-1 rounded-full px-1.5 text-[11px] font-semibold transition-colors sm:px-3 sm:text-xs ${
                          isSubActive
                            ? 'bg-[#191817] text-[#FAF9F6]'
                            : 'text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        <span className="truncate">{tab.label}</span>
                        {tab.id === 'continuity_watchdog' &&
                          scopedShots.length > 0 &&
                          activeAudit.issues.length > 0 && (
                            <span
                              className={`shrink-0 rounded-full px-1 py-0.5 text-[9px] font-semibold tabular-nums leading-none sm:px-1.5 sm:text-[10px] ${
                                isSubActive
                                  ? 'bg-[#FBF1EE] text-[#A63A22]'
                                  : 'bg-[#F9ECE8] text-[#A63A22]'
                              }`}
                            >
                              {activeAudit.issues.length}
                            </span>
                          )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Phase 19: Odin Cortex Instant Recall & Recommended Motion Blueprint */}
              {(activeTab === 'continuity_watchdog' ||
                activeTab === 'direct_scene') && (
                <section
                  aria-label="Odin Cortex Instant Recall"
                  className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_4px_18px_rgba(25,24,23,0.04)] space-y-3 min-w-0"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                        <Sparkles
                          className="h-3.5 w-3.5 shrink-0"
                          aria-hidden="true"
                        />
                        <span>Odin Cortex · $0 Instant Recall</span>
                      </span>
                      <span className="text-[11px] font-semibold text-[#57534E] tabular-nums">
                        {activeCortexShotDna.length > 0
                          ? `${activeCortexShotDna.length} Shot DNA ${activeCortexShotDna.length === 1 ? 'Match' : 'Matches'}`
                          : 'Built-in Rigs Active'}
                      </span>
                    </div>

                    {scopedShots.length > 1 && cortexTargetShot && (
                      <div className="flex items-center gap-1.5 min-w-0">
                        <label
                          htmlFor="odin-cortex-shot-select"
                          className="text-[11px] font-semibold text-[#57534E] shrink-0"
                        >
                          Target
                        </label>
                        <select
                          id="odin-cortex-shot-select"
                          value={cortexTargetShot.id}
                          onChange={(e) => {
                            setCortexTargetShotId(e.target.value);
                            setBlueprintNotice(null);
                          }}
                          className="min-h-[44px] min-w-0 max-w-[160px] rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs font-semibold tabular-nums text-[#191817] focus:border-[#191817] focus:outline-none"
                        >
                          {scopedShots.map((s) => (
                            <option key={s.id} value={s.id}>
                              Sh. {String(s.shot_number).padStart(2, '0')} ·{' '}
                              {SHOT_TYPE_LABELS[s.shot_type]}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>

                  {/* Shot DNA Exemplars */}
                  {activeCortexShotDna.length > 0 ? (
                    <div
                      className={`grid grid-cols-1 gap-2 min-w-0 ${
                        isDocked ? '' : 'sm:grid-cols-3'
                      }`}
                    >
                      {activeCortexShotDna.map((dna) => (
                        <article
                          key={dna.id ?? dna.slug}
                          className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-1.5 min-w-0"
                        >
                          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                            <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#191817]">
                              {formatCortexMediumLabel(dna.mediumTag)}
                            </span>
                            {dna.sampleCount > 0 && (
                              <span className="rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#3B6E5C]">
                                {dna.winCount}/{dna.sampleCount} Wins
                              </span>
                            )}
                          </div>
                          <h4 className="text-xs font-semibold text-[#191817] break-words [overflow-wrap:anywhere]">
                            {dna.title}
                          </h4>
                          <p className="text-[11px] leading-relaxed text-[#57534E] line-clamp-2 break-words [overflow-wrap:anywhere]">
                            {dna.cameraBlockingRule}
                          </p>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <p className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-xs leading-relaxed text-[#57534E] break-words">
                      Built-in DoP &amp; Sakuga Motion Rigs are active — Curators can expand Shot DNA memory in Odin Foundry.
                    </p>
                  )}

                  {/* Recommended Motion Blueprint */}
                  {recommendedBlueprint && (() => {
                    const categoryMeta = formatBlueprintCategoryMeta(
                      recommendedBlueprint.category
                    );
                    const isAlreadyBound =
                      cortexTargetShot?.motion_blueprint_slug ===
                      recommendedBlueprint.slug;
                    const justApplied =
                      Boolean(cortexTargetShot) &&
                      appliedBlueprintShotId === cortexTargetShot?.id;
                    const canApply = Boolean(
                      cortexTargetShot && onApplyMotionBlueprint
                    );

                    return (
                      <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 sm:p-3.5 min-w-0 space-y-2">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between min-w-0">
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${categoryMeta.className}`}
                              >
                                <Film
                                  className="h-3 w-3 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>{categoryMeta.label}</span>
                              </span>
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                  isAlreadyBound
                                    ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                    : 'border-[#DCD9D0] bg-[#FFFFFF] text-[#57534E]'
                                }`}
                              >
                                {cortexTargetShot
                                  ? isAlreadyBound
                                    ? `Active on Sh. ${String(cortexTargetShot.shot_number).padStart(2, '0')}`
                                    : `For Sh. ${String(cortexTargetShot.shot_number).padStart(2, '0')}`
                                  : isAnimeSeries
                                    ? 'Anime Preset'
                                    : 'Cinema Preset'}
                              </span>
                            </div>
                            <h4 className="font-serif text-sm sm:text-base font-medium text-[#191817] break-words [overflow-wrap:anywhere]">
                              {recommendedBlueprint.title}
                            </h4>
                            <p className="text-[11px] leading-relaxed text-[#57534E] break-words [overflow-wrap:anywhere]">
                              {recommendedBlueprint.trajectoryDirective}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={!canApply || applyingBlueprint}
                            onClick={handleApplyRecommendedBlueprint}
                            className={`inline-flex min-h-[44px] w-full shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-colors sm:w-auto disabled:cursor-not-allowed disabled:opacity-55 ${
                              justApplied
                                ? 'bg-[#3B6E5C] text-[#FAF9F6]'
                                : 'bg-[#191817] text-[#FAF9F6] hover:bg-[#191817]/90'
                            }`}
                          >
                            {applyingBlueprint ? (
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin"
                                aria-hidden="true"
                              />
                            ) : justApplied ? (
                              <CheckCircle2
                                className="h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            ) : (
                              <Wand2
                                className="h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span>
                              {justApplied
                                ? 'Applied Rig'
                                : 'Apply Motion Rig to Shot'}
                            </span>
                          </button>
                        </div>

                        {blueprintNotice && (
                          <p className="rounded-lg border border-[#C84B31]/30 bg-[#FBF1EE] px-2.5 py-1.5 text-[11px] text-[#A63A22] break-words">
                            {blueprintNotice}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </section>
              )}

              {/* SUB-TAB 1: DIRECT SCENE (BEAT -> SHOTS) */}
              {activeTab === 'direct_scene' && (
            <section className="space-y-5" aria-label="Direct Scene Breakdown">
              <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-serif text-base font-medium text-[#191817]">
                      Natural-Language Scene Brief
                    </h3>
                    <p className="text-xs text-[#57534E]">
                      Translate an episode beat or director prompt into tagged Shot Cards anchored to your World Vault.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={handleLoadActiveBeat}
                    disabled={!activeEpisodePlan}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
                  >
                    <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Load Active Episode Beat</span>
                  </button>
                </div>

                {!activeEpisodePlan && (
                  <div className="rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3.5 py-2.5 text-xs text-[#57534E]">
                    No active Episode Plan selected in Arc yet. You can preview a breakdown now, then select or create an Episode Plan to append shots.
                  </div>
                )}

                <div>
                  <label
                    htmlFor="odin-director-brief"
                    className="sr-only"
                  >
                    Director Scene Brief
                  </label>
                  <textarea
                    id="odin-director-brief"
                    rows={4}
                    value={directorBrief}
                    onChange={(e) => setDirectorBrief(e.target.value)}
                    placeholder="Describe the dramatic beat, character entrance, dialogue turn, and spatial atmosphere (e.g., Rain-slicked alley outside the clocktower. Mara checks her brass pocket watch, hears footsteps behind her, and turns before the sodium streetlamp flickers out...)"
                    className="w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 py-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>

                <div
                  className={`grid grid-cols-1 gap-3 ${
                    isDocked ? '' : 'sm:grid-cols-3'
                  }`}
                >
                  <div>
                    <label
                      htmlFor="odin-preferred-platform"
                      className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]"
                    >
                      Target Platform Bias
                    </label>
                    <select
                      id="odin-preferred-platform"
                      value={preferredPlatform}
                      onChange={(e) =>
                        setPreferredPlatform(
                          e.target.value as PreferredPlatformOption
                        )
                      }
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                    >
                      {PREFERRED_PLATFORM_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="odin-shot-count"
                      className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]"
                    >
                      Shot Breakdown Count
                    </label>
                    <select
                      id="odin-shot-count"
                      value={shotCount}
                      onChange={(e) =>
                        setShotCount(Number.parseInt(e.target.value, 10) || 4)
                      }
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs font-semibold tabular-nums text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                    >
                      {shotCountChoices.map((count) => (
                        <option key={count} value={count}>
                          {count} Shots{' '}
                          {!canUseAdvancedForge ? '(Guided Lv. 1)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={handleSummonBreakdown}
                      disabled={summoningBreakdown}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:opacity-60 transition-colors"
                    >
                      {summoningBreakdown ? (
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Wand2 className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        {summoningBreakdown
                          ? 'Directing Shots...'
                          : 'Summon Odin Breakdown'}
                      </span>
                    </button>
                  </div>
                </div>

                {!canUseAdvancedForge && (
                  <p className="text-[11px] text-[#57534E]">
                    Apprentice Guided Mode supports up to 6 shots per episode. Currently sequenced in active episode:{' '}
                    <span className="font-semibold tabular-nums text-[#191817]">
                      {scopedShots.length}/6
                    </span>
                    .
                  </p>
                )}

                {breakdownNotice && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      breakdownNotice.tone === 'success'
                        ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                        : breakdownNotice.tone === 'warning'
                          ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                          : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                    }`}
                  >
                    {breakdownNotice.tone === 'success' ? (
                      <CheckCircle2
                        className="mt-0.5 h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertCircle
                        className="mt-0.5 h-4 w-4 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    <span>{breakdownNotice.text}</span>
                  </div>
                )}
              </div>

              {/* Generated Shot Cards Preview */}
              {generatedShots.length > 0 && (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="font-serif text-base font-medium text-[#191817]">
                        Odin Shot Breakdown Preview
                      </h4>
                      <p className="text-xs tabular-nums text-[#57534E]">
                        {generatedShots.length} shots staged · Aspect{' '}
                        {generatedShots[0]?.aspect_ratio ?? defaultAspectRatio}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleAppendGeneratedShots}
                      disabled={appendingShots || !activeEpisodePlan}
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
                    >
                      {appendingShots ? (
                        <Loader2
                          className="h-4 w-4 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Layers className="h-4 w-4" aria-hidden="true" />
                      )}
                      <span>
                        Append {generatedShots.length} Shot
                        {generatedShots.length === 1 ? '' : 's'} to Sequencer
                      </span>
                    </button>
                  </div>

                  <div className="space-y-3">
                    {generatedShots.map((draft, index) => {
                      const slug = normalizeTargetModelToPlatformSlug(
                        draft.target_model
                      );
                      const platformLabel =
                        platformSlugToTargetModelLabel(slug);
                      const matchedChars = draft.character_asset_ids
                        .map((id) => assetById.get(id))
                        .filter((a): a is ForgeWorldAsset => Boolean(a));
                      const matchedLoc = draft.location_asset_id
                        ? assetById.get(draft.location_asset_id) ?? null
                        : null;
                      const matchedLens = draft.lens_asset_id
                        ? assetById.get(draft.lens_asset_id) ?? null
                        : null;

                      return (
                        <article
                          key={`odin-draft-${draft.shot_number}-${index}`}
                          className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 space-y-2.5 shadow-[0_2px_10px_rgba(25,24,23,0.03)]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="inline-flex items-center rounded-full bg-[#191817] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#FAF9F6]">
                                Sh. {String(draft.shot_number).padStart(2, '0')}
                              </span>
                              <span className="rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                                {platformLabel}
                              </span>
                              <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]">
                                {SHOT_TYPE_LABELS[draft.shot_type]}
                              </span>
                              <span className="rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                                {CAMERA_MOTION_LABELS[draft.camera_motion]}
                              </span>
                            </div>
                            <span className="text-xs font-semibold tabular-nums text-[#57534E]">
                              {draft.duration_seconds}s · {draft.aspect_ratio}
                            </span>
                          </div>

                          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            {draft.scene_slugline}
                          </p>
                          <p className="text-sm leading-relaxed text-[#191817]">
                            {draft.visual_prompt}
                          </p>

                          {draft.dialogue_line.trim() && (
                            <p className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-xs text-[#191817]">
                              <span className="font-semibold">
                                {draft.speaker_name.trim() || 'Dialogue'}:
                              </span>{' '}
                              &ldquo;{draft.dialogue_line.trim()}&rdquo;
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-1.5 pt-1">
                            {matchedChars.map((char) => (
                              <span
                                key={char.id}
                                className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]"
                              >
                                <Users className="h-3 w-3" aria-hidden="true" />
                                {char.name}
                              </span>
                            ))}
                            {matchedLoc && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]">
                                <MapPin className="h-3 w-3" aria-hidden="true" />
                                {matchedLoc.name}
                              </span>
                            )}
                            {matchedLens && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-medium text-[#A63A22]">
                                <Film className="h-3 w-3" aria-hidden="true" />
                                {matchedLens.name}
                              </span>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* TAB 2: CROSS-PLATFORM ROUTER & BUDGET */}
          {activeTab === 'platform_router' && (
            <section
              className="space-y-4"
              aria-label="Cross-Platform Router and Budget"
            >
              <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-serif text-base font-medium text-[#191817]">
                      Cross-Platform Shot Router &amp; Render Budget
                    </h3>
                    <p className="text-xs text-[#57534E]">
                      Odin pairs each shot to the strongest model across spoken audio, physical camera rigs, multi-character locks, and LoRAs.
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2 text-right">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      Estimated Episode Render
                    </p>
                    <p className="font-serif text-xl font-semibold tabular-nums text-[#191817]">
                      ${routingSummary.totalBudgetUsd.toFixed(2)}{' '}
                      <span className="font-sans text-xs font-medium text-[#57534E]">
                        USD · {routingSummary.totalDurationSec}s
                      </span>
                    </p>
                  </div>
                </div>

                {/* Per-platform breakdown chips */}
                {activeRoutingRows.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    {(
                      Object.entries(routingSummary.platformCounts) as Array<
                        [OdinPlatformSlug, number]
                      >
                    ).map(([slug, count]) => (
                      <span
                        key={slug}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 py-1 text-xs font-semibold tabular-nums text-[#191817]"
                      >
                        <span>{ODIN_PLATFORM_SPECS[slug].targetModelLabel}</span>
                        <span className="rounded-full bg-[#FFFFFF] px-1.5 py-0.5 text-[10px] text-[#57534E]">
                          {count}
                        </span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleApplyAllPlatformRouting}
                    disabled={applyingRouting || activeRoutingRows.length === 0}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
                  >
                    {applyingRouting ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                    )}
                    <span>Apply Odin Platform Routing to All Shots</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleRunApiRoutingAudit}
                    disabled={auditingRouting || scopedShots.length === 0}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
                  >
                    {auditingRouting ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>Run Smart Odin Audit via API</span>
                  </button>
                </div>

                {routingNotice && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      routingNotice.tone === 'success'
                        ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                        : routingNotice.tone === 'warning'
                          ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                          : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                    }`}
                  >
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>{routingNotice.text}</span>
                  </div>
                )}
              </div>

              {activeRoutingRows.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] p-8 text-center space-y-2">
                  <p className="font-serif text-base font-medium text-[#191817]">
                    No Shots Sequenced Yet
                  </p>
                  <p className="mx-auto max-w-md text-xs text-[#57534E]">
                    Switch to &ldquo;Direct&rdquo; or add shots in Shots to calculate per-shot platform routing and render costs.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {activeRoutingRows.map(({ shot, rec, isConnectedReady }) => {
                    const currentSlug = normalizeTargetModelToPlatformSlug(
                      shot.target_model
                    );
                    const needsSwitch = currentSlug !== rec.recommendedPlatform;
                    const confidencePct = Math.round(rec.confidence * 100);

                    return (
                      <button
                        key={shot.id}
                        type="button"
                        onClick={() =>
                          onOpenShotDialect(shot.id, rec.recommendedPlatform)
                        }
                        className="group w-full min-h-[44px] rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 text-left hover:border-[#191817] hover:shadow-[0_6px_20px_rgba(25,24,23,0.06)] transition-all space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center rounded-full bg-[#191817] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#FAF9F6]">
                              Sh. {String(shot.shot_number).padStart(2, '0')}
                            </span>
                            <span className="text-xs font-semibold text-[#191817]">
                              {SHOT_TYPE_LABELS[shot.shot_type]} ·{' '}
                              {CAMERA_MOTION_LABELS[shot.camera_motion]}
                            </span>
                            <span className="text-xs tabular-nums text-[#57534E]">
                              {shot.duration_seconds}s
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                isConnectedReady
                                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                  : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#57534E]'
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  isConnectedReady ? 'bg-[#3B6E5C]' : 'bg-[#6E6A63]'
                                }`}
                                aria-hidden="true"
                              />
                              <span>
                                {isConnectedReady
                                  ? 'Ready in Bifrost'
                                  : 'Web Launchpad'}
                              </span>
                            </span>
                            <span className="rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                              {rec.targetModelLabel} · {rec.shortReason}
                            </span>
                            <span className="text-xs font-semibold tabular-nums text-[#191817]">
                              ${rec.estimatedCostUsd.toFixed(2)}
                            </span>
                          </div>
                        </div>

                        <p className="text-xs leading-relaxed text-[#57534E]">
                          {rec.detailedRationale}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1.5 text-[#57534E]">
                            <span>
                              Current:{' '}
                              <strong className="font-semibold text-[#191817]">
                                {shot.target_model || 'Unassigned'}
                              </strong>
                            </span>
                            {needsSwitch && (
                              <span className="rounded-full bg-[#F9ECE8] px-2 py-0.5 font-semibold text-[#A63A22]">
                                Switch suggested
                              </span>
                            )}
                            <span className="tabular-nums">
                              · Fit {confidencePct}%
                            </span>
                            {rec.alternatePlatforms.slice(0, 2).map((alt) => (
                              <span
                                key={alt.platform}
                                className="rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-0.5 text-[10px] font-medium tabular-nums text-[#57534E]"
                              >
                                Alt:{' '}
                                {ODIN_PLATFORM_SPECS[alt.platform].targetModelLabel}{' '}
                                ({alt.score})
                              </span>
                            ))}
                          </div>

                          <span className="inline-flex items-center gap-1 font-semibold text-[#191817] group-hover:text-[#A63A22] transition-colors">
                            <span>Open Prompt Formatter</span>
                            <ArrowRight
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* TAB 3: CONTINUITY WATCHDOG */}
          {activeTab === 'continuity_watchdog' && (
            <section className="space-y-4" aria-label="Continuity Watchdog">
              {scopedShots.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] p-8 text-center space-y-3">
                  <ShieldCheck
                    className="mx-auto h-7 w-7 text-[#57534E]"
                    aria-hidden="true"
                  />
                  <h3 className="font-serif text-lg font-medium text-[#191817]">
                    Add your first shot to run continuity checks
                  </h3>
                  <p className="mx-auto max-w-md text-xs leading-relaxed text-[#57534E]">
                    Once you sequence at least one shot in Shots or expand a beat in the Direct tab, Odin checks seed locks, wardrobe parity, dialogue compatibility, and camera axes.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('direct_scene')}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
                  >
                    <Wand2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Open Direct Tab</span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-serif text-base font-medium text-[#191817]">
                          Continuity &amp; Provenance Readiness
                        </h3>
                        <p className="text-xs text-[#57534E]">
                          {activeAudit.summaryHeadline ||
                            'Live audit of character seed locks, wardrobe states, spoken dialogue compatibility, camera axis, and aspect parity.'}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleRunDeepContinuityAudit}
                        disabled={auditingContinuity}
                        className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-60 transition-colors"
                      >
                        {auditingContinuity ? (
                          <Loader2
                            className="h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>Run Deep Odin Audit</span>
                      </button>
                    </div>

                    {/* Readiness Score Meter */}
                    <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-baseline gap-2">
                          <span className="font-serif text-2xl font-semibold tabular-nums text-[#191817]">
                            {activeAudit.score}
                          </span>
                          <span className="text-xs font-semibold text-[#57534E] tabular-nums">
                            / 100 · {scorePalette.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold tabular-nums">
                          <span className="rounded-full border border-[#C84B31]/35 bg-[#FBF1EE] px-2.5 py-0.5 text-[#A63A22]">
                            {issueCounts.high} High
                          </span>
                          <span className="rounded-full bg-[#191817] px-2.5 py-0.5 text-[#FAF9F6]">
                            {issueCounts.medium} Medium
                          </span>
                          <span className="rounded-full bg-[#3B6E5C] px-2.5 py-0.5 text-[#FAF9F6]">
                            {issueCounts.tip} Tip
                          </span>
                        </div>
                      </div>

                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]">
                        <div
                          style={{
                            width: `${Math.min(100, Math.max(0, activeAudit.score))}%`,
                          }}
                          className={`h-full rounded-full transition-all duration-300 ${scorePalette.barClass}`}
                        />
                      </div>
                    </div>

                    {continuityNotice && (
                      <div
                        className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                          continuityNotice.tone === 'success'
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            : continuityNotice.tone === 'warning'
                              ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]'
                              : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                        }`}
                      >
                        {continuityNotice.tone === 'warning' ? (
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
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                          <span className="break-words [overflow-wrap:anywhere]">
                            {continuityNotice.text}
                          </span>
                          {recentlySavedFix && continuityNotice.tone === 'success' && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                              <CheckCircle2
                                className="h-3 w-3 shrink-0"
                                aria-hidden="true"
                              />
                              <span>{recentlySavedFix.badge}</span>
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {activeAudit.issues.length === 0 ? (
                    <div className="rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-6 text-center space-y-2">
                      <ShieldCheck
                        className="mx-auto h-7 w-7 text-[#3B6E5C]"
                        aria-hidden="true"
                      />
                      <h4 className="font-serif text-base font-medium text-[#191817]">
                        Zero Continuity Conflicts Detected
                      </h4>
                      <p className="mx-auto max-w-md text-xs text-[#3B6E5C]">
                        All World Vault character locks, wardrobe states, dialogue models, and match-cut lines are aligned for production.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {sortedAuditIssues.map((issue) => {
                        const sev = SEVERITY_STYLES[issue.severity];
                        const matchingShot =
                          (issue.shotId
                            ? scopedShots.find((s) => s.id === issue.shotId) ??
                              null
                            : null) ??
                          (typeof issue.shotNumber === 'number'
                            ? scopedShots.find(
                                (s) => s.shot_number === issue.shotNumber
                              ) ?? null
                            : null);
                        const semanticRuleLabel = issue.ruleCode
                          ? SEMANTIC_RULE_LABELS[issue.ruleCode]
                          : null;
                        const isFixingThis = applyingFixId === issue.id;
                        const isCharNegativeIssue =
                          issue.ruleCode === 'CROSS_CHAR_NEGATIVE_COLLISION' ||
                          issue.autoFixKind === 'clean_char_negatives';

                        const remediationAction = (() => {
                          if (
                            issue.autoFixKind === 'split_shot' &&
                            issue.shotId &&
                            onSplitShot
                          ) {
                            return {
                              label: 'Split Shot into A + B',
                              icon: Scissors,
                            };
                          }
                          if (
                            issue.autoFixKind === 'switch_3q_profile' &&
                            issue.shotId &&
                            onPatchShot
                          ) {
                            return {
                              label: 'Switch to 3/4 Profile Two-Shot',
                              icon: Wand2,
                            };
                          }
                          if (
                            issue.autoFixKind === 'scrub_look_climax' &&
                            issue.targetAssetId &&
                            onCleanGlobalLookClimax
                          ) {
                            return {
                              label: 'Clean Climax Tokens from Global Look',
                              icon: Sparkles,
                            };
                          }
                          if (
                            issue.autoFixKind === 'clean_char_negatives' &&
                            issue.shotId &&
                            onCleanCharacterNegatives
                          ) {
                            return {
                              label: 'Clean Character Negatives',
                              icon: ShieldCheck,
                            };
                          }
                          if (
                            issue.autoFixKind === 'generate_keyframe' &&
                            issue.shotId &&
                            onJumpToShotKeyframe
                          ) {
                            return {
                              label: 'Generate Start Keyframe',
                              icon: ImagePlus,
                            };
                          }
                          return null;
                        })();

                        const RemediationIcon = remediationAction?.icon ?? null;

                        return (
                          <article
                            key={issue.id}
                            className={`rounded-2xl border p-4 space-y-2.5 min-w-0 ${sev.cardClass}`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 min-w-0">
                                <span
                                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${sev.badgeClass}`}
                                >
                                  {sev.label}
                                </span>
                                {semanticRuleLabel && (
                                  <span className="inline-flex items-center rounded-full border border-[#191817]/15 bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                                    {semanticRuleLabel}
                                  </span>
                                )}
                                <span className="rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                                  {CATEGORY_LABELS[issue.category]}
                                </span>
                                {typeof issue.shotNumber === 'number' && (
                                  <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                                    Sh.{' '}
                                    {String(issue.shotNumber).padStart(2, '0')}
                                  </span>
                                )}
                                {recentlySavedFix?.id === issue.id && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                                    <CheckCircle2
                                      className="h-3 w-3 shrink-0"
                                      aria-hidden="true"
                                    />
                                    <span>{recentlySavedFix.badge}</span>
                                  </span>
                                )}
                              </div>

                              {matchingShot && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenShotDialect(
                                      matchingShot.id,
                                      issue.category === 'dialogue_audio'
                                        ? 'veo'
                                        : undefined
                                    )
                                  }
                                  className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-3.5 py-2 text-left text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                                >
                                  <span className="break-words">
                                    Inspect Sh.{' '}
                                    {String(matchingShot.shot_number).padStart(
                                      2,
                                      '0'
                                    )}{' '}
                                    Prompt Formatter
                                  </span>
                                  <ArrowRight
                                    className="h-3.5 w-3.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                </button>
                              )}
                            </div>

                            <h4 className="text-sm font-semibold text-[#191817] break-words [overflow-wrap:anywhere]">
                              {issue.title}
                            </h4>
                            <p className="text-xs leading-relaxed text-[#57534E] break-words [overflow-wrap:anywhere]">
                              {issue.fixSuggestion}
                            </p>

                            {isCharNegativeIssue && (
                              <p className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-medium text-[#3B6E5C]">
                                <ShieldCheck
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Auto-sanitized at compile time.</span>
                              </p>
                            )}

                            {remediationAction && RemediationIcon && (
                              <div className="pt-1">
                                <button
                                  type="button"
                                  onClick={() => void handleApplyIssueFix(issue)}
                                  disabled={Boolean(applyingFixId)}
                                  className="inline-flex min-h-[44px] max-w-full items-center gap-2 rounded-full border border-[#191817]/15 bg-[#191817] px-4 py-2 text-left text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
                                >
                                  {isFixingThis ? (
                                    <Loader2
                                      className="h-3.5 w-3.5 shrink-0 animate-spin"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <RemediationIcon
                                      className="h-3.5 w-3.5 shrink-0"
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span className="break-words">
                                    {remediationAction.label}
                                  </span>
                                </button>
                              </div>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* TAB 4: PLATFORM MATRIX */}
          {activeTab === 'platform_matrix' && (
            <section className="space-y-4" aria-label="Platform Matrix">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5">
                <div>
                  <h3 className="font-serif text-base font-medium text-[#191817]">
                    Multi-Engine Cinema Matrix
                  </h3>
                  <p className="text-xs text-[#57534E]">
                    Compare take lengths, native dialogue sync, camera rig controls, and BYOK readiness across every studio supported by FableForge.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenByokVault}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
                >
                  <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Open Bifrost (API Keys)</span>
                </button>
              </div>

              <div
                className={`grid grid-cols-1 gap-4 min-w-0 ${
                  isDocked ? '' : 'md:grid-cols-2'
                }`}
              >
                {ODIN_PLATFORM_LIST.map((spec) => {
                  const engineState = engineStates[spec.slug];
                  const isEngineReady = Boolean(engineState?.isReady);
                  const viaFalHub = Boolean(engineState?.viaHub);
                  const launchUrl = `/api/out?tool=${encodeURIComponent(spec.affiliateToolSlug)}&series=${encodeURIComponent(seriesSlug)}`;

                  return (
                    <article
                      key={spec.slug}
                      className="flex flex-col justify-between rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_4px_16px_rgba(25,24,23,0.04)] space-y-4"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h4 className="font-serif text-lg font-medium text-[#191817]">
                              {spec.displayName}
                            </h4>
                            <p className="text-xs text-[#57534E]">
                              {spec.shortTagline}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="inline-block rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                              {spec.typicalUsdPerSecond === 0
                                ? '$0.00/s Local'
                                : `$${spec.typicalUsdPerSecond.toFixed(2)}/s`}
                            </span>
                            <p className="mt-1 text-[11px] font-medium tabular-nums text-[#57534E]">
                              Max {spec.maxDurationSeconds}s
                            </p>
                          </div>
                        </div>

                        {/* Capability Badges */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              spec.supportsNativeDialogueAudio
                                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E]'
                            }`}
                          >
                            <Mic className="h-3 w-3" aria-hidden="true" />
                            {spec.supportsNativeDialogueAudio
                              ? 'Native Dialogue / Audio'
                              : 'Silent Video Pass'}
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              spec.supportsCameraRigControls
                                ? 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                                : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E]'
                            }`}
                          >
                            <Video className="h-3 w-3" aria-hidden="true" />
                            {spec.supportsCameraRigControls
                              ? 'Camera Rig Controls'
                              : 'Node / Stem Workflow'}
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              spec.supportsMultiCharacterRefs
                                ? 'border-[#DCD9D0] bg-[#F1EFEA] text-[#191817]'
                                : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E]'
                            }`}
                          >
                            <Users className="h-3 w-3" aria-hidden="true" />
                            {spec.supportsMultiCharacterRefs
                              ? 'Multi-Char Refs'
                              : 'Single / Stem Anchor'}
                          </span>
                        </div>

                        {/* Strengths */}
                        <ul className="space-y-1 text-xs text-[#191817]">
                          {spec.strengths.map((point) => (
                            <li key={point} className="flex items-start gap-2">
                              <span
                                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                                aria-hidden="true"
                              />
                              <span>{point}</span>
                            </li>
                          ))}
                        </ul>

                        {/* Aspect Ratios */}
                        <div className="flex flex-wrap items-center gap-1">
                          {spec.supportedAspectRatios.map((ratio) => (
                            <span
                              key={ratio}
                              className="rounded-md border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#57534E]"
                            >
                              {ratio}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2DFD7] pt-3">
                        <a
                          href={launchUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
                        >
                          <span>Open {spec.displayName} ↗</span>
                          <ExternalLink
                            className="h-3.5 w-3.5"
                            aria-hidden="true"
                          />
                        </a>

                        <button
                          type="button"
                          onClick={onOpenByokVault}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                            isEngineReady
                              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C] hover:bg-[#D8E7DF]'
                              : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                          }`}
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {isEngineReady
                              ? viaFalHub
                                ? 'Ready in Bifrost · via fal.ai'
                                : 'Ready in Bifrost'
                              : spec.byokProviderSlug
                                ? 'Bifrost (API Keys)'
                                : 'Launchpad Only'}
                          </span>
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          )}
            </div>
          )}

          {/* TOP TAB 2: RESEARCH & LEARN */}
          {activeTopTab === 'research_learn' && (() => {
            const learnedRune = researchResult?.rune ?? null;
            const gateReport = researchResult?.gateReport ?? null;
            const resolvedPlacement =
              gateReport?.placement ??
              (learnedRune
                ? {
                    scope: learnedRune.scope,
                    status: learnedRune.status,
                    auditEvent:
                      learnedRune.status === 'active'
                        ? ('auto_activate_series' as const)
                        : ('quarantine_failed_gate' as const),
                    quarantineReason: learnedRune.quarantine_reason,
                  }
                : null);
            const resolvedEvalReport =
              gateReport?.gate3Report ?? learnedRune?.golden_eval_report ?? null;
            const evalPassedCount =
              resolvedEvalReport?.passedCount ??
              (learnedRune?.golden_eval_passed ? 10 : 0);
            const evalTotalCount = resolvedEvalReport?.totalCount ?? 10;
            const resolvedDiff =
              gateReport?.promotionDiff ??
              (learnedRune ? buildMakerPromotionDiff(learnedRune) : null);
            const safeResearchCitations = (
              researchResult?.citations ?? []
            ).filter((citation) => isSafeOdinCitationHttpsUrl(citation.uri));
            const blockedGate1Flags = (gateReport?.gate1Flags ?? []).filter(
              (flag) => flag.startsWith('blocked_')
            );
            const quarantineReasons = [
              ...blockedGate1Flags.map((flag) => `Blocked untrusted text: ${flag}`),
              ...(gateReport?.gate2Errors ?? []),
              ...(resolvedEvalReport?.failureReasons ?? []),
              ...(resolvedPlacement?.quarantineReason
                ? [resolvedPlacement.quarantineReason]
                : []),
            ];
            const isRuneMutatingResearch =
              learnedRune && directoryActionKey?.runeId === learnedRune.id
                ? directoryActionKey.action
                : null;
            const isAlreadyPromoted =
              learnedRune?.scope === 'maker' || learnedRune?.scope === 'global';
            const isAlreadyQuarantined = learnedRune?.status === 'quarantined';
            const canPromoteFromResearch = Boolean(
              learnedRune &&
                learnedRune.status === 'active' &&
                !isAlreadyPromoted
            );
            const canQuarantineFromResearch = Boolean(
              learnedRune &&
                learnedRune.scope !== 'global' &&
                !isAlreadyQuarantined
            );
            const canOverrideFromResearch = Boolean(
              learnedRune &&
                learnedRune.series_id &&
                canManualOverrideQuarantinedRune(learnedRune)
            );
            const matchedMemoryRunes =
              researchResult?.matchedRunes &&
              researchResult.matchedRunes.length > 0
                ? researchResult.matchedRunes
                : learnedRune
                  ? [learnedRune]
                  : [];

            return (
              <section
                className="space-y-4 min-w-0"
                aria-label="Research and Learn"
              >
                <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-4 min-w-0">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <h3 className="font-serif text-base font-medium text-[#191817]">
                        Grounded Cinema Research &amp; Rune Extraction
                      </h3>
                      <p className="text-xs leading-relaxed text-[#57534E]">
                        Query live craft guidance, quarantine untrusted web text, and test candidate Runes against 10 Golden Evals before auto-activating in this series sandbox.
                      </p>
                    </div>

                    {hasGeminiByokKey ? (
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1.5 text-xs font-semibold text-[#3B6E5C]">
                        <KeyRound className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>My Key · $0</span>
                      </span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 py-1.5 text-xs font-semibold tabular-nums text-[#191817]">
                        <Zap className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                        <span>
                          {ODIN_RESEARCH_SPARK_COST} ⚡
                          {sparkWallet
                            ? ` · ${sparkWallet.availableCredits} avail`
                            : ' · Spark'}
                        </span>
                      </span>
                    )}
                  </div>

                  {!effectiveSchema0016Applied && (
                    <div className="rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3.5 py-2.5 text-xs leading-relaxed text-[#57534E]">
                      Persistent Rune Directory storage is not yet enabled for this workspace. Research still runs cleanly and extracted Runes remain visible for this session.
                    </div>
                  )}

                  {/* Quick-Research Preset Chips */}
                  <div className="flex flex-wrap gap-2">
                    {RESEARCH_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          userPickedMediumRef.current = true;
                          setResearchQuery(preset.query);
                          setResearchEngine(preset.targetEngine);
                          setResearchMedium(preset.mediumTag);
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                      >
                        <Search className="h-3.5 w-3.5 shrink-0 text-[#57534E]" aria-hidden="true" />
                        <span>{preset.label}</span>
                      </button>
                    ))}
                  </div>

                  {/* Query Textarea */}
                  <div>
                    <label
                      htmlFor="odin-research-query"
                      className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]"
                    >
                      Research Question
                    </label>
                    <textarea
                      id="odin-research-query"
                      rows={3}
                      value={researchQuery}
                      onChange={(e) => setResearchQuery(e.target.value)}
                      placeholder="Best Seedance 9:16 2D sakuga sword-clash camera motion & impact pacing"
                      className="w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 py-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                    />
                  </div>

                  {/* Target Engine & Medium Selects */}
                  <div
                    className={`grid grid-cols-1 gap-3 ${
                      isDocked ? '' : 'sm:grid-cols-2'
                    }`}
                  >
                    <div>
                      <label
                        htmlFor="odin-research-engine"
                        className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]"
                      >
                        Target Engine
                      </label>
                      <select
                        id="odin-research-engine"
                        value={researchEngine}
                        onChange={(e) =>
                          setResearchEngine(
                            e.target.value as ResearchEngineOption
                          )
                        }
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                      >
                        {RESEARCH_ENGINE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="odin-research-medium"
                        className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]"
                      >
                        Visual Medium
                      </label>
                      <select
                        id="odin-research-medium"
                        value={researchMedium}
                        onChange={(e) => {
                          userPickedMediumRef.current = true;
                          setResearchMedium(
                            e.target.value as ResearchMediumOption
                          );
                        }}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs font-semibold text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                      >
                        {RESEARCH_MEDIUM_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleRunResearch()}
                    disabled={runningResearch}
                    className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
                  >
                    {runningResearch ? (
                      <Loader2
                        className="h-4 w-4 shrink-0 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
                    )}
                    <span>
                      {runningResearch
                        ? 'Researching & Running 5 Gates...'
                        : 'Research & Extract Rune'}
                    </span>
                  </button>

                  {researchNotice && (
                    <div
                      className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                        researchNotice.tone === 'success'
                          ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                          : researchNotice.tone === 'warning'
                            ? 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
                            : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                      }`}
                    >
                      {researchNotice.tone === 'warning' ? (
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
                      <span className="break-words [overflow-wrap:anywhere]">
                        {researchNotice.text}
                      </span>
                    </div>
                  )}
                </div>

                {/* Research Output & 5-Gate Rune Scorecard */}
                {researchResult && (
                  <div className="space-y-4 min-w-0">
                    {researchResult.cacheHit === true && (
                      <div
                        role="status"
                        className="rounded-2xl border border-[#3B6E5C]/35 bg-[#E6EFEA] p-4 space-y-3 min-w-0"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2.5 min-w-0">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/35 bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                              <ShieldCheck
                                className="h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>Memory Hit · 0 ⚡</span>
                            </span>
                            <p className="text-xs leading-relaxed font-medium text-[#191817] break-words [overflow-wrap:anywhere]">
                              {researchResult.message?.trim() ||
                                'Already learned in your Odin Directory — 0 ⚡ charged.'}
                            </p>
                          </div>

                          <button
                            type="button"
                            disabled={runningResearch}
                            onClick={() =>
                              void handleRunResearch({ forceRefresh: true })
                            }
                            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#FFFFFF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
                          >
                            {runningResearch ? (
                              <Loader2
                                className="h-3.5 w-3.5 shrink-0 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <RefreshCw
                                className="h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span>Force Fresh Web Search</span>
                          </button>
                        </div>

                        {matchedMemoryRunes.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {matchedMemoryRunes.map((matched) => (
                              <span
                                key={`mem-hit-${matched.id}`}
                                className="inline-flex max-w-full flex-wrap items-center gap-1.5 rounded-full border border-[#3B6E5C]/25 bg-[#FFFFFF] px-3 py-1 text-[11px] font-semibold text-[#191817]"
                              >
                                <span className="break-words [overflow-wrap:anywhere]">
                                  {matched.title}
                                </span>
                                <span className="rounded-full bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                                  {RUNE_SCOPE_LABELS[matched.scope]}
                                </span>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {researchResult.warning && (
                      <div className="rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3.5 py-2.5 text-xs text-[#57534E] break-words [overflow-wrap:anywhere]">
                        {researchResult.warning}
                      </div>
                    )}

                    {/* Grounded Answer Card */}
                    <article className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 space-y-3 min-w-0">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="font-serif text-base font-medium text-[#191817]">
                          Grounded Craft Brief
                        </h4>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {researchResult.cacheHit === true ? (
                            <span className="rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#3B6E5C]">
                              Memory Hit · 0 ⚡
                            </span>
                          ) : (
                            researchResult.billingMode && (
                              <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                                {researchResult.billingMode === 'byok'
                                  ? 'My Key · $0'
                                  : `${researchResult.creditsCharged ?? researchResult.sparkCreditsCharged ?? ODIN_RESEARCH_SPARK_COST} ⚡ Charged`}
                              </span>
                            )
                          )}
                          {researchResult.modelUsed && (
                            <span className="max-w-full rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[10px] font-semibold text-[#57534E] break-words [overflow-wrap:anywhere]">
                              {researchResult.modelUsed}
                            </span>
                          )}
                        </div>
                      </div>

                      {researchResult.briefAnswer && (
                        <p className="text-sm leading-relaxed text-[#191817] whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                          {researchResult.briefAnswer}
                        </p>
                      )}

                      {(researchResult.keyTechniques ?? []).length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            Key Techniques
                          </p>
                          <ul className="space-y-1.5 text-xs text-[#191817]">
                            {(researchResult.keyTechniques ?? []).map(
                              (technique, idx) => (
                                <li
                                  key={`tech-${idx}`}
                                  className="flex items-start gap-2"
                                >
                                  <span
                                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#3B6E5C]"
                                    aria-hidden="true"
                                  />
                                  <span className="break-words [overflow-wrap:anywhere]">
                                    {technique}
                                  </span>
                                </li>
                              )
                            )}
                          </ul>
                        </div>
                      )}

                      {safeResearchCitations.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            Verified HTTPS Citations
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {safeResearchCitations.map((citation, idx) => (
                              <a
                                key={`res-cite-${idx}`}
                                href={citation.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                              >
                                <span className="truncate max-w-[200px] sm:max-w-[300px]">
                                  {citation.title || 'Grounded Source'}
                                </span>
                                <ExternalLink
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      {(researchResult.webSearchQueries ?? []).length > 0 && (
                        <div className="space-y-1.5">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                            Executed Search Queries
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {(researchResult.webSearchQueries ?? []).map(
                              (q, idx) => (
                                <span
                                  key={`wq-${idx}`}
                                  className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-1 text-[11px] font-medium text-[#57534E] break-words [overflow-wrap:anywhere]"
                                >
                                  {q}
                                </span>
                              )
                            )}
                          </div>
                        </div>
                      )}

                      {researchResult.searchAttributionLabel && (
                        <p className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2 text-[11px] font-medium text-[#57534E] break-words [overflow-wrap:anywhere]">
                          {researchResult.searchAttributionLabel}
                        </p>
                      )}
                    </article>

                    {/* 5-Gate Rune Scorecard */}
                    {(learnedRune || gateReport) && (
                      <article className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 space-y-3.5 min-w-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="font-serif text-base font-medium text-[#191817]">
                              5-Gate Rune Scorecard
                            </h4>
                            {learnedRune && (
                              <p className="text-xs font-semibold text-[#57534E] break-words [overflow-wrap:anywhere]">
                                {learnedRune.title} ·{' '}
                                {RUNE_TYPE_LABELS[learnedRune.rune_type]} ·{' '}
                                {formatRuneEngineLabel(
                                  learnedRune.target_engine
                                )}
                              </p>
                            )}
                          </div>
                          {(gateReport?.sha256Hash ||
                            learnedRune?.sha256_hash) && (
                            <span className="shrink-0 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[10px] font-semibold tabular-nums text-[#57534E]">
                              SHA{' '}
                              {formatShortSha(
                                gateReport?.sha256Hash ??
                                  learnedRune?.sha256_hash ??
                                  ''
                              )}
                            </span>
                          )}
                        </div>

                        {/* Gate Pills */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              gateReport && !gateReport.gate1Passed
                                ? 'border-[#C84B31]/35 bg-[#FBF1EE] text-[#A63A22]'
                                : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            }`}
                          >
                            {gateReport && !gateReport.gate1Passed ? (
                              <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                            ) : (
                              <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                            )}
                            <span>Gate 1 Quarantine</span>
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                              gateReport && !gateReport.gate2Passed
                                ? 'border-[#C84B31]/35 bg-[#FBF1EE] text-[#A63A22]'
                                : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            }`}
                          >
                            {gateReport && !gateReport.gate2Passed ? (
                              <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                            ) : (
                              <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                            )}
                            <span>Gate 2 DSL &amp; Source</span>
                          </span>

                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                              resolvedEvalReport && !resolvedEvalReport.passed
                                ? 'border-[#C84B31]/35 bg-[#FBF1EE] text-[#A63A22]'
                                : 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            }`}
                          >
                            {resolvedEvalReport && !resolvedEvalReport.passed ? (
                              <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
                            ) : (
                              <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                            )}
                            <span>
                              Gate 3 Golden Eval {evalPassedCount}/
                              {evalTotalCount}
                            </span>
                          </span>
                        </div>

                        {/* Activation / Quarantine Banner */}
                        {resolvedPlacement?.status === 'active' ? (
                          <div className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 py-3 text-xs font-semibold text-[#3B6E5C]">
                            <ShieldCheck
                              className="mt-0.5 h-4 w-4 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="break-words [overflow-wrap:anywhere]">
                              {learnedRune?.scope === 'global'
                                ? `Active in Platform Canon · Passed ${evalPassedCount}/${evalTotalCount} Golden Evals`
                                : learnedRune?.scope === 'maker'
                                  ? `Active in My Account Directory · Passed ${evalPassedCount}/${evalTotalCount} Golden Evals`
                                  : `Auto-Activated in This Series Sandbox · Passed ${evalPassedCount}/${evalTotalCount} Golden Evals`}
                            </span>
                          </div>
                        ) : (
                          <div className="space-y-1.5 rounded-xl border border-[#C84B31]/35 bg-[#FBF1EE] px-3.5 py-3 text-xs text-[#A63A22]">
                            <div className="flex items-center gap-1.5 font-semibold">
                              <ShieldAlert
                                className="h-4 w-4 shrink-0"
                                aria-hidden="true"
                              />
                              <span>Quarantined — Did Not Auto-Activate</span>
                            </div>
                            {quarantineReasons.length > 0 ? (
                              <ul className="space-y-1 pl-5 list-disc">
                                {Array.from(new Set(quarantineReasons)).map(
                                  (reason, idx) => (
                                    <li
                                      key={`qr-${idx}`}
                                      className="break-words [overflow-wrap:anywhere]"
                                    >
                                      {reason}
                                    </li>
                                  )
                                )}
                              </ul>
                            ) : (
                              <p>
                                One or more 5-Gate safety or golden evaluation checks did not pass.
                              </p>
                            )}
                          </div>
                        )}

                        {canOverrideFromResearch && (
                          <p className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 text-xs leading-relaxed text-[#57534E] break-words [overflow-wrap:anywhere]">
                            {MANUAL_OVERRIDE_NOTE}
                          </p>
                        )}

                        {researchResult.persistedToServer === false && (
                          <p className="text-[11px] text-[#57534E]">
                            Saved locally for this session until persistent Rune Directory tables are enabled.
                          </p>
                        )}

                        {/* Expandable Before vs. After Prompt Diff + 1-Tap Lifecycle Controls */}
                        <div className="flex flex-wrap items-center gap-2">
                          {resolvedDiff && (
                            <button
                              type="button"
                              aria-expanded={researchDiffOpen}
                              onClick={() =>
                                setResearchDiffOpen((prev) => !prev)
                              }
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                            >
                              <GitCompareArrows
                                className="h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>
                                {researchDiffOpen
                                  ? 'Hide Before / After Diff'
                                  : 'Show Before / After Diff'}
                              </span>
                              {researchDiffOpen ? (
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

                          {learnedRune && canOverrideFromResearch && (
                            <button
                              type="button"
                              disabled={Boolean(directoryActionKey)}
                              onClick={() =>
                                void handleDirectoryAction(
                                  learnedRune,
                                  'approve_quarantined_to_series',
                                  undefined,
                                  'research'
                                )
                              }
                              className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full border border-[#C84B31]/40 bg-[#FFFFFF] px-4 py-2 text-left text-xs font-semibold text-[#A63A22] hover:bg-[#FBF1EE] disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
                            >
                              {isRuneMutatingResearch ===
                              'approve_quarantined_to_series' ? (
                                <Loader2
                                  className="h-3.5 w-3.5 shrink-0 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ShieldCheck
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="break-words">
                                Activate in Series Sandbox (Manual Override)
                              </span>
                            </button>
                          )}

                          {learnedRune && canPromoteFromResearch && (
                            <button
                              type="button"
                              disabled={Boolean(directoryActionKey)}
                              onClick={() =>
                                void handleDirectoryAction(
                                  learnedRune,
                                  'promote_to_maker',
                                  resolvedDiff?.diffSha256,
                                  'research'
                                )
                              }
                              className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
                            >
                              {isRuneMutatingResearch === 'promote_to_maker' ? (
                                <Loader2
                                  className="h-3.5 w-3.5 shrink-0 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <ShieldCheck
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span className="break-words">
                                Promote to My Account Directory
                              </span>
                            </button>
                          )}

                          {learnedRune && canQuarantineFromResearch && (
                            <button
                              type="button"
                              disabled={Boolean(directoryActionKey)}
                              onClick={() =>
                                void handleDirectoryAction(
                                  learnedRune,
                                  'revert_quarantine',
                                  undefined,
                                  'research'
                                )
                              }
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/35 bg-[#FBF1EE] px-3.5 text-xs font-semibold text-[#A63A22] hover:bg-[#F9ECE8] disabled:cursor-not-allowed disabled:opacity-60 transition-colors"
                            >
                              {isRuneMutatingResearch ===
                              'revert_quarantine' ? (
                                <Loader2
                                  className="h-3.5 w-3.5 shrink-0 animate-spin"
                                  aria-hidden="true"
                                />
                              ) : (
                                <RotateCcw
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <span>Quarantine</span>
                            </button>
                          )}
                        </div>

                        {researchDiffOpen && resolvedDiff && (
                          <OdinPromptDiffPanel diff={resolvedDiff} />
                        )}
                      </article>
                    )}
                  </div>
                )}
              </section>
            );
          })()}

          {/* TOP TAB 3: DIRECTORY (RUNES) */}
          {activeTopTab === 'directory_runes' && (
            <section
              className="space-y-5 min-w-0"
              aria-label="Odin Rune Directory"
            >
              <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="flex items-center gap-2 font-serif text-base font-medium text-[#191817]">
                      <BookOpen
                        className="h-4 w-4 shrink-0 text-[#3B6E5C]"
                        aria-hidden="true"
                      />
                      <span>Odin Knowledge Directory (Runes)</span>
                    </h3>
                    <p className="mt-0.5 text-xs text-[#57534E]">
                      Inspect, promote, or revert verified cinematography &amp; dialect Runes with full SHA-256 audit traceability.
                    </p>
                  </div>

                  {onRefreshDirectory && (
                    <button
                      type="button"
                      onClick={() => void handleRefreshDirectoryClick()}
                      disabled={refreshingDirectory}
                      className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-60 transition-colors"
                    >
                      {refreshingDirectory ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>Refresh</span>
                    </button>
                  )}
                </div>

                {!effectiveSchema0016Applied && (
                  <div className="rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3.5 py-2.5 text-xs leading-relaxed text-[#57534E]">
                    Persistent Rune Directory tables are not yet enabled on this database. You can still review Runes extracted during this session; promotion and cross-session storage will unlock once the workspace update is applied.
                  </div>
                )}

                {directoryNotice && (
                  <div
                    className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                      directoryNotice.tone === 'success'
                        ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                        : directoryNotice.tone === 'warning'
                          ? 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22]'
                          : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
                    }`}
                  >
                    {directoryNotice.tone === 'warning' ? (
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
                    <span className="break-words [overflow-wrap:anywhere]">
                      {directoryNotice.text}
                    </span>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold tabular-nums">
                  <span className="rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[#3B6E5C]">
                    {mergedDirectory.seriesRunes.length} Series Sandbox
                  </span>
                  <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[#191817]">
                    {mergedDirectory.makerRunes.length} Account
                  </span>
                  <span className="rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[#57534E]">
                    {mergedDirectory.globalRunes.length} Platform Canon
                  </span>
                  <span className="rounded-full border border-[#C84B31]/30 bg-[#FBF1EE] px-2.5 py-0.5 text-[#A63A22]">
                    {mergedDirectory.quarantinedRunes.length} Quarantined
                  </span>
                </div>
              </div>

              {/* Section 1: Active in Current Series (Sandbox) */}
              <div className="space-y-2.5 min-w-0">
                <h4 className="font-serif text-base font-medium text-[#191817]">
                  Active in Current Series (Sandbox)
                </h4>
                {mergedDirectory.seriesRunes.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] p-5 text-xs text-[#57534E]">
                    No active sandbox Runes for this series yet. Run grounded research or a video take autopsy to auto-activate verified lessons here.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {mergedDirectory.seriesRunes.map((rune) => (
                      <OdinDirectoryRuneCard
                        key={rune.id}
                        rune={rune}
                        diffExpanded={Boolean(expandedDiffIds[rune.id])}
                        mutatingAction={
                          directoryActionKey?.runeId === rune.id
                            ? directoryActionKey.action
                            : null
                        }
                        onToggleDiff={handleToggleDiff}
                        onPromote={(targetRune, diff) =>
                          void handleDirectoryAction(
                            targetRune,
                            'promote_to_maker',
                            diff.diffSha256,
                            'directory'
                          )
                        }
                        onRevert={(targetRune) =>
                          void handleDirectoryAction(
                            targetRune,
                            'revert_quarantine',
                            undefined,
                            'directory'
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Section 2: My Account Directory (All Shows) */}
              <div className="space-y-2.5 min-w-0">
                <h4 className="font-serif text-base font-medium text-[#191817]">
                  My Account Directory (All Shows)
                </h4>
                {mergedDirectory.makerRunes.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] p-5 text-xs text-[#57534E]">
                    No promoted account-wide Runes yet. Approve a high-performing series Rune above after inspecting its Before vs. After Prompt Diff.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {mergedDirectory.makerRunes.map((rune) => (
                      <OdinDirectoryRuneCard
                        key={rune.id}
                        rune={rune}
                        diffExpanded={Boolean(expandedDiffIds[rune.id])}
                        mutatingAction={
                          directoryActionKey?.runeId === rune.id
                            ? directoryActionKey.action
                            : null
                        }
                        onToggleDiff={handleToggleDiff}
                        onRevert={(targetRune) =>
                          void handleDirectoryAction(
                            targetRune,
                            'revert_quarantine',
                            undefined,
                            'directory'
                          )
                        }
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Section 3: Platform Canon */}
              <div className="space-y-2.5 min-w-0">
                <h4 className="font-serif text-base font-medium text-[#191817]">
                  Platform Canon
                </h4>
                {mergedDirectory.globalRunes.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] p-5 text-xs text-[#57534E]">
                    No global platform canon Runes published yet.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {mergedDirectory.globalRunes.map((rune) => (
                      <OdinDirectoryRuneCard
                        key={rune.id}
                        rune={rune}
                        diffExpanded={Boolean(expandedDiffIds[rune.id])}
                        mutatingAction={null}
                        onToggleDiff={handleToggleDiff}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Section 4: Quarantined / Audit History */}
              <div className="space-y-3 min-w-0">
                <h4 className="flex items-center gap-2 font-serif text-base font-medium text-[#191817]">
                  <History
                    className="h-4 w-4 shrink-0 text-[#57534E]"
                    aria-hidden="true"
                  />
                  <span>Quarantined / Audit History</span>
                </h4>

                {mergedDirectory.quarantinedRunes.length > 0 && (
                  <div className="space-y-3">
                    {mergedDirectory.quarantinedRunes.map((rune) => (
                      <OdinDirectoryRuneCard
                        key={rune.id}
                        rune={rune}
                        diffExpanded={Boolean(expandedDiffIds[rune.id])}
                        mutatingAction={
                          directoryActionKey?.runeId === rune.id
                            ? directoryActionKey.action
                            : null
                        }
                        onToggleDiff={handleToggleDiff}
                        onApproveOverride={(targetRune) =>
                          void handleDirectoryAction(
                            targetRune,
                            'approve_quarantined_to_series',
                            undefined,
                            'directory'
                          )
                        }
                      />
                    ))}
                  </div>
                )}

                {auditLog.length === 0 ? (
                  mergedDirectory.quarantinedRunes.length === 0 && (
                    <div className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] p-5 text-xs text-[#57534E]">
                      No quarantined Runes or audit ledger entries recorded yet.
                    </div>
                  )
                ) : (
                  <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 space-y-2.5 min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#57534E]">
                      Append-Only SHA-256 Audit Ledger
                    </p>
                    <ul className="space-y-2">
                      {auditLog.map((entry) => (
                        <li
                          key={entry.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2.5 text-xs min-w-0"
                        >
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <span
                              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${AUDIT_EVENT_BADGE_CLASSES[entry.event_type]}`}
                            >
                              {AUDIT_EVENT_LABELS[entry.event_type]}
                            </span>
                            {typeof entry.next_state?.title === 'string' &&
                              entry.next_state.title.trim() && (
                                <span className="font-semibold text-[#191817] break-words [overflow-wrap:anywhere]">
                                  {entry.next_state.title}
                                </span>
                              )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0 text-[10px] font-semibold tabular-nums text-[#57534E]">
                            <span className="rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-2 py-0.5">
                              SHA {formatShortSha(entry.sha256_hash)}
                            </span>
                            <span>{formatShortTimestamp(entry.created_at)}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </>
  );

  if (isDocked) {
    return (
      <aside
        role="complementary"
        aria-label="Eye of Odin Co-Director Panel"
        className="sticky top-[104px] flex h-[calc(100vh-120px)] min-h-0 w-full flex-col overflow-hidden rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] shadow-[0_6px_24px_rgba(25,24,23,0.06)]"
      >
        {innerShell}
      </aside>
    );
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex h-[100dvh] max-h-[100dvh] justify-end overflow-hidden bg-[#191817]/35 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="eye-of-odin-drawer-title"
        className="flex h-[100dvh] max-h-[100dvh] min-h-0 w-full max-w-4xl flex-col overflow-hidden border-l border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] shadow-[0_16px_48px_rgba(25,24,23,0.16)]"
      >
        {innerShell}
      </div>
    </div>
  );
}
