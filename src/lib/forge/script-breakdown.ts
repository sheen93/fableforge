import type { OdinShotDnaEntry } from '@/lib/forge/odin-cortex-adapters';
import {
  applyActiveOdinRunesToShot,
  detectShotMediumTag,
  type OdinAppliedRuneBadge,
  type OdinKnowledgeRune,
} from '@/lib/forge/odin-directory-guardrails';
import {
  TEMPO_PACING_MAP,
  type OdinMotionBlueprint,
} from '@/lib/forge/odin-motion-blueprints';
import {
  buildCompactI2vMotionPrompt,
  buildVocalDeliveryDirective,
  pruneCharacterPromptForFraming,
  resolveCharacterVariantForShot,
  sanitizeMergedNegativePrompt,
  scrubPrematureClimaxFromLook,
} from '@/lib/forge/odin-semantic-linter';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  ForgeCameraMotion,
  ForgeShotCard,
  ForgeShotDraft,
  ForgeShotType,
  ForgeTempoPacing,
  ForgeWorldAsset,
  StrippedNegativeClause,
} from '@/lib/types/phase5-episodic-forge.types';

export interface ScriptRuntimeEstimate {
  scriptEstimatedSeconds: number;
  storyboardTotalSeconds: number;
  wordCount: number;
  dialogueLineCount: number;
}

export interface ParseScriptToShotsParams {
  scriptMarkdown: string;
  defaultAspectRatio: AspectRatio;
  worldAssets: ForgeWorldAsset[];
  maxShots?: number;
}

export interface AssembleMasterPromptParams {
  shot: Pick<
    ForgeShotCard,
    | 'shot_type'
    | 'camera_motion'
    | 'aspect_ratio'
    | 'target_model'
    | 'visual_prompt'
    | 'negative_prompt'
    | 'scene_slugline'
    | 'wardrobe_variant_label'
    | 'seed_used'
    | 'links_from_prev_end_frame'
    | 'character_state_map'
    | 'dialogue_delivery_mode'
    | 'prompt_density_mode'
    | 'first_frame_url'
    | 'dialogue_line'
    | 'speaker_name'
    | 'sfx_ambient_note'
    | 'motion_blueprint_slug'
    | 'tempo_pacing'
  >;
  characters: ForgeWorldAsset[];
  location?: ForgeWorldAsset | null;
  lensLut?: ForgeWorldAsset | null;
  activeRunes?: ReadonlyArray<OdinKnowledgeRune>;
  seriesGenres?: ReadonlyArray<string>;
  motionBlueprint?: OdinMotionBlueprint | null;
  matchedShotDna?: ReadonlyArray<OdinShotDnaEntry>;
  tempoPacing?: ForgeTempoPacing;
}

export interface AssembledShotPrompt {
  positivePrompt: string;
  negativePrompt: string;
  continuityHeader: string;
  strippedNegativeClauses?: StrippedNegativeClause[];
  suppressedLookTokens?: string[];
  isCompactI2vMode?: boolean;
  appliedRunes?: OdinAppliedRuneBadge[];
}

const SHOT_TYPE_PROMPT_MAP: Record<ForgeShotType, string> = {
  establishing: 'Sweeping wide establishing shot, architectural environmental scale',
  wide: 'Wide master shot capturing full figure and surrounding terrain',
  medium: 'Medium cinematic framing from waist up, balanced negative space',
  two_shot: 'Two-shot framing balancing both subjects across the frame with clear eye-line separation',
  medium_close_up: 'Medium close-up framing from chest up capturing posture and facial nuance',
  close_up: 'Intimate close-up framing focusing on micro-expressions and eyes',
  extreme_close_up: 'Extreme macro close-up isolating critical tactile detail',
  insert: 'Tight insert cut-in focusing on prop or diegetic interface',
  over_shoulder: 'Over-the-shoulder two-shot anchoring spatial eye-line',
  pov: 'First-person optical POV perspective with organic parallax depth',
};

const CAMERA_MOTION_PROMPT_MAP: Record<ForgeCameraMotion, string> = {
  static: 'locked-off tripod composure',
  slow_push_in: 'imperceptibly slow forward push-in dolly',
  pull_back: 'deliberate reveal pull-back crane movement',
  pan_left: 'measured horizontal pan left',
  pan_right: 'measured horizontal pan right',
  tracking_dolly: 'smooth lateral tracking dolly glide',
  handheld: 'tactile cinema-verite handheld micro-breath motion',
  crane_up: 'sweeping vertical crane elevation',
  whip_pan: 'kinetic whip-pan transition sweep',
};

const SLUGLINE_RE = /^(?:INT\.|EXT\.|INT\.\/EXT\.|EXT\.\/INT\.|SCENE\b|#{1,3}\s+)/i;
const SHOT_MARKER_RE = /^(?:\[SHOT\]|\*\s*SHOT|\d+\.)\s*(.+)$/i;
const DIALOGUE_LINE_RE = /^([A-Z][A-Z0-9 _.'-]{1,28}):\s*(.+)$/;

export function estimateScriptRuntimeSeconds(
  scriptText: string,
  shotCards?: ReadonlyArray<Pick<ForgeShotCard, 'duration_seconds'>>
): ScriptRuntimeEstimate {
  const normalized = scriptText.trim();
  const lines = normalized
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const words = normalized ? normalized.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  let dialogueLineCount = 0;

  for (const line of lines) {
    if (DIALOGUE_LINE_RE.test(line)) {
      dialogueLineCount += 1;
    }
  }

  // Standard micro-cinema pacing: ~125 spoken/action words per minute + brief breathing room for scene cuts.
  const baseFromWords = wordCount > 0 ? Math.max(15, Math.round((wordCount / 2.1) + dialogueLineCount * 1.2)) : 0;
  const storyboardTotalSeconds = shotCards
    ? Number(
        shotCards
          .reduce((acc, s) => acc + (Number.isFinite(Number(s.duration_seconds)) ? Number(s.duration_seconds) : 0), 0)
          .toFixed(1)
      )
    : 0;

  return {
    scriptEstimatedSeconds: baseFromWords,
    storyboardTotalSeconds,
    wordCount,
    dialogueLineCount,
  };
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMentionedAssets(
  text: string,
  worldAssets: ForgeWorldAsset[]
): {
  characterIds: string[];
  locationId: string | null;
  lensId: string | null;
} {
  const characterIds: string[] = [];
  let locationId: string | null = null;
  let lensId: string | null = null;

  for (const asset of worldAssets) {
    if (asset.asset_type === 'lens_lut' && !lensId) {
      lensId = asset.id;
    }

    const nameTrimmed = asset.name.trim();
    if (nameTrimmed.length < 2) continue;

    const firstToken = nameTrimmed.split(/\s+/)[0] ?? nameTrimmed;
    const matchFull = new RegExp(`\\b${escapeRegExp(nameTrimmed)}\\b`, 'i').test(text);
    const matchFirst =
      firstToken.length >= 3 &&
      new RegExp(`\\b${escapeRegExp(firstToken)}\\b`, 'i').test(text);

    if (matchFull || matchFirst) {
      if (asset.asset_type === 'character') {
        characterIds.push(asset.id);
      } else if (asset.asset_type === 'location' && !locationId) {
        locationId = asset.id;
      }
    }
  }

  return { characterIds, locationId, lensId };
}

function inferShotType(rawText: string, isSluglineOpener: boolean, hasDialogue: boolean): ForgeShotType {
  const lower = rawText.toLowerCase();
  if (lower.includes('extreme close') || lower.includes('ecu')) return 'extreme_close_up';
  if (lower.includes('over shoulder') || lower.includes('over-the-shoulder') || lower.includes('ots')) {
    return 'over_shoulder';
  }
  if (lower.includes('medium close-up') || lower.includes('medium close up') || /\bmcu\b/.test(lower)) {
    return 'medium_close_up';
  }
  if (lower.includes('close up') || lower.includes('close-up') || lower.includes('eyes')) {
    return 'close_up';
  }
  if (lower.includes('two-shot') || lower.includes('two shot')) return 'two_shot';
  if (lower.includes('pov')) return 'pov';
  if (lower.includes('insert') || lower.includes('terminal') || lower.includes('screen') || lower.includes('letter')) {
    return 'insert';
  }
  if (lower.includes('establishing') || isSluglineOpener) return 'establishing';
  if (lower.includes('wide')) return 'wide';
  if (hasDialogue) return 'close_up';
  return 'medium';
}

function inferCameraMotion(rawText: string, shotType: ForgeShotType): ForgeCameraMotion {
  const lower = rawText.toLowerCase();
  if (lower.includes('push in') || lower.includes('push-in')) return 'slow_push_in';
  if (lower.includes('pull back') || lower.includes('reveal')) return 'pull_back';
  if (lower.includes('pan left')) return 'pan_left';
  if (lower.includes('pan right')) return 'pan_right';
  if (lower.includes('dolly') || lower.includes('tracks') || lower.includes('follows')) {
    return 'tracking_dolly';
  }
  if (lower.includes('handheld') || lower.includes('runs') || lower.includes('chaos')) {
    return 'handheld';
  }
  if (lower.includes('crane')) return 'crane_up';
  if (lower.includes('whip')) return 'whip_pan';
  if (shotType === 'establishing') return 'slow_push_in';
  return 'static';
}

function pickDefaultModelFromAssets(worldAssets: ForgeWorldAsset[]): string {
  for (const asset of worldAssets) {
    if (asset.model_checkpoint && asset.model_checkpoint.trim()) {
      const lower = asset.model_checkpoint.toLowerCase();
      if (lower.includes('veo')) return 'Veo';
      if (lower.includes('runway')) return 'Runway';
      if (lower.includes('luma')) return 'Luma';
      if (lower.includes('flux') || lower.includes('comfy')) return 'ComfyUI / Flux';
      if (lower.includes('midjourney')) return 'Midjourney';
    }
  }
  return 'Kling';
}

export function parseScriptToShotDrafts({
  scriptMarkdown,
  defaultAspectRatio,
  worldAssets,
  maxShots,
}: ParseScriptToShotsParams): ForgeShotDraft[] {
  const lines = scriptMarkdown.split(/\r?\n/);
  const defaultModel = pickDefaultModelFromAssets(worldAssets);
  const firstLensAsset = worldAssets.find((a) => a.asset_type === 'lens_lut') ?? null;

  let currentSlugline = 'SCENE 01 · OPENING';
  let currentLocationId: string | null = null;
  let pendingOpener = false;

  interface RawBeatBlock {
    slugline: string;
    locationId: string | null;
    isOpener: boolean;
    visualText: string;
    dialogueLine: string;
    speakerName: string;
    sfxNote: string;
  }

  const blocks: RawBeatBlock[] = [];
  let activeParagraph: string[] = [];

  const flushParagraph = () => {
    const joined = activeParagraph.join(' ').trim();
    activeParagraph = [];
    if (!joined) return;
    blocks.push({
      slugline: currentSlugline,
      locationId: currentLocationId,
      isOpener: pendingOpener,
      visualText: joined,
      dialogueLine: '',
      speakerName: '',
      sfxNote: '',
    });
    pendingOpener = false;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushParagraph();
      continue;
    }

    if (SLUGLINE_RE.test(line)) {
      flushParagraph();
      currentSlugline = line.replace(/^#{1,3}\s+/, '').trim().slice(0, 120);
      const matched = findMentionedAssets(currentSlugline, worldAssets);
      currentLocationId = matched.locationId;
      pendingOpener = true;
      continue;
    }

    const shotMatch = SHOT_MARKER_RE.exec(line);
    if (shotMatch) {
      flushParagraph();
      blocks.push({
        slugline: currentSlugline,
        locationId: currentLocationId,
        isOpener: pendingOpener,
        visualText: shotMatch[1].trim(),
        dialogueLine: '',
        speakerName: '',
        sfxNote: '',
      });
      pendingOpener = false;
      continue;
    }

    const sfxMatch = /^(?:SFX|SOUND|AUDIO):\s*(.+)$/i.exec(line);
    if (sfxMatch) {
      flushParagraph();
      const prev = blocks[blocks.length - 1];
      if (prev && !prev.sfxNote) {
        prev.sfxNote = sfxMatch[1].trim();
      } else {
        blocks.push({
          slugline: currentSlugline,
          locationId: currentLocationId,
          isOpener: pendingOpener,
          visualText: `Atmospheric reaction beat keyed to ${sfxMatch[1].trim()}`,
          dialogueLine: '',
          speakerName: '',
          sfxNote: sfxMatch[1].trim(),
        });
        pendingOpener = false;
      }
      continue;
    }

    const dialogueMatch = DIALOGUE_LINE_RE.exec(line);
    if (dialogueMatch) {
      flushParagraph();
      const speaker = dialogueMatch[1].trim();
      const spoken = dialogueMatch[2].trim();
      blocks.push({
        slugline: currentSlugline,
        locationId: currentLocationId,
        isOpener: pendingOpener,
        visualText: `${speaker} speaks with restrained intensity: "${spoken}"`,
        dialogueLine: spoken,
        speakerName: speaker,
        sfxNote: '',
      });
      pendingOpener = false;
      continue;
    }

    activeParagraph.push(line);
  }
  flushParagraph();

  if (blocks.length === 0 && scriptMarkdown.trim().length > 0) {
    blocks.push({
      slugline: currentSlugline,
      locationId: currentLocationId,
      isOpener: true,
      visualText: scriptMarkdown.trim().slice(0, 400),
      dialogueLine: '',
      speakerName: '',
      sfxNote: '',
    });
  }

  const cappedBlocks =
    typeof maxShots === 'number' && maxShots > 0 ? blocks.slice(0, maxShots) : blocks;

  return cappedBlocks.map((block, index) => {
    const contextText = `${block.slugline} ${block.speakerName} ${block.visualText} ${block.dialogueLine}`;
    const mentions = findMentionedAssets(contextText, worldAssets);
    const hasDialogue = block.dialogueLine.length > 0;
    const shotType = inferShotType(block.visualText, block.isOpener, hasDialogue);
    const cameraMotion = inferCameraMotion(block.visualText, shotType);

    const wordCount = block.visualText.split(/\s+/).filter(Boolean).length;
    const dialogueWords = block.dialogueLine.split(/\s+/).filter(Boolean).length;
    const estimatedDuration = hasDialogue
      ? Math.min(10, Math.max(3.5, Number((dialogueWords * 0.42 + 2.0).toFixed(1))))
      : shotType === 'establishing'
        ? 6.0
        : Math.min(8, Math.max(3.5, Number((wordCount * 0.25 + 2.5).toFixed(1))));

    return {
      shot_number: index + 1,
      scene_slugline: block.slugline,
      shot_type: shotType,
      camera_motion: cameraMotion,
      aspect_ratio: defaultAspectRatio,
      duration_seconds: estimatedDuration,
      target_model: defaultModel,
      visual_prompt: block.visualText.slice(0, 1200),
      negative_prompt: 'blurry, low contrast, watermark, frame border, extra limbs',
      seed_used: null,
      sampler_cfg: null,
      dialogue_line: block.dialogueLine,
      speaker_name: block.speakerName,
      sfx_ambient_note: block.sfxNote,
      first_frame_url: null,
      last_frame_url: null,
      links_from_prev_end_frame: false,
      character_asset_ids: mentions.characterIds,
      wardrobe_variant_label: null,
      location_asset_id: mentions.locationId ?? block.locationId,
      lens_asset_id: mentions.lensId ?? firstLensAsset?.id ?? null,
      human_craft_note: block.isOpener
        ? 'Authored opening scene establishing beat and framing.'
        : 'Authored screenplay beat mapped for sequential generation.',
      render_status: 'planned',
    };
  });
}

export function assembleMasterShotPrompt({
  shot,
  characters,
  location,
  lensLut,
  activeRunes,
  seriesGenres,
  motionBlueprint,
  matchedShotDna,
  tempoPacing,
}: AssembleMasterPromptParams): AssembledShotPrompt {
  const parts: string[] = [];
  const baseNegativeParts: string[] = [];
  const suppressedLookTokens: string[] = [];

  if (location?.negative_prompt.trim()) {
    baseNegativeParts.push(location.negative_prompt.trim());
  }
  if (lensLut?.negative_prompt.trim()) {
    baseNegativeParts.push(lensLut.negative_prompt.trim());
  }
  if (shot.negative_prompt.trim()) {
    baseNegativeParts.push(shot.negative_prompt.trim());
  }

  const sanitizedNeg = sanitizeMergedNegativePrompt({
    baseNegatives: baseNegativeParts,
    taggedCharacters: characters,
    characterStateMap: shot.character_state_map,
    fallbackWardrobeLabel: shot.wardrobe_variant_label,
  });

  const densityMode = shot.prompt_density_mode ?? 'auto';
  const hasStartFrame = Boolean(shot.first_frame_url?.trim());
  const isCompactI2vMode =
    densityMode === 'compact_i2v' || (densityMode === 'auto' && hasStartFrame);

  if (isCompactI2vMode) {
    const compactPrompt = buildCompactI2vMotionPrompt({
      shot,
      characters,
      maxWords: 74,
    });
    const continuityHeader = [
      `Engine: ${shot.target_model}`,
      `AR: ${shot.aspect_ratio}`,
      'Compact I2V Motion Mode',
      characters.length > 0 ? `${characters.length} World Character(s) Locked` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    const mediumTag = detectShotMediumTag({
      visualPrompt: shot.visual_prompt,
      targetModel: shot.target_model,
      seriesGenres,
      lensPrompt: lensLut?.visual_prompt ?? null,
    });
    const withRunes = applyActiveOdinRunesToShot({
      positivePrompt: compactPrompt,
      negativePrompt: sanitizedNeg.sanitizedNegativePrompt,
      targetEngine: shot.target_model,
      mediumTag,
      aspectRatio: shot.aspect_ratio,
      isCompactI2v: true,
      characters,
      characterStateMap: shot.character_state_map,
      fallbackWardrobeLabel: shot.wardrobe_variant_label,
      shotType: shot.shot_type,
      cameraMotion: shot.camera_motion,
      motionBlueprintSlug: shot.motion_blueprint_slug ?? motionBlueprint?.slug ?? null,
      sfxAmbientNote: shot.sfx_ambient_note,
      dialogueDeliveryMode: shot.dialogue_delivery_mode ?? 'lip_sync',
      characterCount: characters.length,
      visualPrompt: shot.visual_prompt,
      activeRunes,
    });

    return {
      positivePrompt: withRunes.positivePrompt,
      negativePrompt: withRunes.negativePrompt,
      continuityHeader,
      strippedNegativeClauses: sanitizedNeg.strippedClauses,
      suppressedLookTokens: Array.from(new Set(withRunes.suppressedTokens)),
      isCompactI2vMode: true,
      appliedRunes: withRunes.appliedRunes,
    };
  }

  const shotFraming = SHOT_TYPE_PROMPT_MAP[shot.shot_type];
  const cameraMove = CAMERA_MOTION_PROMPT_MAP[shot.camera_motion];
  parts.push(`${shotFraming}, ${cameraMove}`);

  if (shot.scene_slugline.trim()) {
    parts.push(`Setting cue: ${shot.scene_slugline.trim()}`);
  }

  for (const char of characters) {
    const variant = resolveCharacterVariantForShot(char, shot);
    const prunedVisual = pruneCharacterPromptForFraming(
      char.visual_prompt,
      shot.shot_type,
      shot.camera_motion,
      shot.visual_prompt
    );

    const charSegments = [
      `${char.name}${char.role_tag ? ` (${char.role_tag})` : ''}`,
      prunedVisual,
      variant?.promptDelta ? `State/Wardrobe [${variant.label}]: ${variant.promptDelta.trim()}` : '',
      char.seed_lock ? `Consistency token: ${char.seed_lock.trim()}` : '',
    ].filter(Boolean);

    if (charSegments.length > 0) {
      parts.push(charSegments.join(' — '));
    }
  }

  if (location) {
    const locSegs = [
      `Location [${location.name}]`,
      location.visual_prompt.trim(),
      location.seed_lock ? `Plate seed: ${location.seed_lock.trim()}` : '',
    ].filter(Boolean);
    parts.push(locSegs.join(' — '));
  }

  if (shot.visual_prompt.trim()) {
    parts.push(`Action: ${shot.visual_prompt.trim()}`);
  }

  if (shot.dialogue_line?.trim()) {
    const speaker = shot.speaker_name?.trim() || characters[0]?.name || 'Speaker';
    const vocalCue = buildVocalDeliveryDirective({
      speaker,
      dialogueLine: shot.dialogue_line,
      mode: shot.dialogue_delivery_mode ?? 'lip_sync',
    });
    if (vocalCue) {
      parts.push(vocalCue);
    }
  }

  if (lensLut) {
    const rules = lensLut.camera_lut_rules;
    const rawLookVisual = scrubPrematureClimaxFromLook(
      lensLut.visual_prompt,
      shot.visual_prompt,
      shot.sfx_ambient_note ?? ''
    );
    const rawLight = scrubPrematureClimaxFromLook(
      rules.lightingPalette ?? '',
      shot.visual_prompt,
      shot.sfx_ambient_note ?? ''
    );
    const rawLut = scrubPrematureClimaxFromLook(
      rules.colorLut ?? '',
      shot.visual_prompt,
      shot.sfx_ambient_note ?? ''
    );
    const rawGrain = scrubPrematureClimaxFromLook(
      rules.filmGrain ?? '',
      shot.visual_prompt,
      shot.sfx_ambient_note ?? ''
    );

    for (const token of [
      ...rawLookVisual.suppressedTokens,
      ...rawLight.suppressedTokens,
      ...rawLut.suppressedTokens,
      ...rawGrain.suppressedTokens,
    ]) {
      if (!suppressedLookTokens.includes(token)) {
        suppressedLookTokens.push(token);
      }
    }

    const ruleTokens = [
      rawLookVisual.cleanedLookText,
      rules.lensStock ? `Optics: ${rules.lensStock}` : '',
      rawGrain.cleanedLookText ? `Texture: ${rawGrain.cleanedLookText}` : '',
      rawLight.cleanedLookText ? `Lighting: ${rawLight.cleanedLookText}` : '',
      rawLut.cleanedLookText ? `Grade/LUT: ${rawLut.cleanedLookText}` : '',
    ].filter(Boolean);
    if (ruleTokens.length > 0) {
      parts.push(ruleTokens.join(', '));
    }
  }

  const ratioToken =
    shot.target_model.toLowerCase().includes('midjourney')
      ? `--ar ${shot.aspect_ratio.replace('.', ':') === '2:35:1' ? '21:9' : shot.aspect_ratio}`
      : `Aspect ratio ${shot.aspect_ratio}`;

  const seedToken = shot.seed_used?.trim() ? `Seed ${shot.seed_used.trim()}` : '';
  const effectiveTempo = tempoPacing ?? shot.tempo_pacing ?? motionBlueprint?.recommendedTempo;
  if (motionBlueprint) {
    parts.push(`Motion Rig (${motionBlueprint.title}): ${motionBlueprint.trajectoryDirective}`);
    parts.push(`Live tail motion: ${motionBlueprint.secondaryPhysicsRule}`);
  }
  if (effectiveTempo && TEMPO_PACING_MAP[effectiveTempo]) {
    parts.push(`Pacing: ${TEMPO_PACING_MAP[effectiveTempo].promptModifier}`);
  }
  const topDna = matchedShotDna?.[0];
  if (topDna?.cameraBlockingRule?.trim()) {
    parts.push(`Shot DNA blocking: ${topDna.cameraBlockingRule.trim().slice(0, 160)}`);
  }
  const tailTokens = [ratioToken, seedToken].filter(Boolean);
  if (tailTokens.length > 0) {
    parts.push(tailTokens.join(' · '));
  }

  const continuityHeader = [
    `Engine: ${shot.target_model}`,
    `AR: ${shot.aspect_ratio}`,
    shot.links_from_prev_end_frame ? 'Match-Cut Bridge from Previous End-Frame' : null,
    characters.length > 0 ? `${characters.length} World Character(s) Locked` : null,
    sanitizedNeg.strippedClauses.length > 0
      ? `${sanitizedNeg.strippedClauses.length} Neg. Collision(s) Auto-Stripped`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const mediumTag = detectShotMediumTag({
    visualPrompt: shot.visual_prompt,
    targetModel: shot.target_model,
    seriesGenres,
    lensPrompt: lensLut?.visual_prompt ?? null,
  });
  const withRunes = applyActiveOdinRunesToShot({
    positivePrompt: parts.filter(Boolean).join('. '),
    negativePrompt: sanitizedNeg.sanitizedNegativePrompt,
    targetEngine: shot.target_model,
    mediumTag,
    aspectRatio: shot.aspect_ratio,
    isCompactI2v: false,
    characters,
    characterStateMap: shot.character_state_map,
    fallbackWardrobeLabel: shot.wardrobe_variant_label,
    shotType: shot.shot_type,
    cameraMotion: shot.camera_motion,
    motionBlueprintSlug: shot.motion_blueprint_slug ?? motionBlueprint?.slug ?? null,
    sfxAmbientNote: shot.sfx_ambient_note,
    dialogueDeliveryMode: shot.dialogue_delivery_mode ?? 'lip_sync',
    characterCount: characters.length,
    visualPrompt: shot.visual_prompt,
    activeRunes,
  });

  for (const token of withRunes.suppressedTokens) {
    if (!suppressedLookTokens.includes(token)) {
      suppressedLookTokens.push(token);
    }
  }

  return {
    positivePrompt: withRunes.positivePrompt,
    negativePrompt: withRunes.negativePrompt,
    continuityHeader,
    strippedNegativeClauses: sanitizedNeg.strippedClauses,
    suppressedLookTokens,
    isCompactI2vMode: false,
    appliedRunes: withRunes.appliedRunes,
  };
}
