-- 0003_class_system_and_curator_controls.sql
-- Additive schema for Collector / Patron / 5-Level Maker Class System & Curator Governance
-- Safe & idempotent: preserves 0001 and 0002 untouched.

ALTER TABLE public.creators
  ADD COLUMN IF NOT EXISTS profile_class TEXT NOT NULL DEFAULT 'collector',
  ADD COLUMN IF NOT EXISTS maker_level SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS maker_badge_active BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS maker_criteria_exempt BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS studio_bridge_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS curator_notes TEXT,
  ADD COLUMN IF NOT EXISTS last_maker_activity_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'creators_profile_class_check'
      AND conrelid = 'public.creators'::regclass
  ) THEN
    ALTER TABLE public.creators
      ADD CONSTRAINT creators_profile_class_check
      CHECK (profile_class IN ('collector', 'patron', 'maker'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'creators_maker_level_check'
      AND conrelid = 'public.creators'::regclass
  ) THEN
    ALTER TABLE public.creators
      ADD CONSTRAINT creators_maker_level_check
      CHECK (maker_level BETWEEN 1 AND 5);
  END IF;
END $$;

-- Backfill existing founding / pro / studio creators and series owners to Badged Maker (Lv. 2+)
UPDATE public.creators c
SET
  profile_class = 'maker',
  maker_level = GREATEST(c.maker_level, 2),
  maker_badge_active = TRUE
WHERE
  c.tier IN ('founding_15', 'pro_auteur', 'studio')
  OR EXISTS (
    SELECT 1
    FROM public.series s
    WHERE s.creator_id = c.id
  );

CREATE INDEX IF NOT EXISTS idx_creators_class_level
  ON public.creators (profile_class, maker_level, maker_badge_active);

-- Prevent authenticated users from self-escalating class, level, badge, exemption, studio bridge, or tier
CREATE OR REPLACE FUNCTION public.prevent_self_privilege_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  jwt_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
BEGIN
  IF jwt_role = 'authenticated' THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.profile_class NOT IN ('collector', 'maker') THEN
        RAISE EXCEPTION 'Only Curators or verified billing can assign Patron class.';
      END IF;
      IF NEW.maker_level <> 1 OR NEW.maker_badge_active <> FALSE THEN
        RAISE EXCEPTION 'Self-onboarding as a Maker starts at Level 1 (Apprentice) without badge.';
      END IF;
      IF NEW.maker_criteria_exempt <> FALSE
        OR NEW.studio_bridge_eligible <> FALSE
        OR NEW.tier <> 'free'
        OR NEW.curator_notes IS NOT NULL THEN
        RAISE EXCEPTION 'Only Curators can set privileged class governance fields.';
      END IF;
      RETURN NEW;
    END IF;

    IF NEW.tier IS DISTINCT FROM OLD.tier THEN
      RAISE EXCEPTION 'Only Curators can alter creator tier.';
    END IF;
    IF NEW.maker_criteria_exempt IS DISTINCT FROM OLD.maker_criteria_exempt THEN
      RAISE EXCEPTION 'Only Curators can modify maker_criteria_exempt.';
    END IF;
    IF NEW.studio_bridge_eligible IS DISTINCT FROM OLD.studio_bridge_eligible THEN
      RAISE EXCEPTION 'Only Curators can modify studio_bridge_eligible.';
    END IF;
    IF NEW.curator_notes IS DISTINCT FROM OLD.curator_notes THEN
      RAISE EXCEPTION 'Only Curators can edit curator_notes.';
    END IF;
    IF NEW.maker_badge_active = TRUE AND COALESCE(OLD.maker_badge_active, FALSE) = FALSE THEN
      RAISE EXCEPTION 'Only Curators can grant maker_badge_active.';
    END IF;
    IF NEW.maker_level > OLD.maker_level AND NEW.maker_level > 1 THEN
      RAISE EXCEPTION 'Only Curators can elevate maker_level above 1.';
    END IF;
    IF NEW.profile_class = 'patron' AND OLD.profile_class IS DISTINCT FROM 'patron' THEN
      RAISE EXCEPTION 'Only Curators can assign Patron class.';
    END IF;
    IF OLD.profile_class = 'collector' AND NEW.profile_class = 'maker' THEN
      IF NEW.maker_level <> 1 OR NEW.maker_badge_active <> FALSE THEN
        RAISE EXCEPTION 'Self-onboarding as a Maker starts at Level 1 (Apprentice) without badge.';
      END IF;
    ELSIF NEW.profile_class IS DISTINCT FROM OLD.profile_class THEN
      RAISE EXCEPTION 'Only Curators can switch profile_class.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_self_privilege_escalation ON public.creators;
CREATE TRIGGER trg_prevent_self_privilege_escalation
  BEFORE INSERT OR UPDATE ON public.creators
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_self_privilege_escalation();
