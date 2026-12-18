import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError } from '@/lib/supabase/errors';

interface ReorderBody {
  seriesId?: unknown;
  seasonNumber?: unknown;
  orderedEpisodeIds?: unknown;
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

  let body: ReorderBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'JSON request body must be an object.' }, { status: 400 });
    }
    body = parsed as ReorderBody;
  } catch (err) {
    console.warn('[api/studio/episodes/reorder POST] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
  const seasonNumber =
    typeof body.seasonNumber === 'number' && Number.isInteger(body.seasonNumber) && body.seasonNumber > 0
      ? body.seasonNumber
      : 1;
  const orderedIds = Array.isArray(body.orderedEpisodeIds)
    ? body.orderedEpisodeIds
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim())
    : [];

  if (!seriesId || !UUID_RE.test(seriesId) || orderedIds.length === 0 || orderedIds.some((epId) => !UUID_RE.test(epId))) {
    return NextResponse.json(
      { error: 'Valid seriesId and orderedEpisodeIds UUIDs are required.' },
      { status: 400 }
    );
  }

  const { data: creator } = await supabase
    .from('creators')
    .select('id')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  const { data: series } = await supabase
    .from('series')
    .select('id, creator_id')
    .eq('id', seriesId)
    .maybeSingle();

  if (!creator || !series || series.creator_id !== creator.id) {
    return NextResponse.json(
      { error: 'You do not have permission to reorder episodes in this series.' },
      { status: 403 }
    );
  }

  const { data: existingRows, error: fetchError } = await supabase
    .from('episodes')
    .select('id, episode_number')
    .eq('series_id', seriesId)
    .eq('season_number', seasonNumber);

  if (fetchError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(fetchError, 'Unable to load episodes for reorder.') },
      { status: 400 }
    );
  }

  const existing = (existingRows ?? []) as Array<{ id: string; episode_number: number }>;
  const existingIds = new Set(existing.map((e) => e.id));

  if (
    orderedIds.length !== existing.length ||
    new Set(orderedIds).size !== existing.length ||
    orderedIds.some((epId) => !existingIds.has(epId))
  ) {
    return NextResponse.json(
      { error: 'Episode list mismatch. Refresh and try reordering again.' },
      { status: 400 }
    );
  }

  // Two-pass positive offset re-sequencing avoids UNIQUE(series_id, season_number, episode_number)
  // and CHECK(episode_number > 0) collisions.
  const maxEp = existing.reduce((max, row) => Math.max(max, row.episode_number), 0);
  const offset = maxEp + 10000;

  for (let i = 0; i < orderedIds.length; i += 1) {
    const { error: pass1Error } = await supabase
      .from('episodes')
      .update({ episode_number: offset + i + 1 })
      .eq('id', orderedIds[i])
      .eq('series_id', seriesId);

    if (pass1Error) {
      return NextResponse.json(
        { error: getReadableSupabaseError(pass1Error, 'Failed during episode reorder step 1.') },
        { status: 400 }
      );
    }
  }

  for (let i = 0; i < orderedIds.length; i += 1) {
    const { error: pass2Error } = await supabase
      .from('episodes')
      .update({ episode_number: i + 1 })
      .eq('id', orderedIds[i])
      .eq('series_id', seriesId);

    if (pass2Error) {
      return NextResponse.json(
        { error: getReadableSupabaseError(pass2Error, 'Failed during episode reorder step 2.') },
        { status: 400 }
      );
    }
  }

  const { data: reordered } = await supabase
    .from('episodes')
    .select('*')
    .eq('series_id', seriesId)
    .order('season_number', { ascending: true })
    .order('episode_number', { ascending: true });

  revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);

  return NextResponse.json({ episodes: reordered ?? [] });
}
