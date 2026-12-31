-- 0022_r2_shot_vault_and_orphan_outbox.sql
-- Additive, idempotent migration for Phase 25:
--   Sovereign Cloudflare R2 Shot Vault columns on forge_shot_takes,
--   episode-level auto_prune_takes preference on forge_episode_plans,
--   and trigger-backed forge_r2_delete_outbox for zero-orphan cascade cleanup.
-- Safe & idempotent: preserves migrations 0001 through 0021 untouched.

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS r2_object_key TEXT;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS r2_size_bytes BIGINT
  CHECK (r2_size_bytes IS NULL OR r2_size_bytes >= 0);

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS r2_sha256 TEXT;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS r2_synced_at TIMESTAMPTZ;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS storage_status TEXT NOT NULL DEFAULT 'provider_ephemeral'
  CHECK (storage_status IN ('provider_ephemeral', 'r2_syncing', 'r2_synced', 'r2_deleted'));

ALTER TABLE public.forge_episode_plans
  ADD COLUMN IF NOT EXISTS auto_prune_takes BOOLEAN NOT NULL DEFAULT TRUE;

CREATE INDEX IF NOT EXISTS idx_forge_shot_takes_r2_key
  ON public.forge_shot_takes (series_id, shot_card_id)
  WHERE r2_object_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.forge_r2_delete_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  series_id UUID,
  object_key TEXT NOT NULL UNIQUE,
  queued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_forge_r2_delete_outbox_queued_at
  ON public.forge_r2_delete_outbox (queued_at ASC);

CREATE INDEX IF NOT EXISTS idx_forge_r2_delete_outbox_series
  ON public.forge_r2_delete_outbox (series_id, queued_at ASC);

ALTER TABLE public.forge_r2_delete_outbox ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_r2_delete_outbox_owner_select"
  ON public.forge_r2_delete_outbox;

CREATE POLICY "forge_r2_delete_outbox_owner_select"
  ON public.forge_r2_delete_outbox
  FOR SELECT
  USING (auth.uid() = owner_user_id);

CREATE OR REPLACE FUNCTION public.enqueue_retired_forge_take_r2_key()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_owner_user_id UUID;
BEGIN
  IF OLD.r2_object_key IS NOT NULL
     AND length(btrim(OLD.r2_object_key)) > 0
     AND (TG_OP = 'DELETE' OR OLD.r2_object_key IS DISTINCT FROM NEW.r2_object_key)
  THEN
    SELECT c.auth_user_id
      INTO v_owner_user_id
      FROM public.series s
      JOIN public.creators c ON c.id = s.creator_id
     WHERE s.id = OLD.series_id
     LIMIT 1;

    INSERT INTO public.forge_r2_delete_outbox (owner_user_id, series_id, object_key)
    VALUES (v_owner_user_id, OLD.series_id, btrim(OLD.r2_object_key))
    ON CONFLICT (object_key) DO NOTHING;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_forge_shot_takes_r2_outbox
  ON public.forge_shot_takes;

CREATE TRIGGER trg_forge_shot_takes_r2_outbox
  AFTER DELETE OR UPDATE OF r2_object_key
  ON public.forge_shot_takes
  FOR EACH ROW
  EXECUTE FUNCTION public.enqueue_retired_forge_take_r2_key();
