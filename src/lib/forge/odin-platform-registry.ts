import type {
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
  ODIN_PLATFORM_SPECS.kling,
  ODIN_PLATFORM_SPECS.higgsfield,
  ODIN_PLATFORM_SPECS.veo,
  ODIN_PLATFORM_SPECS.runway,
  ODIN_PLATFORM_SPECS.luma,
  ODIN_PLATFORM_SPECS.comfyui,
  ODIN_PLATFORM_SPECS.elevenlabs,
];

export function normalizeTargetModelToPlatformSlug(
  targetModel: string | null | undefined
): OdinPlatformSlug {
  const lower = (targetModel ?? '').toLowerCase();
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
  wardrobeVariantLabel: string | null
): string {
  const variant = wardrobeVariantLabel
    ? char.state_variants.find(
        (v) => v.label.toLowerCase() === wardrobeVariantLabel.toLowerCase()
      )
    : undefined;
  return [
    char.name,
    char.visual_prompt.trim(),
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
  >;
  seriesSlug?: string;
  creatorHandle?: string;
  characters: ForgeWorldAsset[];
  location?: ForgeWorldAsset | null;
  lensLut?: ForgeWorldAsset | null;
}

function resolveFocalLengthForShotType(shotType: ForgeShotCard['shot_type']): string {
  switch (shotType) {
    case 'establishing':
    case 'wide':
      return '24mm Wide Anamorphic';
    case 'extreme_close_up':
    case 'insert':
      return '85mm–100mm Macro Telephoto';
    case 'close_up':
    case 'over_shoulder':
      return '65mm–75mm Portrait Prime';
    case 'pov':
      return '28mm Naturalist Eyeline';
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
}: CompileDialectParams): OdinDialectPacket {
  const spec = ODIN_PLATFORM_SPECS[platform];
  const framingLabel = humanizeShotType(shot.shot_type);
  const motionLabel = humanizeCameraMotion(shot.camera_motion);
  const checklists = buildReferenceChecklist(shot, characters, location);

  const outParams = new URLSearchParams({ tool: spec.affiliateToolSlug });
  if (seriesSlug) outParams.set('series', seriesSlug);
  if (creatorHandle) outParams.set('creator', creatorHandle);
  const launchpadOutUrl = `/api/out?${outParams.toString()}`;

  const negativePrompt = Array.from(
    new Set(
      [
        shot.negative_prompt.trim(),
        ...characters.map((c) => c.negative_prompt.trim()),
        location?.negative_prompt.trim() ?? '',
        lensLut?.negative_prompt.trim() ?? '',
      ].filter(Boolean)
    )
  ).join(', ');

  const actionCore =
    shot.visual_prompt.trim() ||
    `${framingLabel} capturing grounded character action in scene.`;

  const lensSpec = lensLut?.camera_lut_rules?.lensStock || resolveFocalLengthForShotType(shot.shot_type);
  const lightingSpec = lensLut?.camera_lut_rules?.lightingPalette || 'Motivated cinema contrast';
  const grainSpec = lensLut?.camera_lut_rules?.filmGrain || 'Fine 35mm photochemical texture';
  const lutSpec = lensLut?.camera_lut_rules?.colorLut || 'Rich archival print palette';

  let formattedPrompt = '';
  const structuredParameters: Record<string, string> = {};

  if (platform === 'kling') {
    const elementTags: string[] = [];
    if (shot.first_frame_url) {
      elementTags.push('@Image1 (Anchor First Frame)');
    }
    characters.forEach((char, index) => {
      elementTags.push(
        `@Element${index + 1} (${buildCharacterDescriptor(char, shot.wardrobe_variant_label)})`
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
            .map((c) => buildCharacterDescriptor(c, shot.wardrobe_variant_label))
            .join('; ')
        : '';
    formattedPrompt = [
      `${framingLabel}: ${actionCore}`,
      castLine ? `Subject Lock: ${castLine}` : '',
      location ? `Environment: ${location.name} — ${location.visual_prompt.trim()}` : '',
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
            .map((c) => buildCharacterDescriptor(c, shot.wardrobe_variant_label))
            .join('; ')
        : '';
    const speakerLabel = shot.speaker_name.trim() || characters[0]?.name || 'Speaker';
    const dialogueCue = shot.dialogue_line.trim()
      ? `Spoken Dialogue: ${speakerLabel} says calmly on camera: "${shot.dialogue_line.trim()}"`
      : '';
    const sfxCue = shot.sfx_ambient_note.trim()
      ? `SFX & Foley: ${shot.sfx_ambient_note.trim()}`
      : 'SFX & Foley: Natural room tone, subtle footsteps and atmospheric air.';

    formattedPrompt = [
      `${framingLabel} (${motionLabel}): ${actionCore}`,
      castLine ? `Characters: ${castLine}` : '',
      location ? `Location: ${location.name} — ${location.visual_prompt.trim()}` : '',
      `Look & Grade: ${lensSpec}, ${lightingSpec}, ${lutSpec}`,
      dialogueCue,
      sfxCue,
      'Audio Rule: Crisp diegetic audio mix, zero background music wash unless cued.',
    ]
      .filter(Boolean)
      .join('\n');

    structuredParameters['Model Target'] = 'Veo 3.1 (Audio + Video)';
    structuredParameters['Aspect Ratio'] =
      shot.aspect_ratio === '9:16' ? '9:16 Vertical' : '16:9 Widescreen';
    const safeDuration =
      Number.isFinite(shot.duration_seconds) && shot.duration_seconds > 0
        ? shot.duration_seconds
        : 5;
    structuredParameters['Duration'] = `${Math.min(8, Math.max(4, Math.round(safeDuration)))}s`;
    structuredParameters['Audio Mode'] = shot.dialogue_line.trim()
      ? 'Native Quoted Dialogue + SFX'
      : 'Ambient Bed + Foley';
  } else if (platform === 'runway') {
    const castLine =
      characters.length > 0
        ? characters
            .map((c) => buildCharacterDescriptor(c, shot.wardrobe_variant_label))
            .join('; ')
        : '';
    formattedPrompt = [
      `${framingLabel} with ${motionLabel.toLowerCase()}.`,
      actionCore,
      castLine ? `Subject continuity: ${castLine}.` : '',
      location ? `Setting: ${location.name}, ${location.visual_prompt.trim()}.` : '',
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
            .map((c) => buildCharacterDescriptor(c, shot.wardrobe_variant_label))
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

    formattedPrompt = [
      shot.dialogue_line.trim()
        ? `[Speaker: ${speaker} · Voice: ${voiceProfile}]\n"${shot.dialogue_line.trim()}"`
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
    structuredParameters['Stem Type'] = shot.dialogue_line.trim() ? 'Dialogue + ADR' : 'Foley / Ambience';
  }

  return {
    platform,
    platformDisplayName: spec.displayName,
    formattedPrompt: formattedPrompt.trim(),
    negativePrompt,
    structuredParameters,
    referenceChecklist: checklists,
    launchpadOutUrl,
    estimatedCostUsd: estimateShotCostForPlatform(platform, shot.duration_seconds),
  };
}
