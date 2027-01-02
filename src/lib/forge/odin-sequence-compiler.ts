/**
 * Pure, zero-dependency, client+server safe Phase 23 module (Operation Valkyrie):
 * Multi-Topology Sequence Compiler (`atomic_shots`, `single_pass_edl`, `kling_multi_prompt`,
 * `auto_chain_macro`), Extreme Foreshortened Action Angle Presets (10), Beat-Role VFX
 * Envelopes (8), Framing-Scoped Character Anatomy Tier Pruning, Character-Budget Compactor,
 * 5 Sequence Lint Rules + 1-Tap Auto-Fixers, and byte-identical `MIGRATION_0021_SQL`.
 * ZERO node:* or server-only imports.
 */
import { calculateSequenceSparkCost } from '@/lib/forge/spark-credit-pricing';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  BeatVfxRoleRule,
  CharacterAnatomyTiers,
  ExtremeActionAngleSlug,
  ForgeBeatRole,
  ForgeShotCard,
  ForgeShotType,
  ForgeWorldAsset,
} from '@/lib/types/phase5-episodic-forge.types';
import type {
  KeyframeMotionVectorV1,
  OdinPlatformSlug,
  SequenceBeatTimecode,
  SequenceCompilePacket,
  SequenceLintIssue,
  SequenceMacroShotTask,
  SequenceMacroWave,
  SequenceMacroWavePlan,
  SequenceTopologyMode,
} from '@/lib/types/phase6-odin-bridge.types';
import type { CanvasVectorShape } from '@/lib/types/phase8-finishing-nle.types';

export const SEQUENCE_CHAR_BUDGET_TARGET = 4350;
export const SEQUENCE_CHAR_BUDGET_HARD_CAP = 4900;

export const MIGRATION_0021_SQL = `-- 0021_sequence_compiler_stylizer_and_graphic_finish.sql
-- Additive, idempotent migration for Phase 23 (Operation Valkyrie):
--   Sequence Compiler Topologies, Character Reference Stylizer & Anatomy Tiers,
--   Beat-Role VFX Envelopes, Sub-Second Cut Rhythm, Sequence Master Takes,
--   and Graphic/Soundstage Finishing Controls (Silence Gates, Impact Flashes,
--   Spot-Foley Cues, Audio Policy, Static Paper Texture).
--   Also widens public.spark_credit_holds duration_seconds CHECK from <= 30 to <= 60.
-- Safe & idempotent: preserves migrations 0001 through 0020 and all RLS policies untouched.

-- 1. WORLD ASSETS: Stylizer References, Binding Mode, Anatomy Tiers & Beat VFX Rules
ALTER TABLE public.forge_world_assets
  ADD COLUMN IF NOT EXISTS raw_source_photo_url TEXT;

ALTER TABLE public.forge_world_assets
  ADD COLUMN IF NOT EXISTS stylized_turnaround_url TEXT;

ALTER TABLE public.forge_world_assets
  ADD COLUMN IF NOT EXISTS element_sheet_urls JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.forge_world_assets
  ADD COLUMN IF NOT EXISTS reference_binding_mode TEXT NOT NULL DEFAULT 'stylized_element_sheet';

ALTER TABLE public.forge_world_assets
  ADD COLUMN IF NOT EXISTS anatomy_tiers_json JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.forge_world_assets
  ADD COLUMN IF NOT EXISTS beat_vfx_rules_json JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_world_assets'::regclass
      AND conname = 'forge_world_assets_reference_binding_mode_check'
  ) THEN
    ALTER TABLE public.forge_world_assets
      ADD CONSTRAINT forge_world_assets_reference_binding_mode_check CHECK (
        reference_binding_mode IN (
          'stylized_element_sheet',
          'decoupled_image_tag',
          'text_only'
        )
      );
  END IF;
END
$$;

-- 2. SHOT CARDS: Beat Role, Sub-Second Cut Rhythm, Extreme Angle Preset & Snapback Lock
ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS beat_role TEXT NOT NULL DEFAULT 'standard';

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS cut_rhythm_seconds NUMERIC(5,2);

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS extreme_angle_preset TEXT;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS lock_snapback_end_frame BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_beat_role_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_beat_role_check CHECK (
        beat_role IN (
          'standard',
          'anticipation_coil',
          'impact_apex',
          'recoil_followthrough',
          'comic_hold',
          'elastic_snapback',
          'quiet_breath',
          'transition_wipe'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_cut_rhythm_seconds_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_cut_rhythm_seconds_check CHECK (
        cut_rhythm_seconds IS NULL
        OR (cut_rhythm_seconds >= 0.25 AND cut_rhythm_seconds <= 30.00)
      );
  END IF;
END
$$;

-- 3. SHOT TAKES: Sequence Master Take Coverage & Beat Timecodes
ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS is_sequence_master_take BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS covered_shot_ids UUID[] NOT NULL DEFAULT '{}'::uuid[];

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS beat_timecodes_json JSONB NOT NULL DEFAULT '[]'::jsonb;

-- 4. FINISHING PROFILES: Sequence Topology & Graphic Soundstage Controls
ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS sequence_topology_mode TEXT NOT NULL DEFAULT 'atomic_shots';

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS silence_windows_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS impact_flash_markers_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS spot_foley_cues_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS audio_policy TEXT NOT NULL DEFAULT 'preserve_native';

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS static_paper_texture_enabled BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_finishing_profiles'::regclass
      AND conname = 'forge_finishing_profiles_sequence_topology_mode_check'
  ) THEN
    ALTER TABLE public.forge_finishing_profiles
      ADD CONSTRAINT forge_finishing_profiles_sequence_topology_mode_check CHECK (
        sequence_topology_mode IN (
          'atomic_shots',
          'single_pass_edl',
          'kling_multi_prompt',
          'auto_chain_macro'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_finishing_profiles'::regclass
      AND conname = 'forge_finishing_profiles_audio_policy_check'
  ) THEN
    ALTER TABLE public.forge_finishing_profiles
      ADD CONSTRAINT forge_finishing_profiles_audio_policy_check CHECK (
        audio_policy IN (
          'preserve_native',
          'foley_score_only',
          'mute_bed_under_gates'
        )
      );
  END IF;
END
$$;

-- 5. WIDEN spark_credit_holds.duration_seconds CHECK (<= 30 -> <= 60) FOR SEQUENCE RENDERS
DO $$
DECLARE
  c_rec RECORD;
BEGIN
  FOR c_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.spark_credit_holds'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%duration_seconds%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.spark_credit_holds DROP CONSTRAINT IF EXISTS %I',
      c_rec.conname
    );
  END LOOP;

  ALTER TABLE public.spark_credit_holds
    ADD CONSTRAINT spark_credit_holds_duration_seconds_check CHECK (
      duration_seconds > 0 AND duration_seconds <= 60
    );
END
$$;
`;

export interface ExtremeActionAnglePreset {
  slug: ExtremeActionAngleSlug;
  label: string;
  shortLabel: string;
  recommendedShotType: ForgeShotType;
  focalHint: string;
  framingDirective: string;
  vectorOverlays: CanvasVectorShape[];
}

export const EXTREME_ACTION_ANGLE_PRESETS: ReadonlyArray<ExtremeActionAnglePreset> = [
  {
    slug: 'fist_macro_lens_punch',
    label: 'Fist Macro Lens Punch',
    shortLabel: 'Fist Macro',
    recommendedShotType: 'extreme_close_up',
    focalHint: '14mm ultra-wide barrel distortion',
    framingDirective:
      'Extreme foreshortened foreground fist plunging straight into the 14mm lens, receding arm and narrowed scowling head dwarfed in rear depth with inked radial force lines.',
    vectorOverlays: [
      { id: 'fmp-box', kind: 'subject_box', x1: 0.24, y1: 0.2, x2: 0.78, y2: 0.86, label: 'Lead Fist', colorHex: '#C84B31' },
      { id: 'fmp-vec', kind: 'camera_arrow', x1: 0.52, y1: 0.3, x2: 0.5, y2: 0.72, label: 'Z-Punch Surge', colorHex: '#FAF9F6' },
    ],
  },
  {
    slug: 'under_chin_uppercut_wormseye',
    label: "Under-Chin Uppercut Worm's-Eye",
    shortLabel: 'Uppercut Low',
    recommendedShotType: 'extreme_close_up',
    focalHint: '16mm floor-mounted worm’s-eye',
    framingDirective:
      'Camera bolted flush to canvas looking straight up under the jaw as a vertical uppercut arcs past the cheekbone into overhead ring tungsten flare.',
    vectorOverlays: [
      { id: 'ucu-vec', kind: 'camera_arrow', x1: 0.42, y1: 0.9, x2: 0.58, y2: 0.14, label: 'Vertical Arc', colorHex: '#C84B31' },
      { id: 'ucu-eye', kind: 'eyeline_axis', x1: 0.15, y1: 0.34, x2: 0.85, y2: 0.28, label: 'Jaw Axis', colorHex: '#3B6E5C' },
    ],
  },
  {
    slug: 'over_fist_cross_counter',
    label: 'Over-Fist Cross Counter',
    shortLabel: 'Over-Fist',
    recommendedShotType: 'over_shoulder',
    focalHint: '21mm close proximity foreground occluder',
    framingDirective:
      'Tight over-the-knuckles foreground framing hugging the incoming glove edge while the counter-puncher slips inside along a crisp diagonal eyeline axis.',
    vectorOverlays: [
      { id: 'ofc-box', kind: 'subject_box', x1: 0.04, y1: 0.32, x2: 0.4, y2: 0.88, label: 'Fg Glove', colorHex: '#FAF9F6' },
      { id: 'ofc-vec', kind: 'camera_arrow', x1: 0.72, y1: 0.48, x2: 0.34, y2: 0.42, label: 'Counter Line', colorHex: '#C84B31' },
    ],
  },
  {
    slug: 'birdseye_canvas_knockdown',
    label: "Bird's-Eye Canvas Knockdown",
    shortLabel: 'Birdseye Mat',
    recommendedShotType: 'wide',
    focalHint: '18mm overhead nadir flat-lay',
    framingDirective:
      'Dead-vertical 90-degree overhead ring view flattening ropes to border margins, fallen silhouette splayed center canvas with expanding concentric dust rings.',
    vectorOverlays: [
      { id: 'bck-box', kind: 'subject_box', x1: 0.3, y1: 0.24, x2: 0.7, y2: 0.76, label: 'Mat Impact', colorHex: '#C84B31' },
      { id: 'bck-axis', kind: 'eyeline_axis', x1: 0.08, y1: 0.5, x2: 0.92, y2: 0.5, label: 'Ring Center', colorHex: '#3B6E5C' },
    ],
  },
  {
    slug: 'dutch_corner_ropes_recoil',
    label: 'Dutch Corner Ropes Recoil',
    shortLabel: 'Dutch Ropes',
    recommendedShotType: 'medium',
    focalHint: '24mm canted 22-degree Dutch tilt',
    framingDirective:
      'Aggressive 22-degree Dutch roll pressed behind elastic diagonal ring ropes bowing outward on body recoil, stark overhead shadow bands slicing the turnbuckle.',
    vectorOverlays: [
      { id: 'dcr-axis', kind: 'eyeline_axis', x1: 0.06, y1: 0.76, x2: 0.94, y2: 0.24, label: '22° Rope Bow', colorHex: '#C84B31' },
      { id: 'dcr-box', kind: 'subject_box', x1: 0.28, y1: 0.2, x2: 0.68, y2: 0.84, label: 'Corner Recoil', colorHex: '#FAF9F6' },
    ],
  },
  {
    slug: 'split_focus_glove_eye_staredown',
    label: 'Split-Focus Glove & Eye Staredown',
    shortLabel: 'Glove / Eye',
    recommendedShotType: 'close_up',
    focalHint: '35mm split-diopter deep graphic plane',
    framingDirective:
      'Razor-sharp split-diopter composition locking a laced leather knuckle cuff giant on frame-left while razor-narrowed rival eyes stare flatly in frame-right background.',
    vectorOverlays: [
      { id: 'sfg-left', kind: 'subject_box', x1: 0.06, y1: 0.24, x2: 0.44, y2: 0.84, label: 'Fg Knuckles', colorHex: '#C84B31' },
      { id: 'sfg-right', kind: 'subject_box', x1: 0.56, y1: 0.18, x2: 0.92, y2: 0.62, label: 'Rival Eyes', colorHex: '#3B6E5C' },
    ],
  },
  {
    slug: 'heel_pivot_floorboard_macro',
    label: 'Heel Pivot Floorboard Macro',
    shortLabel: 'Heel Macro',
    recommendedShotType: 'insert',
    focalHint: '28mm ankle-height macro insert',
    framingDirective:
      'Ankle-skimming macro insert capturing taut canvas heel twist kicking chalk dust puffs in a tight curved torque arc before explosive launch.',
    vectorOverlays: [
      { id: 'hpf-vec', kind: 'camera_arrow', x1: 0.26, y1: 0.66, x2: 0.74, y2: 0.58, label: 'Torque Pivot', colorHex: '#C84B31' },
      { id: 'hpf-box', kind: 'subject_box', x1: 0.34, y1: 0.28, x2: 0.72, y2: 0.82, label: 'Rear Boot', colorHex: '#FAF9F6' },
    ],
  },
  {
    slug: 'whip_collar_clinch_ots',
    label: 'Whip Collar Clinch OTS',
    shortLabel: 'Clinch OTS',
    recommendedShotType: 'over_shoulder',
    focalHint: '28mm compressed shoulder wrap',
    framingDirective:
      'Claustrophobic over-shoulder clinch wedge trapping both fighters head-to-shoulder with directional whip smear across foreground neck cords and steaming breath.',
    vectorOverlays: [
      { id: 'wcc-axis', kind: 'eyeline_axis', x1: 0.14, y1: 0.42, x2: 0.86, y2: 0.46, label: 'Clinch Axis', colorHex: '#3B6E5C' },
      { id: 'wcc-vec', kind: 'camera_arrow', x1: 0.84, y1: 0.64, x2: 0.2, y2: 0.64, label: 'Whip Sweep', colorHex: '#C84B31' },
    ],
  },
  {
    slug: 'silhouette_bell_backlight_wide',
    label: 'Silhouette Bell Backlight Wide',
    shortLabel: 'Bell Wide',
    recommendedShotType: 'establishing',
    focalHint: '24mm symmetrical wide theatrical frame',
    framingDirective:
      'Dead-center theatrical wide shot backlighting twin ink-black fighter silhouettes through overhead dust shafts framing the brass ringside bell at top third.',
    vectorOverlays: [
      { id: 'sbb-box', kind: 'subject_box', x1: 0.16, y1: 0.32, x2: 0.84, y2: 0.86, label: 'Twin Silhouettes', colorHex: '#FAF9F6' },
      { id: 'sbb-axis', kind: 'eyeline_axis', x1: 0.5, y1: 0.08, x2: 0.5, y2: 0.9, label: 'Bell Symmetry', colorHex: '#3B6E5C' },
    ],
  },
  {
    slug: 'rubberhose_noodle_windup_arc',
    label: 'Rubberhose Noodle Windup Arc',
    shortLabel: 'Noodle Arc',
    recommendedShotType: 'medium',
    focalHint: '20mm curved fish-eye elastic sweep',
    framingDirective:
      'Playful 1930s rubberhose windup coiling the lead arm into a giant swooping spiral noodle arc behind the spine with pie-cut eyes locked deadpan forward.',
    vectorOverlays: [
      { id: 'rnw-vec', kind: 'camera_arrow', x1: 0.78, y1: 0.72, x2: 0.18, y2: 0.26, label: 'Elastic Spiral', colorHex: '#C84B31' },
      { id: 'rnw-box', kind: 'subject_box', x1: 0.32, y1: 0.2, x2: 0.68, y2: 0.78, label: 'Torso Coil', colorHex: '#FAF9F6' },
    ],
  },
];

export const EXTREME_ACTION_ANGLE_MAP: Record<ExtremeActionAngleSlug, ExtremeActionAnglePreset> =
  Object.fromEntries(
    EXTREME_ACTION_ANGLE_PRESETS.map((preset) => [preset.slug, preset])
  ) as Record<ExtremeActionAngleSlug, ExtremeActionAnglePreset>;

export interface BeatRoleVfxEnvelope {
  role: ForgeBeatRole;
  label: string;
  suppressPrematureVfx: boolean;
  suppressTokens: string[];
  directive: string;
  defaultDurationSeconds: number;
  requiresSnapbackLock: boolean;
}

const PREMATURE_VFX_TOKENS = [
  'fire',
  'flames',
  'aura',
  'energy aura',
  'blazing aura',
  'explosion',
  'blast',
  'shockwave',
  'sparks',
  'lightning',
  'impact flash',
  'speed lines',
  'embers',
];

export const BEAT_ROLE_VFX_ENVELOPES: ReadonlyArray<BeatRoleVfxEnvelope> = [
  {
    role: 'standard',
    label: 'Standard Beat',
    suppressPrematureVfx: false,
    suppressTokens: [],
    directive: '',
    defaultDurationSeconds: 4.0,
    requiresSnapbackLock: false,
  },
  {
    role: 'anticipation_coil',
    label: 'Anticipation Coil',
    suppressPrematureVfx: true,
    suppressTokens: PREMATURE_VFX_TOKENS,
    directive: 'Hold coiled pre-contact tension with clean uncluttered negative space before impact.',
    defaultDurationSeconds: 1.5,
    requiresSnapbackLock: false,
  },
  {
    role: 'impact_apex',
    label: 'Impact Apex',
    suppressPrematureVfx: false,
    suppressTokens: [],
    directive: 'Hit peak contact smear and crisp single-apex graphic force lines.',
    defaultDurationSeconds: 0.75,
    requiresSnapbackLock: false,
  },
  {
    role: 'recoil_followthrough',
    label: 'Recoil Follow-Through',
    suppressPrematureVfx: false,
    suppressTokens: [],
    directive: 'Carry elastic overshoot, cloth whip, and chalk dust follow-through past peak.',
    defaultDurationSeconds: 1.75,
    requiresSnapbackLock: false,
  },
  {
    role: 'comic_hold',
    label: 'Comic Deadpan Hold',
    suppressPrematureVfx: true,
    suppressTokens: PREMATURE_VFX_TOKENS,
    directive: 'Dead-still graphic comedic hold; clean flat backdrop with crisp blink/posture readability.',
    defaultDurationSeconds: 2.0,
    requiresSnapbackLock: false,
  },
  {
    role: 'elastic_snapback',
    label: 'Elastic Snapback',
    suppressPrematureVfx: false,
    suppressTokens: [],
    directive: 'Snap stretched anatomy smoothly back to exact resting model-sheet proportions at frame tail.',
    defaultDurationSeconds: 1.5,
    requiresSnapbackLock: true,
  },
  {
    role: 'quiet_breath',
    label: 'Quiet Breath',
    suppressPrematureVfx: true,
    suppressTokens: PREMATURE_VFX_TOKENS,
    directive: 'Calm breathable pause with zero combat sparks or explosion debris.',
    defaultDurationSeconds: 2.5,
    requiresSnapbackLock: false,
  },
  {
    role: 'transition_wipe',
    label: 'Transition Wipe',
    suppressPrematureVfx: false,
    suppressTokens: [],
    directive: 'Drive clean directional foreground occluder or ink-smear sweep out of frame.',
    defaultDurationSeconds: 1.0,
    requiresSnapbackLock: false,
  },
];

export const BEAT_ROLE_VFX_MAP: Record<ForgeBeatRole, BeatRoleVfxEnvelope> =
  Object.fromEntries(
    BEAT_ROLE_VFX_ENVELOPES.map((env) => [env.role, env])
  ) as Record<ForgeBeatRole, BeatRoleVfxEnvelope>;

const LOWER_BODY_CLAUSE_RE =
  /\b(?:boots?|shoes?|sneakers?|sandals?|heels?|socks?|ankles?|trousers|pants|slacks|calf|mid[- ]?calf|footwear|kneepads?|shin\s+guards?|shorts|trunks|knees?)\b/i;
const TORSO_CLAUSE_RE =
  /\b(?:torso|chest|jacket|coat|vest|apron|shirt|jersey|robe|cloak|cape|belt|waist|shoulders?|collar|neck|sleeves?|arms?|hands?|gloves?|gauntlets?|fists?)\b/i;
const HEAD_CLAUSE_RE =
  /\b(?:head|face|eyes?|brows?|eyebrows?|jaw|chin|mouth|lips?|nose|cheeks?|hair|braid|bald|glasses|spectacles|goggles|visor|helmet|mask|hat|cap|headgear|earrings?|scar|freckles|mustache|beard|stubble|pie[- ]?cut)\b/i;

function splitAnatomyClauses(raw: string): string[] {
  return raw
    .split(/[,;\n]+/)
    .map((c) => c.trim())
    .filter(Boolean);
}

/**
 * Splits a character's visual prompt into ECU (head), CU (upperTorso), and Wide (fullBody) tiers.
 */
export function autoSplitCharacterAnatomyTiers(
  visualPrompt: string
): Required<CharacterAnatomyTiers> {
  const clean = visualPrompt.replace(/\s+/g, ' ').trim();
  if (!clean) {
    return { head: '', upperTorso: '', fullBody: '' };
  }
  const clauses = splitAnatomyClauses(clean);
  const headParts: string[] = [];
  const upperTorsoParts: string[] = [];

  for (const clause of clauses) {
    const hasLower = LOWER_BODY_CLAUSE_RE.test(clause);
    const hasTorso = TORSO_CLAUSE_RE.test(clause);
    const hasHead = HEAD_CLAUSE_RE.test(clause);

    if (hasHead && !hasLower) {
      headParts.push(clause);
      upperTorsoParts.push(clause);
    } else if (hasTorso && !hasLower) {
      upperTorsoParts.push(clause);
    } else if (!hasLower && !hasTorso && headParts.length === 0) {
      // Preserve leading medium/archetype clause (e.g. "2D rubberhose boxer") in all tiers.
      headParts.push(clause);
      upperTorsoParts.push(clause);
    }
  }

  return {
    head: (headParts.length > 0 ? headParts : clauses.slice(0, 1)).join(', '),
    upperTorso: (upperTorsoParts.length > 0 ? upperTorsoParts : clauses).join(', '),
    fullBody: clean,
  };
}

/**
 * Selects framing-appropriate anatomy description for a character asset:
 * - ECU (`extreme_close_up`): head/face/eyes/brow/jaw/mouth/headgear only.
 * - CU (`close_up`, `medium_close_up`, `over_shoulder`): head + upper torso/shoulders/collar.
 * - Wide (`wide`, `establishing`, `medium`, `two_shot`, `insert`, `pov`): full silhouette.
 */
export function pruneCharacterAnatomyForFraming(
  asset: Pick<ForgeWorldAsset, 'visual_prompt' | 'anatomy_tiers_json'>,
  shotType: ForgeShotType
): string {
  const tiers = asset.anatomy_tiers_json;
  const fallback = autoSplitCharacterAnatomyTiers(asset.visual_prompt);

  if (shotType === 'extreme_close_up') {
    return tiers?.head?.trim() || fallback.head || asset.visual_prompt.trim();
  }
  if (
    shotType === 'close_up' ||
    shotType === 'medium_close_up' ||
    shotType === 'over_shoulder'
  ) {
    return tiers?.upperTorso?.trim() || fallback.upperTorso || asset.visual_prompt.trim();
  }
  return tiers?.fullBody?.trim() || fallback.fullBody || asset.visual_prompt.trim();
}

function escapeRegExp(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTokenListRegex(tokens: ReadonlyArray<string>): RegExp | null {
  const valid = tokens
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length);
  if (valid.length === 0) return null;
  const alt = valid.map((t) => escapeRegExp(t).replace(/\s+/g, '\\s+')).join('|');
  return new RegExp(`\\b(?:${alt})\\b`, 'gi');
}

export function applyBeatRoleVfxEnvelope(
  text: string,
  beatRole: ForgeBeatRole | undefined,
  customRule?: BeatVfxRoleRule | null
): { cleanedText: string; suppressedTokens: string[]; directive: string } {
  const role: ForgeBeatRole = beatRole ?? 'standard';
  const env = BEAT_ROLE_VFX_MAP[role] ?? BEAT_ROLE_VFX_MAP.standard;
  const mergedSuppress = Array.from(
    new Set([
      ...(env.suppressPrematureVfx ? env.suppressTokens : []),
      ...(customRule?.suppressTokens ?? []),
    ])
  );
  const allowedLower = new Set(
    (customRule?.allowTokens ?? []).map((t) => t.trim().toLowerCase())
  );
  const effectiveSuppress = mergedSuppress.filter(
    (tok) => !allowedLower.has(tok.trim().toLowerCase())
  );

  const directive = (customRule?.directive ?? env.directive).trim();
  if (effectiveSuppress.length === 0 || !text.trim()) {
    return { cleanedText: text.trim(), suppressedTokens: [], directive };
  }

  const re = buildTokenListRegex(effectiveSuppress);
  if (!re) {
    return { cleanedText: text.trim(), suppressedTokens: [], directive };
  }

  const found: string[] = [];
  const seen = new Set<string>();
  const cleanedText = text
    .replace(re, (match) => {
      const key = match.trim().toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        found.push(match.trim());
      }
      return ' ';
    })
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/(?:,\s*){2,}/g, ', ')
    .replace(/\(\s*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { cleanedText, suppressedTokens: found, directive };
}

function getShotBeatDuration(shot: ForgeShotCard): number {
  const rhythm = shot.cut_rhythm_seconds;
  if (typeof rhythm === 'number' && Number.isFinite(rhythm) && rhythm >= 0.25) {
    return Number(Math.min(30, rhythm).toFixed(2));
  }
  const dur = shot.duration_seconds;
  if (typeof dur === 'number' && Number.isFinite(dur) && dur > 0) {
    return Number(Math.min(30, dur).toFixed(2));
  }
  const roleEnv = BEAT_ROLE_VFX_MAP[shot.beat_role ?? 'standard'];
  return roleEnv?.defaultDurationSeconds ?? 4.0;
}

function formatSecStamp(sec: number): string {
  const fixed = sec.toFixed(2);
  return fixed.endsWith('0') ? fixed.slice(0, -1) : fixed;
}

function clampClauseAtCharCap(text: string, maxChars: number): string {
  const clean = text.trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const candidates = [
    slice.lastIndexOf('\n'),
    slice.lastIndexOf('. '),
    slice.lastIndexOf('; '),
    slice.lastIndexOf(', '),
  ];
  const best = Math.max(...candidates);
  const trimmed =
    best >= Math.floor(maxChars * 0.55)
      ? slice.slice(0, best).trimEnd()
      : slice.slice(0, Math.max(1, slice.lastIndexOf(' '))).trimEnd();
  return trimmed.replace(/[,;:—–-]+$/, '').trim();
}

function compactShotLineKeepingTimestamp(line: string, maxLen: number): string {
  if (line.length <= maxLen) return line;
  const stampMatch = /^(\[[^\]]+\](?:\s*\([^)]+\))?\s*)/.exec(line);
  const prefix = stampMatch ? stampMatch[1] : '';
  const body = line.slice(prefix.length);
  const bodyBudget = Math.max(16, maxLen - prefix.length);
  return `${prefix}${clampClauseAtCharCap(body, bodyBudget)}`.trim();
}

/**
 * Compacts a multi-beat sequence prompt under target (4350 chars) / hard cap (4900 chars)
 * by abbreviating declared CHARACTER names (`C1`, `C2`, ...) inside the `SHOTS` / `STORY`
 * body, then progressively trimming header and per-shot prose while ALWAYS preserving
 * every `[t0-t1]` beat timestamp, `AUDIO:`, and `AVOID:` section.
 */
export function fitSequencePromptToCharBudget(
  prompt: string,
  options?: {
    targetChars?: number;
    hardCap?: number;
    characterCodes?: ReadonlyArray<{ code: string; name: string }>;
  }
): { prompt: string; truncatedAfterAbbreviation: boolean } {
  const targetChars = options?.targetChars ?? SEQUENCE_CHAR_BUDGET_TARGET;
  const hardCap = options?.hardCap ?? SEQUENCE_CHAR_BUDGET_HARD_CAP;
  let out = prompt.replace(/\r\n/g, '\n').trim();
  if (out.length <= targetChars) {
    return { prompt: out, truncatedAfterAbbreviation: false };
  }

  // Step 1: Abbreviate full character names to C1..CN strictly AFTER the CHARACTER declaration section.
  const codes = options?.characterCodes ?? [];
  if (codes.length > 0) {
    const storyIdx = out.search(/\n(?:STORY|SHOTS)\b/);
    if (storyIdx >= 0) {
      const header = out.slice(0, storyIdx);
      let body = out.slice(storyIdx);
      for (const entry of codes) {
        if (!entry.name.trim() || entry.name.trim().length <= entry.code.length) continue;
        const nameRe = new RegExp(`\\b${escapeRegExp(entry.name.trim())}\\b`, 'gi');
        body = body.replace(nameRe, entry.code);
      }
      out = `${header}${body}`;
    }
  }

  // Step 2: Compact redundant whitespace.
  const lines = out
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .filter(Boolean);
  out = lines.join('\n');
  if (out.length <= hardCap) {
    return { prompt: out, truncatedAfterAbbreviation: false };
  }

  // Step 3: Progressively compact SET / STYLE / STORY header prose first.
  const worked = [...lines];
  const headerCaps: Array<{ prefix: string; cap: number }> = [
    { prefix: 'SET: ', cap: 120 },
    { prefix: 'STYLE: ', cap: 140 },
    { prefix: 'STORY: ', cap: 120 },
  ];
  for (const { prefix, cap } of headerCaps) {
    if (worked.join('\n').length <= hardCap) break;
    for (let i = 0; i < worked.length; i += 1) {
      if (worked[i].startsWith(prefix) && worked[i].length > cap) {
        worked[i] = `${prefix}${clampClauseAtCharCap(worked[i].slice(prefix.length), cap - prefix.length)}`;
      }
    }
  }
  if (worked.join('\n').length <= hardCap) {
    return { prompt: worked.join('\n'), truncatedAfterAbbreviation: true };
  }

  // Step 4: Evenly trim long `[t0-t1]` shot lines while keeping EVERY beat timestamp + AUDIO + AVOID.
  const shotIndices: number[] = [];
  let fixedChars = worked.length - 1; // newlines
  for (let i = 0; i < worked.length; i += 1) {
    if (/^\[[^\]]+\]/.test(worked[i])) {
      shotIndices.push(i);
    } else {
      fixedChars += worked[i].length;
    }
  }
  if (shotIndices.length > 0) {
    const availForShots = Math.max(shotIndices.length * 24, hardCap - fixedChars);
    const perShotBudget = Math.max(24, Math.floor(availForShots / shotIndices.length));
    for (const idx of shotIndices) {
      worked[idx] = compactShotLineKeepingTimestamp(worked[idx], perShotBudget);
    }
    // Second pass if some short shots freed room or AUDIO/AVOID pushed slightly over.
    const curTotal = worked.join('\n').length;
    if (curTotal > hardCap) {
      const over = curTotal - hardCap;
      const longestIdx = shotIndices.reduce(
        (best, idx) => (worked[idx].length > worked[best].length ? idx : best),
        shotIndices[0]
      );
      if (worked[longestIdx].length - over >= 24) {
        worked[longestIdx] = compactShotLineKeepingTimestamp(
          worked[longestIdx],
          worked[longestIdx].length - over
        );
      }
    }
  }

  if (worked.join('\n').length <= hardCap) {
    return { prompt: worked.join('\n'), truncatedAfterAbbreviation: true };
  }

  // Step 5: Trim AUDIO:/AVOID:/CHARACTER payloads gently so all lines remain present.
  for (let i = 0; i < worked.length; i += 1) {
    if (worked.join('\n').length <= hardCap) break;
    if (worked[i].startsWith('AUDIO: ') && worked[i].length > 90) {
      worked[i] = `AUDIO: ${clampClauseAtCharCap(worked[i].slice(7), 80)}`;
    } else if (worked[i].startsWith('AVOID: ') && worked[i].length > 70) {
      worked[i] = `AVOID: ${clampClauseAtCharCap(worked[i].slice(7), 60)}`;
    } else if (worked[i].startsWith('CHARACTER ') && worked[i].length > 110) {
      worked[i] = clampClauseAtCharCap(worked[i], 110);
    }
  }

  const joined = worked.join('\n');
  if (joined.length <= hardCap) {
    return { prompt: joined, truncatedAfterAbbreviation: true };
  }
  return {
    prompt: clampClauseAtCharCap(joined, hardCap),
    truncatedAfterAbbreviation: true,
  };
}

function getShotStylizedSheetUrls(assets: ReadonlyArray<ForgeWorldAsset>): string[] {
  const urls: string[] = [];
  for (const a of assets) {
    if (a.asset_type !== 'character') continue;
    const sheetCandidates = [
      ...(a.element_sheet_urls ?? []),
      a.stylized_turnaround_url ?? '',
      a.reference_sheet_json?.frontImageUrl ?? '',
      a.reference_sheet_json?.threeQuarterImageUrl ?? '',
      a.reference_image_url ?? '',
    ];
    for (const raw of sheetCandidates) {
      const clean = raw.trim();
      if (clean && /^https:\/\//i.test(clean) && !urls.includes(clean)) {
        urls.push(clean);
      }
    }
  }
  return urls;
}

function mapEngineWireAspectRatio(
  aspectRatio: AspectRatio,
  engineSlug: OdinPlatformSlug
): string {
  if (engineSlug === 'seedance' && aspectRatio === '2.35:1') return '21:9';
  if (engineSlug === 'hailuo' && aspectRatio === '2.35:1') return '16:9';
  return aspectRatio;
}

function detectPrematureVfxLeakTokens(
  shot: ForgeShotCard,
  roleEnv: BeatRoleVfxEnvelope
): string[] {
  if (!roleEnv.suppressPrematureVfx) return [];
  const positiveText = shot.visual_prompt
    .replace(/\b(?:no|zero|without|never|avoid)\s+[^.;,\n]+/gi, ' ')
    .trim();
  if (!positiveText) return [];
  const re = buildTokenListRegex(roleEnv.suppressTokens);
  if (!re) return [];
  const hits: string[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(positiveText)) !== null) {
    const key = m[0].trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      hits.push(m[0].trim());
    }
  }
  return hits;
}

/**
 * Evaluates all 5 Phase 23 Sequence Compiler lint rules.
 */
export function evaluateSequenceLintRules(input: {
  topologyMode: SequenceTopologyMode;
  shots: ReadonlyArray<ForgeShotCard>;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
  totalDurationSeconds: number;
  compiledPrompt: string;
}): SequenceLintIssue[] {
  const issues: SequenceLintIssue[] = [];
  const { topologyMode, shots, worldAssets, totalDurationSeconds, compiledPrompt } = input;

  // 1. SEQUENCE_DURATION_OVERFLOW
  if (topologyMode === 'single_pass_edl' && totalDurationSeconds > 30) {
    issues.push({
      id: 'seq-lint-duration-overflow-edl',
      code: 'SEQUENCE_DURATION_OVERFLOW',
      severity: 'high',
      title: `Sequence exceeds 30s Single-Pass EDL limit (${totalDurationSeconds.toFixed(1)}s)`,
      detail: 'Single-pass Seedance EDL caps at 30.0s. Switch to Auto-Chain Macro waves or Kling Multi-Prompt (45s).',
      autoFixKind: 'switch_to_auto_chain_macro',
      autoFixLabel: 'Switch to Auto-Chain Macro',
    });
  } else if (topologyMode === 'kling_multi_prompt' && totalDurationSeconds > 45) {
    issues.push({
      id: 'seq-lint-duration-overflow-kling',
      code: 'SEQUENCE_DURATION_OVERFLOW',
      severity: 'high',
      title: `Sequence exceeds 45s Kling Multi-Prompt limit (${totalDurationSeconds.toFixed(1)}s)`,
      detail: 'Kling Multi-Prompt supports up to 45.0s across 6 sub-prompts. Switch to Auto-Chain Macro waves.',
      autoFixKind: 'switch_to_auto_chain_macro',
      autoFixLabel: 'Switch to Auto-Chain Macro',
    });
  } else if (topologyMode === 'atomic_shots') {
    const overShot = shots.find((s) => getShotBeatDuration(s) > 15);
    if (overShot) {
      issues.push({
        id: `seq-lint-duration-atomic-${overShot.id}`,
        code: 'SEQUENCE_DURATION_OVERFLOW',
        severity: 'medium',
        title: `Beat ${overShot.shot_number} exceeds 15s atomic clip ceiling`,
        detail: `Beat ${overShot.shot_number} is ${getShotBeatDuration(overShot)}s. Switch to Auto-Chain Macro or trim below 15s.`,
        autoFixKind: 'switch_to_auto_chain_macro',
        autoFixLabel: 'Switch to Auto-Chain Macro',
        shotId: overShot.id,
        shotNumber: overShot.shot_number,
      });
    }
  }

  // 2. SEQUENCE_CHAR_BUDGET_EXCEEDED
  if (compiledPrompt.length > SEQUENCE_CHAR_BUDGET_HARD_CAP) {
    issues.push({
      id: 'seq-lint-char-budget',
      code: 'SEQUENCE_CHAR_BUDGET_EXCEEDED',
      severity: 'high',
      title: `Sequence prompt exceeds ${SEQUENCE_CHAR_BUDGET_HARD_CAP}-char hard cap (${compiledPrompt.length})`,
      detail: 'Abbreviate character declarations (C1/C2) and compact clauses before dispatching.',
      autoFixKind: 'compact_sequence_prompt',
      autoFixLabel: 'Auto-Compact to 4350 chars',
    });
  }

  // 3. RAW_PHOTO_ELEMENT_CONTAMINATION
  for (const asset of worldAssets) {
    if (asset.asset_type !== 'character') continue;
    const hasRawPhoto = Boolean(asset.raw_source_photo_url?.trim());
    const hasStylized = Boolean(
      asset.stylized_turnaround_url?.trim() || (asset.element_sheet_urls?.length ?? 0) > 0
    );
    if (
      hasRawPhoto &&
      !hasStylized &&
      asset.reference_binding_mode !== 'text_only'
    ) {
      issues.push({
        id: `seq-lint-raw-photo-${asset.id}`,
        code: 'RAW_PHOTO_ELEMENT_CONTAMINATION',
        severity: 'high',
        title: `Raw photo reference on "${asset.name}" risks style bleed`,
        detail: 'Bind a stylized turnaround sheet or switch binding mode to text-only before compiling stylized sequences.',
        autoFixKind: 'switch_binding_to_stylized_sheet',
        autoFixLabel: 'Lock Stylized Sheet Mode',
        assetId: asset.id,
      });
    }
  }

  // 4. COMIC_HOLD_VFX_LEAK & 5. UNBOUNDED_ELASTIC_SNAPBACK
  for (const shot of shots) {
    const role: ForgeBeatRole = shot.beat_role ?? 'standard';
    const env = BEAT_ROLE_VFX_MAP[role] ?? BEAT_ROLE_VFX_MAP.standard;
    const leaked = detectPrematureVfxLeakTokens(shot, env);
    if (leaked.length > 0) {
      issues.push({
        id: `seq-lint-vfx-leak-${shot.id}`,
        code: 'COMIC_HOLD_VFX_LEAK',
        severity: 'medium',
        title: `Beat ${shot.shot_number} (${env.label}) leaks premature VFX: ${leaked.join(', ')}`,
        detail: 'Rest, anticipation, and comic hold beats must suppress fire, aura, sparks, or explosion tokens until Impact Apex.',
        autoFixKind: 'strip_premature_vfx',
        autoFixLabel: 'Strip Premature VFX',
        shotId: shot.id,
        shotNumber: shot.shot_number,
      });
    }

    if (role === 'elastic_snapback' && shot.lock_snapback_end_frame !== true) {
      issues.push({
        id: `seq-lint-snapback-${shot.id}`,
        code: 'UNBOUNDED_ELASTIC_SNAPBACK',
        severity: 'high',
        title: `Beat ${shot.shot_number} (Elastic Snapback) lacks end-frame lock`,
        detail: 'Enable Start-to-End snapback keyframe locking so stretched anatomy returns to exact resting model-sheet proportions.',
        autoFixKind: 'enable_snapback_lock',
        autoFixLabel: 'Enable Snapback Lock',
        shotId: shot.id,
        shotNumber: shot.shot_number,
      });
    }
  }

  return issues;
}

/**
 * Applies a 1-tap auto-fix for any SequenceLintIssue without mutating input arrays.
 */
export function applySequenceLintAutoFix(input: {
  issue: SequenceLintIssue;
  topologyMode: SequenceTopologyMode;
  shots: ReadonlyArray<ForgeShotCard>;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
}): {
  topologyMode: SequenceTopologyMode;
  shots: ForgeShotCard[];
  worldAssets: ForgeWorldAsset[];
} {
  const { issue } = input;
  let topologyMode = input.topologyMode;
  let shots = input.shots.map((s) => ({ ...s }));
  let worldAssets = input.worldAssets.map((a) => ({ ...a }));

  if (issue.autoFixKind === 'switch_to_auto_chain_macro') {
    topologyMode = 'auto_chain_macro';
  } else if (issue.autoFixKind === 'enable_snapback_lock' && issue.shotId) {
    shots = shots.map((s) =>
      s.id === issue.shotId ? { ...s, lock_snapback_end_frame: true } : s
    );
  } else if (issue.autoFixKind === 'strip_premature_vfx' && issue.shotId) {
    shots = shots.map((s) => {
      if (s.id !== issue.shotId) return s;
      const scrubbed = applyBeatRoleVfxEnvelope(s.visual_prompt, s.beat_role);
      return { ...s, visual_prompt: scrubbed.cleanedText };
    });
  } else if (issue.autoFixKind === 'switch_binding_to_stylized_sheet' && issue.assetId) {
    worldAssets = worldAssets.map((a) =>
      a.id === issue.assetId
        ? {
            ...a,
            reference_binding_mode: a.stylized_turnaround_url
              ? 'stylized_element_sheet'
              : 'text_only',
          }
        : a
    );
  }

  return { topologyMode, shots, worldAssets };
}

function buildMacroWavePlan(input: {
  shots: ReadonlyArray<ForgeShotCard>;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
  engineSlug: OdinPlatformSlug;
  beatTimecodes: ReadonlyArray<SequenceBeatTimecode>;
}): SequenceMacroWavePlan {
  const maxConcurrency = 2;
  const sharedSheets = getShotStylizedSheetUrls(input.worldAssets);
  const timecodeByShotId = new Map<string, SequenceBeatTimecode>(
    input.beatTimecodes.map((tc) => [tc.shotId, tc])
  );
  const tasks: SequenceMacroShotTask[] = [];
  const precomputedEditDecisions: SequenceMacroWavePlan['precomputedEditDecisions'] = {};
  const silenceWindows: SequenceMacroWavePlan['silenceWindows'] = [];
  const impactFlashMarkers: SequenceMacroWavePlan['impactFlashMarkers'] = [];

  for (let i = 0; i < input.shots.length; i += 1) {
    const shot = input.shots[i];
    const prevShot = i > 0 ? input.shots[i - 1] : null;
    const role: ForgeBeatRole = shot.beat_role ?? 'standard';
    const tc = timecodeByShotId.get(shot.id);
    const dur = tc?.durationSec ?? getShotBeatDuration(shot);
    const lockedSnapback = Boolean(shot.lock_snapback_end_frame);
    const dependsOnShotId =
      prevShot && (shot.links_from_prev_end_frame || lockedSnapback)
        ? prevShot.id
        : null;

    const vfx = applyBeatRoleVfxEnvelope(shot.visual_prompt, role);
    const angle =
      shot.extreme_angle_preset && shot.extreme_angle_preset in EXTREME_ACTION_ANGLE_MAP
        ? EXTREME_ACTION_ANGLE_MAP[shot.extreme_angle_preset as ExtremeActionAngleSlug]
        : null;

    const taskPrompt = [
      angle ? angle.framingDirective : '',
      vfx.cleanedText,
      vfx.directive,
      lockedSnapback
        ? 'End frame locked smoothly back to resting start-sheet proportions.'
        : '',
    ]
      .filter(Boolean)
      .join(' ');

    tasks.push({
      shotId: shot.id,
      shotNumber: shot.shot_number,
      engineSlug: input.engineSlug,
      durationSeconds: dur,
      beatRole: role,
      dependsOnShotId,
      lockSnapbackEndFrame: lockedSnapback,
      sharedElementSheetUrls: sharedSheets.slice(0, 4),
      compiledPrompt: taskPrompt,
      startFrameUrl: shot.first_frame_url ?? null,
      endFrameUrl: lockedSnapback
        ? shot.last_frame_url ?? shot.first_frame_url ?? null
        : shot.last_frame_url ?? null,
    });

    precomputedEditDecisions[shot.id] = {
      shotCardId: shot.id,
      trimInSeconds: 0,
      trimOutSeconds: 0,
      jlAudioOffsetSeconds: 0,
      transition: role === 'transition_wipe' ? 'match_cut' : 'hard_cut',
    };

    if (tc && (role === 'comic_hold' || role === 'quiet_breath')) {
      silenceWindows.push({
        id: `auto-silence-${shot.shot_number}`,
        startSec: tc.startSec,
        endSec: tc.endSec,
        fadeMs: 15,
        label: `${BEAT_ROLE_VFX_MAP[role].label} (Beat ${shot.shot_number})`,
      });
    }
    if (tc && role === 'impact_apex') {
      impactFlashMarkers.push({
        id: `auto-flash-${shot.shot_number}`,
        atSec: tc.startSec,
        durationFrames: 2,
        contrastMode: 'bw_high_contrast',
        label: `Impact Apex (Beat ${shot.shot_number})`,
      });
    }
  }

  // Partition into stateless dependency-safe waves of maxConcurrency = 2.
  const waves: SequenceMacroWave[] = [];
  const placedIds = new Set<string>();
  const pending = [...tasks];
  let waveIndex = 0;

  while (pending.length > 0 && waveIndex < 64) {
    const ready: SequenceMacroShotTask[] = [];
    for (let i = 0; i < pending.length && ready.length < maxConcurrency; i += 1) {
      const candidate = pending[i];
      if (!candidate.dependsOnShotId || placedIds.has(candidate.dependsOnShotId)) {
        ready.push(candidate);
      }
    }
    // Break any cycle cleanly by pulling the first remaining item.
    if (ready.length === 0 && pending.length > 0) {
      ready.push(pending[0]);
    }
    const readyIds = new Set(ready.map((t) => t.shotId));
    for (const r of ready) placedIds.add(r.shotId);
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      if (readyIds.has(pending[i].shotId)) pending.splice(i, 1);
    }
    waves.push({ waveIndex, maxConcurrency, tasks: ready });
    waveIndex += 1;
  }

  const totalDurationSeconds = Number(
    input.beatTimecodes.reduce((sum, tc) => sum + tc.durationSec, 0).toFixed(2)
  );

  return {
    maxConcurrency,
    totalShots: tasks.length,
    totalDurationSeconds,
    waves,
    precomputedEditDecisions,
    silenceWindows,
    impactFlashMarkers,
  };
}

function buildKlingMultiPromptSegments(
  shots: ReadonlyArray<ForgeShotCard>,
  beatTimecodes: ReadonlyArray<SequenceBeatTimecode>,
  elementRefTags: ReadonlyArray<string>
): Array<{ index: number; durationSeconds: number; prompt: string }> {
  if (shots.length === 0) return [];
  // Kling Multi-Prompt allows up to 6 connected sub-prompts spanning 15s–45s.
  const maxSegments = 6;
  const groupSize = Math.max(1, Math.ceil(shots.length / maxSegments));
  const tcById = new Map(beatTimecodes.map((tc) => [tc.shotId, tc]));
  const segments: Array<{ index: number; durationSeconds: number; prompt: string }> = [];

  for (let i = 0; i < shots.length; i += groupSize) {
    const group = shots.slice(i, i + groupSize);
    const segDur = Math.max(
      3,
      Math.min(
        15,
        Math.round(
          group.reduce((sum, s) => sum + (tcById.get(s.id)?.durationSec ?? getShotBeatDuration(s)), 0)
        )
      )
    );
    const segText = group
      .map((s) => {
        const angle =
          s.extreme_angle_preset && s.extreme_angle_preset in EXTREME_ACTION_ANGLE_MAP
            ? EXTREME_ACTION_ANGLE_MAP[s.extreme_angle_preset as ExtremeActionAngleSlug]
            : null;
        const vfx = applyBeatRoleVfxEnvelope(s.visual_prompt, s.beat_role);
        return [
          `Beat ${s.shot_number}`,
          angle ? angle.shortLabel : s.shot_type.replace(/_/g, ' '),
          vfx.cleanedText,
        ]
          .filter(Boolean)
          .join(': ');
      })
      .join(' -> ');

    const refPrefix =
      elementRefTags.length > 0 && segments.length === 0
        ? `${elementRefTags.join(', ')} `
        : '';
    segments.push({
      index: segments.length + 1,
      durationSeconds: segDur,
      prompt: clampClauseAtCharCap(`${refPrefix}${segText}`.trim(), 480),
    });
  }

  return segments.slice(0, 6);
}

export const MAGI2_OMNI_CHAR_BUDGET_HARD_CAP = 15_000;

export interface CompiledMotionVectorsResult {
  directionalDirectives: string[];
  summaryText: string;
  lumaSplineDescriptors: Array<{
    id: string;
    kind: KeyframeMotionVectorV1['kind'];
    label: string;
    startNormalized: { x: number; y: number };
    midNormalized: { x: number; y: number };
    endNormalized: { x: number; y: number };
    motionVerb: string;
  }>;
}

/**
 * Compiles normalized (0..1) camera & `@Character` KeyframeMotionVectorV1 paths
 * into directional trajectory phrases and Luma Ray 3.2 spline descriptors.
 */
export function compileKeyframeMotionVectors(
  vectors: ReadonlyArray<KeyframeMotionVectorV1> | null | undefined
): CompiledMotionVectorsResult {
  if (!Array.isArray(vectors) || vectors.length === 0) {
    return {
      directionalDirectives: [],
      summaryText: '',
      lumaSplineDescriptors: [],
    };
  }

  const directionalDirectives: string[] = [];
  const lumaSplineDescriptors: CompiledMotionVectorsResult['lumaSplineDescriptors'] = [];

  for (const vec of vectors.slice(0, 16)) {
    if (!vec.points || vec.points.length < 2) continue;
    const start = vec.points[0];
    const end = vec.points[vec.points.length - 1];
    const mid = vec.points[Math.floor(vec.points.length / 2)];
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const dist = Math.hypot(dx, dy);
    const horizontal =
      Math.abs(dx) < 0.08
        ? ''
        : dx > 0
          ? 'left-to-right'
          : 'right-to-left';
    const vertical =
      Math.abs(dy) < 0.08
        ? ''
        : dy > 0
          ? 'downward'
          : 'upward';
    const axisPhrase = [horizontal, vertical].filter(Boolean).join(' & ') || 'locked-center drift';
    const intensity = dist >= 0.45 ? 'sweeping' : dist >= 0.2 ? 'measured' : 'subtle';
    const verb =
      vec.kind === 'camera_move'
        ? `${intensity} camera glide ${axisPhrase}`
        : `${intensity} trajectory ${axisPhrase}`;
    const subjectLabel =
      vec.kind === 'camera_move'
        ? 'Camera'
        : vec.characterTag?.trim()
          ? vec.characterTag.trim().startsWith('@')
            ? vec.characterTag.trim()
            : `@${vec.characterTag.trim()}`
          : vec.label?.trim() || 'Subject';
    directionalDirectives.push(
      `${subjectLabel}: ${verb} from (${start.x.toFixed(2)}, ${start.y.toFixed(2)}) to (${end.x.toFixed(2)}, ${end.y.toFixed(2)}).`
    );
    lumaSplineDescriptors.push({
      id: vec.id,
      kind: vec.kind,
      label: vec.label?.trim() || subjectLabel,
      startNormalized: { x: Number(start.x.toFixed(3)), y: Number(start.y.toFixed(3)) },
      midNormalized: { x: Number(mid.x.toFixed(3)), y: Number(mid.y.toFixed(3)) },
      endNormalized: { x: Number(end.x.toFixed(3)), y: Number(end.y.toFixed(3)) },
      motionVerb: verb,
    });
  }

  return {
    directionalDirectives,
    summaryText: directionalDirectives.join(' '),
    lumaSplineDescriptors,
  };
}

/**
 * Compiles an ordered Room 2 filmstrip into any of the Phase 23/26 sequence topologies.
 */
export function compileFilmstripToSequencePacket(input: {
  topologyMode: SequenceTopologyMode;
  engineSlug?: OdinPlatformSlug;
  aspectRatio?: AspectRatio;
  shots: ReadonlyArray<ForgeShotCard>;
  worldAssets: ReadonlyArray<ForgeWorldAsset>;
  styleSummary?: string;
  storyLogline?: string;
}): SequenceCompilePacket {
  const engineSlug: OdinPlatformSlug = input.engineSlug ?? 'seedance';
  const sortedShots = [...input.shots].sort((a, b) => a.shot_number - b.shot_number);
  const aspectRatio: AspectRatio =
    input.aspectRatio ?? sortedShots[0]?.aspect_ratio ?? '16:9';
  const wireAspectRatio = mapEngineWireAspectRatio(aspectRatio, engineSlug);

  // Build sub-second exact beat timecodes.
  let cursor = 0;
  const beatTimecodes: SequenceBeatTimecode[] = sortedShots.map((shot) => {
    const durationSec = getShotBeatDuration(shot);
    const startSec = Number(cursor.toFixed(2));
    const endSec = Number((cursor + durationSec).toFixed(2));
    cursor = endSec;
    return {
      shotId: shot.id,
      shotNumber: shot.shot_number,
      startSec,
      endSec,
      durationSec,
      beatRole: shot.beat_role ?? 'standard',
    };
  });
  const totalDurationSeconds = Number(cursor.toFixed(2));

  const characters = input.worldAssets.filter((a) => a.asset_type === 'character');
  const location = input.worldAssets.find((a) => a.asset_type === 'location') ?? null;
  const lensLut = input.worldAssets.find((a) => a.asset_type === 'lens_lut') ?? null;

  const characterCodes = characters.map((char, idx) => ({
    id: char.id,
    code: `C${idx + 1}`,
    name: char.name,
    asset: char,
  }));

  const elementRefs = characterCodes
    .slice(0, 4)
    .map((_, idx) => `@Element${idx + 1}`);

  const styleBlock =
    input.styleSummary?.trim() ||
    lensLut?.visual_prompt?.trim() ||
    'Clean stylized animation with locked silhouette linework and cohesive lighting palette.';

  const storyBlock =
    input.storyLogline?.trim() ||
    `${sortedShots.length}-beat continuous sequence spanning ${formatSecStamp(totalDurationSeconds)}s.`;

  const charDeclLines = characterCodes.map((entry, idx) => {
    const tierWide = pruneCharacterAnatomyForFraming(entry.asset, 'wide');
    const binding =
      entry.asset.reference_binding_mode === 'text_only'
        ? ' [text-only]'
        : entry.asset.stylized_turnaround_url
          ? ' [stylized-sheet]'
          : '';
    return `CHARACTER ${idx + 1} (${entry.code})${binding}: ${entry.name} — ${tierWide}`;
  });

  const seenRoleDirectives = new Set<string>();
  const isSinglePassEdl = input.topologyMode === 'single_pass_edl';

  const shotLines = sortedShots.map((shot, idx) => {
    const tc = beatTimecodes[idx];
    const role: ForgeBeatRole = shot.beat_role ?? 'standard';
    const roleEnv = BEAT_ROLE_VFX_MAP[role] ?? BEAT_ROLE_VFX_MAP.standard;
    const angle =
      shot.extreme_angle_preset && shot.extreme_angle_preset in EXTREME_ACTION_ANGLE_MAP
        ? EXTREME_ACTION_ANGLE_MAP[shot.extreme_angle_preset as ExtremeActionAngleSlug]
        : null;
    const vfx = applyBeatRoleVfxEnvelope(shot.visual_prompt, role);
    const taggedChars = characterCodes.filter((c) =>
      shot.character_asset_ids.includes(c.id)
    );
    const charHint = taggedChars
      .map((c) => {
        if (shot.shot_type === 'extreme_close_up') return `${c.code} (ECU face only)`;
        if (
          shot.shot_type === 'close_up' ||
          shot.shot_type === 'medium_close_up' ||
          shot.shot_type === 'over_shoulder'
        ) {
          return `${c.code} (CU upper torso)`;
        }
        return c.code;
      })
      .join(', ');
    let compactRoleCue = '';
    if (!isSinglePassEdl && vfx.directive && !seenRoleDirectives.has(role)) {
      seenRoleDirectives.add(role);
      compactRoleCue = vfx.directive;
    }
    const motionCompiled = compileKeyframeMotionVectors(shot.keyframe_vectors_json);
    const pieces = [
      `[${formatSecStamp(tc.startSec)}s-${formatSecStamp(tc.endSec)}s]`,
      role !== 'standard' ? `(${roleEnv.label})` : '',
      angle
        ? isSinglePassEdl
          ? `${angle.label}:`
          : `${angle.label} (${angle.focalHint})`
        : shot.shot_type.replace(/_/g, ' '),
      charHint ? `[${charHint}]` : '',
      vfx.cleanedText,
      motionCompiled.summaryText ? `Motion: ${motionCompiled.summaryText}` : '',
      compactRoleCue,
      shot.dialogue_line.trim() ? `Dialogue: "${shot.dialogue_line.trim()}"` : '',
      !isSinglePassEdl && shot.sfx_ambient_note.trim()
        ? `SFX: ${shot.sfx_ambient_note.trim()}`
        : '',
    ].filter(Boolean);
    return pieces.join(' ');
  });

  const audioSeen = new Set<string>();
  const audioLines = sortedShots
    .map((s) => s.sfx_ambient_note.trim())
    .filter((note) => {
      if (!note) return false;
      const key = note.toLowerCase();
      if (audioSeen.has(key)) return false;
      audioSeen.add(key);
      return true;
    });
  const avoidSet = new Set<string>(['burned-in subtitles', 'watermarks', 'frame borders']);
  for (const shot of sortedShots) {
    for (const part of shot.negative_prompt.split(',')) {
      const clean = part.trim();
      if (clean && clean.length <= 60) avoidSet.add(clean);
    }
  }

  let rawPrompt = '';
  let klingMultiPrompt: SequenceCompilePacket['klingMultiPrompt'] = [];
  let macroWavePlan: SequenceMacroWavePlan | null = null;

  if (input.topologyMode === 'magi2_omni_edl') {
    const clampedMagiSeconds = Math.min(30, Math.max(4, Math.round(totalDurationSeconds || 8)));
    const lightLogicSummary = [
      lensLut?.camera_lut_rules?.lightingPalette
        ? `Key lighting: ${lensLut.camera_lut_rules.lightingPalette}`
        : 'Key lighting: coherent single-source motivated cinema key matching shot exposure.',
      lensLut?.camera_lut_rules?.colorLut
        ? `Color grade: ${lensLut.camera_lut_rules.colorLut}`
        : 'Color grade: preserve consistent white balance and shadow density across every cut.',
      location?.visual_prompt?.trim()
        ? `Environment bounce: ${location.name} (${location.visual_prompt.trim().slice(0, 180)})`
        : 'Environment bounce: continuous practical bounce without mid-sequence light flips.',
    ].join(' ');
    const refNotesLines = [
      ...(elementRefs.length > 0 ? [`Element anchors: ${elementRefs.join(', ')}`] : ['Element anchors: prompt-locked character descriptions']),
      ...charDeclLines.slice(0, 8),
      ...(location ? [`Location plate: ${location.name}`] : []),
    ];
    rawPrompt = [
      'REFERENCE NOTES',
      ...refNotesLines,
      '',
      'OVERVIEW & FORMAT MODE',
      `Format: ${wireAspectRatio} · ${clampedMagiSeconds}s continuous MAGI-2 Omni sequence (1080p target).`,
      `Style: ${styleBlock}`,
      `Story Beat: ${storyBlock}`,
      '',
      'LIGHT LOGIC',
      lightLogicSummary,
      '',
      'SEQUENCE',
      ...shotLines,
      '',
      'PERSISTENT RULES',
      `Maintain locked character silhouettes, wardrobe, and prop chirality across all ${sortedShots.length} beats.`,
      `Audio direction: ${audioLines.length > 0 ? audioLines.join('; ') : 'Clean diegetic ambience; reserve dialogue sync for locked A1 stems.'}`,
      `Avoid: ${Array.from(avoidSet).slice(0, 14).join(', ')}`,
    ].join('\n');
  } else if (input.topologyMode === 'single_pass_edl') {
    rawPrompt = [
      `STYLE: ${styleBlock}`,
      `FORMAT: ${wireAspectRatio} · ${formatSecStamp(totalDurationSeconds)}s single-pass multi-cut sequence`,
      ...(location ? [`SET: ${location.name} — ${location.visual_prompt.trim()}`] : []),
      ...charDeclLines,
      `STORY: ${storyBlock}`,
      'SHOTS:',
      ...shotLines,
      `AUDIO: ${audioLines.length > 0 ? audioLines.join('; ') : 'Clean diegetic foley and dramatic silence drops.'}`,
      `AVOID: ${Array.from(avoidSet).slice(0, 12).join(', ')}`,
    ].join('\n');
  } else if (input.topologyMode === 'kling_multi_prompt') {
    klingMultiPrompt = buildKlingMultiPromptSegments(
      sortedShots,
      beatTimecodes,
      elementRefs
    );
    rawPrompt = [
      `STYLE: ${styleBlock}`,
      `FORMAT: ${wireAspectRatio} · ${formatSecStamp(totalDurationSeconds)}s Kling Multi-Prompt (${klingMultiPrompt.length} connected cuts)`,
      `ELEMENTS: ${elementRefs.join(', ') || 'none'}`,
      ...klingMultiPrompt.map((seg) => `SUB ${seg.index} (${seg.durationSeconds}s): ${seg.prompt}`),
      `AVOID: ${Array.from(avoidSet).slice(0, 10).join(', ')}`,
    ].join('\n');
  } else if (input.topologyMode === 'auto_chain_macro') {
    macroWavePlan = buildMacroWavePlan({
      shots: sortedShots,
      worldAssets: input.worldAssets,
      engineSlug,
      beatTimecodes,
    });
    rawPrompt = [
      `STYLE: ${styleBlock}`,
      `FORMAT: ${wireAspectRatio} · ${formatSecStamp(totalDurationSeconds)}s Auto-Chain Macro (${macroWavePlan.waves.length} waves, maxConcurrency=${macroWavePlan.maxConcurrency})`,
      ...charDeclLines,
      ...shotLines,
    ].join('\n');
  } else {
    // atomic_shots summary view
    rawPrompt = [
      `STYLE: ${styleBlock}`,
      `FORMAT: ${wireAspectRatio} · ${sortedShots.length} atomic shots (${formatSecStamp(totalDurationSeconds)}s total)`,
      ...shotLines,
    ].join('\n');
  }

  const activeHardCap =
    input.topologyMode === 'magi2_omni_edl'
      ? MAGI2_OMNI_CHAR_BUDGET_HARD_CAP
      : SEQUENCE_CHAR_BUDGET_HARD_CAP;
  const activeTarget =
    input.topologyMode === 'magi2_omni_edl'
      ? 12_000
      : SEQUENCE_CHAR_BUDGET_TARGET;
  const fitted = fitSequencePromptToCharBudget(rawPrompt, {
    targetChars: activeTarget,
    hardCap: activeHardCap,
    characterCodes: characterCodes.map((c) => ({ code: c.code, name: c.name })),
  });

  const lintIssues = evaluateSequenceLintRules({
    topologyMode: input.topologyMode,
    shots: sortedShots,
    worldAssets: input.worldAssets,
    totalDurationSeconds,
    compiledPrompt: fitted.prompt,
  });

  const hasNativeAudio = sortedShots.some(
    (s) => s.dialogue_line.trim().length > 0 && (s.dialogue_audio_mode ?? 'native_video') === 'native_video'
  );
  const pricing = calculateSequenceSparkCost({
    mode: input.topologyMode,
    engineSlug,
    totalDurationSeconds,
    shotDurations: beatTimecodes.map((tc) => tc.durationSec),
    hasNativeAudio,
  });

  return {
    topologyMode: input.topologyMode,
    engineSlug,
    aspectRatio,
    wireAspectRatio,
    totalDurationSeconds,
    beatTimecodes,
    compiledPrompt: fitted.prompt,
    characterBudgetTarget: activeTarget,
    characterBudgetHardCap: activeHardCap,
    characterCount: fitted.prompt.length,
    truncatedAfterAbbreviation: fitted.truncatedAfterAbbreviation,
    klingMultiPrompt,
    elementRefs,
    macroWavePlan,
    lintIssues,
    estimatedSparkCredits: pricing.credits,
  };
}
