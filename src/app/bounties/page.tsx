import type { Metadata } from 'next';
import { normalizeCreatorClassState } from '@/lib/constants/classes';
import { normalizeGenreParam } from '@/lib/constants/genres';
import { getCachedOpenCanonBounties, getCurrentUserContext } from '@/lib/data/queries';
import { computeGuildProgression } from '@/lib/progression/guild-progression';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient } from '@/lib/supabase/server';
import {
  BountyArenaDirectory,
  type BountyHostSeriesOption,
} from '@/components/bounties/BountyArenaDirectory';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Open-Canon Bounties & Apprentice Trials',
  description:
    'Lv. 1 Apprentices direct 30–90s scenes inside locked Auteur & Master universes to earn official anthology canon slots and graduate to Lv. 2 Artisan (Maker Badge).',
};

interface BountiesPageProps {
  searchParams: Promise<{
    hostSeries?: string;
    status?: string;
    genre?: string;
    ratio?: string;
  }>;
}

function normalizeStatusParam(
  raw: string | undefined
): 'all' | 'open' | 'judging' | 'canonized' {
  const lower = raw?.trim().toLowerCase();
  if (lower === 'open' || lower === 'judging' || lower === 'canonized') {
    return lower;
  }
  return 'all';
}

function normalizeRatioParam(raw: string | undefined): string {
  const trimmed = raw?.trim();
  if (
    trimmed === '16:9' ||
    trimmed === '2.35:1' ||
    trimmed === '4:3' ||
    trimmed === '9:16' ||
    trimmed === '1:1'
  ) {
    return trimmed;
  }
  return 'All';
}

export default async function BountiesPage({ searchParams }: BountiesPageProps) {
  const [params, catalog, userCtx] = await Promise.all([
    searchParams,
    getCachedOpenCanonBounties(),
    getCurrentUserContext(),
  ]);

  const normalizedClass = normalizeCreatorClassState(userCtx.creator);
  let canHostCanonBounties =
    Boolean(userCtx.user) &&
    (userCtx.isCurator ||
      (normalizedClass.profile_class === 'maker' &&
        normalizedClass.maker_badge_active &&
        normalizedClass.maker_level >= 4));

  if (
    !canHostCanonBounties &&
    userCtx.isConfigured &&
    userCtx.user &&
    userCtx.creator &&
    normalizedClass.profile_class === 'maker' &&
    normalizedClass.maker_badge_active
  ) {
    try {
      const supabase = await createClient();
      const { data: sRows } = await supabase
        .from('series')
        .select(
          'id, usco_human_authorship_verified, endorsement_consistency, endorsement_lore, endorsement_sound'
        )
        .eq('creator_id', userCtx.creator.id);

      const seriesIds = (sRows ?? []).map((r) => (r as { id: string }).id);
      const uscoVerifiedCount = (sRows ?? []).filter(
        (r) => (r as { usco_human_authorship_verified?: boolean }).usco_human_authorship_verified
      ).length;
      const totalEndorsements = (sRows ?? []).reduce((sum, r) => {
        const row = r as {
          endorsement_consistency?: number;
          endorsement_lore?: number;
          endorsement_sound?: number;
        };
        return (
          sum +
          Number(row.endorsement_consistency ?? 0) +
          Number(row.endorsement_lore ?? 0) +
          Number(row.endorsement_sound ?? 0)
        );
      }, 0);

      const [epRes, bibleRes, subRes] = await Promise.all([
        seriesIds.length > 0
          ? supabase
              .from('episodes')
              .select('id', { count: 'exact', head: true })
              .in('series_id', seriesIds)
          : Promise.resolve({ count: 0, error: null }),
        seriesIds.length > 0
          ? supabase.from('show_bibles').select('series_id').in('series_id', seriesIds)
          : Promise.resolve({ data: [], error: null }),
        supabase
          .from('canon_bounty_submissions')
          .select('id, status')
          .eq('submitter_user_id', userCtx.user.id),
      ]);

      const bountySubs =
        subRes.error && isMissingSchemaError(subRes.error) ? [] : (subRes.data ?? []);
      const showBibleCount = new Set(
        ((bibleRes.data ?? []) as Array<{ series_id: string }>).map((b) => b.series_id)
      ).size;

      const progression = computeGuildProgression({
        creator: userCtx.creator,
        seriesCount: (sRows ?? []).length,
        episodeCount: epRes.count ?? 0,
        showBibleCount,
        uscoVerifiedCount,
        totalEndorsements,
        bountySubmissionsCount: bountySubs.length,
        acceptedCanonCount: bountySubs.filter(
          (s) => (s as { status?: string }).status === 'accepted_canon'
        ).length,
        isCurator: userCtx.isCurator,
      });

      canHostCanonBounties = progression.canHostCanonBounties;
    } catch (err) {
      console.warn('[BountiesPage] progression check warning:', err);
    }
  }

  let hostSeriesOptions: BountyHostSeriesOption[] = [];

  if (userCtx.isConfigured && userCtx.user && canHostCanonBounties) {
    try {
      const db =
        (userCtx.isCurator ? createAdminClient() : null) ?? (await createClient());

      let seriesQuery = db
        .from('series')
        .select('id, slug, title, format_type, primary_aspect_ratio, cover_poster_url')
        .eq('is_published', true)
        .order('created_at', { ascending: false })
        .limit(50);

      if (!userCtx.isCurator && userCtx.creator) {
        seriesQuery = seriesQuery.eq('creator_id', userCtx.creator.id);
      }

      const { data: seriesRows, error: seriesError } = await seriesQuery;
      if (seriesError) {
        console.warn('[BountiesPage] host series lookup warning:', seriesError.message);
      } else {
        hostSeriesOptions = (seriesRows ?? []) as BountyHostSeriesOption[];
      }
    } catch (err) {
      console.warn('[BountiesPage] unexpected host series fallback:', err);
    }
  }

  return (
    <BountyArenaDirectory
      initialBounties={catalog.bounties}
      schema0004Applied={catalog.schema0004Applied}
      isAuthenticated={Boolean(userCtx.user)}
      isCurator={userCtx.isCurator}
      makerLevel={userCtx.user ? normalizedClass.maker_level : null}
      canHostCanonBounties={canHostCanonBounties}
      hostSeriesOptions={hostSeriesOptions}
      initialHostSeriesSlug={params.hostSeries?.trim() ?? ''}
      initialStatusFilter={normalizeStatusParam(params.status)}
      initialGenreFilter={normalizeGenreParam(params.genre)}
      initialAspectRatioFilter={normalizeRatioParam(params.ratio)}
    />
  );
}
