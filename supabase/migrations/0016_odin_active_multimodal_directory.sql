-- 0016_odin_active_multimodal_directory.sql
-- Additive, idempotent migration for Phase 18:
--   Eye of Odin 2.0 — Active Multimodal Video Take Autopsy, Grounded Web Research,
--   5-Gate Self-Upgrade Guardrail Directory & Append-Only SHA-256 Audit Ledger.
-- Safe & idempotent: preserves migrations 0001 through 0015 untouched.

-- 1. ODIN KNOWLEDGE DIRECTORY (Declarative Runes: Series Sandbox -> Maker -> Global Canon)
CREATE TABLE IF NOT EXISTS public.odin_knowledge_directory (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  scope TEXT NOT NULL CHECK (scope IN ('series', 'maker', 'global')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'quarantined', 'archived')),
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID REFERENCES public.series(id) ON DELETE CASCADE,
  rune_type TEXT NOT NULL CHECK (
    rune_type IN (
      'dialect_rule',
      'lint_heuristic',
      'cinematography_recipe',
      'take_autopsy_lesson'
    )
  ),
  slug TEXT NOT NULL,
  title TEXT NOT NULL,
  target_engine TEXT NOT NULL DEFAULT 'all',
  medium_tags TEXT[] NOT NULL DEFAULT '{}',
  aspect_ratios TEXT[] NOT NULL DEFAULT '{}',
  rule_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  source_citations JSONB NOT NULL DEFAULT '[]'::jsonb,
  evidence_take_id UUID REFERENCES public.forge_shot_takes(id) ON DELETE SET NULL,
  golden_eval_passed BOOLEAN NOT NULL DEFAULT FALSE,
  golden_eval_report JSONB NOT NULL DEFAULT '{}'::jsonb,
  quarantine_reason TEXT,
  applied_count INTEGER NOT NULL DEFAULT 0 CHECK (applied_count >= 0),
  crowned_count INTEGER NOT NULL DEFAULT 0 CHECK (crowned_count >= 0),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  sha256_hash TEXT NOT NULL,
  promoted_from_series_id UUID REFERENCES public.series(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_odin_directory_scope_slug
  ON public.odin_knowledge_directory (
    scope,
    COALESCE(owner_user_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(series_id, '00000000-0000-0000-0000-000000000000'::uuid),
    slug
  );

CREATE INDEX IF NOT EXISTS idx_odin_directory_owner_scope_status
  ON public.odin_knowledge_directory (owner_user_id, scope, status);

CREATE INDEX IF NOT EXISTS idx_odin_directory_series_status
  ON public.odin_knowledge_directory (series_id, status);

CREATE INDEX IF NOT EXISTS idx_odin_directory_title_fts
  ON public.odin_knowledge_directory
  USING GIN (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(slug, '')));

-- 2. MULTIMODAL TAKE AUTOPSIES (Timestamped video critique + 1-tap Shot Card fix)
CREATE TABLE IF NOT EXISTS public.odin_take_autopsies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  take_id UUID NOT NULL REFERENCES public.forge_shot_takes(id) ON DELETE CASCADE,
  shot_id UUID REFERENCES public.forge_shot_cards(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  alignment_score INTEGER NOT NULL CHECK (alignment_score BETWEEN 0 AND 100),
  verdict TEXT NOT NULL CHECK (verdict IN ('pass', 'needs_tweak', 'reshoot_recommended')),
  summary TEXT NOT NULL,
  timestamp_findings JSONB NOT NULL DEFAULT '[]'::jsonb,
  suggested_shot_patch JSONB NOT NULL DEFAULT '{}'::jsonb,
  spawned_rune_id UUID REFERENCES public.odin_knowledge_directory(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_odin_autopsies_series_created
  ON public.odin_take_autopsies (series_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_odin_autopsies_take_created
  ON public.odin_take_autopsies (take_id, created_at DESC);

-- 3. APPEND-ONLY SHA-256 DIRECTORY AUDIT & ROLLBACK LEDGER
CREATE TABLE IF NOT EXISTS public.odin_directory_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  rune_id UUID REFERENCES public.odin_knowledge_directory(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'auto_activate_series',
      'quarantine_failed_gate',
      'promote_to_maker',
      'promote_to_global',
      'revert_quarantine',
      'auto_demote_low_winrate'
    )
  ),
  previous_state JSONB,
  next_state JSONB NOT NULL,
  sha256_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_odin_audit_rune_created
  ON public.odin_directory_audit_log (rune_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_odin_audit_actor_created
  ON public.odin_directory_audit_log (actor_user_id, created_at DESC);

-- 4. ROW LEVEL SECURITY (SELECT-only for authenticated; ALL mutations strictly via service_role after 5-Gate verification)
ALTER TABLE public.odin_knowledge_directory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_directory_select_visible" ON public.odin_knowledge_directory;
CREATE POLICY "odin_directory_select_visible"
  ON public.odin_knowledge_directory
  FOR SELECT
  TO authenticated
  USING (scope = 'global' OR auth.uid() = owner_user_id);

DROP POLICY IF EXISTS "odin_directory_anon_read_global" ON public.odin_knowledge_directory;
CREATE POLICY "odin_directory_anon_read_global"
  ON public.odin_knowledge_directory
  FOR SELECT
  TO anon
  USING (scope = 'global' AND status = 'active');

ALTER TABLE public.odin_take_autopsies ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_autopsies_owner_select" ON public.odin_take_autopsies;
CREATE POLICY "odin_autopsies_owner_select"
  ON public.odin_take_autopsies
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

ALTER TABLE public.odin_directory_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "odin_audit_actor_select" ON public.odin_directory_audit_log;
CREATE POLICY "odin_audit_actor_select"
  ON public.odin_directory_audit_log
  FOR SELECT
  TO authenticated
  USING (auth.uid() = actor_user_id);
