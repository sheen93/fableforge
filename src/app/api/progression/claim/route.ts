import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { clampMakerLevel, normalizeCreatorClassState } from '@/lib/constants/classes';
import { computeGuildProgression } from '@/lib/progression/guild-progression';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { Creator } from '@/lib/types/database.types';

interface SeriesProgressionRow {
  id: string;
  usco_human_authorship_verified: boolean;
  endorsement_consistency: number;
  endorsement_lore: number;
  endorsement_sound: number;
}

export async function POST() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const isCurator = isUserAdmin(user.email ?? null);
  const adminClient = createAdminClient();
  const readClient = adminClient ?? supabase;

  const { data: creatorRow, error: creatorError } = await readClient
    .from('creators')
    .select('*')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (creatorError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(creatorError, 'Unable to load creator record.') },
      { status: 400 }
    );
  }

  const creator = (creatorRow as Creator | null) ?? null;

  let seriesCount = 0;
  let episodeCount = 0;
  let showBibleCount = 0;
  let uscoVerifiedCount = 0;
  let totalEndorsements = 0;

  if (creator) {
    const { data: seriesData, error: seriesError } = await readClient
      .from('series')
      .select(
        'id, usco_human_authorship_verified, endorsement_consistency, endorsement_lore, endorsement_sound'
      )
      .eq('creator_id', creator.id);

    if (seriesError) {
      return NextResponse.json(
        { error: getReadableSupabaseError(seriesError, 'Unable to compute series XP.') },
        { status: 400 }
      );
    }

    const seriesRows = (seriesData ?? []) as SeriesProgressionRow[];
    seriesCount = seriesRows.length;
    const seriesIds = seriesRows.map((row) => row.id);

    for (const row of seriesRows) {
      if (row.usco_human_authorship_verified) {
        uscoVerifiedCount += 1;
      }
      totalEndorsements +=
        Math.max(0, Number(row.endorsement_consistency ?? 0)) +
        Math.max(0, Number(row.endorsement_lore ?? 0)) +
        Math.max(0, Number(row.endorsement_sound ?? 0));
    }

    if (seriesIds.length > 0) {
      const [episodesRes, biblesRes] = await Promise.all([
        readClient
          .from('episodes')
          .select('id', { count: 'exact', head: true })
          .in('series_id', seriesIds),
        readClient.from('show_bibles').select('series_id').in('series_id', seriesIds),
      ]);

      if (!episodesRes.error && typeof episodesRes.count === 'number') {
        episodeCount = episodesRes.count;
      }

      if (!biblesRes.error && Array.isArray(biblesRes.data)) {
        const distinctSeriesWithBible = new Set(
          (biblesRes.data as Array<{ series_id: string }>).map((b) => b.series_id)
        );
        showBibleCount = distinctSeriesWithBible.size;
      }
    }
  }

  let bountySubmissionsCount = 0;
  let acceptedCanonCount = 0;

  const { data: bountySubsData, error: bountySubsError } = await readClient
    .from('canon_bounty_submissions')
    .select('id, status')
    .eq('submitter_user_id', user.id);

  if (bountySubsError) {
    if (!isMissingSchemaError(bountySubsError)) {
      console.warn('[api/progression/claim POST] bounty submissions lookup warning:', bountySubsError.message);
    }
  } else if (Array.isArray(bountySubsData)) {
    bountySubmissionsCount = bountySubsData.length;
    acceptedCanonCount = bountySubsData.filter(
      (sub) => (sub as { status?: string }).status === 'accepted_canon'
    ).length;
  }

  const counts = {
    seriesCount,
    episodeCount,
    showBibleCount,
    uscoVerifiedCount,
    totalEndorsements,
    bountySubmissionsCount,
    acceptedCanonCount,
    isCurator,
  };

  const progression = computeGuildProgression({
    creator,
    ...counts,
  });

  if (!progression.eligibleForAutoLevelUp) {
    return NextResponse.json({
      ok: true,
      claimed: false,
      message: isCurator
        ? 'Curator authority already grants Pinnacle Master standing.'
        : 'You are up to date with your earned Guild level. Complete the next milestone to advance.',
      progression,
    });
  }

  if (!creator) {
    return NextResponse.json(
      {
        error: 'Set up your Maker channel in Forge before claiming Guild level upgrades.',
        progression,
      },
      { status: 400 }
    );
  }

  if (!adminClient) {
    return NextResponse.json(
      {
        error:
          'Guild progression promotion requires SUPABASE_SERVICE_ROLE_KEY configuration on the server.',
        progression,
      },
      { status: 503 }
    );
  }

  // Cap automatic self-claim promotions at Lv. 4 (Lv. 5 Master is reserved for Curator appointment)
  const targetLevel = clampMakerLevel(Math.min(4, progression.earnedLevelFromXp));
  const previousLevel = normalizeCreatorClassState(creator).maker_level;
  const nowIso = new Date().toISOString();

  const { data: updatedCreator, error: updateError } = await adminClient
    .from('creators')
    .update({
      profile_class: 'maker',
      maker_level: targetLevel,
      maker_badge_active: targetLevel >= 2,
      studio_bridge_eligible: targetLevel >= 4 ? true : Boolean(creator.studio_bridge_eligible),
      last_maker_activity_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', creator.id)
    .select('*')
    .single();

  if (updateError) {
    if (isMissingSchemaError(updateError)) {
      return NextResponse.json(
        {
          error:
            'Apply migration 0003_class_system_and_curator_controls.sql in Supabase SQL Editor to claim Maker class promotions.',
          migrationRequired: true,
          progression,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        error: getReadableSupabaseError(updateError, 'Unable to update Maker class progression.'),
        progression,
      },
      { status: 400 }
    );
  }

  const updatedProgression = computeGuildProgression({
    creator: updatedCreator as Creator,
    ...counts,
  });

  try {
    revalidateCatalogTags([
      CACHE_TAGS.CREATORS,
      CACHE_TAGS.FEED,
      CACHE_TAGS.EXPLORE,
      CACHE_TAGS.BOUNTIES,
    ]);
    revalidatePath('/maker');
    revalidatePath('/forge');
    revalidatePath('/bounties');
    if (updatedCreator?.handle) {
      revalidatePath(`/creator/${updatedCreator.handle}`);
    }
  } catch (err) {
    console.warn('[api/progression/claim POST] revalidate warning:', err);
  }

  return NextResponse.json({
    ok: true,
    claimed: true,
    previousLevel,
    newLevel: targetLevel,
    creator: updatedCreator,
    progression: updatedProgression,
  });
}
