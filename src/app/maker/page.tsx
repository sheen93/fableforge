import type { Metadata } from 'next';
import {
  isMakerCriteriaEnforced,
  normalizeCreatorClassState,
} from '@/lib/constants/classes';
import { getCurrentUserContext } from '@/lib/data/queries';
import { createClient } from '@/lib/supabase/server';
import type { MakerPassportViewModel } from '@/lib/types/phase3-class-curator.types';
import { MakerPassportView } from '@/components/maker/MakerPassportView';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Maker Passport & Class Progression',
  description:
    'Inspect your FableForge identity class (Collector, Patron, or 5-Level Maker), Guild progression ladder, Forge capabilities, and Studio Bridge eligibility.',
};

export default async function MakerPassportPage() {
  const { isConfigured, user, creator, isCurator } = await getCurrentUserContext();

  let seriesCount = 0;

  if (isConfigured && user && creator) {
    try {
      const supabase = await createClient();
      const { count, error } = await supabase
        .from('series')
        .select('id', { count: 'exact', head: true })
        .eq('creator_id', creator.id)
        .eq('is_published', true);

      if (error) {
        console.warn('[MakerPassportPage] series count warning:', error.message);
      } else if (typeof count === 'number') {
        seriesCount = count;
      }
    } catch (err) {
      console.warn('[MakerPassportPage] series count fallback:', err);
    }
  }

  const normalized = normalizeCreatorClassState(creator);

  const passport: MakerPassportViewModel = {
    isConfigured,
    isAuthenticated: Boolean(user),
    isCurator,
    criteriaEnforced: isMakerCriteriaEnforced(),
    userEmail: user?.email ?? null,
    creatorHandle: creator?.handle ?? null,
    creatorDisplayName: creator?.display_name ?? null,
    avatarUrl: creator?.avatar_url ?? null,
    profileClass: normalized.profile_class,
    makerLevel: normalized.maker_level,
    makerBadgeActive: normalized.maker_badge_active,
    makerCriteriaExempt: normalized.maker_criteria_exempt,
    studioBridgeEligible: normalized.studio_bridge_eligible,
    seriesCount,
  };

  return <MakerPassportView passport={passport} />;
}
