import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { FALLBACK_SHOWCASE_BOUNTIES } from '@/lib/progression/guild-progression';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { AspectRatio, Creator } from '@/lib/types/database.types';
import type { BountySubmissionPayload } from '@/lib/types/phase4-bounties-maker.types';
import { isSafeExternalHttpUrl, parseVideoUrl, sanitizeHandle } from '@/lib/video/providers';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_ASPECT_RATIOS = new Set<AspectRatio>(['16:9', '2.35:1', '4:3', '9:16', '1:1']);

function normalizeToolsUsed(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const tools: string[] = [];

  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().slice(0, 60);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tools.push(cleaned);
    if (tools.length >= 15) break;
  }

  return tools;
}

async function ensureApprenticeCreatorRow(params: {
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  userEmail: string | null | undefined;
  userMetadata: Record<string, unknown> | undefined;
}): Promise<{ creator: Creator | null; migrationRequired?: boolean; error?: string }> {
  const { data: existingCreator, error: lookupError } = await params.supabase
    .from('creators')
    .select('*')
    .eq('auth_user_id', params.userId)
    .maybeSingle();

  if (lookupError) {
    return {
      creator: null,
      error: getReadableSupabaseError(lookupError, 'Unable to verify your creator profile.'),
    };
  }

  if (existingCreator) {
    return { creator: existingCreator as Creator };
  }

  const meta = params.userMetadata ?? {};
  const emailPrefix = params.userEmail?.split('@')[0] ?? '';
  const preferredHandle =
    (typeof meta.preferred_username === 'string' && meta.preferred_username.trim()) ||
    emailPrefix ||
    'apprentice';

  let baseHandle = sanitizeHandle(preferredHandle);
  if (baseHandle.length < 2) {
    baseHandle = `maker_${params.userId.replace(/-/g, '').slice(0, 6)}`;
  }

  const rawDisplayName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    emailPrefix ||
    'FableForge Apprentice';
  const displayName = rawDisplayName.slice(0, 80);

  const rawAvatar =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null;
  const avatarUrl = rawAvatar && isSafeExternalHttpUrl(rawAvatar) ? rawAvatar : null;

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const suffix = attempt === 0 ? '' : `_${Math.random().toString(36).slice(2, 6)}`;
    const candidateHandle = `${baseHandle.slice(0, 32 - suffix.length)}${suffix}`;

    const basePayload = {
      auth_user_id: params.userId,
      handle: candidateHandle,
      display_name: displayName,
      avatar_url: avatarUrl,
      is_claimed: true,
    };

    const classAwarePayload = {
      ...basePayload,
      profile_class: 'maker',
      maker_level: 1,
      maker_badge_active: false,
    };

    let { data: inserted, error: insertError } = await params.supabase
      .from('creators')
      .insert(classAwarePayload)
      .select('*')
      .single();

    if (insertError && isMissingSchemaError(insertError)) {
      const fallbackRes = await params.supabase
        .from('creators')
        .insert(basePayload)
        .select('*')
        .single();
      inserted = fallbackRes.data;
      insertError = fallbackRes.error;
    }

    if (insertError && insertError.code === '42501') {
      const adminClient = createAdminClient();
      if (adminClient) {
        let adminRes = await adminClient
          .from('creators')
          .insert(classAwarePayload)
          .select('*')
          .single();
        if (adminRes.error && isMissingSchemaError(adminRes.error)) {
          adminRes = await adminClient
            .from('creators')
            .insert(basePayload)
            .select('*')
            .single();
        }
        inserted = adminRes.data;
        insertError = adminRes.error;
      } else {
        return {
          creator: null,
          migrationRequired: true,
          error:
            'Self-serve creator onboarding requires migration 0002_mvp_feed_library_pwa.sql in Supabase SQL Editor.',
        };
      }
    }

    if (!insertError && inserted) {
      return { creator: inserted as Creator };
    }

    if (insertError?.code === '23505') {
      const { data: raceExisting } = await params.supabase
        .from('creators')
        .select('*')
        .eq('auth_user_id', params.userId)
        .maybeSingle();
      if (raceExisting) {
        return { creator: raceExisting as Creator };
      }
      continue;
    }

    return {
      creator: null,
      error: getReadableSupabaseError(insertError, 'Unable to initialize Apprentice profile.'),
    };
  }

  return {
    creator: null,
    error: 'Unable to reserve a unique creator handle for your submission.',
  };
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
    return NextResponse.json(
      { error: 'Sign in to submit an Open-Canon scene entry.' },
      { status: 401 }
    );
  }

  let body: Partial<BountySubmissionPayload>;
  try {
    const raw = (await request.json()) as unknown;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      return NextResponse.json({ error: 'Request body must be a JSON object.' }, { status: 400 });
    }
    body = raw as Partial<BountySubmissionPayload>;
  } catch (err) {
    console.warn('[api/bounties/[id]/submit POST] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (title.length < 2 || title.length > 140) {
    return NextResponse.json(
      { error: 'Scene title must be between 2 and 140 characters.' },
      { status: 400 }
    );
  }

  const rawVideoUrl = typeof body.video_url === 'string' ? body.video_url.trim() : '';
  const parsedVideo = parseVideoUrl(rawVideoUrl);
  if (!parsedVideo) {
    return NextResponse.json(
      {
        error:
          'Provide a valid external YouTube or Vimeo scene URL. Raw MP4/MOV uploads are not supported.',
      },
      { status: 400 }
    );
  }

  const aspectRatio: AspectRatio =
    typeof body.aspect_ratio === 'string' && VALID_ASPECT_RATIOS.has(body.aspect_ratio as AspectRatio)
      ? (body.aspect_ratio as AspectRatio)
      : (parsedVideo.suggestedAspectRatio ?? '16:9');

  if (
    typeof body.aspect_ratio === 'string' &&
    !VALID_ASPECT_RATIOS.has(body.aspect_ratio as AspectRatio)
  ) {
    return NextResponse.json({ error: 'Invalid aspect_ratio value.' }, { status: 400 });
  }

  const durationSeconds =
    body.duration_seconds === undefined
      ? 60
      : typeof body.duration_seconds === 'number' && Number.isFinite(body.duration_seconds)
        ? Math.round(body.duration_seconds)
        : Number.NaN;

  if (!Number.isInteger(durationSeconds) || durationSeconds < 5 || durationSeconds > 600) {
    return NextResponse.json(
      { error: 'duration_seconds must be an integer between 5 and 600 seconds.' },
      { status: 400 }
    );
  }

  const toolsUsed = normalizeToolsUsed(body.tools_used);
  const directorNotes =
    typeof body.director_notes === 'string' ? body.director_notes.trim().slice(0, 2000) : '';

  const { data: bountyRow, error: bountyError } = await supabase
    .from('canon_bounties')
    .select('id, slug, status')
    .eq('id', bountyId)
    .maybeSingle();

  if (bountyError) {
    if (isMissingSchemaError(bountyError)) {
      return NextResponse.json(
        {
          error: 'Apply migration 0004 in Supabase SQL Editor to enable live bounty submissions.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(bountyError, 'Unable to verify target bounty.') },
      { status: 400 }
    );
  }

  if (!bountyRow) {
    const isFallbackPreview = FALLBACK_SHOWCASE_BOUNTIES.some((item) => item.id === bountyId);
    if (isFallbackPreview) {
      return NextResponse.json(
        {
          error:
            'This showcase bounty has not been seeded in Postgres yet. Re-run migration 0004 SQL to activate submissions.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ error: 'Open-Canon Bounty not found.' }, { status: 404 });
  }

  if (bountyRow.status !== 'open') {
    return NextResponse.json(
      { error: 'This Open-Canon Bounty is no longer accepting new scene entries.' },
      { status: 409 }
    );
  }

  const creatorResult = await ensureApprenticeCreatorRow({
    supabase,
    userId: user.id,
    userEmail: user.email,
    userMetadata: user.user_metadata,
  });

  if (!creatorResult.creator) {
    return NextResponse.json(
      {
        error: creatorResult.error ?? 'Unable to initialize Apprentice profile.',
        ...(creatorResult.migrationRequired ? { migrationRequired: true } : {}),
      },
      { status: creatorResult.migrationRequired ? 503 : 400 }
    );
  }

  const { data: existingSubmission, error: existingSubError } = await supabase
    .from('canon_bounty_submissions')
    .select('id, status')
    .eq('bounty_id', bountyId)
    .eq('submitter_user_id', user.id)
    .maybeSingle();

  if (existingSubError && isMissingSchemaError(existingSubError)) {
    return NextResponse.json(
      {
        error: 'Apply migration 0004 in Supabase SQL Editor to enable live bounty submissions.',
        migrationRequired: true,
      },
      { status: 503 }
    );
  }

  if (existingSubmission && existingSubmission.status !== 'submitted') {
    return NextResponse.json(
      {
        error: `Your submission is already marked "${existingSubmission.status.replace('_', ' ')}" by the host and cannot be overwritten.`,
      },
      { status: 409 }
    );
  }

  const submissionFields = {
    submitter_creator_id: creatorResult.creator.id,
    title,
    director_notes: directorNotes,
    video_provider: parsedVideo.provider,
    video_external_id: parsedVideo.externalId,
    aspect_ratio: aspectRatio,
    duration_seconds: durationSeconds,
    tools_used: toolsUsed,
  };

  let savedSubmission: unknown = null;
  let saveError: { code?: string; message?: string; details?: string; hint?: string } | null = null;

  if (existingSubmission) {
    const updateRes = await supabase
      .from('canon_bounty_submissions')
      .update(submissionFields)
      .eq('id', existingSubmission.id)
      .eq('submitter_user_id', user.id)
      .eq('status', 'submitted')
      .select('*')
      .maybeSingle();

    savedSubmission = updateRes.data;
    saveError = updateRes.error;

    if (!saveError && !savedSubmission) {
      return NextResponse.json(
        {
          error:
            'Your submission status changed during review and can no longer be overwritten.',
        },
        { status: 409 }
      );
    }
  } else {
    const insertRes = await supabase
      .from('canon_bounty_submissions')
      .insert({
        bounty_id: bountyId,
        submitter_user_id: user.id,
        ...submissionFields,
        status: 'submitted',
      })
      .select('*')
      .single();

    savedSubmission = insertRes.data;
    saveError = insertRes.error;
  }

  if (saveError) {
    if (isMissingSchemaError(saveError)) {
      return NextResponse.json(
        {
          error: 'Apply migration 0004 in Supabase SQL Editor to submit bounty scenes.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(saveError, 'Unable to save bounty submission.') },
      { status: 400 }
    );
  }

  try {
    revalidateCatalogTags([CACHE_TAGS.BOUNTIES, CACHE_TAGS.CREATORS]);
    revalidatePath('/bounties');
    revalidatePath(`/bounties/${bountyRow.slug}`);
    revalidatePath('/maker');
  } catch (err) {
    console.warn('[api/bounties/[id]/submit POST] revalidate warning:', err);
  }

  return NextResponse.json(
    {
      submission: savedSubmission,
      creatorId: creatorResult.creator.id,
    },
    { status: 201 }
  );
}
