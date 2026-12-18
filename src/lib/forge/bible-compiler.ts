import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import {
  normalizeTargetModelToPlatformSlug,
  ODIN_PLATFORM_SPECS,
} from '@/lib/forge/odin-platform-registry';
import { assembleMasterShotPrompt } from '@/lib/forge/script-breakdown';
import type {
  CharacterSheetItem,
  Episode,
  GenerationStackItem,
  HumanAuthorshipLog,
  PromptLedgerItem,
  ShowBible,
} from '@/lib/types/database.types';
import type {
  ForgeCompileSummary,
  ForgeEpisodePlan,
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type { OdinPlatformSlug } from '@/lib/types/phase6-odin-bridge.types';

export interface ForgeBibleShotTakeInput {
  id?: string;
  shot_card_id?: string | null;
  platform_slug?: string;
  is_winning_take?: boolean;
  selection_rationale?: string;
  dialect_payload?: Record<string, unknown>;
}

export interface CompileForgeBibleInput {
  seriesTitle: string;
  creatorName: string;
  worldAssets: ForgeWorldAsset[];
  episodePlans: ForgeEpisodePlan[];
  shotCards: ForgeShotCard[];
  episodes?: Episode[];
  shotTakes?: ForgeBibleShotTakeInput[];
  existingBible?: Partial<ShowBible> | null;
}

export interface CompiledShowBiblePayload {
  generation_stack: GenerationStackItem[];
  character_sheets: CharacterSheetItem[];
  prompt_ledger: PromptLedgerItem[];
  world_lore_markdown: string | null;
  timeline_rules_markdown: string | null;
  human_authorship_log: HumanAuthorshipLog;
  summary: ForgeCompileSummary;
}

function mapToolNameToSlugAndCategory(rawTool: string): {
  tool_slug: string;
  tool_name: string;
  category: string;
} {
  const lower = rawTool.toLowerCase();
  if (lower.includes('kling')) {
    return { tool_slug: 'kling-1-6', tool_name: AFFILIATE_TOOLS['kling-1-6'].name, category: 'Video Generation' };
  }
  if (lower.includes('higgs')) {
    return {
      tool_slug: 'higgsfield',
      tool_name: AFFILIATE_TOOLS.higgsfield?.name ?? 'Higgsfield Cinema Studio',
      category: 'Video Generation',
    };
  }
  if (lower.includes('runway')) {
    return { tool_slug: 'runway', tool_name: AFFILIATE_TOOLS.runway.name, category: 'Video Generation' };
  }
  if (lower.includes('veo')) {
    return { tool_slug: 'veo-3', tool_name: AFFILIATE_TOOLS['veo-3'].name, category: 'Video Generation' };
  }
  if (lower.includes('luma')) {
    return { tool_slug: 'luma', tool_name: AFFILIATE_TOOLS.luma.name, category: 'Video Generation' };
  }
  if (lower.includes('comfy') || lower.includes('flux')) {
    return {
      tool_slug: 'comfyui',
      tool_name: AFFILIATE_TOOLS.comfyui?.name ?? 'ComfyUI / Flux Local',
      category: 'Local GPU Node Graph',
    };
  }
  if (lower.includes('eleven')) {
    return { tool_slug: 'elevenlabs', tool_name: AFFILIATE_TOOLS.elevenlabs.name, category: 'Voice & Sound' };
  }
  if (lower.includes('midjourney')) {
    return { tool_slug: 'midjourney', tool_name: AFFILIATE_TOOLS.midjourney.name, category: 'Keyframe Concept' };
  }
  const cleanName = rawTool.trim();
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom-tool';
  return { tool_slug: slug, tool_name: cleanName, category: 'AI Filmmaking Pipeline' };
}

function formatEpisodeShotTimestamp(episodeNumber: number, cumulativeSeconds: number): string {
  const epPrefix = `E${String(episodeNumber).padStart(2, '0')}`;
  const mins = Math.floor(cumulativeSeconds / 60);
  const secs = Math.floor(cumulativeSeconds % 60);
  return `${epPrefix} ${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function resolveTakePlatformLabel(platformSlug: string | undefined): string {
  if (!platformSlug) return '';
  if (platformSlug in ODIN_PLATFORM_SPECS) {
    return ODIN_PLATFORM_SPECS[platformSlug as OdinPlatformSlug].targetModelLabel;
  }
  return platformSlug;
}

export function compileForgeWorkspaceToShowBible({
  seriesTitle,
  creatorName,
  worldAssets,
  episodePlans,
  shotCards,
  episodes = [],
  shotTakes = [],
  existingBible,
}: CompileForgeBibleInput): CompiledShowBiblePayload {
  const winningTakes = shotTakes.filter((t) => Boolean(t.is_winning_take));
  const winningTakeByShotId = new Map<string, ForgeBibleShotTakeInput>();
  for (const take of winningTakes) {
    if (take.shot_card_id) {
      winningTakeByShotId.set(take.shot_card_id, take);
    }
  }

  // 1. Build distinct Generation Stack from World Vault checkpoints + Shot target models + winning takes + existing bible stack
  const stackBySlug = new Map<string, GenerationStackItem>();
  for (const prev of existingBible?.generation_stack ?? []) {
    if (prev.tool_slug && prev.tool_name) {
      stackBySlug.set(prev.tool_slug, prev);
    }
  }

  for (const asset of worldAssets) {
    if (asset.model_checkpoint && asset.model_checkpoint.trim()) {
      const mapped = mapToolNameToSlugAndCategory(asset.model_checkpoint);
      if (!stackBySlug.has(mapped.tool_slug)) {
        stackBySlug.set(mapped.tool_slug, {
          category: mapped.category,
          tool_slug: mapped.tool_slug,
          tool_name: mapped.tool_name,
          notes: `World Vault lock: ${asset.name}`,
        });
      }
    }
  }

  for (const shot of shotCards) {
    if (shot.target_model && shot.target_model.trim()) {
      const mapped = mapToolNameToSlugAndCategory(shot.target_model);
      if (!stackBySlug.has(mapped.tool_slug)) {
        stackBySlug.set(mapped.tool_slug, {
          category: mapped.category,
          tool_slug: mapped.tool_slug,
          tool_name: mapped.tool_name,
          notes: 'Used across serialized Forge shot sequence',
        });
      }
    }
  }

  for (const take of winningTakes) {
    const platformLabel = resolveTakePlatformLabel(take.platform_slug);
    if (!platformLabel) continue;
    const mapped = mapToolNameToSlugAndCategory(platformLabel);
    if (!stackBySlug.has(mapped.tool_slug)) {
      stackBySlug.set(mapped.tool_slug, {
        category: mapped.category,
        tool_slug: mapped.tool_slug,
        tool_name: mapped.tool_name,
        notes: 'Winning take selected in Forge Take Bin',
      });
    }
  }

  const generation_stack = Array.from(stackBySlug.values());

  // 2. Build Character Sheets from World Vault 'character' assets
  const characterAssets = worldAssets.filter((a) => a.asset_type === 'character');
  const character_sheets: CharacterSheetItem[] = characterAssets.map((asset) => {
    const srefMatch = /--sref\s+([A-Za-z0-9:_-]+)/i.exec(
      `${asset.visual_prompt} ${asset.seed_lock ?? ''}`
    );
    const variantSummary =
      asset.state_variants.length > 0
        ? asset.state_variants.map((v) => `${v.label} (${v.episodeRange || 'Arc'})`).join(', ')
        : '';

    return {
      name: asset.role_tag ? `${asset.name} (${asset.role_tag})` : asset.name,
      seed:
        [
          asset.seed_lock?.trim() || 'Consistency-Locked',
          variantSummary ? `Variants: ${variantSummary}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      sref_code: srefMatch?.[1],
      lora_url: asset.lora_hash?.trim() || undefined,
      turnaround_img: asset.reference_image_url?.trim() || undefined,
    };
  });

  // Preserve manual existing character sheets if World Vault has none yet
  const finalCharacterSheets =
    character_sheets.length > 0 ? character_sheets : existingBible?.character_sheets ?? [];

  // 3. Build Prompt Ledger ordered by (episode_number, shot_number) with X-Ray timing metadata
  const assetById = new Map<string, ForgeWorldAsset>(worldAssets.map((a) => [a.id, a]));
  const planById = new Map<string, ForgeEpisodePlan>(episodePlans.map((p) => [p.id, p]));
  const episodeById = new Map<string, Episode>(episodes.map((ep) => [ep.id, ep]));
  const episodeByNumber = new Map<number, Episode>(
    episodes.map((ep) => [ep.episode_number, ep])
  );

  const sortedPlans = [...episodePlans].sort((a, b) =>
    a.season_number !== b.season_number
      ? a.season_number - b.season_number
      : a.episode_number - b.episode_number
  );

  const orderedShots: Array<{
    episodeNumber: number;
    planTitle: string;
    shot: ForgeShotCard;
    startSeconds: number;
    endSeconds: number;
  }> = [];

  for (const plan of sortedPlans) {
    const linkedEpisode =
      (plan.linked_episode_id ? episodeById.get(plan.linked_episode_id) : undefined) ??
      episodeByNumber.get(plan.episode_number) ??
      null;
    const episodeNumber = linkedEpisode?.episode_number ?? plan.episode_number;

    const epShots = shotCards
      .filter((s) => s.episode_plan_id === plan.id)
      .sort((a, b) => a.shot_number - b.shot_number);

    let runningSec = 0;
    for (const shot of epShots) {
      const duration = Number.isFinite(Number(shot.duration_seconds))
        ? Math.max(0.5, Number(shot.duration_seconds))
        : 5.0;
      const startSeconds = Number(runningSec.toFixed(2));
      const endSeconds = Number((runningSec + duration).toFixed(2));
      runningSec = endSeconds;
      orderedShots.push({
        episodeNumber,
        planTitle: plan.title,
        shot,
        startSeconds,
        endSeconds,
      });
    }
  }

  // Fallback if shots exist without matching plan map
  if (orderedShots.length === 0 && shotCards.length > 0) {
    const fallbackShots = [...shotCards].sort((a, b) => a.shot_number - b.shot_number);
    const runningByEpisode = new Map<number, number>();
    for (const shot of fallbackShots) {
      const plan = planById.get(shot.episode_plan_id);
      const epNum = plan?.episode_number ?? 1;
      const cur = runningByEpisode.get(epNum) ?? 0;
      const duration = Number.isFinite(Number(shot.duration_seconds))
        ? Math.max(0.5, Number(shot.duration_seconds))
        : 5.0;
      const startSeconds = Number(cur.toFixed(2));
      const endSeconds = Number((cur + duration).toFixed(2));
      runningByEpisode.set(epNum, endSeconds);
      orderedShots.push({
        episodeNumber: epNum,
        planTitle: plan?.title ?? `Episode ${String(epNum).padStart(2, '0')}`,
        shot,
        startSeconds,
        endSeconds,
      });
    }
  }

  const prompt_ledger: PromptLedgerItem[] = orderedShots
    .map(({ episodeNumber, planTitle, shot, startSeconds, endSeconds }) => {
      const chars = shot.character_asset_ids
        .map((id) => assetById.get(id))
        .filter((x): x is ForgeWorldAsset => Boolean(x));
      const loc = shot.location_asset_id ? assetById.get(shot.location_asset_id) ?? null : null;
      const lens = shot.lens_asset_id ? assetById.get(shot.lens_asset_id) ?? null : null;
      const assembled = assembleMasterShotPrompt({
        shot,
        characters: chars,
        location: loc,
        lensLut: lens,
      });

      const cfgMatch = shot.sampler_cfg ? /(\d+(?:\.\d+)?)/.exec(shot.sampler_cfg) : null;
      const parsedCfg = cfgMatch ? Number(cfgMatch[1]) : undefined;

      const winningTake = winningTakeByShotId.get(shot.id);
      const rawModelCandidate =
        shot.target_model?.trim() || winningTake?.platform_slug || 'Kling';
      const platformSlug = normalizeTargetModelToPlatformSlug(rawModelCandidate);
      const spec = ODIN_PLATFORM_SPECS[platformSlug];

      const characterNames = chars.map((c) => c.name.trim()).filter(Boolean);
      const resolvedSeedLock =
        shot.seed_used?.trim() ||
        chars.find((c) => Boolean(c.seed_lock?.trim()))?.seed_lock?.trim() ||
        undefined;
      const sceneSlugline =
        shot.scene_slugline.trim() ||
        planTitle.trim() ||
        `Shot ${String(shot.shot_number).padStart(2, '0')}`;

      return {
        shot_timestamp: `${formatEpisodeShotTimestamp(episodeNumber, startSeconds)} · Sh.${String(shot.shot_number).padStart(2, '0')}`,
        positive_prompt: assembled.positivePrompt,
        negative_prompt: assembled.negativePrompt || undefined,
        sampler: shot.sampler_cfg?.trim() || shot.target_model,
        cfg: parsedCfg && Number.isFinite(parsedCfg) ? parsedCfg : undefined,
        episode_number: episodeNumber,
        shot_number: shot.shot_number,
        start_seconds: startSeconds,
        end_seconds: endSeconds,
        tool_slug: spec.affiliateToolSlug,
        model_label: spec.displayName,
        shot_type: shot.shot_type,
        camera_motion: shot.camera_motion,
        character_names: characterNames,
        seed_lock: resolvedSeedLock,
        scene_slugline: sceneSlugline,
        human_craft_note: shot.human_craft_note.trim(),
      };
    })
    .filter((item) => item.positive_prompt.trim().length > 0);

  const finalPromptLedger =
    prompt_ledger.length > 0 ? prompt_ledger : existingBible?.prompt_ledger ?? [];

  // 4. Compile World Lore Markdown
  const locations = worldAssets.filter((a) => a.asset_type === 'location');
  const props = worldAssets.filter((a) => a.asset_type === 'prop');
  const lenses = worldAssets.filter((a) => a.asset_type === 'lens_lut');
  const sounds = worldAssets.filter((a) => a.asset_type === 'sound_motif');

  const loreSections: string[] = [];
  if (locations.length > 0 || props.length > 0 || lenses.length > 0 || sounds.length > 0) {
    loreSections.push(`## ${seriesTitle} — Compiled World Vault`);
    if (locations.length > 0) {
      loreSections.push(
        '### Key Locations & Set Plates\n' +
          locations
            .map(
              (l) =>
                `- **${l.name}**${l.role_tag ? ` (${l.role_tag})` : ''}: ${l.visual_prompt || 'Architectural plate locked in Forge World Vault.'}`
            )
            .join('\n')
      );
    }
    if (props.length > 0) {
      loreSections.push(
        '### Canon Props & Artifacts\n' +
          props.map((p) => `- **${p.name}**: ${p.visual_prompt || p.role_tag || 'Key recurring artifact.'}`).join('\n')
      );
    }
    if (lenses.length > 0) {
      loreSections.push(
        '### Virtual Lens & Color LUT Architecture\n' +
          lenses
            .map((lens) => {
              const r = lens.camera_lut_rules;
              const specs = [r.lensStock, r.filmGrain, r.lightingPalette, r.colorLut]
                .filter(Boolean)
                .join(' · ');
              return `- **${lens.name}**: ${specs || lens.visual_prompt}`;
            })
            .join('\n')
      );
    }
    if (sounds.length > 0) {
      loreSections.push(
        '### Sonic & Score Motifs\n' +
          sounds.map((s) => `- **${s.name}**: ${s.voice_profile || s.visual_prompt || 'Recurring thematic cue.'}`).join('\n')
      );
    }
  } else if (existingBible?.world_lore_markdown) {
    loreSections.push(existingBible.world_lore_markdown);
  }

  const world_lore_markdown = loreSections.join('\n\n').trim() || null;

  // 5. Compile Timeline & Season Arc Rules Markdown
  const timelineLines: string[] = [];
  if (sortedPlans.length > 0) {
    timelineLines.push(`## Season Beat & Episode Continuity Ledger`);
    for (const plan of sortedPlans) {
      const epShotsCount = shotCards.filter((s) => s.episode_plan_id === plan.id).length;
      const summaryParts = [
        plan.logline_beat.trim(),
        plan.a_plot_beat.trim() ? `A-Plot: ${plan.a_plot_beat.trim()}` : '',
        plan.cliffhanger_hook.trim() ? `Hook: ${plan.cliffhanger_hook.trim()}` : '',
        plan.continuity_notes.trim() ? `Continuity: ${plan.continuity_notes.trim()}` : '',
      ].filter(Boolean);
      timelineLines.push(
        `- **S${String(plan.season_number).padStart(2, '0')}E${String(plan.episode_number).padStart(2, '0')} — ${plan.title}** [${plan.status}, ${epShotsCount} shots]: ${summaryParts.join(' · ') || 'Scheduled episodic chapter.'}`
      );
    }
  } else if (existingBible?.timeline_rules_markdown) {
    timelineLines.push(existingBible.timeline_rules_markdown);
  }

  const timeline_rules_markdown = timelineLines.join('\n').trim() || null;

  // 6. Compile Human Authorship Log (USCO & EU AI Act Art. 50 Provenance)
  const craftNotes = shotCards
    .map((s) => s.human_craft_note.trim())
    .filter(Boolean);
  const matchCutCount = shotCards.filter((s) => s.links_from_prev_end_frame).length;
  const scriptedEpisodesCount = episodePlans.filter((e) => e.script_markdown.trim().length > 0).length;

  const evaluatedPlatforms = Array.from(
    new Set(
      shotTakes
        .map((t) => resolveTakePlatformLabel(t.platform_slug))
        .filter(Boolean)
    )
  );
  const takeRationales = Array.from(
    new Set(
      [
        ...winningTakes.map((t) => (t.selection_rationale ?? '').trim()),
        ...shotTakes
          .filter((t) => !t.is_winning_take)
          .map((t) => (t.selection_rationale ?? '').trim()),
      ].filter(Boolean)
    )
  );

  const comfyWorkflowProvenance = shotTakes
    .map((take) => {
      const payload = take.dialect_payload;
      if (!payload || typeof payload !== 'object') return null;
      const rawSha = payload.workflowSha256 ?? payload.workflow_sha256;
      if (typeof rawSha !== 'string' || !rawSha.trim()) return null;
      const gpuName = typeof payload.gpuName === 'string' ? payload.gpuName.trim() : '';
      return {
        sha: rawSha.trim(),
        gpuName,
      };
    })
    .filter((item): item is { sha: string; gpuName: string } => item !== null);

  const uniqueComfyDigests = Array.from(
    new Set(comfyWorkflowProvenance.map((entry) => entry.sha))
  );
  const uniqueComfyGpus = Array.from(
    new Set(comfyWorkflowProvenance.map((entry) => entry.gpuName).filter(Boolean))
  );

  const takeCurationSummary =
    shotTakes.length > 0
      ? `Multi-take curation: evaluated ${shotTakes.length} ${shotTakes.length === 1 ? 'take' : 'takes'}${evaluatedPlatforms.length > 0 ? ` across ${evaluatedPlatforms.join('/')}` : ''}; locked ${winningTakes.length} winning ${winningTakes.length === 1 ? 'take' : 'takes'}.`
      : '';
  const takeRationaleSummary =
    takeRationales.length > 0
      ? `Human take selection rationales: ${takeRationales.slice(0, 6).join(' | ')}`
      : '';
  const comfyDigestSummary =
    uniqueComfyDigests.length > 0
      ? `ComfyUI workflow SHA-256 provenance (${uniqueComfyDigests.length} ${uniqueComfyDigests.length === 1 ? 'graph' : 'graphs'}): ${uniqueComfyDigests.slice(0, 6).join(', ')}${uniqueComfyDigests.length > 6 ? ` (+${uniqueComfyDigests.length - 6} more)` : ''}${uniqueComfyGpus.length > 0 ? ` on ${uniqueComfyGpus.slice(0, 3).join(', ')}` : ''}.`
      : '';

  const takeCraftSignalCount =
    shotTakes.length > 0
      ? Math.max(
          1,
          shotTakes.filter((t) => {
            const payload = t.dialect_payload;
            const hasWorkflowSha = Boolean(
              payload &&
                typeof payload === 'object' &&
                typeof (payload.workflowSha256 ?? payload.workflow_sha256) === 'string' &&
                String(payload.workflowSha256 ?? payload.workflow_sha256).trim().length > 0
            );
            return (
              Boolean(t.is_winning_take) ||
              (t.selection_rationale ?? '').trim().length > 0 ||
              hasWorkflowSha
            );
          }).length
        )
      : 0;
  const takeHoursContribution = shotTakes.length * 0.1 + winningTakes.length * 0.05;

  const estimatedCraftHours = Math.max(
    existingBible?.human_authorship_log?.manual_inpainting_hours ?? 0,
    Number(
      (
        episodePlans.length * 0.75 +
        worldAssets.length * 0.4 +
        shotCards.length * 0.15 +
        takeHoursContribution
      ).toFixed(1)
    )
  );

  const compiledCompositingNotes = [
    existingBible?.human_authorship_log?.compositing_notes?.trim(),
    `Forge Production OS compilation: ${episodePlans.length} episode plans (${scriptedEpisodesCount} scripted), ${shotCards.length} sequenced shots (${matchCutCount} match-cut end-frame continuity links).`,
    takeCurationSummary,
    comfyDigestSummary,
    takeRationaleSummary,
    craftNotes.length > 0 ? `Selected craft decisions: ${craftNotes.slice(0, 6).join(' | ')}` : '',
  ]
    .filter(Boolean)
    .join(' ');

  const defaultEditorLabel =
    uniqueComfyDigests.length > 0
      ? `${creatorName} (FableForge Episodic Sequencer + ComfyUI Local Bridge)`
      : `${creatorName} (FableForge Episodic Sequencer)`;

  const human_authorship_log: HumanAuthorshipLog = {
    script_author: existingBible?.human_authorship_log?.script_author || creatorName || undefined,
    manual_inpainting_hours: estimatedCraftHours > 0 ? estimatedCraftHours : undefined,
    nle_editor: existingBible?.human_authorship_log?.nle_editor || defaultEditorLabel,
    compositing_notes: compiledCompositingNotes || undefined,
    voice_provenance:
      existingBible?.human_authorship_log?.voice_provenance ||
      (sounds.length > 0
        ? `Locked sonic motifs: ${sounds.map((s) => s.name).join(', ')}`
        : undefined),
  };

  const uscoReady = Boolean(
    human_authorship_log.script_author ||
      human_authorship_log.nle_editor ||
      human_authorship_log.compositing_notes
  );

  return {
    generation_stack,
    character_sheets: finalCharacterSheets,
    prompt_ledger: finalPromptLedger,
    world_lore_markdown,
    timeline_rules_markdown,
    human_authorship_log,
    summary: {
      generationStackCount: generation_stack.length,
      characterSheetCount: finalCharacterSheets.length,
      promptLedgerCount: finalPromptLedger.length,
      episodeBeatCount: sortedPlans.length,
      worldLoreLineCount: world_lore_markdown ? world_lore_markdown.split('\n').length : 0,
      humanCraftNotesCount: craftNotes.length + takeCraftSignalCount,
      estimatedCraftHours,
      uscoReady,
    },
  };
}

export const MIGRATION_0005_SQL = `-- 0005_episodic_forge_world_vault.sql
CREATE TABLE IF NOT EXISTS public.forge_world_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL REFERENCES public.creators(id) ON DELETE CASCADE,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('character', 'location', 'prop', 'lens_lut', 'sound_motif')),
  name TEXT NOT NULL,
  role_tag TEXT NOT NULL DEFAULT '',
  visual_prompt TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  seed_lock TEXT,
  model_checkpoint TEXT,
  lora_hash TEXT,
  voice_profile TEXT,
  reference_image_url TEXT,
  state_variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  camera_lut_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_world_assets_series
  ON public.forge_world_assets (series_id, asset_type, sort_order);

ALTER TABLE public.forge_world_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_world_assets_owner_all" ON public.forge_world_assets;
CREATE POLICY "forge_world_assets_owner_all" ON public.forge_world_assets FOR ALL
  USING (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_world_assets.series_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_world_assets.series_id AND c.auth_user_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.forge_episode_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  linked_episode_id UUID REFERENCES public.episodes(id) ON DELETE SET NULL,
  season_number INT NOT NULL DEFAULT 1 CHECK (season_number > 0),
  episode_number INT NOT NULL CHECK (episode_number > 0),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'concept' CHECK (status IN ('concept', 'scripted', 'boarding', 'rendering', 'published')),
  logline_beat TEXT NOT NULL DEFAULT '',
  a_plot_beat TEXT NOT NULL DEFAULT '',
  b_plot_beat TEXT NOT NULL DEFAULT '',
  cliffhanger_hook TEXT NOT NULL DEFAULT '',
  continuity_notes TEXT NOT NULL DEFAULT '',
  script_markdown TEXT NOT NULL DEFAULT '',
  target_duration_seconds INT NOT NULL DEFAULT 120 CHECK (target_duration_seconds BETWEEN 15 AND 3600),
  target_aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (target_aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (series_id, season_number, episode_number)
);

CREATE INDEX IF NOT EXISTS idx_forge_episode_plans_series
  ON public.forge_episode_plans (series_id, season_number, episode_number);

ALTER TABLE public.forge_episode_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_episode_plans_owner_all" ON public.forge_episode_plans;
CREATE POLICY "forge_episode_plans_owner_all" ON public.forge_episode_plans FOR ALL
  USING (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_episode_plans.series_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_episode_plans.series_id AND c.auth_user_id = auth.uid()));

CREATE TABLE IF NOT EXISTS public.forge_shot_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  episode_plan_id UUID NOT NULL REFERENCES public.forge_episode_plans(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  shot_number INT NOT NULL CHECK (shot_number > 0),
  scene_slugline TEXT NOT NULL DEFAULT '',
  shot_type TEXT NOT NULL DEFAULT 'medium' CHECK (shot_type IN ('establishing', 'wide', 'medium', 'close_up', 'extreme_close_up', 'insert', 'over_shoulder', 'pov')),
  camera_motion TEXT NOT NULL DEFAULT 'static' CHECK (camera_motion IN ('static', 'slow_push_in', 'pull_back', 'pan_left', 'pan_right', 'tracking_dolly', 'handheld', 'crane_up', 'whip_pan')),
  aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1')),
  duration_seconds NUMERIC(5,1) NOT NULL DEFAULT 5.0 CHECK (duration_seconds >= 0.5 AND duration_seconds <= 120.0),
  target_model TEXT NOT NULL DEFAULT 'Kling',
  visual_prompt TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  seed_used TEXT,
  sampler_cfg TEXT,
  dialogue_line TEXT NOT NULL DEFAULT '',
  speaker_name TEXT NOT NULL DEFAULT '',
  sfx_ambient_note TEXT NOT NULL DEFAULT '',
  first_frame_url TEXT,
  last_frame_url TEXT,
  links_from_prev_end_frame BOOLEAN NOT NULL DEFAULT FALSE,
  character_asset_ids UUID[] NOT NULL DEFAULT '{}',
  wardrobe_variant_label TEXT,
  location_asset_id UUID REFERENCES public.forge_world_assets(id) ON DELETE SET NULL,
  lens_asset_id UUID REFERENCES public.forge_world_assets(id) ON DELETE SET NULL,
  human_craft_note TEXT NOT NULL DEFAULT '',
  render_status TEXT NOT NULL DEFAULT 'planned' CHECK (render_status IN ('planned', 'keyframed', 'rendered', 'locked')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (episode_plan_id, shot_number)
);

CREATE INDEX IF NOT EXISTS idx_forge_shot_cards_episode ON public.forge_shot_cards (episode_plan_id, shot_number);
CREATE INDEX IF NOT EXISTS idx_forge_shot_cards_series ON public.forge_shot_cards (series_id);

ALTER TABLE public.forge_shot_cards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_shot_cards_owner_all" ON public.forge_shot_cards;
CREATE POLICY "forge_shot_cards_owner_all" ON public.forge_shot_cards FOR ALL
  USING (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_shot_cards.series_id AND c.auth_user_id = auth.uid()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.series s JOIN public.creators c ON c.id = s.creator_id WHERE s.id = forge_shot_cards.series_id AND c.auth_user_id = auth.uid()));`;
