import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError, isMissingTableError } from '@/lib/supabase/errors';
import type { SeriesRatingSummary } from '@/lib/types/database.types';

interface RatingBody {
  seriesId?: unknown;
  rating?: unknown;
}

async function computeSeriesRatingSummary(
  supabase: Awaited<ReturnType<typeof createClient>>,
  seriesId: string,
  viewerUserId: string
): Promise<SeriesRatingSummary> {
  const { data: rows } = await supabase
    .from('series_ratings')
    .select('rating, user_id')
    .eq('series_id', seriesId);

  const list = (rows ?? []) as Array<{ rating: number; user_id: string }>;
  if (list.length === 0) {
    return { average: null, count: 0, userRating: null };
  }

  let sum = 0;
  let userRating: number | null = null;
  for (const row of list) {
    sum += row.rating;
    if (row.user_id === viewerUserId) {
      userRating = row.rating;
    }
  }

  return {
    average: Number((sum / list.length).toFixed(1)),
    count: list.length,
    userRating,
  };
}

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  let body: RatingBody;
  try {
    body = (await request.json()) as RatingBody;
  } catch (err) {
    console.warn('[api/ratings] invalid JSON body:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
  const ratingNum =
    typeof body.rating === 'number' ? Math.round(body.rating) : Number.NaN;

  if (!seriesId || !Number.isInteger(ratingNum) || ratingNum < 1 || ratingNum > 10) {
    return NextResponse.json(
      { error: 'Provide a valid seriesId and integer rating between 1 and 10.' },
      { status: 400 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required to rate series.' }, { status: 401 });
  }

  const { error: upsertError } = await supabase.from('series_ratings').upsert(
    {
      user_id: user.id,
      series_id: seriesId,
      rating: ratingNum,
    },
    { onConflict: 'user_id,series_id' }
  );

  if (upsertError) {
    if (isMissingTableError(upsertError)) {
      return NextResponse.json(
        {
          error:
            'Star ratings require migration 0002_mvp_feed_library_pwa.sql in your Supabase SQL Editor.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(upsertError, 'Unable to save rating.') },
      { status: 400 }
    );
  }

  const summary = await computeSeriesRatingSummary(supabase, seriesId, user.id);
  return NextResponse.json(summary);
}

export async function DELETE(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  let body: RatingBody;
  try {
    body = (await request.json()) as RatingBody;
  } catch (err) {
    console.warn('[api/ratings] invalid JSON body:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
  if (!seriesId) {
    return NextResponse.json({ error: 'Missing seriesId.' }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  const { error: deleteError } = await supabase
    .from('series_ratings')
    .delete()
    .eq('user_id', user.id)
    .eq('series_id', seriesId);

  if (deleteError) {
    if (isMissingTableError(deleteError)) {
      return NextResponse.json(
        {
          error:
            'Star ratings require migration 0002_mvp_feed_library_pwa.sql in your Supabase SQL Editor.',
          migrationRequired: true,
        },
        { status: 503 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(deleteError, 'Unable to remove rating.') },
      { status: 400 }
    );
  }

  const summary = await computeSeriesRatingSummary(supabase, seriesId, user.id);
  return NextResponse.json(summary);
}
