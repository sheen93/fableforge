-- 0023_finops_waterfall_and_nidavellir.sql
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
