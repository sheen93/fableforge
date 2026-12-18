import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import { parseVideoUrl } from '@/lib/video/providers';
import type { AspectRatio } from '@/lib/types/database.types';

interface UpdateEpisodeBody {
  title?: unknown;
  summary?: unknown;
  url?: unknown;
  aspect_ratio?: unknown;
  duration_seconds?: unknown;
}

const VALID_RATIOS = new Set<AspectRatio>(['16:9', '2.35:1', '4:3', '9:16', '1:1']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function verifyOwnedEpisode(
  supabase: Awaited<ReturnType<typeof createClient>>,
  episodeId: string,
  authUserId: string
): Promise<{
  ok: boolean;
  episode?: { id: string; series_id: string; season_number: number };
  status?: number;
  message?: string;
}> {
  const { data: creator } = await supabase
    .from('creators')
    .select('id')
    .eq('auth_user_id', authUserId)
    .maybeSingle();

  if (!creator) {
    return { ok: false, status: 403, message: 'Creator profile not found.' };
  }

  const { data: episode } = await supabase
    .from('episodes')
    .select('id, series_id, season_number')
    .eq('id', episodeId)
    .maybeSingle();

  if (!episode) {
    return { ok: false, status: 404, message: 'Episode not found.' };
  }

  const { data: series } = await supabase
    .from('series')
    .select('id, creator_id')
    .eq('id', episode.series_id)
    .maybeSingle();

  if (!series || series.creator_id !== creator.id) {
    return { ok: false, status: 403, message: 'You do not own this episode.' };
  }

  return { ok: true, episode };
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid episode id.' }, { status: 400 });
  }

  let body: UpdateEpisodeBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'JSON request body must be an object.' }, { status: 400 });
    }
    body = parsed as UpdateEpisodeBody;
  } catch (err) {
    console.warn('[api/studio/episodes/[id] PATCH] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const ownership = await verifyOwnedEpisode(supabase, id, user.id);
  if (!ownership.ok) {
    return NextResponse.json({ error: ownership.message }, { status: ownership.status ?? 403 });
  }

  const updates: Record<string, unknown> = {};

  if (typeof body.title === 'string') {
    const title = body.title.trim();
    if (!title) {
      return NextResponse.json({ error: 'Episode title cannot be empty.' }, { status: 400 });
    }
    updates.title = title;
  }

  if (body.summary !== undefined) {
    updates.summary =
      typeof body.summary === 'string' ? body.summary.trim() || null : null;
  }

  if (typeof body.url === 'string' && body.url.trim()) {
    const parsed = parseVideoUrl(body.url);
    if (!parsed) {
      return NextResponse.json(
        { error: 'Provide a valid YouTube or Vimeo URL.' },
        { status: 400 }
      );
    }
    updates.video_provider = parsed.provider;
    updates.video_external_id = parsed.externalId;
  }

  if (typeof body.aspect_ratio === 'string' && VALID_RATIOS.has(body.aspect_ratio as AspectRatio)) {
    updates.aspect_ratio = body.aspect_ratio;
  }

  if (
    typeof body.duration_seconds === 'number' &&
    Number.isFinite(body.duration_seconds) &&
    body.duration_seconds > 0
  ) {
    updates.duration_seconds = Math.round(body.duration_seconds);
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No valid update fields provided.' }, { status: 400 });
  }

  const { data: updated, error: updateError } = await supabase
    .from('episodes')
    .update(updates)
    .eq('id', id)
    .select('*')
    .single();

  if (updateError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(updateError, 'Unable to update episode.') },
      { status: 400 }
    );
  }

  revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);

  return NextResponse.json({ episode: updated });
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: 'Supabase is not configured.' }, { status: 503 });
  }

  const { id } = await params;

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required.' }, { status: 401 });
  }

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: 'Invalid episode id.' }, { status: 400 });
  }

  const ownership = await verifyOwnedEpisode(supabase, id, user.id);
  if (!ownership.ok || !ownership.episode) {
    return NextResponse.json({ error: ownership.message }, { status: ownership.status ?? 403 });
  }

  const { series_id, season_number } = ownership.episode;

  const { error: deleteError } = await supabase.from('episodes').delete().eq('id', id);

  if (deleteError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(deleteError, 'Unable to delete episode.') },
      { status: 400 }
    );
  }

  // Re-sequence remaining episodes cleanly in two positive passes
  const { data: remaining } = await supabase
    .from('episodes')
    .select('id, episode_number')
    .eq('series_id', series_id)
    .eq('season_number', season_number)
    .order('episode_number', { ascending: true });

  const list = (remaining ?? []) as Array<{ id: string; episode_number: number }>;
  if (list.length > 0) {
    const maxEp = list.reduce((max, row) => Math.max(max, row.episode_number), 0);
    const offset = maxEp + 10000;

    for (let i = 0; i < list.length; i += 1) {
      await supabase
        .from('episodes')
        .update({ episode_number: offset + i + 1 })
        .eq('id', list[i].id);
    }

    for (let i = 0; i < list.length; i += 1) {
      await supabase
        .from('episodes')
        .update({ episode_number: i + 1 })
        .eq('id', list[i].id);
    }
  }

  revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);

  return NextResponse.json({ deleted: true, id });
}
