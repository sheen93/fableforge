-- 0015_semantic_odin_multichar_and_keyframes.sql
-- Additive, idempotent migration for Phase 16:
--   Semantic Eye of Odin Director Linter, Per-Character State Map,
--   Vocal Delivery Modes & Prompt Density Controls for Compact I2V.
-- Safe & idempotent: preserves migrations 0001 through 0014 untouched.

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS character_state_map JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS dialogue_delivery_mode TEXT NOT NULL DEFAULT 'lip_sync';

ALTER TABLE public.forge_shot_cards
  ADD COLUMN IF NOT EXISTS prompt_density_mode TEXT NOT NULL DEFAULT 'auto';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_dialogue_delivery_mode_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_dialogue_delivery_mode_check CHECK (
        dialogue_delivery_mode IN ('lip_sync', 'telepathy_closed_mouth', 'offscreen_vo')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.forge_shot_cards'::regclass
      AND conname = 'forge_shot_cards_prompt_density_mode_check'
  ) THEN
    ALTER TABLE public.forge_shot_cards
      ADD CONSTRAINT forge_shot_cards_prompt_density_mode_check CHECK (
        prompt_density_mode IN ('auto', 'full_t2v', 'compact_i2v')
      );
  END IF;
END $$;

UPDATE public.forge_shot_cards
SET character_state_map = jsonb_build_object(character_asset_ids[1]::text, wardrobe_variant_label)
WHERE character_state_map = '{}'::jsonb
  AND wardrobe_variant_label IS NOT NULL
  AND btrim(wardrobe_variant_label) <> ''
  AND COALESCE(array_length(character_asset_ids, 1), 0) = 1;
