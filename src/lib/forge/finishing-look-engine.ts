import type { ForgeShotCard } from '@/lib/types/phase5-episodic-forge.types';
import type {
  CanvasVectorShape,
  ForgeFinishingProfile,
  LookPresetSlug,
  LutGradeParameters,
  RoomTonePresetSlug,
  ShotEditDecision,
} from '@/lib/types/phase8-finishing-nle.types';

export const MIGRATION_0008_SQL = `-- Migration 0008: Endgame Forge Finishing Suite & Raw Gen vs. Human Craft Visual Authorship Proof
-- Safe to run on top of 0001..0007. Fully idempotent.

CREATE TABLE IF NOT EXISTS public.forge_finishing_profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_plan_id UUID NOT NULL REFERENCES public.forge_episode_plans(id) ON DELETE CASCADE,
  fps INT NOT NULL DEFAULT 24 CHECK (fps IN (24, 25, 30)),
  look_preset_slug TEXT NOT NULL DEFAULT 'kodak_2383_print',
  lut_parameters JSONB NOT NULL DEFAULT '{"contrast":104,"warmth":103,"saturation":96,"halation":18,"grain":22}'::jsonb,
  room_tone_preset TEXT NOT NULL DEFAULT 'cinema_room_air',
  room_tone_url TEXT,
  leitmotif_notes TEXT NOT NULL DEFAULT '',
  shot_edit_decisions JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (series_id, episode_plan_id)
);

CREATE INDEX IF NOT EXISTS idx_forge_finishing_profiles_series
  ON public.forge_finishing_profiles (series_id, episode_plan_id);

ALTER TABLE public.forge_finishing_profiles ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'forge_finishing_profiles'
      AND policyname = 'Owners manage forge finishing profiles'
  ) THEN
    CREATE POLICY "Owners manage forge finishing profiles"
      ON public.forge_finishing_profiles
      FOR ALL
      USING (
        EXISTS (
          SELECT 1
          FROM public.series s
          JOIN public.creators c ON c.id = s.creator_id
          WHERE s.id = forge_finishing_profiles.series_id
            AND c.auth_user_id = auth.uid()
        )
      )
      WITH CHECK (
        EXISTS (
          SELECT 1
          FROM public.series s
          JOIN public.creators c ON c.id = s.creator_id
          WHERE s.id = forge_finishing_profiles.series_id
            AND c.auth_user_id = auth.uid()
        )
      );
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.series_craft_comparisons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_number INT NOT NULL DEFAULT 1 CHECK (episode_number > 0),
  shot_number INT CHECK (shot_number IS NULL OR shot_number > 0),
  title TEXT NOT NULL,
  raw_gen_image_url TEXT NOT NULL,
  crafted_final_image_url TEXT NOT NULL,
  craft_categories TEXT[] NOT NULL DEFAULT '{}',
  human_delta_note TEXT NOT NULL DEFAULT '',
  manual_minutes_logged INT NOT NULL DEFAULT 15 CHECK (manual_minutes_logged BETWEEN 1 AND 2000),
  model_used TEXT NOT NULL DEFAULT 'Multi-Model Pipeline',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_series_craft_comparisons_series
  ON public.series_craft_comparisons (series_id, sort_order, created_at DESC);

ALTER TABLE public.series_craft_comparisons ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'series_craft_comparisons'
      AND policyname = 'Public read published series craft comparisons'
  ) THEN
    CREATE POLICY "Public read published series craft comparisons"
      ON public.series_craft_comparisons
      FOR SELECT
      USING (
        EXISTS (
          SELECT 1
          FROM public.series s
          WHERE s.id = series_craft_comparisons.series_id
            AND s.is_published = true
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'series_craft_comparisons'
      AND policyname = 'Owners manage series craft comparisons'
  ) THEN
    CREATE POLICY "Owners manage series craft comparisons"
      ON public.series_craft_comparisons
      FOR ALL
      USING (
        EXISTS (
          SELECT 1
          FROM public.series s
          JOIN public.creators c ON c.id = s.creator_id
          WHERE s.id = series_craft_comparisons.series_id
            AND c.auth_user_id = auth.uid()
        )
      )
      WITH CHECK (
        EXISTS (
          SELECT 1
          FROM public.series s
          JOIN public.creators c ON c.id = s.creator_id
          WHERE s.id = series_craft_comparisons.series_id
            AND c.auth_user_id = auth.uid()
        )
      );
  END IF;
END $$;`;

export const DEFAULT_LUT_PARAMETERS: LutGradeParameters = {
  contrast: 104,
  warmth: 103,
  saturation: 96,
  halation: 18,
  grain: 22,
};

export interface FinishingLookPresetMeta {
  slug: LookPresetSlug;
  group: 'anime_25d' | 'cinema_film';
  label: string;
  shortLabel: string;
  description: string;
  resolveNodeRecipe: string;
  parameters: LutGradeParameters;
}

export const FINISHING_LOOK_PRESETS: ReadonlyArray<FinishingLookPresetMeta> = [
  {
    slug: 'kodak_2383_print',
    group: 'cinema_film',
    label: 'Kodak 2383 35mm Print',
    shortLabel: '35mm Kodak 2383',
    description:
      'Harmonizes mixed Veo, Kling & Runway clips with rolled highlights, warm skin toe, and organic halide grain.',
    resolveNodeRecipe:
      'Node 01 CST (Rec.709 -> DWG) -> Node 02 Soft S-Curve Contrast (106%) -> Node 03 Halation Glow (20%) -> Node 04 35mm Kodak 2383 D60 Print LUT -> Node 05 35mm Grain (24%)',
    parameters: { contrast: 106, warmth: 106, saturation: 95, halation: 20, grain: 24 },
  },
  {
    slug: 'anamorphic_teal_warm',
    group: 'cinema_film',
    label: 'Anamorphic Teal & Warm Skin',
    shortLabel: 'Anamorphic Teal',
    description:
      'Cinema-stage cyan shadow density balanced against amber practical highlights to disguise plastic AI lighting.',
    resolveNodeRecipe:
      'Node 01 Exposure Normalize -> Node 02 Shadow/Highlight Split (Teal Shadows / Warm Skin +108) -> Node 03 Lens Bloom (24%) -> Node 04 Soft Vignette + Fine Grain (18%)',
    parameters: { contrast: 110, warmth: 98, saturation: 104, halation: 24, grain: 18 },
  },
  {
    slug: 'archival_16mm_doc',
    group: 'cinema_film',
    label: '16mm Archival Documentary',
    shortLabel: '16mm Archival',
    description:
      'Lifted blacks, muted emulsion palette, and tactile 16mm grain structure built for non-fiction essays and interviews.',
    resolveNodeRecipe:
      'Node 01 Desaturate 86% -> Node 02 Lifted Shadow Toe (Contrast 96%) -> Node 03 Warm Amber Paper Offset (107%) -> Node 04 Heavy 16mm Stock Grain (36%)',
    parameters: { contrast: 96, warmth: 108, saturation: 84, halation: 14, grain: 36 },
  },
  {
    slug: 'bleach_bypass_noir',
    group: 'cinema_film',
    label: 'Bleach Bypass Neo-Noir',
    shortLabel: 'Bleach Bypass',
    description:
      'High-acutance silver-retention contrast with restrained color and sharp specular halation.',
    resolveNodeRecipe:
      'Node 01 Silver Retention Luma Overlay -> Node 02 High Contrast S-Curve (120%) -> Node 03 Low Chroma (72%) -> Node 04 Specular Halation (28%) + Grain (28%)',
    parameters: { contrast: 120, warmth: 94, saturation: 72, halation: 28, grain: 28 },
  },
  {
    slug: 'naturalist_65mm',
    group: 'cinema_film',
    label: 'Naturalist 65mm Gallery',
    shortLabel: 'A24 65mm',
    description:
      'Clean large-format tonal linearity with ultra-fine emulsion texture and gentle optical roll-off.',
    resolveNodeRecipe:
      'Node 01 DWG Color Balance -> Node 02 Gentle Shoulder Roll-Off (102%) -> Node 03 Subtle Optical Glow (10%) -> Node 04 Ultra-Fine 65mm Grain (10%)',
    parameters: { contrast: 102, warmth: 101, saturation: 98, halation: 10, grain: 10 },
  },
  {
    slug: 'anime_cel_broadcast',
    group: 'anime_25d',
    label: 'Anime Cel Broadcast (Zero Grain)',
    shortLabel: 'TV Sakuga Cel',
    description:
      'Crisp digital broadcast cel contrast with vivid ink separation, zero halation bloom, and zero film grain for 2D/2.5D animation.',
    resolveNodeRecipe:
      'Node 01 Rec.709 Clean Broadcast Level -> Node 02 Crisp Ink Contrast (105%) -> Node 03 Cel Chroma Boost (112%) -> Node 04 Halation OFF (0%) -> Node 05 Grain OFF (0%)',
    parameters: { contrast: 105, warmth: 100, saturation: 112, halation: 0, grain: 0 },
  },
  {
    slug: 'ova_90s_cel',
    group: 'anime_25d',
    label: '90s Hand-Inked OVA Cel',
    shortLabel: '90s OVA Cel',
    description:
      'Warm backlit acetate glow, deep hand-painted shadow density, and restrained vintage telecine grain.',
    resolveNodeRecipe:
      'Node 01 Warm Telecine Toe -> Node 02 Ink Contrast (112%) -> Node 03 Warmth Offset (107%) -> Node 04 Optical Backlight Bloom (16%) -> Node 05 Fine Acetate Grain (14%)',
    parameters: { contrast: 112, warmth: 107, saturation: 102, halation: 16, grain: 14 },
  },
  {
    slug: 'shonen_impact_contrast',
    group: 'anime_25d',
    label: 'Shonen Impact Monochrome Accent',
    shortLabel: 'Shonen Impact',
    description:
      'High-acutance key-animation contrast with restrained desaturated backdrop so terracotta energy strikes pop cleanly.',
    resolveNodeRecipe:
      'Node 01 High-Acutance Contrast (128%) -> Node 02 Desaturate Midtones (62%) -> Node 03 Red/Terracotta Selective Pop -> Node 04 Grain OFF (0%)',
    parameters: { contrast: 128, warmth: 96, saturation: 62, halation: 8, grain: 0 },
  },
  {
    slug: 'cozy_watercolor_anime',
    group: 'anime_25d',
    label: 'Cozy Watercolor Anime',
    shortLabel: 'Watercolor Anime',
    description:
      'Soft lifted golden-hour contrast and breathable pastel saturation built for pastoral hand-painted backgrounds.',
    resolveNodeRecipe:
      'Node 01 Gentle Lift Shadows (Contrast 96%) -> Node 02 Warm Sunlight Balance (108%) -> Node 03 Soft Gouache Chroma (106%) -> Node 04 Grain OFF (0%)',
    parameters: { contrast: 96, warmth: 108, saturation: 106, halation: 6, grain: 0 },
  },
  {
    slug: 'woodblock_gouache_25d',
    group: 'anime_25d',
    label: 'Woodblock Gouache 2.5D',
    shortLabel: 'Woodblock 2.5D',
    description:
      'Rich mineral ink pigments with balanced parchment warmth and clean zero-noise cutout clarity.',
    resolveNodeRecipe:
      'Node 01 Mineral Pigment Curve (Contrast 108%) -> Node 02 Warm Washi Paper Shift (110%) -> Node 03 Vermilion Density (94%) -> Node 04 Grain OFF (0%)',
    parameters: { contrast: 108, warmth: 110, saturation: 94, halation: 4, grain: 0 },
  },
  {
    slug: 'graphic_novel_chiaroscuro',
    group: 'anime_25d',
    label: 'Graphic Novel Chiaroscuro',
    shortLabel: 'Graphic Chiaroscuro',
    description:
      'Heavy spot-black ink silhouettes with cool steel midtones and crisp halftone-free comic contrast.',
    resolveNodeRecipe:
      'Node 01 Spot-Black Crush (Contrast 132%) -> Node 02 Cool Steel Offset (93%) -> Node 03 Muted Chroma (68%) -> Node 04 Grain OFF (0%)',
    parameters: { contrast: 132, warmth: 93, saturation: 68, halation: 6, grain: 0 },
  },
  {
    slug: 'imax_70mm_desert',
    group: 'cinema_film',
    label: '70mm IMAX Desert',
    shortLabel: '70mm Desert',
    description:
      'Sun-bleached large-format ochre highlights with towering dynamic range and ultra-fine emulsion grain.',
    resolveNodeRecipe:
      'Node 01 Large-Format Highlight Roll -> Node 02 Contrast (108%) -> Node 03 Warm Sand Balance (109%) -> Node 04 Subtle 70mm Grain (8%)',
    parameters: { contrast: 108, warmth: 109, saturation: 92, halation: 12, grain: 8 },
  },
  {
    slug: 'fincher_cold_amber',
    group: 'cinema_film',
    label: 'Fincher Cold Amber Thriller',
    shortLabel: 'Cold Thriller',
    description:
      'Cool steel-slate shadow discipline paired with muted sodium-amber pools for clinical modern suspense.',
    resolveNodeRecipe:
      'Node 01 Steel Shadow Split (Warmth 90%) -> Node 02 Surgical Contrast (114%) -> Node 03 Restrained Saturation (80%) -> Node 04 Fine Grain (14%)',
    parameters: { contrast: 114, warmth: 90, saturation: 80, halation: 12, grain: 14 },
  },
  {
    slug: 'wkw_step_print_neon',
    group: 'cinema_film',
    label: 'Wong Kar-wai Step-Print Neon',
    shortLabel: 'Step-Print Neon',
    description:
      'Lush humid tungsten neon glow with elevated emerald/crimson saturation and expressive 35mm halation.',
    resolveNodeRecipe:
      'Node 01 Humid Tungsten Curve (112%) -> Node 02 Neon Chroma Lift (122%) -> Node 03 Heavy Optical Halation (34%) -> Node 04 35mm Grain (26%)',
    parameters: { contrast: 112, warmth: 104, saturation: 122, halation: 34, grain: 26 },
  },
  {
    slug: 'cyberpunk_rain_halation',
    group: 'cinema_film',
    label: 'Cyberpunk Rain Halation',
    shortLabel: 'Cyberpunk Rain',
    description:
      'Deep nocturnal indigo shadows with bold specular halation bloom around wet neon reflections.',
    resolveNodeRecipe:
      'Node 01 Nocturnal Indigo Shadows (Warmth 88%) -> Node 02 High Contrast (118%) -> Node 03 Vivid Reflection Chroma (116%) -> Node 04 Strong Halation (38%) + Grain (22%)',
    parameters: { contrast: 118, warmth: 88, saturation: 116, halation: 38, grain: 22 },
  },
  {
    slug: 'swiss_commercial_macro',
    group: 'cinema_film',
    label: 'Swiss Commercial Studio Macro',
    shortLabel: 'Studio Macro',
    description:
      'Razor-clean matte product cyclorama contrast with zero grain and disciplined minimal specular glow.',
    resolveNodeRecipe:
      'Node 01 Clean Rec.709 Studio White Balance -> Node 02 Precision Contrast (104%) -> Node 03 Neutral Chroma (100%) -> Node 04 Grain OFF (0%)',
    parameters: { contrast: 104, warmth: 100, saturation: 100, halation: 0, grain: 0 },
  },
  {
    slug: 'lean_muted_adult_cel',
    group: 'anime_25d',
    label: 'Lean Muted Adult Cel',
    shortLabel: 'Adult Cel',
    description:
      'Dry matte adult-animation palette with restrained earth-slate saturation and zero glossy halation or grain.',
    resolveNodeRecipe:
      'Node 01 Muted Earth-Slate Matrix -> Node 02 Flat Ink Contrast (108%) -> Node 03 Desaturated Chroma (78%) -> Node 04 Halation OFF (0%) -> Node 05 Grain OFF (0%)',
    parameters: { contrast: 108, warmth: 99, saturation: 78, halation: 0, grain: 0 },
  },
  {
    slug: 'vintage_rubberhose_ink_comic',
    group: 'anime_25d',
    label: 'Vintage Rubberhose Ink Comic',
    shortLabel: 'Rubberhose Ink',
    description:
      'Warm cold-press cream paper shadows paired with crisp india-ink blacks and subtle archival tooth.',
    resolveNodeRecipe:
      'Node 01 Cream Paper White-Point (110%) -> Node 02 Sumi Ink Toe Crush (122%) -> Node 03 Sepia/Vermilion Split (76%) -> Node 04 Light Archival Grain (16%)',
    parameters: { contrast: 122, warmth: 110, saturation: 76, halation: 4, grain: 16 },
  },
  {
    slug: 'vintage_arena_color_pop',
    group: 'anime_25d',
    label: 'Vintage Arena Color Pop',
    shortLabel: 'Arena Color Pop',
    description:
      'Desaturated vintage arena canvas pulling saturated crimson gloves and warm corner tungsten ropes forward.',
    resolveNodeRecipe:
      'Node 01 Vintage Arena Warm Toe (107%) -> Node 02 Graphic Silhouette Contrast (116%) -> Node 03 Selective Crimson/Teal Pop (114%) -> Node 04 33^3 Arena Cube LUT -> Node 05 Fine Grain (14%)',
    parameters: { contrast: 116, warmth: 107, saturation: 114, halation: 10, grain: 14 },
  },
  {
    slug: 'monochrome_manga_impact',
    group: 'anime_25d',
    label: 'Monochrome Manga Impact',
    shortLabel: 'Manga Impact',
    description:
      'Stark zero-chroma black-and-white impact frame contrast engineered for gekiga speed-lines and knockout beats.',
    resolveNodeRecipe:
      'Node 01 Monochrome Luma Matrix (Sat 0%) -> Node 02 Binary S-Curve Impact (138%) -> Node 03 33^3 Manga Impact Cube LUT -> Node 04 Grain OFF (0%)',
    parameters: { contrast: 138, warmth: 100, saturation: 0, halation: 0, grain: 0 },
  },
];

export const LOOK_PRESET_MAP: Record<LookPresetSlug, FinishingLookPresetMeta> = {
  kodak_2383_print: FINISHING_LOOK_PRESETS[0],
  anamorphic_teal_warm: FINISHING_LOOK_PRESETS[1],
  archival_16mm_doc: FINISHING_LOOK_PRESETS[2],
  bleach_bypass_noir: FINISHING_LOOK_PRESETS[3],
  naturalist_65mm: FINISHING_LOOK_PRESETS[4],
  anime_cel_broadcast: FINISHING_LOOK_PRESETS[5],
  ova_90s_cel: FINISHING_LOOK_PRESETS[6],
  shonen_impact_mono: FINISHING_LOOK_PRESETS[7],
  shonen_impact_contrast: FINISHING_LOOK_PRESETS[7],
  cozy_watercolor_anime: FINISHING_LOOK_PRESETS[8],
  woodblock_gouache_25d: FINISHING_LOOK_PRESETS[9],
  graphic_novel_chiaroscuro: FINISHING_LOOK_PRESETS[10],
  imax_70mm_desert: FINISHING_LOOK_PRESETS[11],
  fincher_cold_amber: FINISHING_LOOK_PRESETS[12],
  wkw_step_print_neon: FINISHING_LOOK_PRESETS[13],
  cyberpunk_rain_halation: FINISHING_LOOK_PRESETS[14],
  swiss_commercial_macro: FINISHING_LOOK_PRESETS[15],
  lean_muted_adult_cel: FINISHING_LOOK_PRESETS[16],
  vintage_rubberhose_ink_comic: FINISHING_LOOK_PRESETS[17],
  vintage_arena_color_pop: FINISHING_LOOK_PRESETS[18],
  monochrome_manga_impact: FINISHING_LOOK_PRESETS[19],
};

export interface RoomTonePresetMeta {
  slug: RoomTonePresetSlug;
  label: string;
  description: string;
  filterType: 'lowpass' | 'bandpass';
  frequencyHz: number;
  qFactor: number;
  gainLevel: number;
  modulationHz: number;
}

export const ROOM_TONE_PRESETS: ReadonlyArray<RoomTonePresetMeta> = [
  {
    slug: 'cinema_room_air',
    label: 'Cinema Room Air (-42dB)',
    description: 'Subtle warm studio air floor that masks hard audio transitions across AI clips.',
    filterType: 'lowpass',
    frequencyHz: 320,
    qFactor: 0.7,
    gainLevel: 0.09,
    modulationHz: 0.15,
  },
  {
    slug: 'rain_on_glass',
    label: 'Sodium-Vapor Rain Bed',
    description: 'Filtered mid-band exterior rain wash ideal for neo-noir and street scenes.',
    filterType: 'bandpass',
    frequencyHz: 1150,
    qFactor: 0.55,
    gainLevel: 0.1,
    modulationHz: 0.35,
  },
  {
    slug: 'orbital_hull_hum',
    label: 'Orbital Hull Sub-Hum',
    description: 'Deep 110Hz starship bulkhead resonance gluing sci-fi bridge sequences.',
    filterType: 'bandpass',
    frequencyHz: 135,
    qFactor: 2.2,
    gainLevel: 0.12,
    modulationHz: 0.08,
  },
  {
    slug: 'analog_projector_16mm',
    label: '16mm Archival Projector',
    description: 'Warm mechanical gate texture tailored for essays, historical, and gallery pieces.',
    filterType: 'bandpass',
    frequencyHz: 480,
    qFactor: 1.4,
    gainLevel: 0.08,
    modulationHz: 3.2,
  },
  {
    slug: 'none',
    label: 'Dry Track (No Room Tone)',
    description: 'Disable continuous room-tone bed preview.',
    filterType: 'lowpass',
    frequencyHz: 250,
    qFactor: 0.7,
    gainLevel: 0,
    modulationHz: 0,
  },
];

export function clampLutParameters(
  raw?: Partial<LutGradeParameters> | null
): LutGradeParameters {
  const clamp = (val: unknown, min: number, max: number, fallback: number): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.min(max, Math.max(min, Math.round(val)));
  };
  return {
    contrast: clamp(raw?.contrast, 75, 145, DEFAULT_LUT_PARAMETERS.contrast),
    warmth: clamp(raw?.warmth, 80, 130, DEFAULT_LUT_PARAMETERS.warmth),
    saturation: clamp(raw?.saturation, 40, 140, DEFAULT_LUT_PARAMETERS.saturation),
    halation: clamp(raw?.halation, 0, 50, DEFAULT_LUT_PARAMETERS.halation),
    grain: clamp(raw?.grain, 0, 60, DEFAULT_LUT_PARAMETERS.grain),
  };
}

export function createDefaultFinishingProfile(
  seriesId: string,
  episodePlanId: string
): ForgeFinishingProfile {
  const now = new Date().toISOString();
  return {
    id: `local-finishing-${episodePlanId}`,
    series_id: seriesId,
    episode_plan_id: episodePlanId,
    fps: 24,
    look_preset_slug: 'kodak_2383_print',
    lut_parameters: { ...LOOK_PRESET_MAP.kodak_2383_print.parameters },
    room_tone_preset: 'cinema_room_air',
    room_tone_url: null,
    leitmotif_notes: '',
    music_track_url: null,
    music_title: null,
    music_volume_db: -14,
    music_auto_duck: true,
    music_interaction_id: null,
    shot_edit_decisions: {},
    created_at: now,
    updated_at: now,
  };
}

export function computeLookCssFilter(params: LutGradeParameters): {
  filterCss: string;
  warmOverlayOpacity: number;
  grainOpacity: number;
  halationGlowCss: string;
} {
  const safe = clampLutParameters(params);
  const contrastPct = safe.contrast;
  const satPct = safe.saturation;
  const warmthDelta = safe.warmth - 100;
  const sepiaPct = warmthDelta > 0 ? Math.min(28, Math.round(warmthDelta * 0.7)) : 0;
  const hueDeg = warmthDelta < 0 ? Math.max(-14, Math.round(warmthDelta * 0.6)) : 0;
  const brightnessPct = Math.round(100 - safe.halation * 0.08);

  const filterParts = [
    `contrast(${contrastPct}%)`,
    `saturate(${satPct}%)`,
    `brightness(${brightnessPct}%)`,
  ];
  if (sepiaPct > 0) filterParts.push(`sepia(${sepiaPct}%)`);
  if (hueDeg !== 0) filterParts.push(`hue-rotate(${hueDeg}deg)`);

  const warmOverlayOpacity =
    warmthDelta > 0
      ? Number(Math.min(0.24, warmthDelta * 0.0065).toFixed(3))
      : 0;
  const grainOpacity = Number(Math.min(0.32, safe.grain * 0.0045).toFixed(3));
  const halationSpread = Math.round(safe.halation * 0.9);
  const halationAlpha = Number((safe.halation * 0.007).toFixed(3));
  const halationGlowCss =
    safe.halation > 0
      ? `inset 0 0 ${halationSpread}px rgba(200, 75, 49, ${halationAlpha})`
      : 'none';

  return {
    filterCss: filterParts.join(' '),
    warmOverlayOpacity,
    grainOpacity,
    halationGlowCss,
  };
}

function describeHorizontalZone(centerX: number): string {
  if (centerX < 0.36) return 'left-third';
  if (centerX > 0.64) return 'right-third';
  return 'center-frame';
}

function describeVerticalZone(centerY: number): string {
  if (centerY < 0.35) return 'upper frame';
  if (centerY > 0.68) return 'foreground lower frame';
  return 'midground eye-level';
}

export function summarizeCanvasVectorsToPromptDirective(
  shapes: CanvasVectorShape[]
): string {
  if (!Array.isArray(shapes) || shapes.length === 0) {
    return '';
  }

  const parts: string[] = [];
  for (const shape of shapes.slice(0, 12)) {
    const cleanLabel = shape.label.trim() || shape.kind.replace(/_/g, ' ');
    if (shape.kind === 'subject_box') {
      const cx = (shape.x1 + shape.x2) / 2;
      const cy = (shape.y1 + shape.y2) / 2;
      parts.push(
        `Subject "${cleanLabel}" anchored ${describeHorizontalZone(cx)} (${describeVerticalZone(cy)})`
      );
    } else if (shape.kind === 'camera_arrow') {
      const dx = shape.x2 - shape.x1;
      const dy = shape.y2 - shape.y1;
      const horiz =
        Math.abs(dx) < 0.08
          ? 'center-axis'
          : dx > 0
            ? 'left-to-right sweep'
            : 'right-to-left sweep';
      const vert =
        Math.abs(dy) < 0.08 ? '' : dy > 0 ? ' descending tilt' : ' rising crane';
      const mag = Math.hypot(dx, dy);
      const pace = mag > 0.35 ? 'dynamic' : 'controlled';
      parts.push(`Camera vector (${cleanLabel}): ${pace} ${horiz}${vert}`.trim());
    } else if (shape.kind === 'inpaint_mask') {
      const cx = (shape.x1 + shape.x2) / 2;
      const cy = (shape.y1 + shape.y2) / 2;
      parts.push(
        `Preserve/inpaint "${cleanLabel}" region at ${describeHorizontalZone(cx)} ${describeVerticalZone(cy)}`
      );
    } else if (shape.kind === 'eyeline_axis') {
      parts.push(`Maintain 180-degree eyeline axis (${cleanLabel})`);
    }
  }

  if (parts.length === 0) return '';
  return `[Blocking: ${parts.join('; ')}]`;
}

export function computeEffectiveShotDuration(
  shot: Pick<ForgeShotCard, 'duration_seconds'>,
  decision?: ShotEditDecision | null
): number {
  const base =
    typeof shot.duration_seconds === 'number' && Number.isFinite(shot.duration_seconds)
      ? Math.max(0.5, shot.duration_seconds)
      : 4;
  if (!decision) return Number(base.toFixed(1));
  const trimIn =
    typeof decision.trimInSeconds === 'number' && Number.isFinite(decision.trimInSeconds)
      ? Math.max(0, decision.trimInSeconds)
      : 0;
  const trimOut =
    typeof decision.trimOutSeconds === 'number' && Number.isFinite(decision.trimOutSeconds)
      ? Math.max(0, decision.trimOutSeconds)
      : 0;
  return Number(Math.max(0.5, base - trimIn - trimOut).toFixed(1));
}

export function normalizeLookPresetSlug(
  rawSlug: string | null | undefined
): LookPresetSlug {
  const clean = typeof rawSlug === 'string' ? rawSlug.trim().toLowerCase() : '';
  if (clean === 'shonen_impact_mono' || clean === 'shonen_impact_contrast') {
    return 'shonen_impact_contrast';
  }
  if (clean && clean in LOOK_PRESET_MAP) {
    return clean as LookPresetSlug;
  }
  return 'kodak_2383_print';
}

export function buildFinishingLookSummaryText(
  profile: ForgeFinishingProfile
): string {
  const canonicalSlug = normalizeLookPresetSlug(profile.look_preset_slug);
  const preset = LOOK_PRESET_MAP[canonicalSlug] ?? FINISHING_LOOK_PRESETS[0];
  const tone =
    ROOM_TONE_PRESETS.find((r) => r.slug === profile.room_tone_preset) ??
    ROOM_TONE_PRESETS[0];
  const decisions = Object.values(profile.shot_edit_decisions ?? {});
  const jlCutCount = decisions.filter(
    (d) => Math.abs(d.jlAudioOffsetSeconds ?? 0) >= 0.1
  ).length;
  const blockedShots = decisions.filter(
    (d) => Array.isArray(d.canvasAnnotations) && d.canvasAnnotations.length > 0
  ).length;

  const musicSummary = profile.music_track_url
    ? ` · A3 OST: ${profile.music_title?.trim() || 'Custom Score'} (${profile.music_volume_db ?? -14} dB${profile.music_auto_duck !== false ? ', auto-duck' : ''})`
    : '';

  return `${preset.label} (${profile.fps}fps · Contrast ${profile.lut_parameters.contrast}%, Warmth ${profile.lut_parameters.warmth}%, Halation ${profile.lut_parameters.halation}%, Grain ${profile.lut_parameters.grain}%) · ${tone.label}${musicSummary} · ${jlCutCount} J/L-cut audio bridges · ${blockedShots} frame-blocked shots`;
}
