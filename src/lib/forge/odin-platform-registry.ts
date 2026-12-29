import {
  applyActiveOdinRunesToShot,
  detectShotMediumTag,
  type OdinKnowledgeRune,
  type OdinMediumTag,
} from '@/lib/forge/odin-directory-guardrails';
import {
  buildCompactI2vMotionPrompt,
  buildVocalDeliveryDirective,
  pruneCharacterPromptForFraming,
  resolveCharacterVariantForShot,
  sanitizeMergedNegativePrompt,
  scrubPrematureClimaxFromLook,
} from '@/lib/forge/odin-semantic-linter';
import type {
  ForgeDialogueDeliveryMode,
  ForgeShotCard,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  OdinDialectPacket,
  OdinPlatformSlug,
  OdinPlatformSpec,
  OdinShotPlatformRecommendation,
} from '@/lib/types/phase6-odin-bridge.types';

export const ODIN_PLATFORM_SPECS: Record<OdinPlatformSlug, OdinPlatformSpec> = {
  seedance: {
    slug: 'seedance',
    displayName: 'ByteDance Seedance',
    targetModelLabel: 'Seedance',
    shortTagline: '2D/2.5D Anime, Kinetic Action & Multi-Beat Motion',
    strengths: [
      'Fluid multi-beat choreography & kinetic action pacing',
      'Stylized 2D, 2.5D cel, painterly & anime visual locks',
      'Pro/Lite tiers with camera-fixed or dynamic motion + I2V',
    ],
    maxDurationSeconds: 10,
    supportedAspectRatios: ['16:9', '9:16', '4:3', '1:1', '2.35:1'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'seedance',
    byokProviderSlug: 'fal_ai',
    typicalUsdPerSecond: 0.05,
  },
  kling: {
    slug: 'kling',
    displayName: 'Kling AI',
    targetModelLabel: 'Kling',
    shortTagline: 'Multi-Element & Long-Take Motion',
    strengths: [
      '@Element / @Image character consistency',
      'Extended fluid action takes up to 10–15s',
      'First/Last frame trajectory bridging',
    ],
    maxDurationSeconds: 15,
    supportedAspectRatios: ['16:9', '9:16', '1:1', '4:3', '2.35:1'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'kling',
    byokProviderSlug: 'fal_ai',
    typicalUsdPerSecond: 0.07,
  },
  higgsfield: {
    slug: 'higgsfield',
    displayName: 'Higgsfield Cinema Studio',
    targetModelLabel: 'Higgsfield',
    shortTagline: 'Physical Camera Rig, Lens & Aperture',
    strengths: [
      'Explicit focal length, aperture & optical stock separation',
      'Orbital dolly, crane-up & whip-pan camera choreography',
      'High tactile film lighting discipline',
    ],
    maxDurationSeconds: 10,
    supportedAspectRatios: ['2.35:1', '16:9', '9:16', '4:3'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'higgsfield',
    byokProviderSlug: 'higgsfield',
    typicalUsdPerSecond: 0.09,
  },
  veo: {
    slug: 'veo',
    displayName: 'Google Veo / Flow',
    targetModelLabel: 'Veo',
    shortTagline: 'Veo 3.1 Native Dialogue, SFX & Foley',
    strengths: [
      'Quoted lip-synced dialogue in native generation',
      'Synchronized foley, ambience & score beds',
      'Ingredients & first/last frame transitions in Flow',
    ],
    maxDurationSeconds: 8,
    supportedAspectRatios: ['16:9', '9:16'],
    supportsNativeDialogueAudio: true,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'veo',
    byokProviderSlug: 'gemini_veo',
    typicalUsdPerSecond: 0.12,
  },
  runway: {
    slug: 'runway',
    displayName: 'Runway Gen-4.5',
    targetModelLabel: 'Runway',
    shortTagline: 'Performance Acting & Video Restyle',
    strengths: [
      'Nuanced subtle facial acting & micro-expressions',
      'Act-One & video-to-video restyling passes',
      'Clean photographic coherence',
    ],
    maxDurationSeconds: 10,
    supportedAspectRatios: ['16:9', '9:16', '2.35:1', '4:3', '1:1'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'runway',
    byokProviderSlug: 'runway',
    typicalUsdPerSecond: 0.08,
  },
  luma: {
    slug: 'luma',
    displayName: 'Luma Dream Machine',
    targetModelLabel: 'Luma',
    shortTagline: 'Start/End Keyframe Match-Cut Morphing',
    strengths: [
      'Smooth Ray start-to-end keyframe interpolation',
      'Natural physics continuity across match-cuts',
      'Fast iterative look exploration',
    ],
    maxDurationSeconds: 9,
    supportedAspectRatios: ['16:9', '9:16', '4:3', '1:1', '2.35:1'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: true,
    supportsMultiCharacterRefs: false,
    affiliateToolSlug: 'luma',
    byokProviderSlug: 'fal_ai',
    typicalUsdPerSecond: 0.06,
  },
  hailuo: {
    slug: 'hailuo',
    displayName: 'Hailuo & Wan',
    targetModelLabel: 'Hailuo / Wan',
    shortTagline: 'Expressive Motion & Stylized Value Drafts',
    strengths: [
      'Fast pre-vis motion blocking & physics energy',
      'Low per-second draft cost via fal.ai Multi-Engine Hub',
      'Expressive atmospheric movement before hero passes',
    ],
    maxDurationSeconds: 10,
    supportedAspectRatios: ['16:9', '9:16', '1:1'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: false,
    supportsMultiCharacterRefs: false,
    affiliateToolSlug: 'hailuo',
    byokProviderSlug: 'fal_ai',
    typicalUsdPerSecond: 0.045,
  },
  comfyui: {
    slug: 'comfyui',
    displayName: 'ComfyUI / Flux Local',
    targetModelLabel: 'ComfyUI / Flux',
    shortTagline: 'Custom LoRAs, ControlNet & Seed Locks',
    strengths: [
      'Exact LoRA weights, ControlNet depth & IP-Adapter locks',
      'Zero marginal cloud cost on local GPU workflows',
      'Deterministic seed/CFG metadata stamped into PNG',
    ],
    maxDurationSeconds: 12,
    supportedAspectRatios: ['16:9', '2.35:1', '4:3', '9:16', '1:1'],
    supportsNativeDialogueAudio: false,
    supportsCameraRigControls: false,
    supportsMultiCharacterRefs: true,
    affiliateToolSlug: 'comfyui',
    byokProviderSlug: null,
    typicalUsdPerSecond: 0.0,
  },
  elevenlabs: {
    slug: 'elevenlabs',
    displayName: 'ElevenLabs Soundstage',
    targetModelLabel: 'ElevenLabs',
    shortTagline: 'Voice ADR, Narration & Foley Stems',
    strengths: [
      'Character voice clones with emotional direction tags',
      'Crisp foley stems & ambient bed separation',
      'Zero audio drift across multi-take video cuts',
    ],
    maxDurationSeconds: 60,
    supportedAspectRatios: ['16:9', '2.35:1', '4:3', '9:16', '1:1'],
    supportsNativeDialogueAudio: true,
    supportsCameraRigControls: false,
    supportsMultiCharacterRefs: false,
    affiliateToolSlug: 'elevenlabs',
    byokProviderSlug: null,
    typicalUsdPerSecond: 0.02,
  },
};

export const ODIN_PLATFORM_LIST: OdinPlatformSpec[] = [
  ODIN_PLATFORM_SPECS.seedance,
  ODIN_PLATFORM_SPECS.kling,
  ODIN_PLATFORM_SPECS.higgsfield,
  ODIN_PLATFORM_SPECS.veo,
  ODIN_PLATFORM_SPECS.runway,
  ODIN_PLATFORM_SPECS.luma,
  ODIN_PLATFORM_SPECS.hailuo,
  ODIN_PLATFORM_SPECS.comfyui,
  ODIN_PLATFORM_SPECS.elevenlabs,
];

export function normalizeTargetModelToPlatformSlug(
  targetModel: string | null | undefined
): OdinPlatformSlug {
  const lower = (targetModel ?? '').toLowerCase();
  if (
    lower.includes('seedance') ||
    lower.includes('bytedance') ||
    lower.includes('byteplus') ||
    lower.includes('jimeng')
  ) {
    return 'seedance';
  }
  if (lower.includes('hailuo') || lower.includes('minimax') || lower.includes('wan')) {
    return 'hailuo';
  }
  if (lower.includes('higgs')) return 'higgsfield';
  if (lower.includes('veo') || lower.includes('flow') || lower.includes('gemini')) {
    return 'veo';
  }
  if (lower.includes('runway')) return 'runway';
  if (lower.includes('luma') || lower.includes('ray')) return 'luma';
  if (lower.includes('comfy') || lower.includes('flux') || lower.includes('lora')) {
    return 'comfyui';
  }
  if (lower.includes('eleven')) return 'elevenlabs';
  return 'kling';
}

export function platformSlugToTargetModelLabel(slug: OdinPlatformSlug): string {
  return ODIN_PLATFORM_SPECS[slug].targetModelLabel;
}

function estimateShotCostForPlatform(
  platform: OdinPlatformSlug,
  durationSeconds: number
): number {
  const rate = ODIN_PLATFORM_SPECS[platform].typicalUsdPerSecond;
  const safeDuration = Number.isFinite(durationSeconds)
    ? Math.max(1, durationSeconds)
    : 5;
  return Number((rate * safeDuration).toFixed(2));
}

export function rankAllPlatformsForShot(
  shot: Pick<
    ForgeShotCard,
    | 'id'
    | 'shot_number'
    | 'shot_type'
    | 'camera_motion'
    | 'aspect_ratio'
    | 'duration_seconds'
    | 'target_model'
    | 'visual_prompt'
    | 'dialogue_line'
    | 'sfx_ambient_note'
    | 'first_frame_url'
    | 'last_frame_url'
    | 'links_from_prev_end_frame'
    | 'character_asset_ids'
  >,
  characters: ForgeWorldAsset[],
  location?: ForgeWorldAsset | null,
  lensLut?: ForgeWorldAsset | null
): Array<{
  platform: OdinPlatformSlug;
  score: number;
  shortReason: string;
  rationale: string;
}> {
  const hasDialogue = shot.dialogue_line.trim().length > 0;
  const hasSfx = shot.sfx_ambient_note.trim().length > 0;
  const hasDynamicRig =
    shot.camera_motion === 'tracking_dolly' ||
    shot.camera_motion === 'crane_up' ||
    shot.camera_motion === 'whip_pan' ||
    shot.camera_motion === 'slow_push_in' ||
    shot.camera_motion === 'pull_back';
  const hasAnamorphicOptics =
    Boolean(lensLut?.camera_lut_rules?.lensStock) ||
    shot.aspect_ratio === '2.35:1';
  const hasBothKeyframes = Boolean(
    shot.first_frame_url && shot.last_frame_url
  );
  const hasLora = characters.some((c) => Boolean(c.lora_hash?.trim())) ||
    Boolean(location?.lora_hash?.trim());
  const duration = Number(shot.duration_seconds) || 5;

  const scores: Record<OdinPlatformSlug, { score: number; reason: string; rationale: string }> = {
    seedance: {
      score: 54,
      reason: 'Multi-Beat Motion',
      rationale: 'Balanced stylized fidelity, kinetic pacing, and flexible Pro/Lite I2V motion control.',
    },
    veo: {
      score: 52,
      reason: 'Native Audio Ready',
      rationale: 'Supports native synchronized audio and atmospheric foley cues.',
    },
    higgsfield: {
      score: 54,
      reason: 'Cinema Optics Rig',
      rationale: 'Separates lens stock, aperture, lighting, and physical camera move cleanly.',
    },
    kling: {
      score: 56,
      reason: 'Multi-Element Lock',
      rationale: 'Reliable character @Element tagging and extended smooth motion beats.',
    },
    runway: {
      score: 50,
      reason: 'Nuanced Performance',
      rationale: 'Strong close-up facial subtlety and director motion coherence.',
    },
    luma: {
      score: 48,
      reason: 'Keyframe Bridge',
      rationale: 'Clean start/end keyframe interpolation across shot transitions.',
    },
    hailuo: {
      score: 44,
      reason: 'Fast Pre-Vis Motion',
      rationale: 'Cost-effective expressive motion drafts via fal.ai Multi-Engine Hub.',
    },
    comfyui: {
      score: 40,
      reason: 'Custom LoRA Control',
      rationale: 'Honors custom checkpoints, LoRA weights, and deterministic seed locks.',
    },
    elevenlabs: {
      score: 25,
      reason: 'ADR & Foley Stem',
      rationale: 'Dedicated voice narration, dialogue ADR, and atmospheric foley stem.',
    },
  };

  const promptLower = shot.visual_prompt.toLowerCase();
  const isStylizedOr2d =
    /\b(2d|2\.5d|anime|cel[- ]shad|painterly|illustrated|illustration|storyboard|graphic novel|manga|watercolor|inked)\b/i.test(
      promptLower
    );
  const isKineticAction =
    /\b(fight|chase|sprint|leap|sword|combat|explode|explosion|acrobat|parkour|battle|kinetic|multi[- ]beat|dodge|dash|strike|duel|stunt)\b/i.test(
      promptLower
    );
  if (isStylizedOr2d) {
    scores.seedance.score += 34;
    scores.seedance.reason = '2D/2.5D Style Lock';
    scores.seedance.rationale =
      'Stylized 2D/2.5D, anime, or painterly visual direction plays directly to Seedance motion aesthetics.';
  }
  if (isKineticAction || shot.camera_motion === 'whip_pan') {
    scores.seedance.score += 30;
    if (!isStylizedOr2d) {
      scores.seedance.reason = 'Kinetic Action Flow';
      scores.seedance.rationale =
        'High-energy action choreography and multi-beat camera momentum excel on ByteDance Seedance.';
    }
  }

  if (hasDialogue && hasSfx) {
    scores.veo.score += 42;
    scores.veo.reason = 'Native Dialogue';
    scores.veo.rationale =
      'Shot combines spoken dialogue and ambient SFX, making Veo 3.1 native audio-visual sync ideal.';
  } else if (hasDialogue) {
    scores.veo.score += 34;
    scores.veo.reason = 'Spoken Lip-Sync';
    scores.veo.rationale =
      'Spoken dialogue line benefits directly from Veo 3.1 native quoted speech generation.';
  } else if (hasSfx && !hasDynamicRig) {
    scores.veo.score += 20;
    scores.veo.reason = 'Synchronized Foley';
  }

  if (
    shot.camera_motion === 'tracking_dolly' ||
    shot.camera_motion === 'crane_up' ||
    shot.camera_motion === 'whip_pan'
  ) {
    scores.higgsfield.score += 34;
    scores.higgsfield.reason = 'Rig Orbit & Move';
    scores.higgsfield.rationale =
      'Dynamic rig choreography pairs best with Higgsfield Cinema Studio focal/motion rig controls.';
  } else if (hasDynamicRig && hasAnamorphicOptics) {
    scores.higgsfield.score += 28;
    scores.higgsfield.reason = 'Anamorphic Optics';
    scores.higgsfield.rationale =
      'Anamorphic / Virtual Lens rules translate into dedicated Higgsfield camera & lighting fields.';
  } else if (lensLut) {
    scores.higgsfield.score += 14;
  }

  if (duration >= 10) {
    scores.kling.score += 32;
    scores.kling.reason = 'Long Take Flow';
    scores.kling.rationale =
      `Extended ${duration}s take exceeds short-clip caps and leverages Kling long-duration coherence.`;
  }
  if (characters.length >= 2) {
    scores.kling.score += 22;
    scores.kling.reason = 'Multi-Element Cast';
    scores.kling.rationale =
      `${characters.length} World Vault characters map cleanly to Kling @Element1..N continuity anchors.`;
  } else if (characters.length === 1 && !hasDialogue && !hasDynamicRig) {
    scores.kling.score += 16;
  }

  if (hasLora) {
    scores.comfyui.score += 42;
    scores.comfyui.reason = 'LoRA Hash Locked';
    scores.comfyui.rationale =
      'Tagged asset carries a custom LoRA hash suited for deterministic ComfyUI/Flux node graphs.';
  }

  if (hasBothKeyframes || shot.links_from_prev_end_frame) {
    scores.luma.score += 28;
    scores.luma.reason = 'Start/End Morph';
    scores.luma.rationale =
      'Dual frame anchors / match-cut links benefit from Luma Dream Machine keyframe interpolation.';
  }

  if (
    (shot.shot_type === 'close_up' || shot.shot_type === 'extreme_close_up') &&
    !hasDialogue &&
    !hasBothKeyframes
  ) {
    scores.runway.score += 26;
    scores.runway.reason = 'Micro-Acting';
    scores.runway.rationale =
      'Silent close-up emotional beat excels on Runway Gen-4.5 expressive facial fidelity.';
  }

  // Soft tie-breaker favoring explicit user engine selection only on near-ties
  const userCurrent = normalizeTargetModelToPlatformSlug(shot.target_model);
  if (scores[userCurrent]) {
    scores[userCurrent].score += 4;
  }

  return (Object.keys(scores) as OdinPlatformSlug[])
    .map((platform) => ({
      platform,
      score: Math.min(99, scores[platform].score),
      shortReason: scores[platform].reason,
      rationale: scores[platform].rationale,
    }))
    .sort((a, b) => b.score - a.score);
}

export function recommendPlatformForShot(
  shot: Pick<
    ForgeShotCard,
    | 'id'
    | 'shot_number'
    | 'shot_type'
    | 'camera_motion'
    | 'aspect_ratio'
    | 'duration_seconds'
    | 'target_model'
    | 'visual_prompt'
    | 'dialogue_line'
    | 'sfx_ambient_note'
    | 'first_frame_url'
    | 'last_frame_url'
    | 'links_from_prev_end_frame'
    | 'character_asset_ids'
  >,
  characters: ForgeWorldAsset[],
  location?: ForgeWorldAsset | null,
  lensLut?: ForgeWorldAsset | null
): OdinShotPlatformRecommendation {
  const ranked = rankAllPlatformsForShot(shot, characters, location, lensLut);
  const top = ranked[0];
  const spec = ODIN_PLATFORM_SPECS[top.platform];
  return {
    shotId: shot.id,
    shotNumber: shot.shot_number,
    recommendedPlatform: top.platform,
    targetModelLabel: spec.targetModelLabel,
    confidence: Math.min(0.98, Number((top.score / 100).toFixed(2))),
    shortReason: top.shortReason,
    detailedRationale: top.rationale,
    estimatedCostUsd: estimateShotCostForPlatform(top.platform, shot.duration_seconds),
    alternatePlatforms: ranked.slice(1, 4).map((item) => ({
      platform: item.platform,
      score: item.score,
      note: item.shortReason,
    })),
  };
}

export interface ConnectedEngineRecommendationResult {
  bestOverall: OdinShotPlatformRecommendation;
  bestConnected: OdinShotPlatformRecommendation | null;
  effectiveRecommendation: OdinShotPlatformRecommendation;
  isConnectedReady: boolean;
  usedPreferredOverride: boolean;
}

export function recommendConnectedEngineForShot(
  shot: Parameters<typeof recommendPlatformForShot>[0],
  connectedSlugs: ReadonlySet<OdinPlatformSlug>,
  preferredSlug?: 'odin_auto_connected' | OdinPlatformSlug | null,
  context?: {
    characters?: ForgeWorldAsset[];
    location?: ForgeWorldAsset | null;
    lensLut?: ForgeWorldAsset | null;
  }
): ConnectedEngineRecommendationResult {
  const characters = context?.characters ?? [];
  const location = context?.location ?? null;
  const lensLut = context?.lensLut ?? null;

  const ranked = rankAllPlatformsForShot(shot, characters, location, lensLut);
  const buildRecFromItem = (
    top: (typeof ranked)[number],
    reasonOverride?: string
  ): OdinShotPlatformRecommendation => {
    const spec = ODIN_PLATFORM_SPECS[top.platform];
    return {
      shotId: shot.id,
      shotNumber: shot.shot_number,
      recommendedPlatform: top.platform,
      targetModelLabel: spec.targetModelLabel,
      confidence: Math.min(0.98, Number((top.score / 100).toFixed(2))),
      shortReason: reasonOverride ?? top.shortReason,
      detailedRationale: top.rationale,
      estimatedCostUsd: estimateShotCostForPlatform(top.platform, shot.duration_seconds),
      alternatePlatforms: ranked
        .filter((item) => item.platform !== top.platform)
        .slice(0, 3)
        .map((item) => ({
          platform: item.platform,
          score: item.score,
          note: item.shortReason,
        })),
    };
  };

  const bestOverall = buildRecFromItem(ranked[0]);
  const topConnected = ranked.find((item) => connectedSlugs.has(item.platform)) ?? null;
  const bestConnected = topConnected ? buildRecFromItem(topConnected) : null;

  if (
    preferredSlug &&
    preferredSlug !== 'odin_auto_connected' &&
    Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, preferredSlug) &&
    connectedSlugs.has(preferredSlug)
  ) {
    const preferredRanked =
      ranked.find((item) => item.platform === preferredSlug) ?? {
        platform: preferredSlug,
        score: 80,
        shortReason: 'Pinned Default',
        rationale: `Using your pinned Bifrost default engine (${ODIN_PLATFORM_SPECS[preferredSlug].displayName}).`,
      };
    const effective = buildRecFromItem(preferredRanked, 'Pinned Default');
    return {
      bestOverall,
      bestConnected: bestConnected ?? effective,
      effectiveRecommendation: effective,
      isConnectedReady: true,
      usedPreferredOverride: true,
    };
  }

  if (bestConnected) {
    return {
      bestOverall,
      bestConnected,
      effectiveRecommendation: bestConnected,
      isConnectedReady: true,
      usedPreferredOverride: false,
    };
  }

  return {
    bestOverall,
    bestConnected: null,
    effectiveRecommendation: bestOverall,
    isConnectedReady: false,
    usedPreferredOverride: false,
  };
}

function humanizeShotType(shotType: ForgeShotCard['shot_type']): string {
  return shotType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function humanizeCameraMotion(motion: ForgeShotCard['camera_motion']): string {
  return motion.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function buildReferenceChecklist(
  shot: Pick<ForgeShotCard, 'first_frame_url' | 'last_frame_url'>,
  characters: ForgeWorldAsset[],
  location?: ForgeWorldAsset | null
): string[] {
  const list: string[] = [];
  if (shot.first_frame_url) {
    list.push(`Start / First Frame Keyframe: ${shot.first_frame_url}`);
  }
  if (shot.last_frame_url) {
    list.push(`End / Last Frame Keyframe: ${shot.last_frame_url}`);
  }
  characters.forEach((char, idx) => {
    const label = `@Element${idx + 1} ${char.name}`;
    if (char.reference_image_url) {
      list.push(`${label} Sheet: ${char.reference_image_url}`);
    } else if (char.seed_lock) {
      list.push(`${label} Seed/Sref: ${char.seed_lock}`);
    } else {
      list.push(`${label} (Visual description embedded)`);
    }
  });
  if (location?.reference_image_url) {
    list.push(`Location Plate [${location.name}]: ${location.reference_image_url}`);
  }
  if (list.length === 0) {
    list.push('Text-to-Video ready (no external image plates attached yet).');
  }
  return list;
}

function buildCharacterDescriptor(
  char: ForgeWorldAsset,
  shot: Pick<
    ForgeShotCard,
    | 'character_state_map'
    | 'wardrobe_variant_label'
    | 'shot_type'
    | 'camera_motion'
    | 'visual_prompt'
  >
): string {
  const variant = resolveCharacterVariantForShot(char, shot);
  const prunedVisual = pruneCharacterPromptForFraming(
    char.visual_prompt,
    shot.shot_type,
    shot.camera_motion,
    shot.visual_prompt
  );
  return [
    char.name,
    prunedVisual,
    variant?.promptDelta ? `[${variant.label}]: ${variant.promptDelta.trim()}` : '',
    char.seed_lock ? `seed:${char.seed_lock.trim()}` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

export interface CompileDialectParams {
  platform: OdinPlatformSlug;
  shot: Pick<
    ForgeShotCard,
    | 'shot_number'
    | 'scene_slugline'
    | 'shot_type'
    | 'camera_motion'
    | 'aspect_ratio'
    | 'duration_seconds'
    | 'target_model'
    | 'visual_prompt'
    | 'negative_prompt'
    | 'seed_used'
    | 'sampler_cfg'
    | 'dialogue_line'
    | 'speaker_name'
    | 'sfx_ambient_note'
    | 'first_frame_url'
    | 'last_frame_url'
    | 'links_from_prev_end_frame'
    | 'wardrobe_variant_label'
    | 'character_state_map'
    | 'dialogue_delivery_mode'
    | 'prompt_density_mode'
  >;
  seriesSlug?: string;
  creatorHandle?: string;
  characters: ForgeWorldAsset[];
  location?: ForgeWorldAsset | null;
  lensLut?: ForgeWorldAsset | null;
  activeRunes?: ReadonlyArray<OdinKnowledgeRune>;
  seriesGenres?: ReadonlyArray<string>;
}

function resolveAspectRatioLabel(aspectRatio: string): string {
  switch (aspectRatio) {
    case '9:16':
      return '9:16 Vertical';
    case '16:9':
      return '16:9 Widescreen';
    case '2.35:1':
      return '2.35:1 Anamorphic Scope';
    case '4:3':
      return '4:3 Academy / OVA';
    case '1:1':
      return '1:1 Square';
    default:
      return aspectRatio;
  }
}

function resolveDefaultOpticalFinishForMedium(
  mediumTag: Exclude<OdinMediumTag, 'all'>
): string {
  switch (mediumTag) {
    case '2d_anime':
      return 'Spotless zero-grain 2D cel broadcast finish';
    case '2_5d_illustrated':
      return 'Matte gouache & ink painterly planes, zero optical motion blur';
    case '3d_cgi':
      return 'Tactile stylized 3D surface shading & grounded contact occlusion';
    case 'archival_documentary':
      return 'Authentic 16mm archival reversal grain & subtle gate weave';
    case 'live_action_cinema':
    default:
      return 'Fine 35mm photochemical texture';
  }
}

function resolveFocalLengthForShotType(shotType: ForgeShotCard['shot_type']): string {
  switch (shotType) {
    case 'establishing':
    case 'wide':
      return '24mm Wide Anamorphic';
    case 'extreme_close_up':
    case 'insert':
      return '85mm–100mm Macro Telephoto';
    case 'two_shot':
      return '40mm–50mm Two-Shot Prime';
    case 'medium_close_up':
      return '65mm Chest-Up Prime';
    case 'close_up':
      return '75mm–85mm Portrait Prime';
    case 'over_shoulder':
      return '50mm–65mm Over-Shoulder Prime';
    case 'pov':
      return '28mm Naturalist Eyeline';
    case 'medium':
    default:
      return '40mm–50mm Cinema Prime';
  }
}

export function compilePlatformDialectPacket({
  platform,
  shot,
  seriesSlug,
  creatorHandle,
  characters,
  location,
  lensLut,
  activeRunes,
  seriesGenres,
}: CompileDialectParams): OdinDialectPacket {
  const spec = ODIN_PLATFORM_SPECS[platform];
  const framingLabel = humanizeShotType(shot.shot_type);
  const motionLabel = humanizeCameraMotion(shot.camera_motion);
  const checklists = buildReferenceChecklist(shot, characters, location);

  const outParams = new URLSearchParams({ tool: spec.affiliateToolSlug });
  if (seriesSlug) outParams.set('series', seriesSlug);
  if (creatorHandle) outParams.set('creator', creatorHandle);
  const launchpadOutUrl = `/api/out?${outParams.toString()}`;

  const sanitizedNeg = sanitizeMergedNegativePrompt({
    baseNegatives: [
      shot.negative_prompt.trim(),
      location?.negative_prompt.trim() ?? '',
      lensLut?.negative_prompt.trim() ?? '',
    ],
    taggedCharacters: characters,
    characterStateMap: shot.character_state_map,
    fallbackWardrobeLabel: shot.wardrobe_variant_label,
  });
  const negativePrompt = sanitizedNeg.sanitizedNegativePrompt;

  const actionCore =
    shot.visual_prompt.trim() ||
    `${framingLabel} capturing grounded character action in scene.`;

  const deliveryMode: ForgeDialogueDeliveryMode =
    shot.dialogue_delivery_mode ?? 'lip_sync';
  const densityMode = shot.prompt_density_mode ?? 'auto';
  const isCompactI2vMode =
    platform !== 'elevenlabs' &&
    (densityMode === 'compact_i2v' ||
      (densityMode === 'auto' && Boolean(shot.first_frame_url?.trim())));

  const mediumTag = detectShotMediumTag({
    visualPrompt: shot.visual_prompt,
    targetModel: platform,
    seriesGenres,
    lensPrompt: lensLut?.visual_prompt ?? null,
  });

  const rawLensSpec = lensLut?.camera_lut_rules?.lensStock || resolveFocalLengthForShotType(shot.shot_type);
  const rawLighting = scrubPrematureClimaxFromLook(
    lensLut?.camera_lut_rules?.lightingPalette || 'Motivated cinema contrast',
    shot.visual_prompt,
    shot.sfx_ambient_note
  );
  const rawGrain = scrubPrematureClimaxFromLook(
    lensLut?.camera_lut_rules?.filmGrain || resolveDefaultOpticalFinishForMedium(mediumTag),
    shot.visual_prompt,
    shot.sfx_ambient_note
  );
  const rawLut = scrubPrematureClimaxFromLook(
    lensLut?.camera_lut_rules?.colorLut || 'Rich archival print palette',
    shot.visual_prompt,
    shot.sfx_ambient_note
  );
  const suppressedLookTokens = Array.from(
    new Set([
      ...rawLighting.suppressedTokens,
      ...rawGrain.suppressedTokens,
      ...rawLut.suppressedTokens,
    ])
  );
  const lensSpec = rawLensSpec;
  const lightingSpec = rawLighting.cleanedLookText || 'Motivated cinema contrast';
  const grainSpec = rawGrain.cleanedLookText || 'Clean optical finish';
  const lutSpec = rawLut.cleanedLookText || 'Rich archival print palette';

  const speakerLabel = shot.speaker_name.trim() || characters[0]?.name || 'Speaker';
  const vocalDirective = shot.dialogue_line.trim()
    ? buildVocalDeliveryDirective({
        speaker: speakerLabel,
        dialogueLine: shot.dialogue_line,
        mode: deliveryMode,
      })
    : '';

  let formattedPrompt = '';
  const structuredParameters: Record<string, string> = {};

  if (platform === 'seedance') {
    const castLine =
      characters.length > 0
        ? characters
            .map((c) => buildCharacterDescriptor(c, shot))
            .join('; ')
        : '';
    const safeDuration =
      Number.isFinite(shot.duration_seconds) && shot.duration_seconds > 0
        ? shot.duration_seconds
        : 5;
    const clampedDuration = safeDuration >= 8 ? 10 : 5;
    const splitMid = Math.max(2, Math.round(clampedDuration / 2));
    const cameraDirective =
      shot.camera_motion === 'static'
        ? 'Camera fixed on tripod, subtle subject motion only'
        : `Dynamic ${motionLabel.toLowerCase()} tracking shot with expressive motion inertia`;
    const styleLine = `Style & Optics: ${lensSpec}, ${lightingSpec}, ${lutSpec}.`;
    const continuityLine = shot.first_frame_url
      ? 'Start-Frame Lock: Animate continuously from attached First Frame preserving silhouette, palette, and pose.'
      : shot.links_from_prev_end_frame
        ? 'Match-Cut Bridge: Continue eyeline, direction of travel, and palette from previous end frame.'
        : '';

    formattedPrompt = [
      `[${framingLabel} · ${motionLabel}] ${actionCore}`,
      castLine ? `Cast Anchor: ${castLine}` : '',
      location ? `Set: ${location.name} — ${location.visual_prompt.trim()}` : '',
      `Multi-Beat Action: Beat 1 (0s–${splitMid}s) establish silhouette and momentum -> Beat 2 (${splitMid}s–${clampedDuration}s) execute peak action & settle framing.`,
      `Camera: ${cameraDirective}.`,
      vocalDirective,
      styleLine,
      continuityLine,
    ]
      .filter(Boolean)
      .join('\n');

    structuredParameters['Model Family'] = 'ByteDance Seedance 2.5 / 2.6 (Pro / Lite)';
    structuredParameters['Aspect Ratio'] = shot.aspect_ratio;
    structuredParameters['Duration'] = `${clampedDuration}s`;
    structuredParameters['Camera Mode'] =
      shot.camera_motion === 'static' ? 'Camera Fixed' : 'Dynamic Camera';
    structuredParameters['Workflow'] = shot.first_frame_url
      ? 'Image-to-Video (Start Frame)'
      : 'Text-to-Video';
    if (shot.seed_used) structuredParameters['Seed'] = shot.seed_used;
  } else if (platform === 'hailuo') {
    const safeDuration =
      Number.isFinite(shot.duration_seconds) && shot.duration_seconds > 0
        ? shot.duration_seconds
        : 5;
    const clampedDuration = Math.min(10, Math.max(5, Math.round(safeDuration)));
    formattedPrompt = [
      `${framingLabel}, ${motionLabel.toLowerCase()} — ${actionCore}`,
      location ? `Setting: ${location.name}, ${location.visual_prompt.trim()}` : '',
      vocalDirective,
      `Look: ${lensSpec}, ${lightingSpec}, fluid natural motion physics.`,
    ]
      .filter(Boolean)
      .join(' ');

    structuredParameters['Model'] = 'Hailuo / Wan (via fal.ai Hub)';
    structuredParameters['Aspect Ratio'] =
      shot.aspect_ratio === '2.35:1' ? '16:9' : shot.aspect_ratio;
    structuredParameters['Duration'] = `${clampedDuration}s`;
    structuredParameters['Workflow'] = shot.first_frame_url
      ? 'Image-to-Video'
      : 'Text-to-Video';
  } else if (platform === 'kling') {
    const elementTags: string[] = [];
    if (shot.first_frame_url) {
      elementTags.push('@Image1 (Anchor First Frame)');
    }
    characters.forEach((char, index) => {
      elementTags.push(
        `@Element${index + 1} (${buildCharacterDescriptor(char, shot)})`
      );
    });
    const locLine = location
      ? `Set: ${location.name} — ${location.visual_prompt.trim()}`
      : shot.scene_slugline.trim()
        ? `Set: ${shot.scene_slugline.trim()}`
        : '';

    const safeDuration =
      Number.isFinite(shot.duration_seconds) && shot.duration_seconds > 0
        ? shot.duration_seconds
        : 5;

    formattedPrompt = [
      elementTags.length > 0 ? `References: ${elementTags.join(' + ')}` : '',
      `Framing & Move: ${framingLabel}, ${motionLabel}`,
      locLine,
      `Motion Action: ${actionCore}`,
      vocalDirective,
      `Optics: ${lensSpec}, ${lightingSpec}`,
      `Timing: Beat 1 (0s–${Math.max(1, Math.round(safeDuration / 2))}s) establish composure -> Beat 2 resolve ${motionLabel.toLowerCase()}.`,
    ]
      .filter(Boolean)
      .join('\n');

    structuredParameters['Aspect Ratio'] = shot.aspect_ratio;
    structuredParameters['Duration'] = `${Math.min(spec.maxDurationSeconds, Math.max(5, Math.round(safeDuration)))}s`;
    structuredParameters['Mode'] = 'Professional / Multi-Element';
    structuredParameters['Camera Vector'] = motionLabel;
    if (shot.seed_used) structuredParameters['Seed'] = shot.seed_used;
  } else if (platform === 'higgsfield') {
    const castLine =
      characters.length > 0
        ? characters
            .map((c) => buildCharacterDescriptor(c, shot))
            .join('; ')
        : '';
    formattedPrompt = [
      `${framingLabel}: ${actionCore}`,
      castLine ? `Subject Lock: ${castLine}` : '',
      location ? `Environment: ${location.name} — ${location.visual_prompt.trim()}` : '',
      vocalDirective,
      shot.links_from_prev_end_frame
        ? 'Match-Cut Bridge: Preserve eyeline, wardrobe silhouette, and lighting temperature from previous end-frame.'
        : '',
    ]
      .filter(Boolean)
      .join('\n');

    structuredParameters['Lens'] = lensSpec;
    structuredParameters['Aperture'] =
      shot.shot_type === 'close_up' || shot.shot_type === 'extreme_close_up'
        ? 'T1.8 Shallow Bokeh'
        : 'T2.8 Cinema Balance';
    structuredParameters['Camera Move'] = motionLabel;
    structuredParameters['Lighting'] = lightingSpec;
    structuredParameters['Film Stock / LUT'] = `${grainSpec} · ${lutSpec}`;
    structuredParameters['Aspect Ratio'] = shot.aspect_ratio;
  } else if (platform === 'veo') {
    const castLine =
      characters.length > 0
        ? characters
            .map((c) => buildCharacterDescriptor(c, shot))
            .join('; ')
        : '';
    const sfxCue = shot.sfx_ambient_note.trim()
      ? `SFX & Foley: ${shot.sfx_ambient_note.trim()}`
      : 'SFX & Foley: Natural room tone, subtle footsteps and atmospheric air.';

    formattedPrompt = [
      `${framingLabel} (${motionLabel}): ${actionCore}`,
      castLine ? `Characters: ${castLine}` : '',
      location ? `Location: ${location.name} — ${location.visual_prompt.trim()}` : '',
      `Look & Grade: ${lensSpec}, ${lightingSpec}, ${lutSpec}`,
      vocalDirective,
      sfxCue,
      'Audio Rule: Crisp diegetic audio mix, zero background music wash unless cued.',
    ]
      .filter(Boolean)
      .join('\n');

    structuredParameters['Model Target'] = 'Veo 3.1 (Audio + Video)';
    structuredParameters['Aspect Ratio'] = resolveAspectRatioLabel(shot.aspect_ratio);
    const safeDuration =
      Number.isFinite(shot.duration_seconds) && shot.duration_seconds > 0
        ? shot.duration_seconds
        : 5;
    structuredParameters['Duration'] = `${Math.min(8, Math.max(4, Math.round(safeDuration)))}s`;
    structuredParameters['Audio Mode'] = shot.dialogue_line.trim()
      ? deliveryMode === 'telepathy_closed_mouth'
        ? 'Telepathy VO (Mouth Closed)'
        : deliveryMode === 'offscreen_vo'
          ? 'Off-Screen Narration / VO'
          : 'Native Quoted Dialogue + SFX'
      : 'Ambient Bed + Foley';
  } else if (platform === 'runway') {
    const castLine =
      characters.length > 0
        ? characters
            .map((c) => buildCharacterDescriptor(c, shot))
            .join('; ')
        : '';
    formattedPrompt = [
      `${framingLabel} with ${motionLabel.toLowerCase()}.`,
      actionCore,
      castLine ? `Subject continuity: ${castLine}.` : '',
      location ? `Setting: ${location.name}, ${location.visual_prompt.trim()}.` : '',
      vocalDirective,
      `Cinematography: ${lensSpec}, ${lightingSpec}, ${grainSpec}.`,
    ]
      .filter(Boolean)
      .join(' ');

    structuredParameters['Model'] = 'Gen-4.5 Turbo / Director';
    structuredParameters['Motion Control'] = motionLabel;
    structuredParameters['Aspect Ratio'] = shot.aspect_ratio;
    const safeDuration =
      Number.isFinite(shot.duration_seconds) && shot.duration_seconds > 0
        ? shot.duration_seconds
        : 5;
    structuredParameters['Duration'] = `${Math.min(10, Math.max(5, Math.round(safeDuration)))}s`;
  } else if (platform === 'luma') {
    formattedPrompt = [
      shot.first_frame_url && shot.last_frame_url
        ? 'Interpolate seamlessly from Start Frame Keyframe to End Frame Keyframe:'
        : 'Smooth physical camera continuity:',
      `${framingLabel}, ${motionLabel.toLowerCase()} — ${actionCore}`,
      location ? `Set: ${location.name}, ${location.visual_prompt.trim()}` : '',
      vocalDirective,
      `Texture: ${lensSpec}, ${lightingSpec}.`,
    ]
      .filter(Boolean)
      .join(' ');

    structuredParameters['Loop / Keyframes'] =
      shot.first_frame_url && shot.last_frame_url
        ? 'Start + End Keyframes'
        : shot.first_frame_url
          ? 'Start Keyframe Only'
          : 'Text Guided';
    structuredParameters['Camera Motion'] = motionLabel;
    structuredParameters['Aspect Ratio'] = shot.aspect_ratio;
  } else if (platform === 'comfyui') {
    const loraList = [
      ...characters.map((c) => c.lora_hash).filter(Boolean),
      location?.lora_hash || '',
    ].filter(Boolean);
    const castLine =
      characters.length > 0
        ? characters
            .map((c) => buildCharacterDescriptor(c, shot))
            .join(', ')
        : '';

    formattedPrompt = [
      `${framingLabel}, ${actionCore}`,
      castLine,
      location ? `${location.name}, ${location.visual_prompt.trim()}` : '',
      `${lensSpec}, ${lightingSpec}, ${grainSpec}, ${lutSpec}`,
      loraList.length > 0 ? `LoRA Weights: ${loraList.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(', ');

    structuredParameters['Checkpoint / Engine'] =
      characters.find((c) => c.model_checkpoint)?.model_checkpoint || 'Flux.1 / Wan2.1 Graph';
    structuredParameters['Sampler / CFG'] = shot.sampler_cfg || 'Euler / CFG 3.5';
    structuredParameters['Seed'] =
      shot.seed_used || characters.find((c) => c.seed_lock)?.seed_lock || 'Deterministic Lock';
    structuredParameters['Resolution AR'] = shot.aspect_ratio;
  } else {
    // elevenlabs
    const speaker = shot.speaker_name.trim() || characters[0]?.name || 'Narrator';
    const voiceProfile =
      characters.find((c) => c.name.toLowerCase() === speaker.toLowerCase())?.voice_profile ||
      characters[0]?.voice_profile ||
      'Measured dramatic cinema cadence';
    const deliveryTag =
      deliveryMode === 'telepathy_closed_mouth'
        ? 'Internal Telepathy VO (subtle reverb, mouth closed)'
        : deliveryMode === 'offscreen_vo'
          ? 'Off-Screen Narration VO'
          : 'On-Screen Spoken Dialogue';

    formattedPrompt = [
      shot.dialogue_line.trim()
        ? `[Speaker: ${speaker} · Voice: ${voiceProfile} · ${deliveryTag}]\n"${shot.dialogue_line.trim()}"`
        : `[Scene Audio Cue]\n${actionCore}`,
      shot.sfx_ambient_note.trim() ? `SFX Layer: ${shot.sfx_ambient_note.trim()}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    structuredParameters['Voice Profile'] = voiceProfile;
    const safeDuration =
      Number.isFinite(shot.duration_seconds) && shot.duration_seconds > 0
        ? shot.duration_seconds
        : 5;
    structuredParameters['Target Runtime'] = `${safeDuration}s`;
    structuredParameters['Stem Type'] = shot.dialogue_line.trim()
      ? deliveryMode === 'telepathy_closed_mouth'
        ? 'Telepathy VO (Mouth Closed)'
        : deliveryMode === 'offscreen_vo'
          ? 'Off-Screen VO'
          : 'Dialogue + ADR'
      : 'Foley / Ambience';
  }

  if (isCompactI2vMode) {
    formattedPrompt = buildCompactI2vMotionPrompt({
      shot,
      characters,
      maxWords: 78,
    });
    structuredParameters['Prompt Mode'] = 'Compact I2V Motion';
    if (deliveryMode === 'telepathy_closed_mouth' && shot.dialogue_line.trim()) {
      structuredParameters['Audio Mode'] = 'Telepathy VO (Mouth Closed)';
    }
  }

  const withRunes = applyActiveOdinRunesToShot({
    positivePrompt: formattedPrompt.trim(),
    negativePrompt,
    targetEngine: platform,
    mediumTag,
    aspectRatio: shot.aspect_ratio,
    isCompactI2v: isCompactI2vMode,
    characters,
    characterStateMap: shot.character_state_map,
    fallbackWardrobeLabel: shot.wardrobe_variant_label,
    shotType: shot.shot_type,
    dialogueDeliveryMode: deliveryMode,
    characterCount: characters.length,
    visualPrompt: shot.visual_prompt,
    activeRunes,
  });

  if (withRunes.appliedRunes.length > 0) {
    structuredParameters['Active Odin Runes'] = withRunes.appliedRunes
      .map((r) => `${r.title} (${r.scope})`)
      .join(', ');
  }

  for (const token of withRunes.suppressedTokens) {
    if (!suppressedLookTokens.includes(token)) {
      suppressedLookTokens.push(token);
    }
  }

  return {
    platform,
    platformDisplayName: spec.displayName,
    formattedPrompt: withRunes.positivePrompt,
    negativePrompt: withRunes.negativePrompt,
    structuredParameters,
    referenceChecklist: checklists,
    launchpadOutUrl,
    estimatedCostUsd: estimateShotCostForPlatform(platform, shot.duration_seconds),
    strippedNegativeClauses: sanitizedNeg.strippedClauses,
    suppressedLookTokens,
    isCompactI2vMode,
    dialogueDeliveryMode: deliveryMode,
    appliedRunes: withRunes.appliedRunes,
  };
}
