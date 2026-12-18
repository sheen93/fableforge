-- 0005_episodic_forge_world_vault.sql
-- Additive, idempotent migration for Phase 5 (Forge Run 1):
--   1. Persistent World Vault (`public.forge_world_assets`)
--   2. Episodic Writers' Room & Season Beat Board (`public.forge_episode_plans`)
--   3. Frame-First Shot Sequencer & Continuity Ledger (`public.forge_shot_cards`)
-- Safe & idempotent: preserves 0001, 0002, 0003, and 0004 untouched.

-- 1. PERSISTENT WORLD VAULT
CREATE TABLE IF NOT EXISTS public.forge_world_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  creator_id UUID NOT NULL REFERENCES public.creators(id) ON DELETE CASCADE,
  asset_type TEXT NOT NULL CHECK (
    asset_type IN ('character', 'location', 'prop', 'lens_lut', 'sound_motif')
  ),
  name TEXT NOT NULL,
  role_tag TEXT NOT NULL DEFAULT '',
  visual_prompt TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  seed_lock TEXT,
  model_checkpoint TEXT,
  lora_hash TEXT,
  voice_profile TEXT,
  reference_image_url TEXT,
  state_variants JSONB NOT NULL DEFAULT '[]'::jsonb,
  camera_lut_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_world_assets_series
  ON public.forge_world_assets (series_id, asset_type, sort_order);

ALTER TABLE public.forge_world_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_world_assets_owner_all" ON public.forge_world_assets;
CREATE POLICY "forge_world_assets_owner_all"
  ON public.forge_world_assets
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = forge_world_assets.series_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = forge_world_assets.series_id
        AND c.auth_user_id = auth.uid()
    )
  );

-- 2. WRITERS' ROOM & SEASON EPISODE BEAT BOARD
CREATE TABLE IF NOT EXISTS public.forge_episode_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  linked_episode_id UUID REFERENCES public.episodes(id) ON DELETE SET NULL,
  season_number INT NOT NULL DEFAULT 1 CHECK (season_number > 0),
  episode_number INT NOT NULL CHECK (episode_number > 0),
  title TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'concept' CHECK (
    status IN ('concept', 'scripted', 'boarding', 'rendering', 'published')
  ),
  logline_beat TEXT NOT NULL DEFAULT '',
  a_plot_beat TEXT NOT NULL DEFAULT '',
  b_plot_beat TEXT NOT NULL DEFAULT '',
  cliffhanger_hook TEXT NOT NULL DEFAULT '',
  continuity_notes TEXT NOT NULL DEFAULT '',
  script_markdown TEXT NOT NULL DEFAULT '',
  target_duration_seconds INT NOT NULL DEFAULT 120 CHECK (
    target_duration_seconds BETWEEN 15 AND 3600
  ),
  target_aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (
    target_aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (series_id, season_number, episode_number)
);

CREATE INDEX IF NOT EXISTS idx_forge_episode_plans_series
  ON public.forge_episode_plans (series_id, season_number, episode_number);

ALTER TABLE public.forge_episode_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_episode_plans_owner_all" ON public.forge_episode_plans;
CREATE POLICY "forge_episode_plans_owner_all"
  ON public.forge_episode_plans
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = forge_episode_plans.series_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = forge_episode_plans.series_id
        AND c.auth_user_id = auth.uid()
    )
  );

-- 3. FRAME-FIRST SHOT SEQUENCER & MATCH-CUT CONTINUITY LEDGER
CREATE TABLE IF NOT EXISTS public.forge_shot_cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  episode_plan_id UUID NOT NULL REFERENCES public.forge_episode_plans(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  shot_number INT NOT NULL CHECK (shot_number > 0),
  scene_slugline TEXT NOT NULL DEFAULT '',
  shot_type TEXT NOT NULL DEFAULT 'medium' CHECK (
    shot_type IN (
      'establishing',
      'wide',
      'medium',
      'close_up',
      'extreme_close_up',
      'insert',
      'over_shoulder',
      'pov'
    )
  ),
  camera_motion TEXT NOT NULL DEFAULT 'static' CHECK (
    camera_motion IN (
      'static',
      'slow_push_in',
      'pull_back',
      'pan_left',
      'pan_right',
      'tracking_dolly',
      'handheld',
      'crane_up',
      'whip_pan'
    )
  ),
  aspect_ratio TEXT NOT NULL DEFAULT '16:9' CHECK (
    aspect_ratio IN ('16:9', '2.35:1', '4:3', '9:16', '1:1')
  ),
  duration_seconds NUMERIC(5,1) NOT NULL DEFAULT 5.0 CHECK (
    duration_seconds >= 0.5 AND duration_seconds <= 120.0
  ),
  target_model TEXT NOT NULL DEFAULT 'Kling',
  visual_prompt TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  seed_used TEXT,
  sampler_cfg TEXT,
  dialogue_line TEXT NOT NULL DEFAULT '',
  speaker_name TEXT NOT NULL DEFAULT '',
  sfx_ambient_note TEXT NOT NULL DEFAULT '',
  first_frame_url TEXT,
  last_frame_url TEXT,
  links_from_prev_end_frame BOOLEAN NOT NULL DEFAULT FALSE,
  character_asset_ids UUID[] NOT NULL DEFAULT '{}',
  wardrobe_variant_label TEXT,
  location_asset_id UUID REFERENCES public.forge_world_assets(id) ON DELETE SET NULL,
  lens_asset_id UUID REFERENCES public.forge_world_assets(id) ON DELETE SET NULL,
  human_craft_note TEXT NOT NULL DEFAULT '',
  render_status TEXT NOT NULL DEFAULT 'planned' CHECK (
    render_status IN ('planned', 'keyframed', 'rendered', 'locked')
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (episode_plan_id, shot_number)
);

CREATE INDEX IF NOT EXISTS idx_forge_shot_cards_episode
  ON public.forge_shot_cards (episode_plan_id, shot_number);

CREATE INDEX IF NOT EXISTS idx_forge_shot_cards_series
  ON public.forge_shot_cards (series_id);

ALTER TABLE public.forge_shot_cards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_shot_cards_owner_all" ON public.forge_shot_cards;
CREATE POLICY "forge_shot_cards_owner_all"
  ON public.forge_shot_cards
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = forge_shot_cards.series_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = forge_shot_cards.series_id
        AND c.auth_user_id = auth.uid()
    )
  );
