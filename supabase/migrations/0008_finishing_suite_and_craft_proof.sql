-- Migration 0008: Endgame Forge Finishing Suite & Raw Gen vs. Human Craft Visual Authorship Proof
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
END $$;
