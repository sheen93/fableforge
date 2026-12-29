/**
 * Pure, zero-dependency, client+server safe Phase 19 module:
 * Odin Cortex v3 — Visual Motion Blueprint Studio (12 Built-In Production Rigs:
 * 6 Anime Sakuga + 6 Cinema DoP), Tempo Pacing Profiles, and Matched
 * Start+End Keyframe Pair Prompt Builder.
 * ZERO node:* or server-only imports.
 */
import { scrubSuppressedPositiveTokensRespectingQuotes } from '@/lib/forge/odin-directory-guardrails';
import { sha256Hex } from '@/lib/provenance/fingerprint';
import type {
  ForgeShotCard,
  ForgeTempoPacing,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';

export type OdinMotionBlueprintCategory =
  | 'cinema_dop'
  | 'anime_sakuga'
  | 'action_choreography'
  | 'commercial_product';

export interface OdinMotionBlueprint {
  id?: string;
  slug: string;
  title: string;
  category: OdinMotionBlueprintCategory;
  mediumTags: string[];
  recommendedEngines: string[];
  previewClipUrl: string | null;
  startPoseDirective: string;
  endPoseDirective: string;
  trajectoryDirective: string;
  secondaryPhysicsRule: string;
  defaultDurationSeconds: number;
  recommendedTempo: ForgeTempoPacing;
  engineOverridesJson: Record<string, unknown>;
  isActive: boolean;
  isBuiltin: boolean;
  sha256Hash: string;
}

export interface TempoPacingMeta {
  id: ForgeTempoPacing;
  label: string;
  shortLabel: string;
  promptModifier: string;
  description: string;
}

export const TEMPO_PACING_OPTIONS: ReadonlyArray<TempoPacingMeta> = [
  {
    id: 'snappy_sakuga',
    label: 'Snappy Sakuga',
    shortLabel: 'Snappy',
    promptModifier: 'snappy stepped timing with crisp acceleration and explosive hold beats',
    description: 'High-impact anime timing with fast anticipation and sharp follow-through.',
  },
  {
    id: 'balanced',
    label: 'Balanced',
    shortLabel: 'Balanced',
    promptModifier: 'natural fluid cinematic timing with smooth ease-in and ease-out',
    description: 'Versatile default motion pacing for dialogue and action cuts.',
  },
  {
    id: 'measured_cinema',
    label: 'Measured Cinema',
    shortLabel: 'Measured',
    promptModifier: 'deliberate weighted camera pacing holding steady tension across every beat',
    description: 'Restrained theatrical rhythm for prestige drama and tension builds.',
  },
  {
    id: 'slow_burn',
    label: 'Slow Burn',
    shortLabel: 'Slow Burn',
    promptModifier: 'ultra-slow hypnotic drift preserving subtle tonal detail and atmospheric stillness',
    description: 'Lingering contemplative motion for reveals, mood, and telepathic stillness.',
  },
];

export const TEMPO_PACING_MAP: Record<ForgeTempoPacing, TempoPacingMeta> = {
  snappy_sakuga: TEMPO_PACING_OPTIONS[0],
  balanced: TEMPO_PACING_OPTIONS[1],
  measured_cinema: TEMPO_PACING_OPTIONS[2],
  slow_burn: TEMPO_PACING_OPTIONS[3],
};

function sealBuiltinBlueprint(
  def: Omit<OdinMotionBlueprint, 'sha256Hash' | 'isActive' | 'isBuiltin' | 'engineOverridesJson'> & {
    engineOverridesJson?: Record<string, unknown>;
  }
): OdinMotionBlueprint {
  const normalized: OdinMotionBlueprint = {
    ...def,
    engineOverridesJson: def.engineOverridesJson ?? {},
    isActive: true,
    isBuiltin: true,
    sha256Hash: '',
  };
  normalized.sha256Hash = sha256Hex(
    JSON.stringify({
      slug: normalized.slug,
      title: normalized.title,
      category: normalized.category,
      mediumTags: normalized.mediumTags,
      startPoseDirective: normalized.startPoseDirective,
      endPoseDirective: normalized.endPoseDirective,
      trajectoryDirective: normalized.trajectoryDirective,
      secondaryPhysicsRule: normalized.secondaryPhysicsRule,
      defaultDurationSeconds: normalized.defaultDurationSeconds,
      recommendedTempo: normalized.recommendedTempo,
    })
  );
  return normalized;
}

export const BUILTIN_ODIN_MOTION_BLUEPRINTS: ReadonlyArray<OdinMotionBlueprint> = [
  // ── 6 Anime Sakuga Rigs ───────────────────────────────────────────────────
  sealBuiltinBlueprint({
    slug: 'sakuga_barrier_impact',
    title: 'Sakuga Barrier Impact Flash',
    category: 'anime_sakuga',
    mediumTags: ['2d_anime', '2_5d_illustrated'],
    recommendedEngines: ['veo', 'kling', 'seedance'],
    previewClipUrl: null,
    startPoseDirective:
      'Frame 0 locked pre-contact tension: attacker mid-lunge inches before a crystalline translucent barrier, defender deadpan with crisp ink linework.',
    endPoseDirective:
      'Final frame post-impact crater glow: hairline cracks radiating across the shimmering barrier, dust rings expanding outward while defender remains unmoved.',
    trajectoryDirective:
      'Snap push-in hitting 2-frame high-contrast impact flash at contact, brief hit-stop recoil, then settle slightly wider to reveal expanding shockwave rings.',
    secondaryPhysicsRule:
      'Keep billowing cape hem, swirling hair strands, floating concrete pebbles, and drifting dust haze actively rippling past the final frame so motion never freezes.',
    defaultDurationSeconds: 4.5,
    recommendedTempo: 'snappy_sakuga',
  }),
  sealBuiltinBlueprint({
    slug: 'sakuga_speedline_dash',
    title: 'Speedline Dash Clash',
    category: 'anime_sakuga',
    mediumTags: ['2d_anime', '2_5d_illustrated'],
    recommendedEngines: ['veo', 'seedance', 'kling'],
    previewClipUrl: null,
    startPoseDirective:
      'Low crouching launch stance on one side of frame with clenched fist and coiled cel silhouette against clean painted background.',
    endPoseDirective:
      'Opposite-side skid stop after crossing frame in a single smear arc, trailing horizontal wind lines and dust plume erupting behind boot heels.',
    trajectoryDirective:
      'Violent lateral tracking whip matching character dash vector with crisp ink smear frames along the midpoint and slight overshoot settle.',
    secondaryPhysicsRule:
      'Continue wind-tunnel dust streaks, fluttering uniform collar, trailing scarf/cape whip, and drifting sparks beyond the stop pose until clip tail.',
    defaultDurationSeconds: 3.5,
    recommendedTempo: 'snappy_sakuga',
  }),
  sealBuiltinBlueprint({
    slug: 'sakuga_twin_aura_eruption',
    title: 'Twin Aura Power-Up',
    category: 'anime_sakuga',
    mediumTags: ['2d_anime', '2_5d_illustrated'],
    recommendedEngines: ['veo', 'kling', 'seedance'],
    previewClipUrl: null,
    startPoseDirective:
      'Balanced two-character medium wide standoff, minimal ambient glow, calm composed faces with sharp broadcast cel contours.',
    endPoseDirective:
      'Dual vertical aura pillars blazing around both silhouettes with opposing chromatic rim lights and levitating cracked floor fragments.',
    trajectoryDirective:
      'Steady low-angle vertical tilt and subtle Dutch push-in as rising energy ribbons accelerate from ankles past shoulders into open sky.',
    secondaryPhysicsRule:
      'Maintain continuous upward flame-like aura licks, fluttering hair tips, rising debris embers, and pulsing rim-light reflections right through the last second.',
    defaultDurationSeconds: 5.0,
    recommendedTempo: 'balanced',
  }),
  sealBuiltinBlueprint({
    slug: 'sakuga_telepathy_glint',
    title: 'Telepathic Glasses Glint — Sealed Lips',
    category: 'anime_sakuga',
    mediumTags: ['2d_anime', '2_5d_illustrated'],
    recommendedEngines: ['veo', 'seedance', 'runway'],
    previewClipUrl: null,
    startPoseDirective:
      'Clean tight close-up with eyes calm and deadpan, mouth firmly closed and sealed, flat broadcast cel lighting across face and frames.',
    endPoseDirective:
      'Sharp diagonal white specular glint sweeping across lenses while mouth stays completely closed and subtle psychic ripple rings expand behind head.',
    trajectoryDirective:
      'Almost imperceptible forward micro-push holding head alignment dead-center so only lens reflection glint and subtle hair sway carry visual drama.',
    secondaryPhysicsRule:
      'Keep faint psychic wave ripples, micro-drifting dust motes, gentle eye-blink timing, and soft fringe hair breathing continuously through the final frame.',
    defaultDurationSeconds: 4.0,
    recommendedTempo: 'slow_burn',
  }),
  sealBuiltinBlueprint({
    slug: 'sakuga_foreshortened_punch',
    title: 'Low-Angle Foreshortened Punch Cut-Through',
    category: 'anime_sakuga',
    mediumTags: ['2d_anime', '2_5d_illustrated'],
    recommendedEngines: ['veo', 'kling', 'seedance'],
    previewClipUrl: null,
    startPoseDirective:
      'Extreme low-angle hero stance twisting hips back, lead fist foreshortened small in rear depth while wind pressure ripples clothing.',
    endPoseDirective:
      'Massive foreshortened fist filling foreground edge-to-edge with radiating inked force arcs, sharp rim shadow, and background perspective bent outward.',
    trajectoryDirective:
      'Explosive Z-axis optical surge plunging toward camera lens along the fist vector with crisp 1-frame overshoot bounce before locking foreshortened impact.',
    secondaryPhysicsRule:
      'Sustain violent cloth snap, streaking knuckle shock rings, flying sweat/spark droplets, and receding ground dust well past the extension peak.',
    defaultDurationSeconds: 3.5,
    recommendedTempo: 'snappy_sakuga',
  }),
  sealBuiltinBlueprint({
    slug: 'sakuga_dust_clear_grin',
    title: 'Swirling Dust-Clear Reaction',
    category: 'anime_sakuga',
    mediumTags: ['2d_anime', '2_5d_illustrated'],
    recommendedEngines: ['veo', 'kling', 'seedance'],
    previewClipUrl: null,
    startPoseDirective:
      'Thick warm-toned hand-painted smoke and swirling dust curtain obscuring center frame with faint glowing eyes and silhouette edges emerging.',
    endPoseDirective:
      'Cleared mid-shot revealing unbothered character standing casually unscathed with subtle confident half-smirk and crisp clean cel linework.',
    trajectoryDirective:
      'Gentle pullback drift as crosswind parts layered dust plumes left-to-right to unveil character cleanly with zero jump morphing.',
    secondaryPhysicsRule:
      'Keep residual smoke wisps curling diagonally, loose hair settling, drifting embers fading, and light breeze moving hem fabric until fade.',
    defaultDurationSeconds: 5.0,
    recommendedTempo: 'measured_cinema',
  }),

  // ── 6 Cinema DoP Rigs ─────────────────────────────────────────────────────
  sealBuiltinBlueprint({
    slug: 'dop_crash_zoom_reaction',
    title: 'Crash Zoom Reaction',
    category: 'cinema_dop',
    mediumTags: ['live_action_cinema', 'archival_documentary', '3d_cgi', 'all'],
    recommendedEngines: ['veo', 'kling', 'runway'],
    previewClipUrl: null,
    startPoseDirective:
      'Wide-to-medium frame establishing subject inside full practical room environment with balanced headroom and calm gaze.',
    endPoseDirective:
      'Tight eye-level close-up locking crisp focus on subject pupils and subtle jaw tension with shallow background bokeh.',
    trajectoryDirective:
      'Fast optical crash-zoom snapping from medium framing straight into tight close-up with tiny organic tripod micro-settle upon arrival.',
    secondaryPhysicsRule:
      'Preserve natural breathing chest rise, blinking eyes, drifting background dust in practical light beams, and subtle handheld air past the lock frame.',
    defaultDurationSeconds: 4.0,
    recommendedTempo: 'snappy_sakuga',
  }),
  sealBuiltinBlueprint({
    slug: 'dop_low_hero_crane',
    title: 'Low-Angle Hero Crane Rise',
    category: 'cinema_dop',
    mediumTags: ['live_action_cinema', '3d_cgi', '2d_anime', 'all'],
    recommendedEngines: ['veo', 'kling', 'luma'],
    previewClipUrl: null,
    startPoseDirective:
      'Ground-level low angle grazing foreground texture, towering subject silhouette backlit by warm sky or rim practicals.',
    endPoseDirective:
      'Elevated waist-to-eye-level hero three-quarter framing unveiling full architectural depth and horizon line behind the subject.',
    trajectoryDirective:
      'Smooth weighted jib crane ascent arcing upward and subtly forward while keeping subject vertical center-line stabilized against rising parallax.',
    secondaryPhysicsRule:
      'Keep coat tails or hair lifting in high-altitude breeze, drifting cloud wisps, foreground particles, and moving rim reflections live through the final beat.',
    defaultDurationSeconds: 6.0,
    recommendedTempo: 'measured_cinema',
  }),
  sealBuiltinBlueprint({
    slug: 'dop_360_orbit_lock',
    title: '180/360 Orbit Subject Lock',
    category: 'cinema_dop',
    mediumTags: ['live_action_cinema', '3d_cgi', '2_5d_illustrated', 'all'],
    recommendedEngines: ['kling', 'veo', 'luma'],
    previewClipUrl: null,
    startPoseDirective:
      'Clean three-quarter front portrait centered on frame axis with foreground/background depth cues clearly separated.',
    endPoseDirective:
      'Opposing rear-three-quarter angle circling smoothly around subject while preserving identical lighting direction and costume proportions.',
    trajectoryDirective:
      'Constant-radius Steadicam arc orbiting subject dead-center at steady angular velocity, delivering rich parallax sweep across practicals.',
    secondaryPhysicsRule:
      'Maintain continuous air drift through hair and loose fabric, flickering background practical bulbs, and subtle floating motes right through the tail.',
    defaultDurationSeconds: 5.5,
    recommendedTempo: 'measured_cinema',
  }),
  sealBuiltinBlueprint({
    slug: 'dop_anamorphic_rack_push',
    title: 'Anamorphic Shallow-DOF Push-In',
    category: 'cinema_dop',
    mediumTags: ['live_action_cinema', 'archival_documentary', 'all'],
    recommendedEngines: ['veo', 'higgsfield', 'runway'],
    previewClipUrl: null,
    startPoseDirective:
      'Foreground prop or shoulder soft out of focus framing mid-ground subject against oval anamorphic bokeh lights.',
    endPoseDirective:
      'Racked razor-sharp focus locked onto subject face as foreground element slips smoothly into edge blur with warm halation.',
    trajectoryDirective:
      'Imperceptibly slow slider push-in paired with smooth optical rack-focus plane shift from foreground anchor onto subject eyes.',
    secondaryPhysicsRule:
      'Keep subtle eye saccades, breathing collar movement, warm bokeh shimmer, and gentle rain or air haze moving continuously past the end mark.',
    defaultDurationSeconds: 5.5,
    recommendedTempo: 'slow_burn',
  }),
  sealBuiltinBlueprint({
    slug: 'dop_handheld_street_track',
    title: 'Grounded Handheld Lateral Track',
    category: 'cinema_dop',
    mediumTags: ['live_action_cinema', 'archival_documentary', 'all'],
    recommendedEngines: ['veo', 'runway', 'kling'],
    previewClipUrl: null,
    startPoseDirective:
      'Medium profile walking frame as subject enters frame-left past textured foreground pillars under motivated street lighting.',
    endPoseDirective:
      'Continued forward stride reaching open intersection frame-right with natural stride momentum and crisp street reflections.',
    trajectoryDirective:
      'Parallel lateral operator walk carrying tactile cinema-verite micro-breath sway and natural foreground occluder wipes.',
    secondaryPhysicsRule:
      'Preserve natural arm/coat swing momentum, passing traffic bokeh, wet pavement reflections, and rising breath vapor beyond the final frame.',
    defaultDurationSeconds: 5.0,
    recommendedTempo: 'balanced',
  }),
  sealBuiltinBlueprint({
    slug: 'dop_whip_pan_reveal',
    title: 'Motivated Whip-Pan Reveal',
    category: 'cinema_dop',
    mediumTags: ['live_action_cinema', '2d_anime', '3d_cgi', 'all'],
    recommendedEngines: ['veo', 'kling', 'seedance'],
    previewClipUrl: null,
    startPoseDirective:
      'Sharp medium framing on Speaker A glancing sharply off-screen edge right, establishing clean eyeline cue.',
    endPoseDirective:
      'Settled reveal frame on Speaker B or incoming hazard reacting immediately under matching directional light temperature.',
    trajectoryDirective:
      'Rapid horizontal whip-pan carrying clean directional motion blur mid-sweep before decelerating firmly onto the revealed focal point.',
    secondaryPhysicsRule:
      'Keep trailing environmental movement, shifting shadows, blinking eyes, and subtle cloth follow-through alive after deceleration finishes.',
    defaultDurationSeconds: 4.0,
    recommendedTempo: 'snappy_sakuga',
  }),
];

export function mapCameraMotionHint(
  rawMotion: string | null | undefined
): ForgeShotCard['camera_motion'] {
  const clean = (rawMotion ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!clean) return 'static';
  if (clean === 'tilt_up' || clean === 'tilt' || clean === 'pedestal_up' || clean === 'boom_up' || clean === 'crane_up' || clean === 'crane_jib') {
    return 'crane_up';
  }
  if (clean === 'pull_out' || clean === 'dolly_out' || clean === 'pull_back') return 'pull_back';
  if (clean === 'push_in' || clean === 'dolly_in' || clean === 'crash_zoom' || clean === 'slow_push_in') return 'slow_push_in';
  if (clean === 'pan_left') return 'pan_left';
  if (clean === 'pan_right' || clean === 'pan_tilt') return 'pan_right';
  if (clean === 'tracking_dolly' || clean === 'lateral_track' || clean === 'orbit' || clean === 'dolly') return 'tracking_dolly';
  if (clean === 'handheld') return 'handheld';
  if (clean === 'whip_pan') return 'whip_pan';
  return 'static';
}

export function selectBestMotionBlueprintForShot(input: {
  catalog?: ReadonlyArray<OdinMotionBlueprint>;
  mediumTag: string;
  aspectRatio?: string | null;
  shotType?: string | null;
  cameraMotion?: string | null;
  visualPrompt?: string | null;
  targetEngine?: string | null;
}): OdinMotionBlueprint | null {
  const pool = (input.catalog ?? BUILTIN_ODIN_MOTION_BLUEPRINTS).filter((bp) => bp.isActive);
  if (pool.length === 0) return null;

  const targetMedium = input.mediumTag.trim().toLowerCase();
  const targetAr = (input.aspectRatio ?? '').trim().toLowerCase();
  const targetMotion = mapCameraMotionHint(input.cameraMotion);
  const targetEngine = (input.targetEngine ?? '').trim().toLowerCase();
  const promptLower = (input.visualPrompt ?? '').trim().toLowerCase();
  const is2d = targetMedium === '2d_anime' || targetMedium === '2_5d_illustrated';

  const scored = pool.map((bp) => {
    const bpMediums = bp.mediumTags.map((m) => m.trim().toLowerCase());
    const exactMedium = bpMediums.includes(targetMedium);
    const universalMedium = bpMediums.includes('all');
    const isIncompatibleMedium =
      !exactMedium &&
      !universalMedium &&
      !(targetMedium === '2d_anime' && bpMediums.includes('2_5d_illustrated')) &&
      !(targetMedium === '2_5d_illustrated' && bpMediums.includes('2d_anime'));

    // Strictly gate medium compatibility ABOVE aspect ratio bonus (e.g., 4:3 3d_cgi rigs never hijack 4:3 2d_anime/archival).
    let score = 0;
    if (exactMedium) {
      score += 1000;
    } else if (isIncompatibleMedium) {
      score -= 1000;
    } else if (universalMedium) {
      score += 300;
    } else {
      score += 450; // close 2d sibling
    }

    if (is2d && bp.category === 'anime_sakuga') score += 80;
    if (!is2d && bp.category === 'cinema_dop') score += 60;

    // Aspect ratio is strictly secondary to medium compatibility.
    const slugLower = bp.slug.toLowerCase();
    const arToken = targetAr === '4:3' ? '4x3' : targetAr === '9:16' ? '9x16' : targetAr === '2.35:1' ? '235' : targetAr === '1:1' ? '1x1' : '16x9';
    if (
      targetAr &&
      (slugLower.includes(arToken) ||
        bp.title.toLowerCase().includes(targetAr) ||
        bp.trajectoryDirective.toLowerCase().includes(targetAr))
    ) {
      score += 30;
    }

    if (
      targetEngine &&
      bp.recommendedEngines.some((e) => e.toLowerCase() === targetEngine)
    ) {
      score += 20;
    }
    if (targetMotion !== 'static') {
      const motionWord = targetMotion.replace(/_/g, ' ');
      if (
        bp.trajectoryDirective.toLowerCase().includes(motionWord) ||
        slugLower.includes(targetMotion.split('_')[0] ?? '')
      ) {
        score += 15;
      }
    }
    if (promptLower && bp.title.toLowerCase().split(/\s+/).some((w) => w.length >= 5 && promptLower.includes(w))) {
      score += 12;
    }

    return { bp, score, exactMedium, isIncompatibleMedium };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.bp.slug.localeCompare(b.bp.slug);
  });

  return scored[0]?.bp ?? null;
}

export function getMotionBlueprintBySlug(
  slug: string | null | undefined,
  catalog: ReadonlyArray<OdinMotionBlueprint> = BUILTIN_ODIN_MOTION_BLUEPRINTS
): OdinMotionBlueprint | null {
  if (!slug || !slug.trim()) return null;
  const target = slug.trim().toLowerCase();
  return (
    catalog.find((bp) => bp.slug.toLowerCase() === target) ??
    BUILTIN_ODIN_MOTION_BLUEPRINTS.find((bp) => bp.slug.toLowerCase() === target) ??
    null
  );
}

export function isAnimeMediumFromGenres(
  seriesGenres?: ReadonlyArray<string>,
  worldAssets?: ReadonlyArray<Pick<ForgeWorldAsset, 'asset_type' | 'name' | 'visual_prompt'>>
): boolean {
  const blob = [
    ...(seriesGenres ?? []),
    ...(worldAssets ?? [])
      .filter((a) => a.asset_type === 'lens_lut')
      .map((a) => `${a.name} ${a.visual_prompt}`),
  ]
    .join(' ')
    .toLowerCase();
  return /\banime\b|\bsakuga\b|\b2d\b|\bcel\b|\bmanga\b/.test(blob);
}

export function getOrderedMotionBlueprintsForMedium(
  catalog: ReadonlyArray<OdinMotionBlueprint>,
  isAnime: boolean
): OdinMotionBlueprint[] {
  const active = catalog.filter((bp) => bp.isActive);
  return active.slice().sort((a, b) => {
    const aAnime = a.category === 'anime_sakuga';
    const bAnime = b.category === 'anime_sakuga';
    if (isAnime) {
      if (aAnime && !bAnime) return -1;
      if (!aAnime && bAnime) return 1;
    } else {
      const aDop = a.category === 'cinema_dop';
      const bDop = b.category === 'cinema_dop';
      if (aDop && !bDop) return -1;
      if (!aDop && bDop) return 1;
    }
    return a.title.localeCompare(b.title);
  });
}

const DEPRECATED_CONTROL_TAG_RE =
  /<\/?(?:FIRST_FRAME|LAST_FRAME|IMAGE_REF_\d+)>/gi;
const SHORTHAND_REF_TAG_RE = /(^|[^A-Za-z0-9_])@(?:Img|Vid|Aud)\d+\b/gi;
const ABBREV_END_RE =
  /\b(?:Dr|Mr|Mrs|Ms|Prof|St|Mt|Lt|Capt|Sgt|Gen|No|Jr|Sr|vs|e\.g|i\.e|etc)\.$/i;

function sanitizeKeyframeProse(
  raw: string,
  suppressPositiveTokens?: ReadonlyArray<string>
): string {
  if (!raw) return '';
  let out = raw
    .replace(DEPRECATED_CONTROL_TAG_RE, ' ')
    .replace(SHORTHAND_REF_TAG_RE, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
  if (out && suppressPositiveTokens && suppressPositiveTokens.length > 0) {
    out = scrubSuppressedPositiveTokensRespectingQuotes(
      out,
      suppressPositiveTokens
    )
      .cleanedText.replace(/\.[ \t]*[,;]+/g, '.')
      .replace(/\s+/g, ' ')
      .trim();
  }
  return out;
}

function trimCharsWordSafe(raw: string, maxChars: number): string {
  const clean = raw.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  // Prefer sentence break >= 50% of budget without breaking abbreviations.
  for (let i = slice.length - 1; i >= Math.floor(maxChars * 0.5); i -= 1) {
    const ch = slice[i];
    if (
      (ch === '.' || ch === ';' || ch === '!' || ch === '?') &&
      (i === slice.length - 1 || /\s/.test(slice[i + 1]))
    ) {
      if (ch === '.' && ABBREV_END_RE.test(slice.slice(0, i + 1))) continue;
      return slice.slice(0, i + 1).replace(/[,;:—–-]+$/, '').trim();
    }
  }
  // Fall back to word boundary: if char right after maxChars is alphanumeric/word, step back to last space.
  const nextChar = clean[maxChars] ?? '';
  let cut = maxChars;
  if (nextChar && !/\s/.test(nextChar)) {
    const lastSpace = slice.lastIndexOf(' ');
    if (lastSpace > 0) {
      cut = lastSpace;
    }
  }
  return clean.slice(0, cut).replace(/[,;:—–-]+$/, '').trim();
}

export function buildMotionRigKeyframePairPrompts(input: {
  shot: Pick<
    ForgeShotCard,
    | 'shot_type'
    | 'aspect_ratio'
    | 'scene_slugline'
    | 'visual_prompt'
    | 'character_asset_ids'
    | 'location_asset_id'
    | 'lens_asset_id'
    | 'dialogue_delivery_mode'
  >;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
  blueprint: OdinMotionBlueprint;
  suppressPositiveTokens?: ReadonlyArray<string>;
}): {
  startKeyframePrompt: string;
  endKeyframePrompt: string;
  referenceImageUrls: string[];
} {
  const assetById = new Map<string, ForgeWorldAsset>(
    input.worldAssets.map((a) => [a.id, a])
  );
  const chars = input.shot.character_asset_ids
    .map((id) => assetById.get(id))
    .filter((a): a is ForgeWorldAsset => Boolean(a && a.asset_type === 'character'));
  const location = input.shot.location_asset_id
    ? assetById.get(input.shot.location_asset_id) ?? null
    : null;
  const lens = input.shot.lens_asset_id
    ? assetById.get(input.shot.lens_asset_id) ?? null
    : null;

  const referenceImageUrls: string[] = [];
  for (const ch of chars) {
    const sheetFront = ch.reference_sheet_json?.frontImageUrl?.trim();
    const primary = sheetFront || ch.reference_image_url?.trim();
    if (primary && /^https:\/\//i.test(primary) && !referenceImageUrls.includes(primary)) {
      referenceImageUrls.push(primary);
    }
    const threeQ = ch.reference_sheet_json?.threeQuarterImageUrl?.trim();
    if (
      threeQ &&
      /^https:\/\//i.test(threeQ) &&
      !referenceImageUrls.includes(threeQ) &&
      referenceImageUrls.length < 4
    ) {
      referenceImageUrls.push(threeQ);
    }
    if (referenceImageUrls.length >= 4) break;
  }

  const cleanedShotVisual = sanitizeKeyframeProse(
    input.shot.visual_prompt,
    input.suppressPositiveTokens
  );

  const sharedContext = [
    `${input.shot.shot_type.replace(/_/g, ' ')} framing (${input.shot.aspect_ratio})`,
    input.shot.scene_slugline.trim(),
    chars.length > 0
      ? `Characters locked: ${chars
          .map(
            (c) =>
              `${c.name} (${trimCharsWordSafe(
                sanitizeKeyframeProse(c.visual_prompt),
                140
              )})`
          )
          .join('; ')}`
      : '',
    location
      ? `Setting: ${location.name} (${trimCharsWordSafe(
          sanitizeKeyframeProse(location.visual_prompt),
          120
        )})`
      : '',
    lens
      ? `Visual look: ${trimCharsWordSafe(
          sanitizeKeyframeProse(lens.visual_prompt),
          140
        )}`
      : '',
    trimCharsWordSafe(cleanedShotVisual, 260),
    input.shot.dialogue_delivery_mode === 'telepathy_closed_mouth'
      ? 'Mouth strictly closed and sealed for silent telepathy beat'
      : '',
  ]
    .filter(Boolean)
    .join('. ');

  const startKeyframePrompt = [
    `START KEYFRAME (Frame 0) — ${input.blueprint.title}: ${sanitizeKeyframeProse(
      input.blueprint.startPoseDirective,
      input.suppressPositiveTokens
    )}`,
    sharedContext,
    'Clean single crisp frame, consistent proportions and lighting ready for Frame-to-Frame animation.',
  ].join(' ');

  const endKeyframePrompt = [
    `END KEYFRAME (Final Frame) — ${input.blueprint.title}: ${sanitizeKeyframeProse(
      input.blueprint.endPoseDirective,
      input.suppressPositiveTokens
    )}`,
    'Preserve exact character faces, hair, outfits, line weight, color palette, and set geometry from the Start Keyframe.',
    sharedContext,
    `Continuous living detail note: ${sanitizeKeyframeProse(
      input.blueprint.secondaryPhysicsRule,
      input.suppressPositiveTokens
    )}`,
  ].join(' ');

  return {
    startKeyframePrompt,
    endKeyframePrompt,
    referenceImageUrls,
  };
}
