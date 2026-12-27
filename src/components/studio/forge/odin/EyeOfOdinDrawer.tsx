'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  ExternalLink,
  Film,
  ImagePlus,
  KeyRound,
  Layers,
  Loader2,
  MapPin,
  Mic,
  RefreshCw,
  Scissors,
  ShieldCheck,
  Sparkles,
  Users,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import { OdinIrisIcon } from '@/components/studio/forge/odin/OdinIrisIcon';
import { resolveEffectiveEngineConnections } from '@/lib/forge/bifrost-engines';
import {
  auditWorkspaceContinuity,
  expandDirectiveToShotDraftsHeuristic,
} from '@/lib/forge/odin-continuity-auditor';
import {
  ODIN_PLATFORM_LIST,
  ODIN_PLATFORM_SPECS,
  normalizeTargetModelToPlatformSlug,
  platformSlugToTargetModelLabel,
  rankAllPlatformsForShot,
  recommendConnectedEngineForShot,
} from '@/lib/forge/odin-platform-registry';
import {
  BYOK_UPDATED_EVENT,
  getBestOdinLlmByokHeader,
  readDeviceByokVault,
} from '@/lib/storage/byok-vault';
import type {
  ForgeCameraMotion,
  ForgeEpisodePlan,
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

type OdinTabId =
  | 'direct_scene'
  | 'platform_router'
  | 'continuity_watchdog'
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

const TABS: ReadonlyArray<{ id: OdinTabId; label: string }> = [
  { id: 'direct_scene', label: 'Direct' },
  { id: 'platform_router', label: 'Router' },
  { id: 'continuity_watchdog', label: 'Audit' },
  { id: 'platform_matrix', label: 'Engines' },
];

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
    badgeClass: 'border border-[#C84B31]/35 bg-[#FBF1EE] text-[#C84B31]',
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
    pillClass: 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]',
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
}: EyeOfOdinDrawerProps) {
  const [activeTab, setActiveTab] = useState<OdinTabId>('direct_scene');
  const [engineSource, setEngineSource] = useState<OdinEngineSource>('heuristic');
  const [deviceEntries, setDeviceEntries] = useState<DeviceByokEntry[]>([]);
  const [cloudConnections, setCloudConnections] = useState<ByokConnectionRecord[]>(
    []
  );
  const [routingPref, setRoutingPref] = useState<BifrostRoutingPreference>(
    'odin_auto_connected'
  );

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

  // Clamp shot count if user capability changes
  useEffect(() => {
    const maxAllowed = canUseAdvancedForge ? 8 : 6;
    setShotCount((prev) => Math.min(maxAllowed, Math.max(3, prev)));
  }, [canUseAdvancedForge]);

  // Body scroll lock & Escape key handler
  useEffect(() => {
    if (!isOpen) return;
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
  }, [isOpen, onClose]);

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

  const workspaceSignature = useMemo(
    () =>
      JSON.stringify({
        epId: activeEpisodePlan?.id ?? 'all',
        shots: scopedShots.map((s) => ({
          id: s.id,
          n: s.shot_number,
          st: s.shot_type,
          tm: s.target_model,
          dl: s.dialogue_line,
          dm: s.dialogue_delivery_mode ?? 'lip_sync',
          pd: s.prompt_density_mode ?? 'auto',
          cm: s.camera_motion,
          ar: s.aspect_ratio,
          d: s.duration_seconds,
          np: s.negative_prompt,
          ff: s.first_frame_url,
          ch: s.character_asset_ids,
          loc: s.location_asset_id,
          lens: s.lens_asset_id,
        })),
        assets: worldAssets.map((a) => `${a.id}:${a.updated_at}`),
      }),
    [activeEpisodePlan?.id, scopedShots, worldAssets]
  );

  const liveAudit = useMemo(
    () =>
      auditWorkspaceContinuity({
        episodePlans,
        activeEpisodePlan,
        shotCards,
        worldAssets,
      }),
    [episodePlans, activeEpisodePlan, shotCards, worldAssets]
  );

  const activeAudit = useMemo(() => {
    if (serverAuditCache && serverAuditCache.signature === workspaceSignature) {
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
  }, [liveAudit, serverAuditCache, workspaceSignature]);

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
          signature: workspaceSignature,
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
    seriesId,
    seriesSlug,
    seriesTitle,
    shotCards,
    worldAssets,
    workspaceSignature,
  ]);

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
          setContinuityNotice({
            tone: 'success',
            text: 'Split shot into A + B inside Shot Sequencer.',
          });
          return;
        }

        if (issue.autoFixKind === 'switch_3q_profile') {
          if (!issue.shotId || !onPatchShot) return;
          await onPatchShot(issue.shotId, { shot_type: 'medium' });
          setContinuityNotice({
            tone: 'success',
            text: 'Switched shot framing to 3/4 Profile Two-Shot (Medium).',
          });
          return;
        }

        if (issue.autoFixKind === 'scrub_look_climax') {
          if (!issue.targetAssetId || !onCleanGlobalLookClimax) return;
          await onCleanGlobalLookClimax(issue.targetAssetId);
          setContinuityNotice({
            tone: 'success',
            text: 'Cleaned climax tokens from the Global Look preset.',
          });
          return;
        }

        if (issue.autoFixKind === 'clean_char_negatives') {
          if (!issue.shotId || !onCleanCharacterNegatives) return;
          await onCleanCharacterNegatives(issue.shotId);
          setContinuityNotice({
            tone: 'success',
            text: 'Cleaned conflicting character negative clauses.',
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
      onCleanCharacterNegatives,
      onCleanGlobalLookClimax,
      onJumpToShotKeyframe,
      onPatchShot,
      onSplitShot,
    ]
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

  return (
    <div
      className="fixed inset-0 z-[60] flex justify-end bg-[#191817]/35 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="eye-of-odin-drawer-title"
        className="flex h-full w-full max-w-4xl flex-col border-l border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] shadow-[0_16px_48px_rgba(25,24,23,0.16)]"
      >
        {/* Top Command Header */}
        <header className="sticky top-0 z-10 shrink-0 border-b border-[#E2DFD7] bg-[#FFFFFF] px-4 py-3 sm:px-6">
          <div className="flex flex-nowrap items-start justify-between gap-2.5">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]">
                <OdinIrisIcon size={20} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <h2
                    id="eye-of-odin-drawer-title"
                    className="font-serif text-base font-medium tracking-tight text-[#191817] sm:text-xl truncate"
                  >
                    Eye of Odin
                  </h2>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold ${enginePill.className}`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        enginePill.isLlm ? 'bg-[#3B6E5C]' : 'bg-[#C84B31]'
                      }`}
                    />
                    <span className="sm:hidden">
                      {enginePill.isLlm ? 'LLM Active' : 'Instant Core'}
                    </span>
                    <span className="hidden sm:inline">{enginePill.label}</span>
                  </span>
                </div>
                <p className="text-[11px] font-medium text-[#6E6A63]">
                  Eye of Odin · AI Director &amp; Continuity Check
                </p>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] sm:text-xs text-[#6E6A63]">
                  <span className="truncate max-w-[200px] sm:max-w-none font-medium text-[#191817]">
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
                      <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2 py-0.5 text-[10px] font-semibold text-[#6E6A63]">
                        Local Draft
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {scopedShots.length > 0 ? (
                <span
                  className={`hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold tabular-nums ${scorePalette.pillClass}`}
                  title={`Continuity Readiness: ${scorePalette.label}`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Readiness {activeAudit.score}/100</span>
                </span>
              ) : (
                <span className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 text-xs font-semibold text-[#6E6A63]">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>No Shots</span>
                </span>
              )}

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

          {/* Mobile Quick Status & BYOK Trigger Row */}
          <div className="mt-2 flex sm:hidden items-center justify-between gap-2">
            {scopedShots.length > 0 ? (
              <span
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold tabular-nums ${scorePalette.pillClass}`}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{activeAudit.score}/100</span>
              </span>
            ) : (
              <span className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 text-[11px] font-semibold text-[#6E6A63]">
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

          {/* 4 Crisp Warm Gallery Tabs */}
          <div
            role="tablist"
            aria-label="Eye of Odin Modes"
            className="no-scrollbar mt-2.5 flex flex-nowrap items-center gap-2 overflow-x-auto pb-0.5"
          >
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                    isActive
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.id === 'continuity_watchdog' &&
                    scopedShots.length > 0 &&
                    activeAudit.issues.length > 0 && (
                      <span
                        className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                          isActive
                            ? 'bg-[#FBF1EE] text-[#C84B31]'
                            : 'bg-[#F9ECE8] text-[#C84B31]'
                        }`}
                      >
                        {activeAudit.issues.length}
                      </span>
                    )}
                </button>
              );
            })}
          </div>
        </header>

        {/* Scrollable Workspace Body */}
        <div className="flex-1 overflow-y-auto px-4 pt-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 space-y-5">
          {/* TAB 1: DIRECT SCENE (BEAT -> SHOTS) */}
          {activeTab === 'direct_scene' && (
            <section className="space-y-5" aria-label="Direct Scene Breakdown">
              <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 sm:p-5 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-serif text-base font-medium text-[#191817]">
                      Natural-Language Scene Brief
                    </h3>
                    <p className="text-xs text-[#6E6A63]">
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
                  <div className="rounded-xl border border-[#DCD9D0] bg-[#F1EFEA] px-3.5 py-2.5 text-xs text-[#6E6A63]">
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
                    className="w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3.5 py-3 text-sm text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="odin-preferred-platform"
                      className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]"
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
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs font-semibold text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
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
                      className="mb-1 block text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]"
                    >
                      Shot Breakdown Count
                    </label>
                    <select
                      id="odin-shot-count"
                      value={shotCount}
                      onChange={(e) =>
                        setShotCount(Number.parseInt(e.target.value, 10) || 4)
                      }
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-xs font-semibold tabular-nums text-[#191817] focus:border-[#191817] focus:bg-[#FFFFFF] focus:outline-none"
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
                  <p className="text-[11px] text-[#6E6A63]">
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
                          ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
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
                      <p className="text-xs tabular-nums text-[#6E6A63]">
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
                              <span className="rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
                                {CAMERA_MOTION_LABELS[draft.camera_motion]}
                              </span>
                            </div>
                            <span className="text-xs font-semibold tabular-nums text-[#6E6A63]">
                              {draft.duration_seconds}s · {draft.aspect_ratio}
                            </span>
                          </div>

                          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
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
                              <span className="inline-flex items-center gap-1 rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-medium text-[#C84B31]">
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
                    <p className="text-xs text-[#6E6A63]">
                      Odin pairs each shot to the strongest model across spoken audio, physical camera rigs, multi-character locks, and LoRAs.
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2 text-right">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                      Estimated Episode Render
                    </p>
                    <p className="font-serif text-xl font-semibold tabular-nums text-[#191817]">
                      ${routingSummary.totalBudgetUsd.toFixed(2)}{' '}
                      <span className="font-sans text-xs font-medium text-[#6E6A63]">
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
                        <span className="rounded-full bg-[#FFFFFF] px-1.5 py-0.5 text-[10px] text-[#6E6A63]">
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
                          ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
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
                  <p className="mx-auto max-w-md text-xs text-[#6E6A63]">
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
                            <span className="text-xs tabular-nums text-[#6E6A63]">
                              {shot.duration_seconds}s
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                isConnectedReady
                                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                                  : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#6E6A63]'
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

                        <p className="text-xs leading-relaxed text-[#6E6A63]">
                          {rec.detailedRationale}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1.5 text-[#6E6A63]">
                            <span>
                              Current:{' '}
                              <strong className="font-semibold text-[#191817]">
                                {shot.target_model || 'Unassigned'}
                              </strong>
                            </span>
                            {needsSwitch && (
                              <span className="rounded-full bg-[#F9ECE8] px-2 py-0.5 font-semibold text-[#C84B31]">
                                Switch suggested
                              </span>
                            )}
                            <span className="tabular-nums">
                              · Fit {confidencePct}%
                            </span>
                            {rec.alternatePlatforms.slice(0, 2).map((alt) => (
                              <span
                                key={alt.platform}
                                className="rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-0.5 text-[10px] font-medium tabular-nums text-[#6E6A63]"
                              >
                                Alt:{' '}
                                {ODIN_PLATFORM_SPECS[alt.platform].targetModelLabel}{' '}
                                ({alt.score})
                              </span>
                            ))}
                          </div>

                          <span className="inline-flex items-center gap-1 font-semibold text-[#191817] group-hover:text-[#C84B31] transition-colors">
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
                    className="mx-auto h-7 w-7 text-[#6E6A63]"
                    aria-hidden="true"
                  />
                  <h3 className="font-serif text-lg font-medium text-[#191817]">
                    Add your first shot to run continuity checks
                  </h3>
                  <p className="mx-auto max-w-md text-xs leading-relaxed text-[#6E6A63]">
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
                        <p className="text-xs text-[#6E6A63]">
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
                          <span className="text-xs font-semibold text-[#6E6A63] tabular-nums">
                            / 100 · {scorePalette.label}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold tabular-nums">
                          <span className="rounded-full border border-[#C84B31]/35 bg-[#FBF1EE] px-2.5 py-0.5 text-[#C84B31]">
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
                              ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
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
                        <span className="break-words [overflow-wrap:anywhere]">
                          {continuityNotice.text}
                        </span>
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
                                <span className="rounded-full border border-[#DCD9D0] bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63]">
                                  {CATEGORY_LABELS[issue.category]}
                                </span>
                                {typeof issue.shotNumber === 'number' && (
                                  <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                                    Sh.{' '}
                                    {String(issue.shotNumber).padStart(2, '0')}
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
                            <p className="text-xs leading-relaxed text-[#6E6A63] break-words [overflow-wrap:anywhere]">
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
                  <p className="text-xs text-[#6E6A63]">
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

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 min-w-0">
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
                            <p className="text-xs text-[#6E6A63]">
                              {spec.shortTagline}
                            </p>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="inline-block rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-[#191817]">
                              {spec.typicalUsdPerSecond === 0
                                ? '$0.00/s Local'
                                : `$${spec.typicalUsdPerSecond.toFixed(2)}/s`}
                            </span>
                            <p className="mt-1 text-[11px] font-medium tabular-nums text-[#6E6A63]">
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
                                : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#6E6A63]'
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
                                : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#6E6A63]'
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
                                : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#6E6A63]'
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
                              className="rounded-md border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-0.5 text-[10px] font-semibold tabular-nums text-[#6E6A63]"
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
      </div>
    </div>
  );
}
