import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession, logStaffAudit } from '@/lib/auth/staff-rbac';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { clampMakerLevel, type MakerLevel } from '@/lib/constants/classes';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { CanonBountySubmissionStatus } from '@/lib/types/phase4-bounties-maker.types';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_REVIEW_STATUSES = new Set<CanonBountySubmissionStatus>([
  'shortlisted',
  'accepted_canon',
  'archived',
]);

interface ReviewRequestBody {
  submissionId?: unknown;
  status?: unknown;
  feedbackNotes?: unknown;
  feedback_notes?: unknown;
  appendAsEpisode?: unknown;
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  const { id } = await context.params;
  const bountyId = id.trim();
  if (!UUID_PATTERN.test(bountyId)) {
    return NextResponse.json({ error: 'Invalid bounty ID format.' }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  let body: ReviewRequestBody;
  try {
    const raw = (await request.json()) as unknown;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
    }
    body = raw as ReviewRequestBody;
  } catch (err) {
    console.warn('[api/bounties/[id]/review POST] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const submissionId = typeof body.submissionId === 'string' ? body.submissionId.trim() : '';
  if (!UUID_PATTERN.test(submissionId)) {
    return NextResponse.json({ error: 'Valid submissionId is required.' }, { status: 400 });
  }

  const nextStatus = typeof body.status === 'string' ? body.status.trim() : '';
  if (!VALID_REVIEW_STATUSES.has(nextStatus as CanonBountySubmissionStatus)) {
    return NextResponse.json(
      { error: 'Status must be one of shortlisted, accepted_canon, or archived.' },
      { status: 400 }
    );
  }

  const rawFeedback = body.feedback_notes !== undefined ? body.feedback_notes : body.feedbackNotes;
  let feedbackNotes: string | null | undefined;
  if (rawFeedback === null) {
    feedbackNotes = null;
  } else if (typeof rawFeedback === 'string') {
    const trimmed = rawFeedback.trim().slice(0, 2000);
    feedbackNotes = trimmed.length > 0 ? trimmed : null;
  }

  const appendAsEpisode = Boolean(body.appendAsEpisode);

  const staffSession = await getStaffSession();
  const isStaffBountyManager = hasCapability(staffSession, 'guild:bounties');
  const adminClient = createAdminClient();
  const db = adminClient ?? supabase;

  const { data: bountyRow, error: bountyError } = await db
    .from('canon_bounties')
    .select('id, slug, title, host_creator_id, series_id, grants_artisan_badge')
    .eq('id', bountyId)
    .maybeSingle();

  if (bountyError) {
    if (isMissingSchemaError(bountyError)) {
      return NextResponse.json(
        {
          error: 'Apply migration 0004 in Supabase SQL Editor to review bounty entries.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(bountyError, 'Unable to load bounty.') },
      { status: 400 }
    );
  }

  if (!bountyRow) {
    return NextResponse.json({ error: 'Open-Canon Bounty not found.' }, { status: 404 });
  }

  const { data: callerCreator } = await supabase
    .from('creators')
    .select('id')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  const isHost = Boolean(callerCreator && callerCreator.id === bountyRow.host_creator_id);
  if (!isHost && !isStaffBountyManager) {
    return NextResponse.json(
      { error: 'Only the bounty host or a Curator can review submissions.' },
      { status: 403 }
    );
  }

  const actingAsStaff = !isHost && isStaffBountyManager;
  if (actingAsStaff && !adminClient) {
    return NextResponse.json(
      { error: 'Administrative database service is temporarily unavailable.' },
      { status: 503 }
    );
  }

  const { data: submissionRow, error: submissionLookupError } = await db
    .from('canon_bounty_submissions')
    .select('*')
    .eq('id', submissionId)
    .eq('bounty_id', bountyId)
    .maybeSingle();

  if (submissionLookupError) {
    if (isMissingSchemaError(submissionLookupError)) {
      return NextResponse.json(
        {
          error: 'Apply migration 0004 in Supabase SQL Editor to review bounty entries.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(submissionLookupError, 'Unable to load submission.') },
      { status: 400 }
    );
  }

  if (!submissionRow) {
    return NextResponse.json(
      { error: 'Submission not found for this bounty.' },
      { status: 404 }
    );
  }

  let promotedEpisodeId: string | null =
    (submissionRow.promoted_episode_id as string | null) ?? null;
  let parentSeriesSlug: string | null = null;
  let submitterHandle: string | null = null;
  let badgePromoted = false;
  let episodeAppended = false;

  if (nextStatus === 'accepted_canon') {
    const { data: submitterCreator } = await db
      .from('creators')
      .select('id, handle, display_name')
      .eq('id', submissionRow.submitter_creator_id)
      .maybeSingle();

    submitterHandle = submitterCreator?.handle ?? null;

    if (appendAsEpisode && bountyRow.series_id && !promotedEpisodeId) {
      const { data: parentSeries } = await db
        .from('series')
        .select('id, slug, creator_id')
        .eq('id', bountyRow.series_id)
        .maybeSingle();

      if (parentSeries) {
        parentSeriesSlug = parentSeries.slug;

        const { data: maxEpRows } = await db
          .from('episodes')
          .select('episode_number')
          .eq('series_id', parentSeries.id)
          .eq('season_number', 1)
          .order('episode_number', { ascending: false })
          .limit(1);

        const nextEpisodeNumber =
          maxEpRows && maxEpRows.length > 0 ? Number(maxEpRows[0].episode_number) + 1 : 1;

        const directorAttrib = submitterHandle
          ? `Open-Canon Episode directed by @${submitterHandle}`
          : 'Open-Canon Anthology Episode';
        const rawNotes =
          typeof submissionRow.director_notes === 'string'
            ? submissionRow.director_notes.trim()
            : '';
        const summary = rawNotes ? `${rawNotes} — ${directorAttrib}` : directorAttrib;

        const thumbnailUrl =
          submissionRow.video_provider === 'youtube' && submissionRow.video_external_id
            ? `https://i.ytimg.com/vi/${encodeURIComponent(
                String(submissionRow.video_external_id)
              )}/hqdefault.jpg`
            : null;

        const { data: insertedEpisode, error: episodeInsertError } = await db
          .from('episodes')
          .insert({
            series_id: parentSeries.id,
            season_number: 1,
            episode_number: nextEpisodeNumber,
            title: String(submissionRow.title),
            summary,
            video_provider: submissionRow.video_provider,
            video_external_id: submissionRow.video_external_id,
            aspect_ratio: submissionRow.aspect_ratio,
            duration_seconds: Number(submissionRow.duration_seconds) || 60,
            thumbnail_url: thumbnailUrl,
            ai_disclosure_label: true,
          })
          .select('id')
          .single();

        if (episodeInsertError) {
          console.error(
            '[api/bounties/[id]/review POST] episode promotion error:',
            episodeInsertError.message
          );
          return NextResponse.json(
            {
              error: getReadableSupabaseError(
                episodeInsertError,
                'Unable to append accepted scene into parent Series.'
              ),
            },
            { status: 400 }
          );
        }

        promotedEpisodeId = insertedEpisode.id;
        episodeAppended = true;
      }
    }

    if (bountyRow.grants_artisan_badge && adminClient) {
      const { data: levelRow, error: levelReadError } = await adminClient
        .from('creators')
        .select('id, maker_level, maker_badge_active')
        .eq('id', submissionRow.submitter_creator_id)
        .maybeSingle();

      if (levelReadError && isMissingSchemaError(levelReadError)) {
        console.warn(
          '[api/bounties/[id]/review POST] skipping Maker badge promotion until migration 0003 is applied.'
        );
      } else if (levelRow) {
        const currentLevel = clampMakerLevel(levelRow.maker_level ?? 1);
        const promotedLevel = Math.max(currentLevel, 2) as MakerLevel;

        const { error: promoteError } = await adminClient
          .from('creators')
          .update({
            profile_class: 'maker',
            maker_level: promotedLevel,
            maker_badge_active: true,
            last_maker_activity_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          })
          .eq('id', submissionRow.submitter_creator_id);

        if (promoteError && isMissingSchemaError(promoteError)) {
          console.warn(
            '[api/bounties/[id]/review POST] pre-0003 state: badge promotion skipped cleanly.'
          );
        } else if (promoteError) {
          console.warn(
            '[api/bounties/[id]/review POST] Maker promotion warning:',
            promoteError.message
          );
        } else {
          badgePromoted = true;
        }
      }
    } else if (bountyRow.grants_artisan_badge && !adminClient) {
      console.warn(
        '[api/bounties/[id]/review POST] Admin client unavailable; submitter can claim Lv. 2 via /api/progression/claim.'
      );
    }
  }

  const submissionUpdate: {
    status: CanonBountySubmissionStatus;
    feedback_notes?: string | null;
    promoted_episode_id?: string | null;
  } = {
    status: nextStatus as CanonBountySubmissionStatus,
  };

  if (feedbackNotes !== undefined) {
    submissionUpdate.feedback_notes = feedbackNotes;
  }
  if (nextStatus === 'accepted_canon' && promotedEpisodeId) {
    submissionUpdate.promoted_episode_id = promotedEpisodeId;
  }

  const { data: updatedSubmission, error: updateError } = await db
    .from('canon_bounty_submissions')
    .update(submissionUpdate)
    .eq('id', submissionId)
    .eq('bounty_id', bountyId)
    .select('*')
    .single();

  if (updateError) {
    if (isMissingSchemaError(updateError)) {
      return NextResponse.json(
        {
          error: 'Apply migration 0004 in Supabase SQL Editor to update submission reviews.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(updateError, 'Unable to update submission review.') },
      { status: 400 }
    );
  }

  if (isStaffBountyManager && adminClient) {
    await logStaffAudit(
      staffSession,
      {
        capabilityUsed: 'guild:bounties',
        action: 'guild.review_bounty_submission',
        targetType: 'canon_bounty_submission',
        targetId: submissionId,
        metadata: {
          bountyId,
          bountySlug: bountyRow.slug,
          status: nextStatus,
          episodeAppended,
          badgePromoted,
          staffOverride: actingAsStaff,
        },
      },
      adminClient
    );
  }

  try {
    revalidateCatalogTags([
      CACHE_TAGS.BOUNTIES,
      CACHE_TAGS.FEED,
      CACHE_TAGS.EXPLORE,
      CACHE_TAGS.SERIES,
      CACHE_TAGS.CREATORS,
    ]);
    revalidatePath('/bounties');
    revalidatePath(`/bounties/${bountyRow.slug}`);
    revalidatePath('/');
    revalidatePath('/explore');
    revalidatePath('/maker');
    if (parentSeriesSlug) {
      revalidatePath(`/series/${parentSeriesSlug}`);
    }
    if (submitterHandle) {
      revalidatePath(`/creator/${submitterHandle}`);
    }
  } catch (err) {
    console.warn('[api/bounties/[id]/review POST] revalidate warning:', err);
  }

  return NextResponse.json({
    ok: true,
    submission: updatedSubmission,
    promotedEpisodeId,
    episodeAppended,
    badgePromoted,
  });
}
