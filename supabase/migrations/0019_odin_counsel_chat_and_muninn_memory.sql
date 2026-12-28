-- 0019_odin_counsel_chat_and_muninn_memory.sql
-- Additive, idempotent migration for Phase 21:
--   Odin Counsel — Stateful Written Co-Director Chat Threads, Multi-Gear Telemetry
--   Messages, and Explicit Consent-Gated Muninn 768-Dim pgvector Memory Engrams.
-- Safe & idempotent: preserves migrations 0001 through 0018 untouched.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.odin_chat_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID REFERENCES public.series(id) ON DELETE CASCADE,
  episode_plan_id UUID REFERENCES public.forge_episode_plans(id) ON DELETE SET NULL,
  title TEXT NOT NULL DEFAULT 'Director Counsel',
  rolling_summary TEXT,
  voice_register TEXT NOT NULL DEFAULT 'norse_showrunner' CHECK (
    voice_register IN ('norse_showrunner', 'chief_sakkan', 'allfather_architect')
  ),
  memory_consent_mode TEXT NOT NULL DEFAULT 'ask_every_time' CHECK (
    memory_consent_mode IN ('ask_every_time', 'auto_with_undo', 'off')
  ),
  default_compute_mode TEXT NOT NULL DEFAULT 'auto' CHECK (
    default_compute_mode IN ('auto', 'deep_think', 'web_docs', 'python_math')
  ),
  message_count INTEGER NOT NULL DEFAULT 0,
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.odin_chat_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.odin_chat_threads(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  focused_shot_id UUID REFERENCES public.forge_shot_cards(id) ON DELETE SET NULL,
  focused_take_id UUID REFERENCES public.forge_shot_takes(id) ON DELETE SET NULL,
  compute_gear_used TEXT NOT NULL DEFAULT 'fast_flash' CHECK (
    compute_gear_used IN ('instant_reflex', 'fast_flash', 'deep_think', 'agentic_tools_multimodal')
  ),
  compute_telemetry_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  action_proposals_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  memory_proposals_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  recalled_context_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  billing_mode TEXT NOT NULL DEFAULT 'byok',
  spark_credits_charged INTEGER NOT NULL DEFAULT 0,
  model_used TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.odin_memory_engrams (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID REFERENCES public.series(id) ON DELETE CASCADE,
  engram_kind TEXT NOT NULL CHECK (
    engram_kind IN ('taste_preference', 'series_canon_fact', 'workflow_habit', 'correction_lesson')
  ),
  summary TEXT NOT NULL,
  trigger_tags TEXT[] NOT NULL DEFAULT '{}',
  source_message_id UUID REFERENCES public.odin_chat_messages(id) ON DELETE SET NULL,
  embedding vector(768),
  search_tsv tsvector GENERATED ALWAYS AS (to_tsvector('english', coalesce(summary, ''))) STORED,
  confidence_score NUMERIC(3,2) NOT NULL DEFAULT 0.90,
  applied_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending_consent' CHECK (
    status IN ('pending_consent', 'active', 'archived')
  ),
  sha256_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, sha256_hash)
);

CREATE INDEX IF NOT EXISTS idx_odin_chat_threads_user_series_updated
  ON public.odin_chat_threads (user_id, series_id, last_message_at DESC);

CREATE INDEX IF NOT EXISTS idx_odin_chat_messages_thread_created
  ON public.odin_chat_messages (thread_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_odin_memory_engrams_user_status_series
  ON public.odin_memory_engrams (user_id, status, series_id);

CREATE INDEX IF NOT EXISTS idx_odin_memory_engrams_tsv
  ON public.odin_memory_engrams
  USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS idx_odin_memory_engrams_embedding_hnsw
  ON public.odin_memory_engrams
  USING hnsw (embedding vector_cosine_ops);

CREATE OR REPLACE FUNCTION public.match_odin_memory_engrams(
  p_user_id UUID,
  p_series_id UUID,
  query_embedding vector(768),
  query_text TEXT,
  match_limit INT DEFAULT 4
)
RETURNS TABLE (
  id UUID,
  user_id UUID,
  series_id UUID,
  engram_kind TEXT,
  summary TEXT,
  trigger_tags TEXT[],
  source_message_id UUID,
  confidence_score NUMERIC(3,2),
  applied_count INTEGER,
  status TEXT,
  sha256_hash TEXT,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ,
  score DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    e.id,
    e.user_id,
    e.series_id,
    e.engram_kind,
    e.summary,
    e.trigger_tags,
    e.source_message_id,
    e.confidence_score,
    e.applied_count,
    e.status,
    e.sha256_hash,
    e.created_at,
    e.updated_at,
    (
      CASE
        WHEN query_embedding IS NOT NULL AND e.embedding IS NOT NULL
          THEN (1.0 - (e.embedding <=> query_embedding)) * 0.72
        ELSE 0.0
      END
      + CASE
          WHEN length(btrim(coalesce(query_text, ''))) > 0
            THEN ts_rank_cd(e.search_tsv, websearch_to_tsquery('english', query_text)) * 0.28
          ELSE 0.0
        END
      + LEAST(0.08, GREATEST(0.0, coalesce(e.confidence_score, 0.90)::DOUBLE PRECISION * 0.05))
      + LEAST(0.05, (CASE WHEN e.series_id IS NOT NULL AND e.series_id = p_series_id THEN 0.05 ELSE 0.0 END))
    ) AS score
  FROM public.odin_memory_engrams AS e
  WHERE e.user_id = p_user_id
    AND e.status = 'active'
    AND (e.series_id IS NULL OR e.series_id = p_series_id)
  ORDER BY score DESC, e.applied_count DESC, e.updated_at DESC
  LIMIT GREATEST(1, LEAST(coalesce(match_limit, 4), 16));
$$;

ALTER TABLE public.odin_chat_threads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_chat_threads_owner_select" ON public.odin_chat_threads;
CREATE POLICY "odin_chat_threads_owner_select"
  ON public.odin_chat_threads
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

ALTER TABLE public.odin_chat_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_chat_messages_owner_select" ON public.odin_chat_messages;
CREATE POLICY "odin_chat_messages_owner_select"
  ON public.odin_chat_messages
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

ALTER TABLE public.odin_memory_engrams ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_memory_engrams_owner_select" ON public.odin_memory_engrams;
CREATE POLICY "odin_memory_engrams_owner_select"
  ON public.odin_memory_engrams
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Zero client INSERT/UPDATE/DELETE policies; mutations run strictly via server service_role.
