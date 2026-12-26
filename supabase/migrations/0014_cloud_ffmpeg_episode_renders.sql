-- 0014_cloud_ffmpeg_episode_renders.sql
-- Additive, idempotent migration for Phase 15:
--   Cloud Run FFmpeg Episode Assembly Jobs, 48h R2 Master MP4 Export,
--   Spark Credit Hold Linking & Show Bible SHA-256 Provenance.
-- Safe & idempotent: preserves migrations 0001 through 0013 untouched.

CREATE TABLE IF NOT EXISTS public.forge_episode_renders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_number INTEGER NOT NULL CHECK (episode_number BETWEEN 1 AND 999),
  aspect_ratio TEXT NOT NULL,
  resolution TEXT NOT NULL CHECK (resolution IN ('720p', '1080p')),
  lut_preset TEXT NOT NULL,
  room_tone_preset TEXT NOT NULL,
  shot_count INTEGER NOT NULL CHECK (shot_count BETWEEN 1 AND 16),
  spark_hold_id UUID REFERENCES public.spark_credit_holds(id) ON DELETE SET NULL,
  spark_credits_charged INTEGER NOT NULL DEFAULT 0 CHECK (spark_credits_charged >= 0),
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'processing', 'succeeded', 'failed')),
  stage TEXT,
  progress_pct INTEGER NOT NULL DEFAULT 0 CHECK (progress_pct BETWEEN 0 AND 100),
  download_url TEXT,
  master_sha256 TEXT,
  duration_seconds NUMERIC(7,2),
  file_size_bytes BIGINT,
  error_message TEXT,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_episode_renders_user_series_ep
  ON public.forge_episode_renders (user_id, series_id, episode_number, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_forge_episode_renders_job_id
  ON public.forge_episode_renders (job_id);

ALTER TABLE public.forge_episode_renders ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_episode_renders_owner_select" ON public.forge_episode_renders;
CREATE POLICY "forge_episode_renders_owner_select"
  ON public.forge_episode_renders
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Zero client INSERT/UPDATE/DELETE policies; mutations run strictly via server service_role.
