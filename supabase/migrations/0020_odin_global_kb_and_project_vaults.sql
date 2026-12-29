-- 0020_odin_global_kb_and_project_vaults.sql
-- Additive, idempotent migration for Phase 22:
--   Global Eye of Odin App Operations Knowledge Base (pgvector 768-dim hybrid),
--   Per-Project Isolated Knowledge Vault Docs, and Thread Scope Columns.
-- Safe & idempotent: preserves migrations 0001 through 0019 untouched.

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE IF NOT EXISTS public.odin_platform_kb_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_slug TEXT NOT NULL,
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  doc_title TEXT NOT NULL,
  section_title TEXT NOT NULL,
  audience_scope TEXT NOT NULL DEFAULT 'public' CHECK (
    audience_scope IN ('public', 'maker', 'staff_ops')
  ),
  route_patterns TEXT[] NOT NULL DEFAULT '{}',
  cue_anchors TEXT[] NOT NULL DEFAULT '{}',
  content_markdown TEXT NOT NULL,
  app_version_tag TEXT NOT NULL DEFAULT 'v22',
  sha256_hash TEXT NOT NULL,
  embedding vector(768),
  search_tsv tsvector GENERATED ALWAYS AS (
    to_tsvector(
      'english',
      coalesce(doc_title, '') || ' ' || coalesce(section_title, '') || ' ' || coalesce(content_markdown, '')
    )
  ) STORED,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (doc_slug, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_odin_platform_kb_scope_slug
  ON public.odin_platform_kb_chunks (audience_scope, doc_slug);

CREATE INDEX IF NOT EXISTS idx_odin_platform_kb_tsv
  ON public.odin_platform_kb_chunks
  USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS idx_odin_platform_kb_embedding_hnsw
  ON public.odin_platform_kb_chunks
  USING hnsw (embedding vector_cosine_ops);

CREATE OR REPLACE FUNCTION public.match_odin_platform_kb(
  query_embedding vector(768),
  query_text TEXT,
  allowed_scopes TEXT[],
  match_limit INT DEFAULT 5
)
RETURNS TABLE (
  id UUID,
  doc_slug TEXT,
  chunk_index INTEGER,
  doc_title TEXT,
  section_title TEXT,
  audience_scope TEXT,
  route_patterns TEXT[],
  cue_anchors TEXT[],
  content_markdown TEXT,
  app_version_tag TEXT,
  sha256_hash TEXT,
  updated_at TIMESTAMPTZ,
  score DOUBLE PRECISION
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    c.id,
    c.doc_slug,
    c.chunk_index,
    c.doc_title,
    c.section_title,
    c.audience_scope,
    c.route_patterns,
    c.cue_anchors,
    c.content_markdown,
    c.app_version_tag,
    c.sha256_hash,
    c.updated_at,
    (
      CASE
        WHEN query_embedding IS NOT NULL AND c.embedding IS NOT NULL
          THEN (1.0 - (c.embedding <=> query_embedding)) * 0.70
        ELSE 0.0
      END
      + CASE
          WHEN length(btrim(coalesce(query_text, ''))) > 0
            THEN ts_rank_cd(c.search_tsv, websearch_to_tsquery('english', query_text)) * 0.30
          ELSE 0.0
        END
    ) AS score
  FROM public.odin_platform_kb_chunks AS c
  WHERE c.audience_scope = ANY(coalesce(allowed_scopes, ARRAY['public']::TEXT[]))
  ORDER BY score DESC, c.updated_at DESC
  LIMIT GREATEST(1, LEAST(coalesce(match_limit, 5), 16));
$$;

ALTER TABLE public.odin_platform_kb_chunks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_platform_kb_public_maker_select" ON public.odin_platform_kb_chunks;
CREATE POLICY "odin_platform_kb_public_maker_select"
  ON public.odin_platform_kb_chunks
  FOR SELECT
  TO anon, authenticated
  USING (audience_scope IN ('public', 'maker'));

-- staff_ops chunks hidden from client keys; zero client INSERT/UPDATE/DELETE policies.

CREATE TABLE IF NOT EXISTS public.odin_project_knowledge_docs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  doc_kind TEXT NOT NULL DEFAULT 'lore_bible' CHECK (
    doc_kind IN ('lore_bible', 'style_mandate', 'episode_outline', 'client_oathring_rules', 'production_notes')
  ),
  title TEXT NOT NULL,
  content_markdown TEXT NOT NULL,
  is_pinned BOOLEAN NOT NULL DEFAULT TRUE,
  sha256_hash TEXT NOT NULL,
  embedding vector(768),
  search_tsv tsvector GENERATED ALWAYS AS (
    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(content_markdown, ''))
  ) STORED,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (series_id, sha256_hash)
);

CREATE INDEX IF NOT EXISTS idx_odin_project_docs_user_series_pinned
  ON public.odin_project_knowledge_docs (user_id, series_id, is_pinned);

CREATE INDEX IF NOT EXISTS idx_odin_project_docs_tsv
  ON public.odin_project_knowledge_docs
  USING GIN (search_tsv);

CREATE INDEX IF NOT EXISTS idx_odin_project_docs_embedding_hnsw
  ON public.odin_project_knowledge_docs
  USING hnsw (embedding vector_cosine_ops);

CREATE OR REPLACE FUNCTION public.match_odin_project_knowledge(
  p_user_id UUID,
  p_series_id UUID,
  query_embedding vector(768),
  query_text TEXT,
  match_limit INT DEFAULT 4
)
RETURNS TABLE (
  id UUID,
  series_id UUID,
  user_id UUID,
  doc_kind TEXT,
  title TEXT,
  content_markdown TEXT,
  is_pinned BOOLEAN,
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
    d.id,
    d.series_id,
    d.user_id,
    d.doc_kind,
    d.title,
    d.content_markdown,
    d.is_pinned,
    d.sha256_hash,
    d.created_at,
    d.updated_at,
    (
      CASE
        WHEN query_embedding IS NOT NULL AND d.embedding IS NOT NULL
          THEN (1.0 - (d.embedding <=> query_embedding)) * 0.68
        ELSE 0.0
      END
      + CASE
          WHEN length(btrim(coalesce(query_text, ''))) > 0
            THEN ts_rank_cd(d.search_tsv, websearch_to_tsquery('english', query_text)) * 0.24
          ELSE 0.0
        END
      + CASE WHEN d.is_pinned THEN 0.08 ELSE 0.0 END
    ) AS score
  FROM public.odin_project_knowledge_docs AS d
  WHERE d.user_id = p_user_id
    AND d.series_id = p_series_id
  ORDER BY score DESC, d.is_pinned DESC, d.updated_at DESC
  LIMIT GREATEST(1, LEAST(coalesce(match_limit, 4), 16));
$$;

ALTER TABLE public.odin_project_knowledge_docs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_project_docs_owner_select" ON public.odin_project_knowledge_docs;
CREATE POLICY "odin_project_docs_owner_select"
  ON public.odin_project_knowledge_docs
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Zero client INSERT/UPDATE/DELETE policies; mutations run strictly via server service_role.

ALTER TABLE public.odin_chat_threads
  ADD COLUMN IF NOT EXISTS thread_scope TEXT NOT NULL DEFAULT 'project_focused' CHECK (
    thread_scope IN ('platform_global', 'project_focused')
  );

ALTER TABLE public.odin_chat_threads
  ADD COLUMN IF NOT EXISTS last_route_pathname TEXT;

UPDATE public.odin_chat_threads
SET thread_scope = 'platform_global'
WHERE series_id IS NULL
  AND thread_scope <> 'platform_global';

CREATE INDEX IF NOT EXISTS idx_odin_chat_threads_user_scope_series
  ON public.odin_chat_threads (user_id, thread_scope, series_id, last_message_at DESC);

DO $$
DECLARE
  v_constraint RECORD;
BEGIN
  IF to_regclass('public.forge_shot_cards') IS NOT NULL THEN
    FOR v_constraint IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.forge_shot_cards'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%shot_type%'
    LOOP
      EXECUTE format('ALTER TABLE public.forge_shot_cards DROP CONSTRAINT IF EXISTS %I', v_constraint.conname);
    END LOOP;

    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_shot_type_check
      CHECK (
        shot_type IN (
          'establishing',
          'wide',
          'medium',
          'two_shot',
          'medium_close_up',
          'close_up',
          'extreme_close_up',
          'insert',
          'over_shoulder',
          'pov'
        )
      );
  END IF;
END $$;
