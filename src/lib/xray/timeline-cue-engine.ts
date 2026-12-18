import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import {
  ODIN_PLATFORM_SPECS,
  normalizeTargetModelToPlatformSlug,
} from '@/lib/forge/odin-platform-registry';
import { assembleMasterShotPrompt } from '@/lib/forge/script-breakdown';
import type {
  Episode,
  PromptLedgerItem,
  ShowBible,
} from '@/lib/types/database.types';
import type {
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  EpisodeXRayCue,
  XRayEpisodeTimeline,
} from '@/lib/types/phase7-comfy-xray.types';

export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function resolveModelLabelFromToolSlug(toolSlug: string): string {
  if (toolSlug in ODIN_PLATFORM_SPECS) {
    return ODIN_PLATFORM_SPECS[toolSlug as keyof typeof ODIN_PLATFORM_SPECS]
      .displayName;
  }
  return AFFILIATE_TOOLS[toolSlug]?.name ?? toolSlug;
}

function inferToolSlugFromText(raw: string): string {
  const slug = normalizeTargetModelToPlatformSlug(raw);
  return ODIN_PLATFORM_SPECS[slug].affiliateToolSlug;
}

function parseTimestampPrefixSeconds(raw: string): {
  startSeconds: number | null;
  endSeconds: number | null;
  episodeNumber: number | null;
} {
  const epMatch = /E(?:P)?\s*(\d+)/i.exec(raw);
  const episodeNumber = epMatch ? Number.parseInt(epMatch[1], 10) : null;

  const rangeMatch = /(\d{1,2}:\d{2}(?::\d{2})?)\s*[-–—]\s*(\d{1,2}:\d{2}(?::\d{2})?)/.exec(raw);
  const parsePart = (t: string): number => {
    const nums = t.split(':').map((n) => Number.parseInt(n, 10));
    if (nums.some((n) => Number.isNaN(n))) return 0;
    if (nums.length === 3) return nums[0] * 3600 + nums[1] * 60 + nums[2];
    if (nums.length === 2) return nums[0] * 60 + nums[1];
    return nums[0] ?? 0;
  };

  if (rangeMatch) {
    const start = parsePart(rangeMatch[1]);
    const end = parsePart(rangeMatch[2]);
    return {
      startSeconds: start,
      endSeconds: end > start ? end : start + 5,
      episodeNumber,
    };
  }

  const singleMatch = /(\d{1,2}:\d{2}(?::\d{2})?)/.exec(raw);
  if (singleMatch) {
    return {
      startSeconds: parsePart(singleMatch[1]),
      endSeconds: null,
      episodeNumber,
    };
  }

  return { startSeconds: null, endSeconds: null, episodeNumber };
}

export function compileForgeShotsToXRayCues(params: {
  seriesId: string;
  episodes: Episode[];
  episodePlans: ForgeEpisodePlan[];
  shotCards: ForgeShotCard[];
  worldAssets: ForgeWorldAsset[];
}): EpisodeXRayCue[] {
  const { seriesId, episodes, episodePlans, shotCards, worldAssets } = params;
  const assetById = new Map<string, ForgeWorldAsset>(
    worldAssets.map((asset) => [asset.id, asset])
  );
  const epByNumber = new Map<number, Episode>(
    episodes.map((ep) => [ep.episode_number, ep])
  );
  const epById = new Map<string, Episode>(episodes.map((ep) => [ep.id, ep]));

  const sortedPlans = [...episodePlans].sort((a, b) =>
    a.season_number !== b.season_number
      ? a.season_number - b.season_number
      : a.episode_number - b.episode_number
  );

  const cues: EpisodeXRayCue[] = [];

  for (const plan of sortedPlans) {
    const linkedEpisode =
      (plan.linked_episode_id ? epById.get(plan.linked_episode_id) : undefined) ??
      epByNumber.get(plan.episode_number) ??
      null;

    const epShots = shotCards
      .filter((s) => s.episode_plan_id === plan.id)
      .sort((a, b) => a.shot_number - b.shot_number);

    let cursorSeconds = 0;
    for (const shot of epShots) {
      const duration = Number.isFinite(Number(shot.duration_seconds))
        ? Math.max(0.5, Number(shot.duration_seconds))
        : 5.0;
      const startSeconds = Number(cursorSeconds.toFixed(2));
      const endSeconds = Number((cursorSeconds + duration).toFixed(2));
      cursorSeconds = endSeconds;

      const chars = shot.character_asset_ids
        .map((id) => assetById.get(id))
        .filter((x): x is ForgeWorldAsset => Boolean(x));
      const loc = shot.location_asset_id
        ? assetById.get(shot.location_asset_id) ?? null
        : null;
      const lens = shot.lens_asset_id
        ? assetById.get(shot.lens_asset_id) ?? null
        : null;

      const assembled = assembleMasterShotPrompt({
        shot,
        characters: chars,
        location: loc,
        lensLut: lens,
      });

      const platformSlug = normalizeTargetModelToPlatformSlug(shot.target_model);
      const spec = ODIN_PLATFORM_SPECS[platformSlug];

      cues.push({
        id: shot.id,
        series_id: seriesId,
        episode_id: linkedEpisode?.id ?? plan.linked_episode_id ?? null,
        episode_number: plan.episode_number,
        shot_number: shot.shot_number,
        start_seconds: startSeconds,
        end_seconds: endSeconds,
        scene_slugline: shot.scene_slugline || plan.title,
        shot_type: shot.shot_type,
        camera_motion: shot.camera_motion,
        tool_slug: spec.affiliateToolSlug,
        model_label: spec.displayName,
        prompt_summary: assembled.positivePrompt,
        negative_prompt: assembled.negativePrompt,
        seed_lock: shot.seed_used || chars[0]?.seed_lock || null,
        character_names: chars.map((c) => c.name),
        human_craft_note: shot.human_craft_note || '',
        provenance_hash: null,
      });
    }
  }

  return cues;
}

export function resolveEpisodeXRayTimeline(params: {
  episode: Episode;
  dbCues?: EpisodeXRayCue[];
  showBible?: ShowBible | null;
}): XRayEpisodeTimeline {
  const { episode, dbCues = [], showBible } = params;

  // Priority 1: Explicit DB cues from episode_xray_cues (0007)
  const matchingDb = dbCues
    .filter(
      (c) =>
        c.episode_id === episode.id || c.episode_number === episode.episode_number
    )
    .sort((a, b) => a.start_seconds - b.start_seconds);

  if (matchingDb.length > 0) {
    const total = Math.max(
      episode.duration_seconds || 0,
      matchingDb[matchingDb.length - 1]?.end_seconds ?? 0
    );
    return {
      episodeId: episode.id,
      episodeNumber: episode.episode_number,
      cues: matchingDb,
      source: 'database_0007',
      totalDurationSeconds: Number(total.toFixed(2)),
    };
  }

  const ledger: PromptLedgerItem[] = showBible?.prompt_ledger ?? [];
  if (ledger.length === 0) {
    return {
      episodeId: episode.id,
      episodeNumber: episode.episode_number,
      cues: [],
      source: 'prompt_ledger_sliced',
      totalDurationSeconds: Math.max(episode.duration_seconds || 90, 30),
    };
  }

  // Filter to episode-specific items if any have explicit episode_number
  const scopedItems = ledger.some(
    (item) =>
      item.episode_number === episode.episode_number ||
      parseTimestampPrefixSeconds(item.shot_timestamp).episodeNumber ===
        episode.episode_number
  )
    ? ledger.filter(
        (item) =>
          item.episode_number === episode.episode_number ||
          parseTimestampPrefixSeconds(item.shot_timestamp).episodeNumber ===
            episode.episode_number
      )
    : ledger;

  const fallbackTool =
    showBible?.generation_stack?.[0]?.tool_slug || 'kling';
  const defaultChars = (showBible?.character_sheets ?? [])
    .slice(0, 3)
    .map((c) => c.name.replace(/\s*\([^)]*\)$/, '').trim())
    .filter(Boolean);

  // Priority 2: Explicit timed ledger rows (start_seconds/end_seconds or timestamp range prefixes)
  const hasExplicitTimings = scopedItems.some(
    (item) =>
      typeof item.start_seconds === 'number' ||
      parseTimestampPrefixSeconds(item.shot_timestamp).startSeconds !== null
  );

  if (hasExplicitTimings) {
    const built: EpisodeXRayCue[] = [];
    for (let i = 0; i < scopedItems.length; i += 1) {
      const item = scopedItems[i];
      const next = scopedItems[i + 1];
      const parsedCur = parseTimestampPrefixSeconds(item.shot_timestamp);
      const parsedNext = next
        ? parseTimestampPrefixSeconds(next.shot_timestamp)
        : null;

      const startSec =
        typeof item.start_seconds === 'number'
          ? item.start_seconds
          : parsedCur.startSeconds ?? (built[built.length - 1]?.end_seconds ?? 0);

      let endSec =
        typeof item.end_seconds === 'number'
          ? item.end_seconds
          : parsedCur.endSeconds ??
            (typeof next?.start_seconds === 'number'
              ? next.start_seconds
              : parsedNext?.startSeconds ?? startSec + 6);

      if (endSec <= startSec) {
        endSec = startSec + 5;
      }

      const toolSlug =
        item.tool_slug ||
        inferToolSlugFromText(`${item.sampler ?? ''} ${item.positive_prompt}`) ||
        fallbackTool;

      built.push({
        id: `ledger-timed-${episode.episode_number}-${i + 1}`,
        series_id: episode.series_id,
        episode_id: episode.id,
        episode_number: episode.episode_number,
        shot_number: item.shot_number ?? i + 1,
        start_seconds: Number(startSec.toFixed(2)),
        end_seconds: Number(endSec.toFixed(2)),
        scene_slugline:
          item.scene_slugline || `Shot ${String(item.shot_number ?? i + 1).padStart(2, '0')}`,
        shot_type: item.shot_type || 'medium',
        camera_motion: item.camera_motion || 'static',
        tool_slug: toolSlug,
        model_label: item.model_label || resolveModelLabelFromToolSlug(toolSlug),
        prompt_summary: item.positive_prompt,
        negative_prompt: item.negative_prompt ?? '',
        seed_lock: item.seed_lock ?? null,
        character_names: item.character_names ?? defaultChars,
        human_craft_note: item.human_craft_note ?? '',
        provenance_hash: null,
      });
    }

    const total = Math.max(
      episode.duration_seconds || 0,
      built[built.length - 1]?.end_seconds ?? 0
    );

    return {
      episodeId: episode.id,
      episodeNumber: episode.episode_number,
      cues: built,
      source: 'prompt_ledger_timed',
      totalDurationSeconds: Number(total.toFixed(2)),
    };
  }

  // Priority 3: Proportional equal-duration slicing across episode runtime
  const totalDuration = Math.max(episode.duration_seconds || 90, 30);
  const sliceSec = totalDuration / scopedItems.length;

  const sliced: EpisodeXRayCue[] = scopedItems.map((item, idx) => {
    const startSec = Number((idx * sliceSec).toFixed(2));
    const endSec =
      idx === scopedItems.length - 1
        ? totalDuration
        : Number(((idx + 1) * sliceSec).toFixed(2));
    const toolSlug =
      item.tool_slug ||
      inferToolSlugFromText(`${item.sampler ?? ''} ${item.positive_prompt}`) ||
      fallbackTool;

    return {
      id: `ledger-sliced-${episode.episode_number}-${idx + 1}`,
      series_id: episode.series_id,
      episode_id: episode.id,
      episode_number: episode.episode_number,
      shot_number: item.shot_number ?? idx + 1,
      start_seconds: startSec,
      end_seconds: Math.max(endSec, startSec + 1),
      scene_slugline:
        item.scene_slugline ||
        `Beat ${String(idx + 1).padStart(2, '0')} · ${item.shot_timestamp}`,
      shot_type: item.shot_type || 'medium',
      camera_motion: item.camera_motion || 'static',
      tool_slug: toolSlug,
      model_label: item.model_label || resolveModelLabelFromToolSlug(toolSlug),
      prompt_summary: item.positive_prompt,
      negative_prompt: item.negative_prompt ?? '',
      seed_lock: item.seed_lock ?? null,
      character_names: item.character_names ?? defaultChars,
      human_craft_note: item.human_craft_note ?? '',
      provenance_hash: null,
    };
  });

  return {
    episodeId: episode.id,
    episodeNumber: episode.episode_number,
    cues: sliced,
    source: 'prompt_ledger_sliced',
    totalDurationSeconds: totalDuration,
  };
}

export function findActiveXRayCueAtTime(
  cues: EpisodeXRayCue[],
  playbackSeconds: number
): EpisodeXRayCue | null {
  if (cues.length === 0) return null;
  if (playbackSeconds === Infinity) {
    return cues[cues.length - 1];
  }
  const t = Math.max(0, Number.isFinite(playbackSeconds) ? playbackSeconds : 0);

  if (t < cues[0].start_seconds) {
    return cues[0];
  }
  const lastCue = cues[cues.length - 1];
  if (t >= lastCue.end_seconds) {
    return lastCue;
  }

  let lo = 0;
  let hi = cues.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const candidate = cues[mid];
    if (t >= candidate.start_seconds && t < candidate.end_seconds) {
      return candidate;
    }
    if (t < candidate.start_seconds) {
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  return cues[Math.min(lo, cues.length - 1)] ?? null;
}

export const MIGRATION_0007_SQL = `-- 0007_comfy_bridge_and_xray_sync.sql
CREATE TABLE IF NOT EXISTS public.episode_xray_cues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_id UUID REFERENCES public.episodes(id) ON DELETE CASCADE,
  episode_number INT NOT NULL DEFAULT 1 CHECK (episode_number > 0),
  shot_number INT NOT NULL CHECK (shot_number > 0),
  start_seconds NUMERIC(7,2) NOT NULL CHECK (start_seconds >= 0),
  end_seconds NUMERIC(7,2) NOT NULL CHECK (end_seconds > start_seconds),
  scene_slugline TEXT NOT NULL DEFAULT '',
  shot_type TEXT NOT NULL DEFAULT 'medium',
  camera_motion TEXT NOT NULL DEFAULT 'static',
  tool_slug TEXT NOT NULL DEFAULT 'kling',
  model_label TEXT NOT NULL DEFAULT 'Kling AI',
  prompt_summary TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  seed_lock TEXT,
  character_names TEXT[] NOT NULL DEFAULT '{}',
  human_craft_note TEXT NOT NULL DEFAULT '',
  provenance_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (series_id, episode_number, shot_number)
);

CREATE INDEX IF NOT EXISTS idx_episode_xray_series_ep_time ON public.episode_xray_cues (series_id, episode_number, start_seconds);
CREATE INDEX IF NOT EXISTS idx_episode_xray_episode_time ON public.episode_xray_cues (episode_id, start_seconds);

ALTER TABLE public.episode_xray_cues ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "episode_xray_cues_public_read" ON public.episode_xray_cues;
CREATE POLICY "episode_xray_cues_public_read" ON public.episode_xray_cues FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.series s WHERE s.id = episode_xray_cues.series_id AND s.is_published = TRUE));

DROP POLICY IF EXISTS "episode_xray_cues_owner_all" ON public.episode_xray_cues;
CREATE POLICY "episode_xray_cues_owner_all" ON public.episode_xray_cues FOR ALL
  USING (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = episode_xray_cues.series_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = episode_xray_cues.series_id AND c.auth_user_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.maker_comfy_workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  workflow_kind TEXT NOT NULL DEFAULT 'txt2img_keyframe' CHECK (workflow_kind IN ('txt2img_keyframe', 'img2vid_motion', 'custom_api_graph')),
  description TEXT NOT NULL DEFAULT '',
  api_graph_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  node_bindings JSONB NOT NULL DEFAULT '{}'::jsonb,
  preferred_checkpoint TEXT,
  gpu_label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_maker_comfy_workflows_user_updated ON public.maker_comfy_workflows (user_id, updated_at DESC);

ALTER TABLE public.maker_comfy_workflows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "maker_comfy_workflows_owner_all" ON public.maker_comfy_workflows;
CREATE POLICY "maker_comfy_workflows_owner_all" ON public.maker_comfy_workflows FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);`;
