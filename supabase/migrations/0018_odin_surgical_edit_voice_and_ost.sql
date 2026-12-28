-- 0018_odin_surgical_edit_voice_and_ost.sql
-- Additive, idempotent migration for Phase 20:
--   Odin Post-Production & Soundstage Dominance:
--   1. Stateful in-video surgical edit & clip extension lineage on public.forge_shot_takes
--   2. Character Voice Lock (Gemini 3.8 TTS) on public.forge_world_assets
--   3. Shot-level A1 locked TTS/ADR audio stem columns on public.forge_shot_cards
--   4. Episode-level A3 Lyria OST score & auto-ducking controls on public.forge_finishing_profiles
--   5. public.forge_audio_assets ledger (SELECT-only owner RLS; server service_role writes)
--   6. Public forge-audio Supabase Storage bucket (16 MB max, WAV/MP3/OGG) with read policy
-- Safe & idempotent: preserves migrations 0001 through 0017 untouched.

-- 1. STATEFUL IN-VIDEO SURGICAL EDIT & EXTENSION LINEAGE
ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS parent_take_id UUID REFERENCES public.forge_shot_takes(id) ON DELETE SET NULL;

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS edit_mode TEXT NOT NULL DEFAULT 'fresh_generate';

ALTER TABLE public.forge_shot_takes
  ADD COLUMN IF NOT EXISTS edit_instruction TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_takes'::regclass
      AND conname = 'forge_shot_takes_edit_mode_check'
  ) THEN
    ALTER TABLE public.forge_shot_takes
      ADD CONSTRAINT forge_shot_takes_edit_mode_check CHECK (
        edit_mode IN ('fresh_generate', 'surgical_edit', 'extend')
      );
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_forge_shot_takes_parent_take
  ON public.forge_shot_takes (parent_take_id)
  WHERE parent_take_id IS NOT NULL;

-- 2. CHARACTER VOICE LOCK PROFILE ON WORLD ASSETS
ALTER TABLE public.forge_world_assets
  ADD COLUMN IF NOT EXISTS voice_profile_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 3. SHOT-LEVEL A1 TTS / TELEPATHY / ADR OVERRIDE COLUMNS
ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS override_dialogue_audio_url TEXT;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS dialogue_audio_mode TEXT NOT NULL DEFAULT 'native_video';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_dialogue_audio_mode_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_dialogue_audio_mode_check CHECK (
        dialogue_audio_mode IN ('native_video', 'tts_overlay_keep_sfx', 'tts_replace_audio')
      );
  END IF;
END
$$;

-- 4. EPISODE-LEVEL A3 MUSIC / OST SCORE & AUTO-DUCKING ON FINISHING PROFILES
ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS music_track_url TEXT;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS music_title TEXT;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS music_volume_db NUMERIC(4,1) NOT NULL DEFAULT -14.0;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS music_auto_duck BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.forge_finishing_profiles
  ADD COLUMN IF NOT EXISTS music_interaction_id TEXT;

-- 5. GENERATED & UPLOADED AUDIO ASSETS LEDGER
CREATE TABLE IF NOT EXISTS public.forge_audio_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID REFERENCES public.series(id) ON DELETE CASCADE,
  shot_id UUID REFERENCES public.forge_shot_cards(id) ON DELETE SET NULL,
  character_asset_id UUID REFERENCES public.forge_world_assets(id) ON DELETE SET NULL,
  audio_kind TEXT NOT NULL CHECK (audio_kind IN ('tts_dialogue', 'lyria_music', 'uploaded_music')),
  title TEXT NOT NULL,
  model_name TEXT,
  voice_name TEXT,
  prompt_or_transcript TEXT,
  storage_path TEXT,
  public_url TEXT NOT NULL,
  mime_type TEXT NOT NULL DEFAULT 'audio/wav',
  duration_seconds NUMERIC(6,2),
  external_interaction_id TEXT,
  sha256_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_forge_audio_assets_user_series_created
  ON public.forge_audio_assets (user_id, series_id, created_at DESC);

ALTER TABLE public.forge_audio_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "forge_audio_assets_owner_select" ON public.forge_audio_assets;
CREATE POLICY "forge_audio_assets_owner_select"
  ON public.forge_audio_assets
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

-- Zero client INSERT/UPDATE/DELETE policies; mutations run strictly via server service_role.

-- 6. SUPABASE STORAGE BUCKET FOR SYNTHESIZED TTS & OST AUDIO STEMS (NO RAW VIDEO!)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'forge-audio',
  'forge-audio',
  true,
  16777216,
  ARRAY['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp3', 'audio/ogg']
)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND policyname = 'Public read forge-audio objects'
  ) THEN
    CREATE POLICY "Public read forge-audio objects"
      ON storage.objects
      FOR SELECT
      USING (bucket_id = 'forge-audio');
  END IF;
END
$$;
