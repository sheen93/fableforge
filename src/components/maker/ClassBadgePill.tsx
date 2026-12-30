import { Award, BookmarkCheck, Clapperboard, Crown, ShieldCheck } from 'lucide-react';
import {
  MAKER_LEVELS,
  normalizeCreatorClassState,
  type MakerLevel,
  type ProfileClass,
} from '@/lib/constants/classes';
import type { Creator, CreatorSummary } from '@/lib/types/database.types';

interface ClassBadgePillProps {
  creator?: (Partial<Creator> & Partial<CreatorSummary>) | null;
  profileClass?: ProfileClass;
  makerLevel?: MakerLevel | number | null;
  makerBadgeActive?: boolean | null;
  isCurator?: boolean;
  size?: 'sm' | 'md';
  showLevelNumber?: boolean;
}

export function ClassBadgePill({
  creator,
  profileClass,
  makerLevel,
  makerBadgeActive,
  isCurator = false,
  size = 'sm',
  showLevelNumber = true,
}: ClassBadgePillProps) {
  const paddingClass =
    size === 'md' ? 'px-3 py-1 text-xs' : 'px-2.5 py-0.5 text-[11px]';
  const iconClass = size === 'md' ? 'h-3.5 w-3.5' : 'h-3 w-3';

  if (isCurator) {
    return (
      <span
        title="Curator — Platform moderator and editorial reviewer."
        className={`inline-flex items-center gap-1 rounded-full border border-[#191817] bg-[#191817] font-semibold tracking-wide text-[#FAF9F6] ${paddingClass}`}
      >
        <ShieldCheck className={iconClass} aria-hidden="true" />
        <span>Curator</span>
      </span>
    );
  }

  // When creator is absent and makerLevel is unknown for a Maker, show a neutral Maker pill
  // instead of downgrading Lv. 2–5 directors to "Apprentice".
  if (!creator && profileClass === 'maker' && (makerLevel === null || makerLevel === undefined)) {
    return (
      <span
        title="Maker — Director & Show Bible Author on FableForge."
        className={`inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] font-medium text-[#191817] ${paddingClass}`}
      >
        <Clapperboard className={iconClass} aria-hidden="true" />
        <span>Maker</span>
      </span>
    );
  }

  const normalized = creator
    ? normalizeCreatorClassState(creator)
    : {
        profile_class: profileClass ?? 'collector',
        maker_level: ((makerLevel ?? 1) >= 5
          ? 5
          : (makerLevel ?? 1) >= 4
            ? 4
            : (makerLevel ?? 1) >= 3
              ? 3
              : (makerLevel ?? 1) >= 2
                ? 2
                : 1) as MakerLevel,
        maker_badge_active: Boolean(
          (profileClass ?? 'collector') === 'maker' &&
            (makerBadgeActive ?? (makerLevel ?? 1) >= 2)
        ),
        maker_criteria_exempt: false,
        studio_bridge_eligible: false,
      };

  if (normalized.profile_class === 'patron') {
    return (
      <span
        title="Patron — Benefactor supporting independent synthetic cinema makers."
        className={`inline-flex items-center gap-1 rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] font-semibold text-[#A63A22] ${paddingClass}`}
      >
        <Crown className={iconClass} aria-hidden="true" />
        <span>Patron</span>
      </span>
    );
  }

  if (normalized.profile_class === 'maker') {
    const levelMeta = MAKER_LEVELS[normalized.maker_level];
    const levelTitle = `Maker Lv. ${levelMeta.level} · ${levelMeta.title} — ${levelMeta.summary}`;
    if (normalized.maker_badge_active && normalized.maker_level >= 2) {
      return (
        <span
          title={levelTitle}
          className={`inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] font-semibold text-[#3B6E5C] tabular-nums ${paddingClass}`}
        >
          <Award className={iconClass} aria-hidden="true" />
          <span>
            {showLevelNumber
              ? `Maker Lv. ${levelMeta.level} · ${levelMeta.title}`
              : `Maker · ${levelMeta.title}`}
          </span>
        </span>
      );
    }

    return (
      <span
        title={levelTitle}
        className={`inline-flex items-center gap-1 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] font-medium text-[#191817] tabular-nums ${paddingClass}`}
      >
        <Clapperboard className={iconClass} aria-hidden="true" />
        <span>
          {showLevelNumber ? `Maker Lv. 1 · ${levelMeta.title}` : levelMeta.title}
        </span>
      </span>
    );
  }

  return (
    <span
      title="Collector — Curates personal Vault shelves, saves Show Bibles, and rates films."
      className={`inline-flex items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] font-medium text-[#57534E] ${paddingClass}`}
    >
      <BookmarkCheck className={iconClass} aria-hidden="true" />
      <span>Collector</span>
    </span>
  );
}
