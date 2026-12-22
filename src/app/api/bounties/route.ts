import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession, logStaffAudit } from '@/lib/auth/staff-rbac';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { normalizeCreatorClassState } from '@/lib/constants/classes';
import { matchesGenreFilter } from '@/lib/constants/genres';
import { getCachedOpenCanonBounties } from '@/lib/data/queries';
import { computeGuildProgression } from '@/lib/progression/guild-progression';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { Creator, SeriesAspectRatio } from '@/lib/types/database.types';
import type {
  BountyCreatePayload,
  CanonCharacterSeedLock,
} from '@/lib/types/phase4-bounties-maker.types';
import { isSafeExternalHttpUrl, sanitizeHandle, slugifyTitle } from '@/lib/video/providers';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BOUNTY_SLUG_PATTERN = /^[a-z0-9-]{3,90}$/;
const VALID_SERIES_RATIOS = new Set<SeriesAspectRatio>([
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
  'mixed',
]);

function normalizeSeedLocks(raw: unknown): CanonCharacterSeedLock[] {
  if (!Array.isArray(raw)) return [];
  const seeds: CanonCharacterSeedLock[] = [];

  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const record = item as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name.trim().slice(0, 80) : '';
    if (!name) continue;

    const rawSeed = typeof record.seed === 'string' ? record.seed.trim().slice(0, 80) : '';
    const srefCode =
      typeof record.sref_code === 'string' && record.sref_code.trim()
        ? record.sref_code.trim().slice(0, 80)
        : undefined;
    const styleNotes =
      typeof record.style_notes === 'string' && record.style_notes.trim()
        ? record.style_notes.trim().slice(0, 300)
        : undefined;

    seeds.push({
      name,
      seed: rawSeed || 'open',
      ...(srefCode ? { sref_code: srefCode } : {}),
      ...(styleNotes ? { style_notes: styleNotes } : {}),
    });

    if (seeds.length >= 12) break;
  }

  return seeds;
}

async function ensureCuratorCreatorRow(params: {
  userId: string;
  userEmail: string | null | undefined;
  userMetadata: Record<string, unknown> | undefined;
}): Promise<{ creator: Creator | null; error: string | null }> {
  const adminClient = createAdminClient();
  const db = adminClient ?? (await createClient());

  const emailLocal = params.userEmail?.split('@')[0] ?? 'curator';
  let baseHandle = sanitizeHandle(emailLocal);
  if (baseHandle.length < 2) {
    baseHandle = `curator_${params.userId.replace(/-/g, '').slice(0, 6)}`;
  }

  const rawDisplayName =
    (typeof params.userMetadata?.full_name === 'string' && params.userMetadata.full_name.trim()) ||
    (typeof params.userMetadata?.name === 'string' && params.userMetadata.name.trim()) ||
    emailLocal ||
    'FableForge Curator';
  const displayName = rawDisplayName.slice(0, 80);

  const rawAvatar =
    (typeof params.userMetadata?.avatar_url === 'string' && params.userMetadata.avatar_url.trim()) ||
    (typeof params.userMetadata?.picture === 'string' && params.userMetadata.picture.trim()) ||
    null;
  const avatarUrl = rawAvatar && isSafeExternalHttpUrl(rawAvatar) ? rawAvatar : null;

  for (let attempt = 0; attempt < 4; attempt += 1) {
    const suffix = attempt === 0 ? '' : `_${Math.random().toString(36).slice(2, 6)}`;
    const candidateHandle = `${baseHandle.slice(0, 32 - suffix.length)}${suffix}`;

    const basePayload = {
      auth_user_id: params.userId,
      handle: candidateHandle,
      display_name: displayName,
      avatar_url: avatarUrl,
      is_claimed: true,
    };

    const privilegedPayload = adminClient
      ? {
          ...basePayload,
          profile_class: 'maker',
          maker_level: 5,
          maker_badge_active: true,
          studio_bridge_eligible: true,
        }
      : {
          ...basePayload,
          profile_class: 'maker',
          maker_level: 1,
          maker_badge_active: false,
        };

    let { data: inserted, error: insertError } = await db
      .from('creators')
      .insert(privilegedPayload)
      .select('*')
      .single();

    if (insertError && isMissingSchemaError(insertError)) {
      const fallbackRes = await db
        .from('creators')
        .insert(basePayload)
        .select('*')
        .single();
      inserted = fallbackRes.data;
      insertError = fallbackRes.error;
    }

    if (!insertError && inserted) {
      return { creator: inserted as Creator, error: null };
    }

    if (insertError?.code === '23505') {
      const { data: existing } = await db
        .from('creators')
        .select('*')
        .eq('auth_user_id', params.userId)
        .maybeSingle();
      if (existing) {
        return { creator: existing as Creator, error: null };
      }
      continue;
    }

    return {
      creator: null,
      error: getReadableSupabaseError(insertError, 'Unable to initialize Curator host profile.'),
    };
  }

  return { creator: null, error: 'Unable to reserve a unique handle for your host profile.' };
}

export async function GET(request: NextRequest) {
  const { bounties, schema0004Applied } = await getCachedOpenCanonBounties();
  const params = request.nextUrl.searchParams;

  const statusParam = params.get('status')?.trim().toLowerCase() ?? 'all';
  const genreParam = params.get('genre')?.trim() ?? 'All';
  const aspectRatioParam = params.get('aspectRatio')?.trim() ?? 'All';

  const filtered = bounties.filter((bounty) => {
    if (statusParam && statusParam !== 'all') {
      if (statusParam === 'canonized') {
        if (bounty.status !== 'closed' && bounty.acceptedCount === 0) return false;
      } else if (bounty.status !== statusParam) {
        return false;
      }
    }

    if (genreParam && genreParam.toLowerCase() !== 'all') {
      if (!matchesGenreFilter([bounty.genre_tag], genreParam)) {
        return false;
      }
    }

    if (aspectRatioParam && aspectRatioParam.toLowerCase() !== 'all') {
      if (bounty.required_aspect_ratio !== aspectRatioParam) {
        return false;
      }
    }

    return true;
  });

  return NextResponse.json({
    bounties: filtered,
    schema0004Applied,
  });
}

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required to launch a bounty.' }, { status: 401 });
  }

  let body: Partial<BountyCreatePayload>;
  try {
    const raw = (await request.json()) as unknown;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
    }
    body = raw as Partial<BountyCreatePayload>;
  } catch (err) {
    console.warn('[api/bounties POST] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const staffSession = await getStaffSession();
  const isStaffBountyManager = hasCapability(staffSession, 'guild:bounties');

  const { data: creatorRow, error: creatorLookupError } = await supabase
    .from('creators')
    .select('*')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (creatorLookupError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(creatorLookupError, 'Unable to verify Maker profile.') },
      { status: 400 }
    );
  }

  let hostCreator = (creatorRow as Creator | null) ?? null;
  const normalizedClass = normalizeCreatorClassState(hostCreator);
  let canHost =
    isStaffBountyManager ||
    (normalizedClass.profile_class === 'maker' &&
      normalizedClass.maker_badge_active &&
      normalizedClass.maker_level >= 4);

  if (
    !canHost &&
    hostCreator &&
    normalizedClass.profile_class === 'maker' &&
    normalizedClass.maker_badge_active
  ) {
    const { data: sRows } = await supabase
      .from('series')
      .select(
        'id, usco_human_authorship_verified, endorsement_consistency, endorsement_lore, endorsement_sound'
      )
      .eq('creator_id', hostCreator.id);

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
        .eq('submitter_user_id', user.id),
    ]);

    const bountySubs =
      subRes.error && isMissingSchemaError(subRes.error) ? [] : (subRes.data ?? []);
    const showBibleCount = new Set(
      ((bibleRes.data ?? []) as Array<{ series_id: string }>).map((b) => b.series_id)
    ).size;

    const progression = computeGuildProgression({
      creator: hostCreator,
      seriesCount: (sRows ?? []).length,
      episodeCount: epRes.count ?? 0,
      showBibleCount,
      uscoVerifiedCount,
      totalEndorsements,
      bountySubmissionsCount: bountySubs.length,
      acceptedCanonCount: bountySubs.filter(
        (s) => (s as { status?: string }).status === 'accepted_canon'
      ).length,
      isCurator: isStaffBountyManager,
    });

    canHost = progression.canHostCanonBounties;
  }

  if (!canHost) {
    return NextResponse.json(
      {
        error:
          'Launching Open-Canon Bounties requires Maker Lv. 4 (Auteur) with an active Maker Badge, or Curator privileges.',
      },
      { status: 403 }
    );
  }

  if (!hostCreator && isStaffBountyManager) {
    const ensured = await ensureCuratorCreatorRow({
      userId: user.id,
      userEmail: user.email,
      userMetadata: user.user_metadata,
    });
    if (!ensured.creator) {
      return NextResponse.json(
        { error: ensured.error ?? 'Unable to create Curator host channel.' },
        { status: 500 }
      );
    }
    hostCreator = ensured.creator;
  }

  if (!hostCreator) {
    return NextResponse.json(
      { error: 'Please complete your Maker channel setup in Forge before launching a bounty.' },
      { status: 403 }
    );
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length < 4 || title.length > 140) {
    return NextResponse.json(
      { error: 'Bounty title must be between 4 and 140 characters.' },
      { status: 400 }
    );
  }

  const explicitSlug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
  const slug = explicitSlug || slugifyTitle(title);
  if (!BOUNTY_SLUG_PATTERN.test(slug)) {
    return NextResponse.json(
      {
        error:
          'Bounty slug must be 3–90 lowercase letters, numbers, or hyphens (e.g. sector-9-vignette).',
      },
      { status: 400 }
    );
  }

  const promptBrief = typeof body.prompt_brief === 'string' ? body.prompt_brief.trim() : '';
  if (promptBrief.length < 12 || promptBrief.length > 4000) {
    return NextResponse.json(
      { error: 'Prompt brief must be between 12 and 4,000 characters.' },
      { status: 400 }
    );
  }

  const worldRulesMarkdown =
    typeof body.world_rules_markdown === 'string'
      ? body.world_rules_markdown.trim().slice(0, 8000)
      : '';

  const requiredAspectRatio: SeriesAspectRatio =
    typeof body.required_aspect_ratio === 'string' &&
    VALID_SERIES_RATIOS.has(body.required_aspect_ratio as SeriesAspectRatio)
      ? (body.required_aspect_ratio as SeriesAspectRatio)
      : '16:9';

  if (
    typeof body.required_aspect_ratio === 'string' &&
    !VALID_SERIES_RATIOS.has(body.required_aspect_ratio as SeriesAspectRatio)
  ) {
    return NextResponse.json(
      { error: 'Unsupported required_aspect_ratio value.' },
      { status: 400 }
    );
  }

  const genreTag = typeof body.genre_tag === 'string' ? body.genre_tag.trim() : '';
  if (genreTag.length < 2 || genreTag.length > 60) {
    return NextResponse.json(
      { error: 'Select a valid genre tag (2–60 characters).' },
      { status: 400 }
    );
  }

  const targetDurationSeconds =
    typeof body.target_duration_seconds === 'number' &&
    Number.isFinite(body.target_duration_seconds)
      ? Math.round(body.target_duration_seconds)
      : Number.NaN;

  if (
    !Number.isInteger(targetDurationSeconds) ||
    targetDurationSeconds < 10 ||
    targetDurationSeconds > 600
  ) {
    return NextResponse.json(
      { error: 'target_duration_seconds must be an integer between 10 and 600 seconds.' },
      { status: 400 }
    );
  }

  const xpReward =
    body.xp_reward === undefined
      ? 120
      : typeof body.xp_reward === 'number' && Number.isFinite(body.xp_reward)
        ? Math.round(body.xp_reward)
        : Number.NaN;

  if (!Number.isInteger(xpReward) || xpReward < 25 || xpReward > 1000) {
    return NextResponse.json(
      { error: 'xp_reward must be an integer between 25 and 1,000.' },
      { status: 400 }
    );
  }

  const grantsArtisanBadge =
    typeof body.grants_artisan_badge === 'boolean' ? body.grants_artisan_badge : true;

  let deadlineAt: string | null = null;
  if (typeof body.deadline_at === 'string' && body.deadline_at.trim()) {
    const parsedTime = Date.parse(body.deadline_at.trim());
    if (Number.isNaN(parsedTime)) {
      return NextResponse.json({ error: 'deadline_at must be a valid date string.' }, { status: 400 });
    }
    deadlineAt = new Date(parsedTime).toISOString();
  }

  const adminClient = createAdminClient();
  const db = isStaffBountyManager && adminClient ? adminClient : supabase;

  let seriesId: string | null = null;
  if (typeof body.series_id === 'string' && body.series_id.trim()) {
    const candidateSeriesId = body.series_id.trim();
    if (!UUID_PATTERN.test(candidateSeriesId)) {
      return NextResponse.json({ error: 'Invalid parent series_id format.' }, { status: 400 });
    }

    const { data: targetSeries, error: seriesLookupError } = await db
      .from('series')
      .select('id, creator_id')
      .eq('id', candidateSeriesId)
      .maybeSingle();

    if (seriesLookupError || !targetSeries) {
      return NextResponse.json(
        { error: 'Attached parent series could not be found.' },
        { status: 400 }
      );
    }

    if (!isStaffBountyManager && targetSeries.creator_id !== hostCreator.id) {
      return NextResponse.json(
        { error: 'You may only attach your own series as the parent canon universe.' },
        { status: 403 }
      );
    }

    seriesId = targetSeries.id;
  }

  const lockedCharacterSeeds = normalizeSeedLocks(body.locked_character_seeds);

  const { data: inserted, error: insertError } = await db
    .from('canon_bounties')
    .insert({
      slug,
      host_creator_id: hostCreator.id,
      series_id: seriesId,
      title,
      prompt_brief: promptBrief,
      world_rules_markdown: worldRulesMarkdown,
      locked_character_seeds: lockedCharacterSeeds,
      required_aspect_ratio: requiredAspectRatio,
      genre_tag: genreTag,
      target_duration_seconds: targetDurationSeconds,
      xp_reward: xpReward,
      grants_artisan_badge: grantsArtisanBadge,
      status: 'open',
      deadline_at: deadlineAt,
    })
    .select('*')
    .single();

  if (insertError) {
    if (isMissingSchemaError(insertError)) {
      return NextResponse.json(
        {
          error: 'Apply migration 0004 in Supabase SQL Editor to publish new bounties.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    if (insertError.code === '23505') {
      return NextResponse.json(
        { error: `A bounty with slug "${slug}" already exists. Try a different slug.` },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(insertError, 'Unable to launch Open-Canon Bounty.') },
      { status: 400 }
    );
  }

  if (isStaffBountyManager && adminClient) {
    await logStaffAudit(
      staffSession,
      {
        capabilityUsed: 'guild:bounties',
        action: 'guild.create_bounty',
        targetType: 'canon_bounty',
        targetId: inserted.id,
        metadata: {
          slug: inserted.slug,
          hostCreatorId: hostCreator.id,
        },
      },
      adminClient
    );
  }

  try {
    revalidateCatalogTags([CACHE_TAGS.BOUNTIES, CACHE_TAGS.EXPLORE]);
    revalidatePath('/bounties');
    revalidatePath(`/bounties/${inserted.slug}`);
  } catch (err) {
    console.warn('[api/bounties POST] revalidate warning:', err);
  }

  return NextResponse.json({ bounty: inserted }, { status: 201 });
}
