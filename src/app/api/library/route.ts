import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError, isMissingTableError } from '@/lib/supabase/errors';

interface LibraryToggleBody {
  seriesId?: unknown;
  followedCreatorId?: unknown;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  let body: LibraryToggleBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'JSON request body must be an object.' }, { status: 400 });
    }
    body = parsed as LibraryToggleBody;
  } catch (err) {
    console.warn('[api/library] invalid JSON body:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : null;
  const followedCreatorId =
    typeof body.followedCreatorId === 'string' ? body.followedCreatorId.trim() : null;

  if ((!seriesId && !followedCreatorId) || (seriesId && followedCreatorId)) {
    return NextResponse.json(
      { error: 'Provide exactly one of seriesId or followedCreatorId.' },
      { status: 400 }
    );
  }

  if ((seriesId && !UUID_RE.test(seriesId)) || (followedCreatorId && !UUID_RE.test(followedCreatorId))) {
    return NextResponse.json({ error: 'Invalid UUID identifier.' }, { status: 400 });
  }

  const existingQuery = supabase
    .from('user_library_items')
    .select('id')
    .eq('user_id', user.id);

  const { data: existing, error: lookupError } = seriesId
    ? await existingQuery.eq('series_id', seriesId).maybeSingle()
    : await existingQuery.eq('followed_creator_id', followedCreatorId!).maybeSingle();

  if (lookupError) {
    if (isMissingTableError(lookupError)) {
      return NextResponse.json(
        {
          error:
            'Saved library requires migration 0002_mvp_feed_library_pwa.sql in your Supabase SQL Editor.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(lookupError, 'Unable to update library item.') },
      { status: 400 }
    );
  }

  if (existing?.id) {
    const { error: deleteError } = await supabase
      .from('user_library_items')
      .delete()
      .eq('id', existing.id)
      .eq('user_id', user.id);

    if (deleteError) {
      return NextResponse.json(
        { error: getReadableSupabaseError(deleteError, 'Unable to remove item from library.') },
        { status: 400 }
      );
    }

    return NextResponse.json({ saved: false });
  }

  const insertPayload: {
    user_id: string;
    series_id: string | null;
    followed_creator_id: string | null;
  } = seriesId
    ? { user_id: user.id, series_id: seriesId, followed_creator_id: null }
    : { user_id: user.id, series_id: null, followed_creator_id: followedCreatorId };

  const { error: insertError } = await supabase
    .from('user_library_items')
    .insert(insertPayload);

  if (insertError) {
    if (isMissingTableError(insertError)) {
      return NextResponse.json(
        {
          error:
            'Saved library requires migration 0002_mvp_feed_library_pwa.sql in your Supabase SQL Editor.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(insertError, 'Unable to save item to library.') },
      { status: 400 }
    );
  }

  return NextResponse.json({ saved: true });
}
