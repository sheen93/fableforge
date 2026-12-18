-- 0006_eye_of_odin_and_take_bin.sql
-- Additive, idempotent migration for Phase 6 (Forge Run 2):
--   1. Per-Shot Take Bin & Winning Take Selection (`public.forge_shot_takes`)
--   2. Eye of Odin Omniscient Director Ledger (`public.forge_odin_directives`)
--   3. BYOK Provider Connection Metadata & Optional Encrypted Cloud Sync (`public.maker_provider_connections`)
-- Safe & idempotent: preserves 0001, 0002, 0003, 0004, and 0005 untouched.

-- 1. PER-SHOT TAKE BIN (METADATA, TEMPORARY PREVIEW URLS, & EXTERNAL EMBEDS — ZERO RAW STORAGE)
CREATE TABLE IF NOT EXISTS public.forge_shot_takes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shot_card_id UUID REFERENCES public.forge_shot_cards(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_plan_id UUID REFERENCES public.forge_episode_plans(id) ON DELETE CASCADE,
  take_number INT NOT NULL DEFAULT 1 CHECK (take_number BETWEEN 1 AND 50),
  platform_slug TEXT NOT NULL,
  execution_mode TEXT NOT NULL DEFAULT 'launchpad' CHECK (
    execution_mode IN ('launchpad', 'byok_api', 'manual_embed')
  ),
  compiled_prompt TEXT NOT NULL DEFAULT '',
  dialect_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  provider_job_id TEXT,
  provider_status_url TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (
    status IN ('awaiting_external', 'queued', 'rendering', 'succeeded', 'failed')
  ),
  preview_video_url TEXT,
  preview_expires_at TIMESTAMPTZ,
  embed_provider TEXT CHECK (
    embed_provider IS NULL OR embed_provider IN ('youtube', 'vimeo', 'bunny_stream')
  ),
  embed_external_id TEXT,
  duration_seconds NUMERIC(5,1),
  estimated_cost_usd NUMERIC(6,3),
  is_winning_take BOOLEAN NOT NULL DEFAULT FALSE,
  selection_rationale TEXT NOT NULL DEFAULT '',
  error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_shot_takes_series_shot
  ON public.forge_shot_takes (series_id, shot_card_id, take_number DESC);

CREATE INDEX IF NOT EXISTS idx_forge_shot_takes_winner
  ON public.forge_shot_takes (shot_card_id, is_winning_take);

ALTER TABLE public.forge_shot_takes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_shot_takes_owner_all" ON public.forge_shot_takes;
CREATE POLICY "forge_shot_takes_owner_all"
  ON public.forge_shot_takes
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = forge_shot_takes.series_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = forge_shot_takes.series_id
        AND c.auth_user_id = auth.uid()
    )
  );

-- 2. EYE OF ODIN DIRECTOR DIRECTIVES LEDGER
CREATE TABLE IF NOT EXISTS public.forge_odin_directives (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_plan_id UUID REFERENCES public.forge_episode_plans(id) ON DELETE SET NULL,
  directive_mode TEXT NOT NULL CHECK (
    directive_mode IN ('scene_expansion', 'platform_routing', 'continuity_audit', 'dialect_compile')
  ),
  engine_source TEXT NOT NULL DEFAULT 'heuristic' CHECK (
    engine_source IN ('heuristic', 'gemini_server', 'byok_llm')
  ),
  summary_headline TEXT NOT NULL,
  directive_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_odin_directives_series
  ON public.forge_odin_directives (series_id, created_at DESC);

ALTER TABLE public.forge_odin_directives ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_odin_directives_owner_all" ON public.forge_odin_directives;
CREATE POLICY "forge_odin_directives_owner_all"
  ON public.forge_odin_directives
  FOR ALL
  USING (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = forge_odin_directives.series_id
        AND c.auth_user_id = auth.uid()
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
      WHERE s.id = forge_odin_directives.series_id
        AND c.auth_user_id = auth.uid()
    )
  );

-- 3. BYOK PROVIDER CONNECTIONS (DEVICE-ONLY DEFAULT OR AES-256-GCM ENCRYPTED SYNC)
CREATE TABLE IF NOT EXISTS public.maker_provider_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (
    provider IN ('gemini_veo', 'higgsfield', 'fal_ai', 'runway', 'openrouter', 'openai')
  ),
  storage_mode TEXT NOT NULL DEFAULT 'device_only' CHECK (
    storage_mode IN ('device_only', 'encrypted_cloud')
  ),
  key_hint TEXT NOT NULL,
  encrypted_key_ciphertext TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  last_verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider)
);

ALTER TABLE public.maker_provider_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "maker_provider_connections_owner_all" ON public.maker_provider_connections;
CREATE POLICY "maker_provider_connections_owner_all"
  ON public.maker_provider_connections
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
