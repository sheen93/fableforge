/**
 * Pure isomorphic Phase 26 contract module:
 * Byte-identical `MIGRATION_0023_SQL`, Nidavellir studio pass metadata,
 * built-in Odin Motion Rigs, and Code-Canvas Plate templates.
 * ZERO `node:*` or server-only imports.
 */
import type {
  EconomyTierOverride,
  ForgeTakePassType,
  NidavellirPassType,
} from '@/lib/types/phase6-odin-bridge.types';

export interface NidavellirStudioPassMeta {
  passType: NidavellirPassType;
  label: string;
  shortLabel: string;
  iconEmoji: string;
  sparkCost: number;
  gpuTier: 'fast_utility' | 'heavy_dit';
  gpuLabel: string;
  modelName: string;
  lineagePrefix: string;
  description: string;
}

export const NIDAVELLIR_STUDIO_PASSES: ReadonlyArray<NidavellirStudioPassMeta> = [
  {
    passType: 'lipsync_dub',
    label: 'Sync Voice',
    shortLabel: 'Sync Voice',
    iconEmoji: '👄',
    sparkCost: 6,
    gpuTier: 'fast_utility',
    gpuLabel: 'T4 Fast',
    modelName: 'MuseTalk 1.5 (MIT)',
    lineagePrefix: 'Locked-Voice Dub',
    description: 'Lip-syncs shot faces cleanly to Room 4 locked A1 voiceover WAV stems.',
  },
  {
    passType: 'upscale_4k',
    label: '4K Upscale',
    shortLabel: '4K Upscale',
    iconEmoji: '✨',
    sparkCost: 8,
    gpuTier: 'fast_utility',
    gpuLabel: 'T4 / L40S',
    modelName: 'Real-CUGAN / SeedVR2',
    lineagePrefix: '4K Master',
    description: 'Restores crisp 2D cel lines via Real-CUGAN or cinema texture via SeedVR2.',
  },
  {
    passType: 'masked_inpaint',
    label: 'Mask Repair',
    shortLabel: 'Mask Repair',
    iconEmoji: '🖌',
    sparkCost: 14,
    gpuTier: 'heavy_dit',
    gpuLabel: 'L40S DiT',
    modelName: 'Wan 2.2 Masked Inpaint',
    lineagePrefix: 'Mask Repair',
    description: 'Regenerates only the painted RGBA mask while pixel-freezing the rest.',
  },
  {
    passType: 'motion_transfer',
    label: 'Motion Drive',
    shortLabel: 'Motion Drive',
    iconEmoji: '🕺',
    sparkCost: 15,
    gpuTier: 'heavy_dit',
    gpuLabel: 'L40S DiT',
    modelName: 'Wan 2.2 Animate-2',
    lineagePrefix: 'Motion-Driven',
    description: 'Transfers webcam acting, stunt video, or motion rig timing onto your cast.',
  },
  {
    passType: 'parallax_2_5d',
    label: '2.5D Parallax',
    shortLabel: '2.5D Parallax',
    iconEmoji: '🏞',
    sparkCost: 5,
    gpuTier: 'fast_utility',
    gpuLabel: 'T4 Fast',
    modelName: 'Depth-Anything-V2-Base',
    lineagePrefix: '2.5D Parallax',
    description: 'Extracts depth planes from a static landscape or 2D plate for smooth drift.',
  },
];

export const NIDAVELLIR_PASS_META_BY_TYPE: Record<NidavellirPassType, NidavellirStudioPassMeta> = {
  lipsync_dub: NIDAVELLIR_STUDIO_PASSES[0],
  upscale_4k: NIDAVELLIR_STUDIO_PASSES[1],
  masked_inpaint: NIDAVELLIR_STUDIO_PASSES[2],
  motion_transfer: NIDAVELLIR_STUDIO_PASSES[3],
  parallax_2_5d: NIDAVELLIR_STUDIO_PASSES[4],
};

export interface BuiltinOdinMotionRig {
  slug: string;
  label: string;
  r2Key: string;
  durationSeconds: number;
  category: 'acting' | 'camera' | 'action' | 'idle';
  summary: string;
}

export const BUILTIN_ODIN_MOTION_RIGS: ReadonlyArray<BuiltinOdinMotionRig> = [
  {
    slug: 'slow-breath-turn',
    label: 'Slow Turn & Breath (4s)',
    r2Key: 'motion-rigs/slow-breath-turn-4s.mp4',
    durationSeconds: 4,
    category: 'acting',
    summary: 'Subtle inhale followed by measured over-the-shoulder glance.',
  },
  {
    slug: 'hero-step-forward',
    label: 'Hero Step Forward (5s)',
    r2Key: 'motion-rigs/hero-step-forward-5s.mp4',
    durationSeconds: 5,
    category: 'action',
    summary: 'Confident stride toward lens with shoulders settling on mark.',
  },
  {
    slug: 'dramatic-hand-raise',
    label: 'Hand Raise Gesture (4s)',
    r2Key: 'motion-rigs/dramatic-hand-raise-4s.mp4',
    durationSeconds: 4,
    category: 'acting',
    summary: 'Clean torso poise and deliberate right-hand framing gesture.',
  },
  {
    slug: 'dialogue-nod-listen',
    label: 'Dialogue Listen & Nod (6s)',
    r2Key: 'motion-rigs/dialogue-nod-listen-6s.mp4',
    durationSeconds: 6,
    category: 'acting',
    summary: 'Natural eye blinks, slight chin dip, and receptive listening cadence.',
  },
  {
    slug: 'sakuga-dash-coil',
    label: 'Anticipation Coil & Dash (4s)',
    r2Key: 'motion-rigs/sakuga-dash-coil-4s.mp4',
    durationSeconds: 4,
    category: 'action',
    summary: 'Deep crouch coil exploding sideways out of frame edge.',
  },
  {
    slug: 'quiet-watch-idle',
    label: 'Quiet Watch Idle (5s)',
    r2Key: 'motion-rigs/quiet-watch-idle-5s.mp4',
    durationSeconds: 5,
    category: 'idle',
    summary: 'Grounded stillness with minimal coat sway for calm establishing beats.',
  },
];

export type CodeCanvasTemplateSlug =
  | 'episode_title_slate'
  | 'tactical_hud_lore_map'
  | 'manga_impact_cutaway'
  | 'ken_burns_2_5d_drift';

export interface CodeCanvasTemplateMeta {
  slug: CodeCanvasTemplateSlug;
  label: string;
  shortLabel: string;
  description: string;
  defaultDurationSeconds: number;
}

export const CODE_CANVAS_TEMPLATES: ReadonlyArray<CodeCanvasTemplateMeta> = [
  {
    slug: 'episode_title_slate',
    label: 'Episode Title & Chapter Slate',
    shortLabel: 'Title Slate',
    description: 'Archival gallery title card with hairline reveal and episode code.',
    defaultDurationSeconds: 4,
  },
  {
    slug: 'tactical_hud_lore_map',
    label: 'Tactical HUD / Lore Map Callout',
    shortLabel: 'HUD / Map',
    description: 'Grid coordinates, locator pins, and clean telemetry readout overlay.',
    defaultDurationSeconds: 5,
  },
  {
    slug: 'manga_impact_cutaway',
    label: 'Manga Impact / Dialogue Cutaway',
    shortLabel: 'Impact Plate',
    description: 'Radial ink speed-lines with bold serif/sans caption hit frame.',
    defaultDurationSeconds: 3,
  },
  {
    slug: 'ken_burns_2_5d_drift',
    label: '2.5D Ken-Burns Keyframe Drift',
    shortLabel: 'Ken-Burns',
    description: 'Instant $0 local drift across your Start Keyframe for calm landscapes.',
    defaultDurationSeconds: 5,
  },
];

export const VALID_FORGE_TAKE_PASS_TYPES = new Set<ForgeTakePassType>([
  'base_render',
  'code_canvas_plate',
  'parallax_2_5d',
  'lipsync_dub',
  'upscale_4k',
  'masked_inpaint',
  'motion_transfer',
  'surgical_edit',
]);

export const VALID_ECONOMY_TIER_OVERRIDES = new Set<EconomyTierOverride>([
  'auto',
  'code_canvas_plate',
  'parallax_2_5d',
  'vertex_veo_lite',
  'wholesale_hub',
]);

export const ECONOMY_TIER_BADGE_LABELS: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: '$0 Canvas',
  1: '$0 2.5D',
  2: '$0.03/s Veo Lite',
  3: 'Runware Flash',
  4: '$0 Modal Post',
};

export const R2_VAULT_MAX_DRIVING_VIDEO_BYTES = 83_886_080; // 80 MB
export const R2_VAULT_MAX_MASK_BYTES = 5_242_880; // 5 MB
export const R2_VAULT_MAX_CODE_CANVAS_BYTES = 52_428_800; // 50 MB
export const R2_VAULT_MAX_TTS_STEM_BYTES = 26_214_400; // 25 MB

export const MIGRATION_0023_SQL = `-- 0023_finops_waterfall_and_nidavellir.sql
-- Additive, idempotent migration for Phase 26:
--   Twin-Rail & 5-Tier FinOps Waterfall Studio columns on forge_shot_cards and forge_shot_takes,
--   extended zero-orphan R2 deletion outbox triggers covering driving/mask keys,
--   widened maker_provider_connections provider CHECK & forge_finishing_profiles sequence topology CHECK,
--   and public.nidavellir_render_jobs queue table with owner-SELECT RLS.
-- Safe & idempotent: preserves migrations 0001 through 0022 untouched.

-- 1. SHOT CARDS: Driving Motion Slot, Normalized Motion Vectors & Economy Waterfall Override
ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS driving_motion_r2_key TEXT;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS driving_motion_source TEXT;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS keyframe_vectors_json JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS economy_tier_override TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_driving_motion_source_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_driving_motion_source_check CHECK (
        driving_motion_source IS NULL
        OR driving_motion_source IN ('webcam_acting', 'uploaded_clip', 'odin_motion_rig')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_economy_tier_override_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_economy_tier_override_check CHECK (
        economy_tier_override IS NULL
        OR economy_tier_override IN (
          'auto',
          'code_canvas_plate',
          'parallax_2_5d',
          'vertex_veo_lite',
          'wholesale_hub'
        )
      );
  END IF;
END $$;

-- 2. SHOT TAKES: Lineage, Pass Type, Driving/Mask Keys & Provider Metadata
ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS parent_take_id UUID REFERENCES public.forge_shot_takes(id) ON DELETE SET NULL;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS pass_type TEXT NOT NULL DEFAULT 'base_render';

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS driving_video_r2_key TEXT;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS mask_r2_key TEXT;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS provider_meta JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_takes'::regclass
      AND conname = 'forge_shot_takes_pass_type_check'
  ) THEN
    ALTER TABLE public.forge_shot_takes
      ADD CONSTRAINT forge_shot_takes_pass_type_check CHECK (
        pass_type IN (
          'base_render',
          'code_canvas_plate',
          'parallax_2_5d',
          'lipsync_dub',
          'upscale_4k',
          'masked_inpaint',
          'motion_transfer',
          'surgical_edit'
        )
      );
  END IF;
END $$;

-- 3. EXTENDED ZERO-ORPHAN R2 DELETION OUTBOX TRIGGERS (TAKES + SHOT CARDS)
CREATE OR REPLACE FUNCTION public.enqueue_retired_forge_take_r2_key()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_user_id UUID;
  v_key TEXT;
  v_ref_exists BOOLEAN;
BEGIN
  SELECT c.auth_user_id
    INTO v_owner_user_id
    FROM public.series s
    JOIN public.creators c ON c.id = s.creator_id
   WHERE s.id = OLD.series_id
   LIMIT 1;

  -- Primary take video object
  IF OLD.r2_object_key IS NOT NULL
     AND length(btrim(OLD.r2_object_key)) > 0
     AND (TG_OP = 'DELETE' OR OLD.r2_object_key IS DISTINCT FROM NEW.r2_object_key)
  THEN
    v_key := btrim(OLD.r2_object_key);
    SELECT EXISTS (
      SELECT 1 FROM public.forge_shot_takes t
       WHERE t.r2_object_key = v_key
          OR t.driving_video_r2_key = v_key
          OR t.mask_r2_key = v_key
    ) INTO v_ref_exists;
    IF NOT v_ref_exists THEN
      INSERT INTO public.forge_r2_delete_outbox (owner_user_id, series_id, object_key)
      VALUES (v_owner_user_id, OLD.series_id, v_key)
      ON CONFLICT (object_key) DO NOTHING;
    END IF;
  END IF;

  -- Driving video key (only enqueue if no remaining take or shot card references it)
  IF OLD.driving_video_r2_key IS NOT NULL
     AND length(btrim(OLD.driving_video_r2_key)) > 0
     AND (TG_OP = 'DELETE' OR OLD.driving_video_r2_key IS DISTINCT FROM NEW.driving_video_r2_key)
  THEN
    v_key := btrim(OLD.driving_video_r2_key);
    SELECT EXISTS (
      SELECT 1 FROM public.forge_shot_takes t
       WHERE t.driving_video_r2_key = v_key
          OR t.r2_object_key = v_key
    ) OR EXISTS (
      SELECT 1 FROM public.forge_shot_cards sc
       WHERE sc.driving_motion_r2_key = v_key
    ) INTO v_ref_exists;
    IF NOT v_ref_exists THEN
      INSERT INTO public.forge_r2_delete_outbox (owner_user_id, series_id, object_key)
      VALUES (v_owner_user_id, OLD.series_id, v_key)
      ON CONFLICT (object_key) DO NOTHING;
    END IF;
  END IF;

  -- Repair mask key
  IF OLD.mask_r2_key IS NOT NULL
     AND length(btrim(OLD.mask_r2_key)) > 0
     AND (TG_OP = 'DELETE' OR OLD.mask_r2_key IS DISTINCT FROM NEW.mask_r2_key)
  THEN
    v_key := btrim(OLD.mask_r2_key);
    SELECT EXISTS (
      SELECT 1 FROM public.forge_shot_takes t
       WHERE t.mask_r2_key = v_key
    ) INTO v_ref_exists;
    IF NOT v_ref_exists THEN
      INSERT INTO public.forge_r2_delete_outbox (owner_user_id, series_id, object_key)
      VALUES (v_owner_user_id, OLD.series_id, v_key)
      ON CONFLICT (object_key) DO NOTHING;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_forge_shot_takes_r2_outbox
  ON public.forge_shot_takes;

CREATE TRIGGER trg_forge_shot_takes_r2_outbox
  AFTER DELETE OR UPDATE OF r2_object_key, driving_video_r2_key, mask_r2_key
  ON public.forge_shot_takes
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_retired_forge_take_r2_key();

CREATE OR REPLACE FUNCTION public.enqueue_retired_forge_shot_r2_key()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_user_id UUID;
  v_key TEXT;
  v_ref_exists BOOLEAN;
BEGIN
  IF OLD.driving_motion_r2_key IS NOT NULL
     AND length(btrim(OLD.driving_motion_r2_key)) > 0
     AND (TG_OP = 'DELETE' OR OLD.driving_motion_r2_key IS DISTINCT FROM NEW.driving_motion_r2_key)
  THEN
    v_key := btrim(OLD.driving_motion_r2_key);
    SELECT EXISTS (
      SELECT 1 FROM public.forge_shot_cards sc
       WHERE sc.driving_motion_r2_key = v_key
    ) OR EXISTS (
      SELECT 1 FROM public.forge_shot_takes t
       WHERE t.driving_video_r2_key = v_key
          OR t.r2_object_key = v_key
    ) INTO v_ref_exists;

    IF NOT v_ref_exists THEN
      SELECT c.auth_user_id
        INTO v_owner_user_id
        FROM public.series s
        JOIN public.creators c ON c.id = s.creator_id
       WHERE s.id = OLD.series_id
       LIMIT 1;

      INSERT INTO public.forge_r2_delete_outbox (owner_user_id, series_id, object_key)
      VALUES (v_owner_user_id, OLD.series_id, v_key)
      ON CONFLICT (object_key) DO NOTHING;
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_forge_shot_cards_r2_outbox
  ON public.forge_shot_cards;

CREATE TRIGGER trg_forge_shot_cards_r2_outbox
  AFTER DELETE OR UPDATE OF driving_motion_r2_key
  ON public.forge_shot_cards
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_retired_forge_shot_r2_key();

-- 4. WIDEN BYOK PROVIDER SLUGS (PRESERVING ALL 0006/0012 PROVIDERS)
DO $$
DECLARE
  v_conname TEXT;
BEGIN
  FOR v_conname IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_attribute att
        ON att.attrelid = con.conrelid
       AND att.attnum = ANY(con.conkey)
     WHERE con.conrelid = 'public.maker_provider_connections'::regclass
       AND con.contype = 'c'
       AND att.attname = 'provider'
  LOOP
    EXECUTE format('ALTER TABLE public.maker_provider_connections DROP CONSTRAINT %I', v_conname);
  END LOOP;
END $$;

ALTER TABLE public.maker_provider_connections
  ADD CONSTRAINT maker_provider_connections_provider_check CHECK (
    provider IN (
      'runware',
      'vertex_veo',
      'groq',
      'fal_ai',
      'seedance',
      'kling',
      'luma',
      'higgsfield',
      'gemini_veo',
      'runway',
      'hailuo',
      'replicate',
      'openrouter',
      'openai',
      'comfyui'
    )
  );

-- 5. WIDEN SEQUENCE TOPOLOGY MODE CHECK FOR MAGI-2 OMNI EDL
ALTER TABLE public.forge_finishing_profiles
  DROP CONSTRAINT IF EXISTS forge_finishing_profiles_sequence_topology_mode_check;

ALTER TABLE public.forge_finishing_profiles
  ADD CONSTRAINT forge_finishing_profiles_sequence_topology_mode_check CHECK (
    sequence_topology_mode IN (
      'atomic_shots',
      'single_pass_edl',
      'kling_multi_prompt',
      'auto_chain_macro',
      'magi2_omni_edl'
    )
  );

-- 6. NIDAVELLIR SERVERLESS GPU JOBS QUEUE (OWNER SELECT ONLY, ZERO CLIENT WRITES)
CREATE TABLE IF NOT EXISTS public.nidavellir_render_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  shot_card_id UUID,
  parent_take_id UUID,
  output_take_id UUID,
  pass_type TEXT NOT NULL CHECK (
    pass_type IN (
      'lipsync_dub',
      'upscale_4k',
      'masked_inpaint',
      'motion_transfer',
      'parallax_2_5d'
    )
  ),
  gpu_tier TEXT NOT NULL DEFAULT 'fast_utility' CHECK (
    gpu_tier IN ('fast_utility', 'heavy_dit', 'external_fallback')
  ),
  billing_rail TEXT NOT NULL CHECK (
    billing_rail IN ('spark_credits', 'byok')
  ),
  spark_hold_id UUID,
  spark_cost INTEGER NOT NULL DEFAULT 0 CHECK (spark_cost >= 0),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (
    status IN ('queued', 'dispatched', 'running', 'completed', 'failed', 'cancelled')
  ),
  worker_job_id TEXT,
  output_r2_key TEXT,
  input_manifest JSONB NOT NULL DEFAULT '{}'::jsonb,
  actual_cost_usd NUMERIC(10,5),
  error_message TEXT,
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_nidavellir_jobs_user_status_created
  ON public.nidavellir_render_jobs (user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_nidavellir_jobs_worker_job_id
  ON public.nidavellir_render_jobs (worker_job_id)
  WHERE worker_job_id IS NOT NULL;

ALTER TABLE public.nidavellir_render_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "nidavellir_render_jobs_owner_select"
  ON public.nidavellir_render_jobs;

CREATE POLICY "nidavellir_render_jobs_owner_select"
  ON public.nidavellir_render_jobs
  FOR SELECT
  USING (auth.uid() = user_id);
`;
