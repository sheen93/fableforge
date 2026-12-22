-- 0012_bifrost_multi_engine_mesh.sql
-- Additive, idempotent migration for Phase 12.0:
--   Bifrost 2.0 Multi-Engine Video Mesh, Live Connection Health & Provider Config.
--   Expands public.maker_provider_connections.provider CHECK constraint and adds
--   provider_config, last_health_status, and last_latency_ms columns.
-- Safe & idempotent: preserves migrations 0001 through 0011 and existing owner RLS untouched.

-- 1. EXPAND PROVIDER CHECK CONSTRAINT
DO $$
DECLARE
  c_rec RECORD;
BEGIN
  FOR c_rec IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.maker_provider_connections'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%provider%'
      AND pg_get_constraintdef(oid) NOT ILIKE '%provider_config%'
  LOOP
    EXECUTE format(
      'ALTER TABLE public.maker_provider_connections DROP CONSTRAINT IF EXISTS %I',
      c_rec.conname
    );
  END LOOP;
END
$$;

ALTER TABLE public.maker_provider_connections
  ADD CONSTRAINT maker_provider_connections_provider_check CHECK (
    provider IN (
      'gemini_veo',
      'fal_ai',
      'seedance',
      'kling',
      'luma',
      'higgsfield',
      'runway',
      'hailuo',
      'replicate',
      'openrouter',
      'openai'
    )
  );

-- 2. ADD IDEMPOTENT CONFIG & HEALTH TELEMETRY COLUMNS (ZERO PLAINTEXT SECRETS)
ALTER TABLE public.maker_provider_connections
  ADD COLUMN IF NOT EXISTS provider_config JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.maker_provider_connections
  ADD COLUMN IF NOT EXISTS last_health_status TEXT;

ALTER TABLE public.maker_provider_connections
  ADD COLUMN IF NOT EXISTS last_latency_ms INTEGER;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.maker_provider_connections'::regclass
      AND conname = 'maker_provider_connections_last_health_status_check'
  ) THEN
    ALTER TABLE public.maker_provider_connections
      ADD CONSTRAINT maker_provider_connections_last_health_status_check CHECK (
        last_health_status IS NULL OR last_health_status IN (
          'verified',
          'invalid_key',
          'quota_exceeded',
          'unreachable'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.maker_provider_connections'::regclass
      AND conname = 'maker_provider_connections_last_latency_ms_check'
  ) THEN
    ALTER TABLE public.maker_provider_connections
      ADD CONSTRAINT maker_provider_connections_last_latency_ms_check CHECK (
        last_latency_ms IS NULL OR last_latency_ms >= 0
      );
  END IF;
END
$$;

-- 3. RE-AFFIRM OWNER RLS (PRESERVES "maker_provider_connections_owner_all" auth.uid() = user_id)
ALTER TABLE public.maker_provider_connections ENABLE ROW LEVEL SECURITY;
