-- 0021_sequence_compiler_stylizer_and_graphic_finish.sql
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
