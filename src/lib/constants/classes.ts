import type { Creator, CreatorSummary } from '@/lib/types/database.types';

export type ProfileClass = 'collector' | 'patron' | 'maker';
export type MakerLevel = 1 | 2 | 3 | 4 | 5;

export interface MakerLevelMeta {
  level: MakerLevel;
  title: string;
  shortLabel: string;
  badgeGranted: boolean;
  summary: string;
}

export const MAKER_LEVELS: Record<MakerLevel, MakerLevelMeta> = {
  1: {
    level: 1,
    title: 'Apprentice',
    shortLabel: 'Apprentice',
    badgeGranted: false,
    summary:
      'Beginner Forge: create series or playlists, paste video links, reorder episodes, and tag categories.',
  },
  2: {
    level: 2,
    title: 'Artisan',
    shortLabel: 'Artisan',
    badgeGranted: true,
    summary:
      'Maker Badge Earned — unlocks Advanced Forge: 5-module Show Bible, ComfyUI PNG parser, USCO SHA-256 dossiers, and headless badges.',
  },
  3: {
    level: 3,
    title: 'Director',
    shortLabel: 'Director',
    badgeGranted: true,
    summary:
      'Unlocks Creator Monetization: Workflow Packs, Courses, Custom Affiliate Overrides, and Tip Jar.',
  },
  4: {
    level: 4,
    title: 'Auteur',
    shortLabel: 'Auteur',
    badgeGranted: true,
    summary:
      'Distinguished Maker: Custom channel domain slot, Showcase priority, and Production House Hiring Roster eligibility.',
  },
  5: {
    level: 5,
    title: 'Master',
    shortLabel: 'Master',
    badgeGranted: true,
    summary:
      'Guild Pinnacle Seal: Founding/curated prestige, top Althing · Commercial Hiring placement, and anthology curation privileges.',
  },
};

export interface ProfileClassMeta {
  id: ProfileClass;
  label: string;
  tagline: string;
  description: string;
}

export const PROFILE_CLASS_META: Record<ProfileClass, ProfileClassMeta> = {
  collector: {
    id: 'collector',
    label: 'Collector',
    tagline: 'Archive Member & Reader',
    description:
      'Curates personal Vault shelves, bookmarks series, rates works, and can publish starter playlists in Beginner Forge.',
  },
  patron: {
    id: 'patron',
    label: 'Patron',
    tagline: 'Benefactor & Production Supporter',
    description:
      'Supports independent AI & synthetic cinema makers with priority showcase recognition and Patron crediting.',
  },
  maker: {
    id: 'maker',
    label: 'Maker',
    tagline: 'Director & Show Bible Author',
    description:
      'Advances from Level 1 Apprentice to Level 5 Master across serialized filmmaking, provenance documentation, and Althing · Commercial Hiring placement.',
  },
};

export const MAKER_LEVEL_NUMBERS: MakerLevel[] = [1, 2, 3, 4, 5];

export function isMakerCriteriaEnforced(): boolean {
  return process.env.ENFORCE_MAKER_CRITERIA === 'true';
}

export function clampMakerLevel(value: unknown): MakerLevel {
  const num = Number(value);
  if (num >= 5) return 5;
  if (num >= 4) return 4;
  if (num >= 3) return 3;
  if (num >= 2) return 2;
  return 1;
}

export interface AlthingEligibilityInput {
  profileClass?: ProfileClass | string | null;
  makerLevel?: MakerLevel | number | null;
  creatorTier?: string | null;
  studioBridgeEligible?: boolean | null;
  isCurator?: boolean | null;
}

export function isAlthingEligible({
  profileClass,
  makerLevel,
  creatorTier,
  studioBridgeEligible,
  isCurator,
}: AlthingEligibilityInput): boolean {
  if (Boolean(isCurator)) return true;
  if (studioBridgeEligible === true) return true;
  if (typeof makerLevel === 'number' && makerLevel >= 4 && profileClass !== 'collector' && profileClass !== 'patron') {
    return true;
  }
  if (
    creatorTier === 'founding_15' ||
    creatorTier === 'pro_auteur' ||
    creatorTier === 'studio'
  ) {
    return true;
  }
  return false;
}

export interface LocalGpuDispatchInput {
  makerLevel?: MakerLevel | number | null;
  isCurator?: boolean | null;
}

export function canDispatchLocalGpu({
  makerLevel,
  isCurator,
}: LocalGpuDispatchInput): boolean {
  if (Boolean(isCurator)) return true;
  return typeof makerLevel === 'number' && makerLevel >= 4;
}

export interface NormalizedCreatorClassState {
  profile_class: ProfileClass;
  maker_level: MakerLevel;
  maker_badge_active: boolean;
  maker_criteria_exempt: boolean;
  studio_bridge_eligible: boolean;
}

/**
 * Safely derives normalized class & badge state for any Creator / CreatorSummary row,
 * falling back gracefully from legacy `tier` / `is_claimed` fields if migration 0003 is not yet applied.
 */
export function normalizeCreatorClassState(
  creator: (Partial<Creator> & Partial<CreatorSummary>) | null | undefined
): NormalizedCreatorClassState {
  if (!creator) {
    return {
      profile_class: 'collector',
      maker_level: 1,
      maker_badge_active: false,
      maker_criteria_exempt: false,
      studio_bridge_eligible: false,
    };
  }

  const hasExplicitClass =
    creator.profile_class === 'collector' ||
    creator.profile_class === 'patron' ||
    creator.profile_class === 'maker';

  if (hasExplicitClass) {
    const profile_class: ProfileClass = creator.profile_class!;
    const maker_level = clampMakerLevel(creator.maker_level ?? 1);
    const maker_badge_active =
      profile_class === 'maker'
        ? Boolean(creator.maker_badge_active ?? maker_level >= 2)
        : false;
    return {
      profile_class,
      maker_level,
      maker_badge_active,
      maker_criteria_exempt: Boolean(creator.maker_criteria_exempt),
      studio_bridge_eligible: Boolean(creator.studio_bridge_eligible) || maker_level >= 4,
    };
  }

  // Fallback when Postgres 0003 columns are absent: honor existing founding/pro/studio tiers.
  const tier = creator.tier ?? 'free';
  if (tier === 'founding_15' || tier === 'pro_auteur' || tier === 'studio') {
    const fallbackLevel: MakerLevel = tier === 'studio' ? 4 : tier === 'pro_auteur' ? 3 : 2;
    return {
      profile_class: 'maker',
      maker_level: fallbackLevel,
      maker_badge_active: true,
      maker_criteria_exempt: tier === 'founding_15',
      studio_bridge_eligible: tier === 'studio',
    };
  }

  return {
    profile_class: 'collector',
    maker_level: 1,
    maker_badge_active: false,
    maker_criteria_exempt: false,
    studio_bridge_eligible: false,
  };
}

export interface ForgeCapabilities {
  canUseBeginnerForge: boolean;
  canUseAdvancedForge: boolean;
  canUseMonetization: boolean;
  isStudioBridgeEligible: boolean;
  hasMakerBadge: boolean;
  classLabel: string;
  levelNumber: MakerLevel | null;
  criteriaEnforced: boolean;
}

export function resolveForgeCapabilities(
  creator: (Partial<Creator> & Partial<CreatorSummary>) | null | undefined,
  isCurator: boolean
): ForgeCapabilities {
  const criteriaEnforced = isMakerCriteriaEnforced();
  const normalized = normalizeCreatorClassState(creator);

  if (isCurator) {
    const displayLevel: MakerLevel =
      normalized.profile_class === 'maker' ? normalized.maker_level : 5;
    return {
      canUseBeginnerForge: true,
      canUseAdvancedForge: true,
      canUseMonetization: true,
      isStudioBridgeEligible: true,
      hasMakerBadge: true,
      classLabel: `Curator · ${MAKER_LEVELS[displayLevel].title}`,
      levelNumber: displayLevel,
      criteriaEnforced,
    };
  }

  const isBadgedMaker =
    normalized.profile_class === 'maker' &&
    normalized.maker_badge_active &&
    normalized.maker_level >= 2;

  const classLabel =
    normalized.profile_class === 'maker'
      ? `Maker Lv. ${normalized.maker_level} · ${MAKER_LEVELS[normalized.maker_level].title}`
      : PROFILE_CLASS_META[normalized.profile_class].label;

  return {
    canUseBeginnerForge: true,
    canUseAdvancedForge: isBadgedMaker,
    canUseMonetization: isBadgedMaker && normalized.maker_level >= 3,
    isStudioBridgeEligible:
      normalized.profile_class === 'maker' &&
      (normalized.studio_bridge_eligible || (isBadgedMaker && normalized.maker_level >= 4)),
    hasMakerBadge: isBadgedMaker,
    classLabel,
    levelNumber: normalized.profile_class === 'maker' ? normalized.maker_level : null,
    criteriaEnforced,
  };
}

export const MIGRATION_0003_SQL = `-- 0003_class_system_and_curator_controls.sql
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
  EXECUTE FUNCTION public.prevent_self_privilege_escalation();`;
