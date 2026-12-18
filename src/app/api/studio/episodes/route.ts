import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import { parseVideoUrl } from '@/lib/video/providers';
import type { AspectRatio } from '@/lib/types/database.types';

interface EpisodeInputItem {
  url?: unknown;
  title?: unknown;
  summary?: unknown;
  aspect_ratio?: unknown;
  duration_seconds?: unknown;
}

interface CreateEpisodesBody {
  seriesId?: unknown;
  seasonNumber?: unknown;
  episodes?: unknown;
}

const VALID_RATIOS = new Set<AspectRatio>(['16:9', '2.35:1', '4:3', '9:16', '1:1']);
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

  let body: CreateEpisodesBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'JSON request body must be an object.' }, { status: 400 });
    }
    body = parsed as CreateEpisodesBody;
  } catch (err) {
    console.warn('[api/studio/episodes POST] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
  const seasonNumber =
    typeof body.seasonNumber === 'number' && Number.isInteger(body.seasonNumber) && body.seasonNumber > 0
      ? body.seasonNumber
      : 1;

  if (!seriesId || !UUID_RE.test(seriesId) || !Array.isArray(body.episodes) || body.episodes.length === 0) {
    return NextResponse.json(
      { error: 'Valid seriesId and at least one episode entry are required.' },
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
    .select('id, creator_id, primary_aspect_ratio')
    .eq('id', seriesId)
    .maybeSingle();

  if (!creator || !series || series.creator_id !== creator.id) {
    return NextResponse.json(
      { error: 'You do not have permission to add episodes to this series.' },
      { status: 403 }
    );
  }

  const { data: existingEpisodes } = await supabase
    .from('episodes')
    .select('episode_number')
    .eq('series_id', seriesId)
    .eq('season_number', seasonNumber)
    .order('episode_number', { ascending: false })
    .limit(1);

  const currentMax =
    existingEpisodes && existingEpisodes.length > 0
      ? Number(existingEpisodes[0].episode_number)
      : 0;

  const defaultRatio: AspectRatio =
    series.primary_aspect_ratio && series.primary_aspect_ratio !== 'mixed'
      ? (series.primary_aspect_ratio as AspectRatio)
      : '16:9';

  const rowsToInsert: Array<{
    series_id: string;
    season_number: number;
    episode_number: number;
    title: string;
    summary: string | null;
    video_provider: 'youtube' | 'vimeo' | 'bunny_stream';
    video_external_id: string;
    aspect_ratio: AspectRatio;
    duration_seconds: number;
    ai_disclosure_label: boolean;
  }> = [];

  for (let i = 0; i < body.episodes.length; i += 1) {
    const rawEntry: unknown = body.episodes[i];
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      return NextResponse.json(
        { error: `Episode #${i + 1} must be an object.` },
        { status: 400 }
      );
    }
    const rawItem = rawEntry as EpisodeInputItem;
    const rawUrl = typeof rawItem.url === 'string' ? rawItem.url.trim() : '';
    const parsed = parseVideoUrl(rawUrl);

    if (!parsed) {
      return NextResponse.json(
        {
          error: `Episode #${i + 1} URL ("${rawUrl || 'empty'}") is not a valid YouTube or Vimeo URL.`,
        },
        { status: 400 }
      );
    }

    const epNumber = currentMax + i + 1;
    const titleRaw = typeof rawItem.title === 'string' ? rawItem.title.trim() : '';
    const title = titleRaw || `Episode ${epNumber}`;
    const summary =
      typeof rawItem.summary === 'string' ? rawItem.summary.trim() || null : null;

    const aspectRatio: AspectRatio =
      typeof rawItem.aspect_ratio === 'string' && VALID_RATIOS.has(rawItem.aspect_ratio as AspectRatio)
        ? (rawItem.aspect_ratio as AspectRatio)
        : (parsed.suggestedAspectRatio ?? defaultRatio);

    const durationSeconds =
      typeof rawItem.duration_seconds === 'number' &&
      Number.isFinite(rawItem.duration_seconds) &&
      rawItem.duration_seconds > 0
        ? Math.round(rawItem.duration_seconds)
        : 120;

    rowsToInsert.push({
      series_id: seriesId,
      season_number: seasonNumber,
      episode_number: epNumber,
      title,
      summary,
      video_provider: parsed.provider,
      video_external_id: parsed.externalId,
      aspect_ratio: aspectRatio,
      duration_seconds: durationSeconds,
      ai_disclosure_label: true,
    });
  }

  const { data: inserted, error: insertError } = await supabase
    .from('episodes')
    .insert(rowsToInsert)
    .select('*');

  if (insertError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(insertError, 'Unable to save episodes.') },
      { status: 400 }
    );
  }

  revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);

  return NextResponse.json({ episodes: inserted ?? [] }, { status: 201 });
}
