import {
  evaluateActiveLintHeuristicRunes,
  inferSeriesMediumTag,
  type OdinKnowledgeRune,
} from '@/lib/forge/odin-directory-guardrails';
import {
  estimateShotCostForPlatform,
  normalizeTargetModelToPlatformSlug,
  recommendPlatformForShot,
} from '@/lib/forge/odin-platform-registry';
import { runSemanticOdinShotAudit } from '@/lib/forge/odin-semantic-linter';
import { estimateScriptRuntimeSeconds } from '@/lib/forge/script-breakdown';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeShotDraft,
  ForgeShotType,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type { OdinContinuityIssue } from '@/lib/types/phase6-odin-bridge.types';

const A1_AUDIO_STEM_RE =
  /\b(?:eleven(?:labs)?|adr|tts|speech_metadata|tts_overlay_keep_sfx|tts_replace_audio|a1\s+stem|voiceover\s+stem)\b/i;

const MUTE_VIDEO_DIALOGUE_SLUGS = new Set<string>([
  'luma',
  'runway',
  'comfyui',
]);

const NEGATED_CLAUSE_AUDIT_RE =
  /\b(?:avoid|negative(?:\s+prompt)?|exclude|excluding|without|zero|no|not|never)\b(?!-)[^.;\n]*/gi;

const BG_MENTION_BEFORE_RE =
  /\b(?:out[- ]of[- ]focus|off[- ]frame|off[- ]screen|background\s+shoulder(?:\s+of)?)\b[^.;,\n]{0,24}$/i;

const BG_MENTION_AFTER_RE =
  /^(?:\s*\(\s*(?:out[- ]of[- ]focus|off[- ]frame|off[- ]screen)\s*\)|\s+(?:is|stands?|remains?|stays?|appears?|lies?)?\s*(?:out[- ]of[- ]focus|off[- ]frame|off[- ]screen)\b|['\u2019]s?\s+(?:[^.;,\n]{0,32}\b)?(?:out[- ]of[- ]focus|off[- ]frame|off[- ]screen|background\s+shoulder|shoulder\s+edge)\b)/i;

const POSSESSIVE_PROP_AFTER_RE = /^['\u2019]s\s+[a-z0-9-]+/i;

const GENERIC_CHAR_NAME_PREFIXES = new Set<string>([
  'harbor',
  'signalman',
  'watchman',
  'captain',
  'doctor',
  'dr',
  'mr',
  'mrs',
  'ms',
  'prof',
  'professor',
  'inspector',
  'archivist',
  'agent',
  'officer',
  'chief',
  'master',
  'guard',
  'clerk',
  'pilot',
  'courier',
  'ranger',
  'warden',
  'elder',
  'director',
  'narrator',
  'speaker',
  'voice',
  'old',
  'young',
  'senior',
  'junior',
  'street',
  'dock',
  'night',
  'port',
]);

function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasUnexemptCharacterMention(input: {
  positiveVisual: string;
  speakerName: string;
  shotType: ForgeShotType;
  deliveryMode: string;
  charRegex: RegExp;
}): boolean {
  const { positiveVisual, speakerName, shotType, deliveryMode, charRegex } = input;
  if (speakerName && deliveryMode !== 'offscreen_vo' && charRegex.test(speakerName)) {
    return true;
  }

  const isPropShot = shotType === 'insert' || shotType === 'extreme_close_up';
  const flags = charRegex.flags.includes('g') ? charRegex.flags : `${charRegex.flags}g`;
  const globalRe = new RegExp(charRegex.source, flags);

  let match: RegExpExecArray | null;
  while ((match = globalRe.exec(positiveVisual)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    const before = positiveVisual.slice(Math.max(0, start - 64), start);
    const after = positiveVisual.slice(end, Math.min(positiveVisual.length, end + 64));

    if (BG_MENTION_BEFORE_RE.test(before) || BG_MENTION_AFTER_RE.test(after)) {
      continue;
    }
    if (isPropShot && POSSESSIVE_PROP_AFTER_RE.test(after)) {
      continue;
    }
    return true;
  }

  return false;
}

export interface WorkspaceAuditResult {
  score: number;
  issues: OdinContinuityIssue[];
  totalEstimatedCostUsd: number;
  platformSplit: Record<string, number>;
}

export function auditWorkspaceContinuity(input: {
  episodePlans: ForgeEpisodePlan[];
  activeEpisodePlan?: ForgeEpisodePlan | null;
  shotCards: ForgeShotCard[];
  worldAssets: ForgeWorldAsset[];
  activeRunes?: ReadonlyArray<OdinKnowledgeRune>;
  seriesGenres?: ReadonlyArray<string>;
}): WorkspaceAuditResult {
  const { activeEpisodePlan, episodePlans, shotCards, worldAssets, activeRunes = [], seriesGenres } = input;
  const episodeOrder = new Map<string, number>();
  for (const plan of episodePlans) {
    episodeOrder.set(plan.id, plan.season_number * 1000 + plan.episode_number);
  }
  const scopedShots = (
    activeEpisodePlan
      ? shotCards.filter((s) => s.episode_plan_id === activeEpisodePlan.id)
      : [...shotCards]
  ).sort((a, b) => {
    if (!activeEpisodePlan && a.episode_plan_id !== b.episode_plan_id) {
      const orderA = episodeOrder.get(a.episode_plan_id) ?? 0;
      const orderB = episodeOrder.get(b.episode_plan_id) ?? 0;
      if (orderA !== orderB) return orderA - orderB;
      return a.episode_plan_id.localeCompare(b.episode_plan_id);
    }
    return a.shot_number - b.shot_number;
  });

  const assetById = new Map<string, ForgeWorldAsset>(worldAssets.map((a) => [a.id, a]));
  const characterAssets = worldAssets.filter((a) => a.asset_type === 'character');
  const charMatchEntries = characterAssets
    .map((char) => {
      const rawTokens = char.name.trim().split(/\s+/).filter(Boolean);
      const patterns: string[] = [];
      const cleanedFull = char.name.toLowerCase().replace(/[^a-z0-9_-]/g, '');
      if (rawTokens.length > 0 && cleanedFull.length >= 3) {
        const fullPattern = rawTokens
          .map((token) => escapeRegexLiteral(token.toLowerCase()))
          .join('\\s+');
        patterns.push(fullPattern);
      }
      const primaryAlias = rawTokens
        .map((token) => token.toLowerCase().replace(/[^a-z0-9_-]/g, ''))
        .find((token) => token.length >= 3 && !GENERIC_CHAR_NAME_PREFIXES.has(token));
      if (primaryAlias) {
        const aliasPattern = escapeRegexLiteral(primaryAlias);
        if (!patterns.includes(aliasPattern)) {
          patterns.push(aliasPattern);
        }
      }
      if (patterns.length === 0) return null;
      return {
        char,
        regex: new RegExp(`\\b(?:${patterns.join('|')})\\b`, 'i'),
      };
    })
    .filter((entry): entry is { char: ForgeWorldAsset; regex: RegExp } => entry !== null);
  const semanticIssues = runSemanticOdinShotAudit({
    shots: scopedShots,
    worldAssets,
    seriesGenres,
  });
  const issues: OdinContinuityIssue[] = [...semanticIssues];
  const platformSplit: Record<string, number> = {};
  let totalEstimatedCostUsd = 0;

  if (characterAssets.length === 0) {
    issues.push({
      id: 'missing-world-characters',
      severity: 'high',
      episodeNumber: activeEpisodePlan?.episode_number,
      category: 'seed_lock',
      title: 'No Locked Character Cards in World Vault',
      fixSuggestion:
        'Create at least one Character card in World (World Vault) with visual traits and a seed/--sref lock so Eye of Odin can bind actors across shots.',
    });
  } else {
    for (const char of characterAssets) {
      if (!char.seed_lock && !char.reference_image_url && !char.lora_hash) {
        issues.push({
          id: `unseeded-char-${char.id}`,
          severity: 'medium',
          category: 'seed_lock',
          title: `Character "${char.name}" lacks a Seed, LoRA, or Turnaround URL`,
          fixSuggestion:
            'Add a seed_lock (--sref), LoRA hash, or external turnaround URL in World Vault to prevent face drift across generators.',
        });
      } else if (!char.seed_lock && !char.lora_hash) {
        issues.push({
          id: `unseeded-char-tip-${char.id}`,
          severity: 'tip',
          category: 'seed_lock',
          title: `Character "${char.name}" relies on Turnaround URL without a Seed or LoRA lock`,
          fixSuggestion:
            'Add a seed_lock (--sref) or LoRA hash in World Vault alongside the turnaround URL to anchor identity across renders.',
        });
      }
    }
  }

  for (let i = 0; i < scopedShots.length; i += 1) {
    const shot = scopedShots[i];
    const prevShot = i > 0 ? scopedShots[i - 1] : null;
    const chars = shot.character_asset_ids
      .map((id) => assetById.get(id))
      .filter((x): x is ForgeWorldAsset => Boolean(x));

    const currentSlug = normalizeTargetModelToPlatformSlug(shot.target_model);
    platformSplit[currentSlug] = (platformSplit[currentSlug] ?? 0) + 1;

    totalEstimatedCostUsd += estimateShotCostForPlatform(
      currentSlug,
      shot.duration_seconds,
      {
        targetModelHint: shot.target_model,
        visualPromptHint: shot.visual_prompt,
        humanCraftNoteHint: shot.human_craft_note,
      }
    );

    // 1. Character mention unlinked or speaker missing World Vault anchor
    const deliveryMode = shot.dialogue_delivery_mode ?? 'lip_sync';
    const positiveVisual = (shot.visual_prompt ?? '').replace(NEGATED_CLAUSE_AUDIT_RE, ' ');
    for (const { char, regex } of charMatchEntries) {
      if (shot.character_asset_ids.includes(char.id)) continue;
      if (
        hasUnexemptCharacterMention({
          positiveVisual,
          speakerName: shot.speaker_name ?? '',
          shotType: shot.shot_type,
          deliveryMode,
          charRegex: regex,
        })
      ) {
        issues.push({
          id: `untagged-char-${shot.id}-${char.id}`,
          severity: 'medium',
          shotNumber: shot.shot_number,
          episodeNumber: activeEpisodePlan?.episode_number,
          category: 'wardrobe',
          title: `Sh. ${String(shot.shot_number).padStart(2, '0')} mentions "${char.name}" without World Vault tag`,
          fixSuggestion:
            `Tag ${char.name} on Shot ${shot.shot_number} in Shots so formatted prompt compilers inject their locked @Element / seed tokens.`,
        });
      }
    }

    // 2. Character has wardrobe state variants, but shot selected no variant
    const charsWithVariants = chars.filter((c) => c.state_variants.length > 0);
    const hasMappedVariant =
      charsWithVariants.some((c) => Boolean(shot.character_state_map?.[c.id]?.trim())) ||
      Boolean(shot.wardrobe_variant_label);
    if (charsWithVariants.length > 0 && !hasMappedVariant) {
      issues.push({
        id: `missing-wardrobe-${shot.id}`,
        severity: 'tip',
        shotNumber: shot.shot_number,
        category: 'wardrobe',
        title: `Sh. ${String(shot.shot_number).padStart(2, '0')} uses ${charsWithVariants[0].name} without a Wardrobe State`,
        fixSuggestion:
          `Pick "${charsWithVariants[0].state_variants[0]?.label}" or another episode state variant to preserve costume continuity.`,
      });
    }

    // 3. Spoken lip-sync dialogue assigned to a genuinely mute video path without A1/TTS/ADR stem
    const hasAudioStem =
      Boolean(shot.override_dialogue_audio_url?.trim()) ||
      shot.dialogue_audio_mode === 'tts_overlay_keep_sfx' ||
      shot.dialogue_audio_mode === 'tts_replace_audio' ||
      A1_AUDIO_STEM_RE.test(shot.sfx_ambient_note) ||
      A1_AUDIO_STEM_RE.test(shot.human_craft_note);
    if (
      MUTE_VIDEO_DIALOGUE_SLUGS.has(currentSlug) &&
      deliveryMode === 'lip_sync' &&
      shot.dialogue_line.trim().length > 0 &&
      !hasAudioStem
    ) {
      issues.push({
        id: `mute-dialogue-${shot.id}`,
        severity: 'high',
        shotNumber: shot.shot_number,
        category: 'dialogue_audio',
        title: `Sh. ${String(shot.shot_number).padStart(2, '0')} has spoken dialogue on mute model (${shot.target_model})`,
        fixSuggestion:
          'Switch this shot to a native/studio dialogue path (Veo, Seedance, Kling, Higgsfield, Hailuo, or ElevenLabs), set Delivery Mode to Telepathy/Off-screen VO, or log an A1/ADR/TTS stem in SFX / Craft Notes.',
      });
    }

    // 4. Same location match-cut continuity / camera axis collision
    if (prevShot) {
      if (
        prevShot.location_asset_id &&
        prevShot.location_asset_id === shot.location_asset_id &&
        prevShot.last_frame_url &&
        !shot.links_from_prev_end_frame
      ) {
        issues.push({
          id: `unlinked-matchcut-${shot.id}`,
          severity: 'tip',
          shotNumber: shot.shot_number,
          category: 'match_cut',
          title: `Sh. ${String(shot.shot_number).padStart(2, '0')} shares location with Sh. ${String(prevShot.shot_number).padStart(2, '0')}`,
          fixSuggestion:
            `Enable Match-Cut Link between Shot ${prevShot.shot_number} and Shot ${shot.shot_number} to bridge the previous end-frame directly.`,
        });
      }

      if (
        (prevShot.camera_motion === 'pan_left' && shot.camera_motion === 'pan_right') ||
        (prevShot.camera_motion === 'pan_right' && shot.camera_motion === 'pan_left')
      ) {
        issues.push({
          id: `camera-axis-${shot.id}`,
          severity: 'medium',
          shotNumber: shot.shot_number,
          category: 'camera_axis',
          title: `Camera pan reversal between Sh. ${prevShot.shot_number} and Sh. ${shot.shot_number}`,
          fixSuggestion:
            'Opposing horizontal pans across consecutive cuts can break 180-degree screen direction unless separated by a cutaway insert.',
        });
      }

      if (
        activeEpisodePlan &&
        shot.aspect_ratio !== activeEpisodePlan.target_aspect_ratio
      ) {
        issues.push({
          id: `ratio-drift-${shot.id}`,
          severity: 'medium',
          shotNumber: shot.shot_number,
          category: 'aspect_ratio',
          title: `Sh. ${String(shot.shot_number).padStart(2, '0')} aspect ratio (${shot.aspect_ratio}) differs from episode target (${activeEpisodePlan.target_aspect_ratio})`,
          fixSuggestion: `Align Shot ${shot.shot_number} aspect ratio to ${activeEpisodePlan.target_aspect_ratio} unless an intentional IMAX/letterbox shift is planned.`,
        });
      }
    }
  }

  // 5. Phase 18/20.1 active lint_heuristic Odin Runes (engine, medium, aspect, triggerConditions & keyword conflict aware)
  if (activeRunes.length > 0 && scopedShots.length > 0) {
    const hasShowMediumContext =
      Boolean(seriesGenres?.some((genre) => genre.trim().length > 0)) ||
      worldAssets.some((asset) => asset.asset_type === 'lens_lut');
    const showMediumTag = hasShowMediumContext
      ? inferSeriesMediumTag({ seriesGenres, worldAssets })
      : undefined;
    const lintIssues = evaluateActiveLintHeuristicRunes({
      shots: scopedShots,
      worldAssets,
      activeRunes,
      seriesGenres,
      ...(showMediumTag ? { mediumTag: showMediumTag } : {}),
    });
    for (const lintIssue of lintIssues) {
      issues.push({
        id: lintIssue.id,
        severity: lintIssue.severity,
        shotNumber: lintIssue.shotNumber,
        category: lintIssue.category,
        title: lintIssue.title,
        fixSuggestion: lintIssue.fixSuggestion,
      });
    }
  }

  let deduction = 0;
  for (const issue of issues) {
    if (issue.severity === 'high') deduction += 14;
    else if (issue.severity === 'medium') deduction += 7;
    else deduction += 2;
  }

  const score = Math.max(18, Math.min(100, 100 - deduction));

  return {
    score,
    issues: issues.slice(0, 14),
    totalEstimatedCostUsd: Number(totalEstimatedCostUsd.toFixed(2)),
    platformSplit,
  };
}

export function expandDirectiveToShotDraftsHeuristic(params: {
  directorBrief: string;
  episodePlan?: ForgeEpisodePlan | null;
  worldAssets: ForgeWorldAsset[];
  maxShots: number;
  defaultAspectRatio: AspectRatio;
  preferredPlatform?: string;
}): ForgeShotDraft[] {
  const {
    directorBrief,
    episodePlan,
    worldAssets,
    maxShots,
    defaultAspectRatio,
    preferredPlatform,
  } = params;

  const cleanBrief =
    directorBrief.trim() ||
    episodePlan?.a_plot_beat?.trim() ||
    episodePlan?.logline_beat?.trim() ||
    'Atmospheric opening conflict establishing character tension and spatial stakes.';

  const characters = worldAssets.filter((a) => a.asset_type === 'character');
  const firstLocation = worldAssets.find((a) => a.asset_type === 'location') ?? null;
  const firstLens = worldAssets.find((a) => a.asset_type === 'lens_lut') ?? null;

  const matchedChars = characters.filter((c) => {
    const token = (c.name.split(/\s+/)[0] ?? c.name).toLowerCase();
    return token.length >= 2 && cleanBrief.toLowerCase().includes(token);
  });
  const activeChars =
    matchedChars.length > 0 ? matchedChars : characters.slice(0, 2);

  const sentences = cleanBrief
    .split(/(?<=[.!?])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);

  const targetCount = Math.min(
    Math.max(3, maxShots),
    Math.max(3, Math.min(maxShots, sentences.length + 2))
  );

  const pacing = estimateScriptRuntimeSeconds(cleanBrief);
  const beatTemplates: Array<{
    shot_type: ForgeShotType;
    camera_motion: ForgeCameraMotion;
    duration: number;
    craft: string;
    buildPrompt: (idx: number, detail: string) => string;
  }> = [
    {
      shot_type: 'establishing',
      camera_motion: 'slow_push_in',
      duration: 6.0,
      craft: 'Establishing spatial architecture and tonal contrast.',
      buildPrompt: (_idx, detail) =>
        `Wide architectural opener establishing atmosphere: ${detail}`,
    },
    {
      shot_type: 'medium',
      camera_motion: 'tracking_dolly',
      duration: 5.5,
      craft: 'Choreographed character entrance maintaining eyeline anchor.',
      buildPrompt: (_idx, detail) =>
        `Character enters frame with deliberate weight: ${detail}`,
    },
    {
      shot_type: 'close_up',
      camera_motion: 'static',
      duration: 4.5,
      craft: 'Tight emotional beat isolating subtle reaction before turn.',
      buildPrompt: (_idx, detail) =>
        `Intimate facial close-up isolating tension: ${detail}`,
    },
    {
      shot_type: 'insert',
      camera_motion: 'slow_push_in',
      duration: 3.5,
      craft: 'Tactile diegetic prop/detail motivating next turn.',
      buildPrompt: (_idx, detail) =>
        `Detailed insert beat clarifying critical narrative clue: ${detail}`,
    },
    {
      shot_type: 'over_shoulder',
      camera_motion: 'pan_right',
      duration: 5.0,
      craft: 'Spatial confrontational coverage locking screen direction.',
      buildPrompt: (_idx, detail) =>
        `Over-the-shoulder perspective intensifying dramatic stakes: ${detail}`,
    },
    {
      shot_type: 'wide',
      camera_motion: 'crane_up',
      duration: 6.0,
      craft: 'Elevated closing beat leaving narrative hook suspended.',
      buildPrompt: (_idx, detail) =>
        `Pulling crane reveal widening scale as consequence lands: ${detail}`,
    },
  ];

  const drafts: ForgeShotDraft[] = [];
  const slugBase = firstLocation
    ? `SCENE · ${firstLocation.name.toUpperCase()}`
    : episodePlan
      ? `EP ${String(episodePlan.episode_number).padStart(2, '0')} · DIRECTED SEQUENCE`
      : 'SCENE 01 · ODIN BREAKDOWN';

  for (let i = 0; i < targetCount; i += 1) {
    const template = beatTemplates[i % beatTemplates.length];
    const sourceSentence =
      sentences[i] ?? sentences[i % Math.max(1, sentences.length)] ?? cleanBrief;
    const isDialogueBeat = sourceSentence.includes('"') || sourceSentence.includes(':');
    const draftBase: ForgeShotDraft = {
      shot_number: i + 1,
      scene_slugline: slugBase,
      shot_type: template.shot_type,
      camera_motion: template.camera_motion,
      aspect_ratio: episodePlan?.target_aspect_ratio ?? defaultAspectRatio,
      duration_seconds: pacing.scriptEstimatedSeconds > 45 ? template.duration + 0.5 : template.duration,
      target_model: 'Kling',
      visual_prompt: template.buildPrompt(i, sourceSentence),
      negative_prompt: 'blurry, distorted anatomy, watermark, frame border',
      seed_used: activeChars[0]?.seed_lock ?? null,
      sampler_cfg: null,
      dialogue_line: isDialogueBeat ? sourceSentence.replace(/^[^:]+:\s*/, '').replace(/^"|"$/g, '') : '',
      speaker_name: isDialogueBeat ? activeChars[0]?.name ?? '' : '',
      sfx_ambient_note: i === 0 ? 'Low room tone, distant atmospheric bed' : '',
      first_frame_url: null,
      last_frame_url: null,
      links_from_prev_end_frame: i > 0 && template.shot_type !== 'establishing',
      character_asset_ids: activeChars.map((c) => c.id),
      wardrobe_variant_label: activeChars[0]?.state_variants[0]?.label ?? null,
      location_asset_id: firstLocation?.id ?? null,
      lens_asset_id: firstLens?.id ?? null,
      human_craft_note: `Eye of Odin beat ${i + 1}: ${template.craft}`,
      render_status: 'planned',
    };

    if (preferredPlatform && preferredPlatform !== 'auto') {
      draftBase.target_model = preferredPlatform;
    } else {
      const rec = recommendPlatformForShot(
        { ...draftBase, id: `draft-${i}` },
        activeChars,
        firstLocation,
        firstLens
      );
      draftBase.target_model = rec.targetModelLabel;
    }

    drafts.push(draftBase);
  }

  return drafts;
}

export const MIGRATION_0006_SQL = `-- 0006_eye_of_odin_and_take_bin.sql
CREATE TABLE IF NOT EXISTS public.forge_shot_takes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shot_card_id UUID REFERENCES public.forge_shot_cards(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_plan_id UUID REFERENCES public.forge_episode_plans(id) ON DELETE CASCADE,
  take_number INT NOT NULL DEFAULT 1 CHECK (take_number BETWEEN 1 AND 50),
  platform_slug TEXT NOT NULL,
  execution_mode TEXT NOT NULL DEFAULT 'launchpad' CHECK (execution_mode IN ('launchpad', 'byok_api', 'manual_embed')),
  compiled_prompt TEXT NOT NULL DEFAULT '',
  dialect_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  provider_job_id TEXT,
  provider_status_url TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('awaiting_external', 'queued', 'rendering', 'succeeded', 'failed')),
  preview_video_url TEXT,
  preview_expires_at TIMESTAMPTZ,
  embed_provider TEXT CHECK (embed_provider IS NULL OR embed_provider IN ('youtube', 'vimeo', 'bunny_stream')),
  embed_external_id TEXT,
  duration_seconds NUMERIC(5,1),
  estimated_cost_usd NUMERIC(6,3),
  is_winning_take BOOLEAN NOT NULL DEFAULT FALSE,
  selection_rationale TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_shot_takes_series_shot ON public.forge_shot_takes (series_id, shot_card_id, take_number DESC);
CREATE INDEX IF NOT EXISTS idx_forge_shot_takes_winner ON public.forge_shot_takes (shot_card_id, is_winning_take);

ALTER TABLE public.forge_shot_takes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "forge_shot_takes_owner_all" ON public.forge_shot_takes;
CREATE POLICY "forge_shot_takes_owner_all" ON public.forge_shot_takes FOR ALL
  USING (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_shot_takes.series_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_shot_takes.series_id AND c.auth_user_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.forge_odin_directives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_plan_id UUID REFERENCES public.forge_episode_plans(id) ON DELETE SET NULL,
  directive_mode TEXT NOT NULL CHECK (directive_mode IN ('scene_expansion', 'platform_routing', 'continuity_audit', 'dialect_compile')),
  engine_source TEXT NOT NULL DEFAULT 'heuristic' CHECK (engine_source IN ('heuristic', 'gemini_server', 'byok_llm')),
  summary_headline TEXT NOT NULL,
  directive_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_odin_directives_series ON public.forge_odin_directives (series_id, created_at DESC);

ALTER TABLE public.forge_odin_directives ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "forge_odin_directives_owner_all" ON public.forge_odin_directives;
CREATE POLICY "forge_odin_directives_owner_all" ON public.forge_odin_directives FOR ALL
  USING (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_odin_directives.series_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_odin_directives.series_id AND c.auth_user_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.maker_provider_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('gemini_veo', 'higgsfield', 'fal_ai', 'runway', 'openrouter', 'openai')),
  storage_mode TEXT NOT NULL DEFAULT 'device_only' CHECK (storage_mode IN ('device_only', 'encrypted_cloud')),
  key_hint TEXT NOT NULL,
  encrypted_key_ciphertext TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

ALTER TABLE public.maker_provider_connections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "maker_provider_connections_owner_all" ON public.maker_provider_connections;
CREATE POLICY "maker_provider_connections_owner_all" ON public.maker_provider_connections FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);`;
