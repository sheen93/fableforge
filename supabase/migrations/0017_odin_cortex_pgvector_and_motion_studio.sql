-- 0017_odin_cortex_pgvector_and_motion_studio.sql
-- Additive, idempotent migration for Phase 19:
--   Odin Cortex v3 — Multimodal pgvector Shot DNA Brain, Visual Motion Blueprint Studio
--   (DoP & Anime Sakuga Rigs), Multi-Angle @Element Character Reference Sheets,
--   Cross-Engine Native Execution Signatures & Take Preference Pairs.
-- Safe & idempotent: preserves migrations 0001 through 0016 untouched.

CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE public.forge_world_assets
  ADD COLUMN IF NOT EXISTS reference_sheet_json JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS motion_blueprint_slug TEXT;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS tempo_pacing TEXT NOT NULL DEFAULT 'balanced';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_tempo_pacing_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_tempo_pacing_check CHECK (
        tempo_pacing IN ('snappy_sakuga', 'balanced', 'measured_cinema', 'slow_burn')
      );
  END IF;
END $$;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS upstream_draft_id TEXT;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS compiler_signature TEXT;

CREATE TABLE IF NOT EXISTS public.odin_motion_blueprints (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL CHECK (
    category IN ('cinema_dop', 'anime_sakuga', 'action_choreography', 'commercial_product')
  ),
  medium_tags TEXT[] NOT NULL DEFAULT '{}',
  recommended_engines TEXT[] NOT NULL DEFAULT '{}',
  preview_clip_url TEXT,
  start_pose_directive TEXT NOT NULL,
  end_pose_directive TEXT NOT NULL,
  trajectory_directive TEXT NOT NULL,
  secondary_physics_rule TEXT NOT NULL,
  default_duration_seconds NUMERIC(4,1) NOT NULL DEFAULT 4.5,
  engine_overrides_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sha256_hash TEXT NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_odin_motion_blueprints_active_category
  ON public.odin_motion_blueprints (is_active, category);

CREATE TABLE IF NOT EXISTS public.odin_shot_dna_memory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  source_kind TEXT NOT NULL CHECK (
    source_kind IN ('video_ingest', 'doc_ingest', 'chat_cartridge', 'curated_seed')
  ),
  source_label TEXT,
  source_url TEXT,
  medium_tag TEXT NOT NULL,
  aspect_ratio TEXT NOT NULL DEFAULT 'all',
  shot_type TEXT NOT NULL DEFAULT 'medium',
  camera_motion TEXT NOT NULL DEFAULT 'static',
  tempo_pacing TEXT NOT NULL DEFAULT 'balanced',
  dna_summary TEXT NOT NULL,
  camera_blocking_rule TEXT NOT NULL,
  lighting_grade_rule TEXT,
  audio_layering_rule TEXT,
  anti_failure_guardrails TEXT[] NOT NULL DEFAULT '{}',
  engine_payload_templates JSONB NOT NULL DEFAULT '{}'::jsonb,
  motion_blueprint_slug TEXT,
  embedding vector(768),
  search_tsv tsvector GENERATED ALWAYS AS (
    to_tsvector(
      'english',
      coalesce(title, '') || ' ' || coalesce(dna_summary, '') || ' ' || coalesce(camera_blocking_rule, '')
    )
  ) STORED,
  win_count INTEGER NOT NULL DEFAULT 0,
  sample_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'quarantined', 'archived')
  ),
  sha256_hash TEXT NOT NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_odin_shot_dna_tsv
  ON public.odin_shot_dna_memory
  USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS idx_odin_shot_dna_status_medium
  ON public.odin_shot_dna_memory (status, medium_tag);

CREATE INDEX IF NOT EXISTS idx_odin_shot_dna_embedding_hnsw
  ON public.odin_shot_dna_memory
  USING hnsw (embedding vector_cosine_ops);

CREATE OR REPLACE FUNCTION public.match_odin_shot_dna(
  query_embedding vector(768),
  query_text TEXT,
  filter_medium TEXT DEFAULT NULL,
  match_limit INT DEFAULT 3
)
RETURNS TABLE (
  id UUID,
  slug TEXT,
  title TEXT,
  source_kind TEXT,
  source_label TEXT,
  source_url TEXT,
  medium_tag TEXT,
  aspect_ratio TEXT,
  shot_type TEXT,
  camera_motion TEXT,
  tempo_pacing TEXT,
  dna_summary TEXT,
  camera_blocking_rule TEXT,
  lighting_grade_rule TEXT,
  audio_layering_rule TEXT,
  anti_failure_guardrails TEXT[],
  engine_payload_templates JSONB,
  motion_blueprint_slug TEXT,
  win_count INTEGER,
  sample_count INTEGER,
  sha256_hash TEXT,
  score DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    d.id,
    d.slug,
    d.title,
    d.source_kind,
    d.source_label,
    d.source_url,
    d.medium_tag,
    d.aspect_ratio,
    d.shot_type,
    d.camera_motion,
    d.tempo_pacing,
    d.dna_summary,
    d.camera_blocking_rule,
    d.lighting_grade_rule,
    d.audio_layering_rule,
    d.anti_failure_guardrails,
    d.engine_payload_templates,
    d.motion_blueprint_slug,
    d.win_count,
    d.sample_count,
    d.sha256_hash,
    (
      CASE
        WHEN query_embedding IS NOT NULL AND d.embedding IS NOT NULL
          THEN (1.0 - (d.embedding <=> query_embedding)) * 0.72
        ELSE 0.0
      END
      + CASE
          WHEN length(btrim(coalesce(query_text, ''))) > 0
            THEN ts_rank_cd(d.search_tsv, websearch_to_tsquery('english', query_text)) * 0.28
          ELSE 0.0
        END
      + LEAST(0.10, (CASE WHEN d.sample_count > 0 THEN (d.win_count::DOUBLE PRECISION / d.sample_count::DOUBLE PRECISION) * 0.10 ELSE 0.0 END))
    ) AS score
  FROM public.odin_shot_dna_memory AS d
  WHERE d.status = 'active'
    AND (
      filter_medium IS NULL
      OR btrim(filter_medium) = ''
      OR filter_medium = 'all'
      OR d.medium_tag = filter_medium
      OR d.medium_tag = 'all'
    )
  ORDER BY score DESC, d.win_count DESC, d.updated_at DESC
  LIMIT GREATEST(1, LEAST(coalesce(match_limit, 3), 24));
$$;

CREATE TABLE IF NOT EXISTS public.odin_take_preference_pairs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  shot_id UUID REFERENCES public.forge_shot_cards(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  engine_slug TEXT NOT NULL,
  medium_tag TEXT NOT NULL,
  motion_blueprint_slug TEXT,
  winning_take_id UUID NOT NULL REFERENCES public.forge_shot_takes(id) ON DELETE CASCADE,
  rejected_take_count INTEGER NOT NULL DEFAULT 0,
  compiler_signature TEXT,
  shot_context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shot_id, winning_take_id)
);

CREATE INDEX IF NOT EXISTS idx_odin_pref_pairs_user_created
  ON public.odin_take_preference_pairs (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_odin_pref_pairs_engine_medium
  ON public.odin_take_preference_pairs (engine_slug, medium_tag);

ALTER TABLE public.odin_motion_blueprints ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_motion_blueprints_auth_select" ON public.odin_motion_blueprints;
CREATE POLICY "odin_motion_blueprints_auth_select"
  ON public.odin_motion_blueprints
  FOR SELECT
  TO authenticated
  USING (is_active = TRUE);

ALTER TABLE public.odin_shot_dna_memory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_shot_dna_auth_select" ON public.odin_shot_dna_memory;
CREATE POLICY "odin_shot_dna_auth_select"
  ON public.odin_shot_dna_memory
  FOR SELECT
  TO authenticated
  USING (status = 'active');

ALTER TABLE public.odin_take_preference_pairs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_pref_pairs_owner_select" ON public.odin_take_preference_pairs;
CREATE POLICY "odin_pref_pairs_owner_select"
  ON public.odin_take_preference_pairs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);
