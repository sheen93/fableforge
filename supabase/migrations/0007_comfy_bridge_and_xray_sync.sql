-- 0007_comfy_bridge_and_xray_sync.sql
-- Additive, idempotent migration for Phase 7 (Forge Run 3):
--   1. Live Theater X-Ray Timestamp Cues (`public.episode_xray_cues`)
--   2. Saved Local ComfyUI Workflow API Graphs (`public.maker_comfy_workflows`)
-- Safe & idempotent: preserves 0001 through 0006 untouched.

-- 1. EPISODE X-RAY TIMESTAMP CUES (POWERED BY FORGE SHOT SEQUENCER & SHOW BIBLES)
CREATE TABLE IF NOT EXISTS public.episode_xray_cues (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_id UUID REFERENCES public.episodes(id) ON DELETE CASCADE,
  episode_number INT NOT NULL DEFAULT 1 CHECK (episode_number > 0),
  shot_number INT NOT NULL CHECK (shot_number > 0),
  start_seconds NUMERIC(7,2) NOT NULL CHECK (start_seconds >= 0),
  end_seconds NUMERIC(7,2) NOT NULL CHECK (end_seconds > start_seconds),
  scene_slugline TEXT NOT NULL DEFAULT '',
  shot_type TEXT NOT NULL DEFAULT 'medium',
  camera_motion TEXT NOT NULL DEFAULT 'static',
  tool_slug TEXT NOT NULL DEFAULT 'kling',
  model_label TEXT NOT NULL DEFAULT 'Kling AI',
  prompt_summary TEXT NOT NULL DEFAULT '',
  negative_prompt TEXT NOT NULL DEFAULT '',
  seed_lock TEXT,
  character_names TEXT[] NOT NULL DEFAULT '{}',
  human_craft_note TEXT NOT NULL DEFAULT '',
  provenance_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (series_id, episode_number, shot_number)
);

CREATE INDEX IF NOT EXISTS idx_episode_xray_series_ep_time
  ON public.episode_xray_cues (series_id, episode_number, start_seconds);

CREATE INDEX IF NOT EXISTS idx_episode_xray_episode_time
  ON public.episode_xray_cues (episode_id, start_seconds);

ALTER TABLE public.episode_xray_cues ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "episode_xray_cues_public_read" ON public.episode_xray_cues;
CREATE POLICY "episode_xray_cues_public_read"
  ON public.episode_xray_cues
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1
      FROM public.series s
      WHERE s.id = episode_xray_cues.series_id
        AND s.is_published = TRUE
    )
  );

DROP POLICY IF EXISTS "episode_xray_cues_owner_all" ON public.episode_xray_cues;
CREATE POLICY "episode_xray_cues_owner_all"
  ON public.episode_xray_cues
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = episode_xray_cues.series_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = episode_xray_cues.series_id
        AND c.auth_user_id = auth.uid()
    )
  );

-- 2. MAKER SAVED COMFYUI API WORKFLOW GRAPHS (ZERO RAW MEDIA STORAGE)
CREATE TABLE IF NOT EXISTS public.maker_comfy_workflows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  workflow_kind TEXT NOT NULL DEFAULT 'txt2img_keyframe' CHECK (
    workflow_kind IN ('txt2img_keyframe', 'img2vid_motion', 'custom_api_graph')
  ),
  description TEXT NOT NULL DEFAULT '',
  api_graph_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  node_bindings JSONB NOT NULL DEFAULT '{}'::jsonb,
  preferred_checkpoint TEXT,
  gpu_label TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_maker_comfy_workflows_user_updated
  ON public.maker_comfy_workflows (user_id, updated_at DESC);

ALTER TABLE public.maker_comfy_workflows ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "maker_comfy_workflows_owner_all" ON public.maker_comfy_workflows;
CREATE POLICY "maker_comfy_workflows_owner_all"
  ON public.maker_comfy_workflows
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
