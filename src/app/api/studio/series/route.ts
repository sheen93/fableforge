import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import { isSafeExternalHttpUrl, slugifyTitle } from '@/lib/video/providers';
import type { SeriesAspectRatio, SeriesFormat } from '@/lib/types/database.types';

interface CreateSeriesBody {
  title?: unknown;
  slug?: unknown;
  logline?: unknown;
  synopsis?: unknown;
  format_type?: unknown;
  genre_tags?: unknown;
  primary_aspect_ratio?: unknown;
  cover_poster_url?: unknown;
  is_published?: unknown;
}

const VALID_FORMATS = new Set<SeriesFormat>(['serialized', 'anthology', 'character_hub']);
const VALID_RATIOS = new Set<SeriesAspectRatio>([
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
  'mixed',
]);
const SLUG_REGEX = /^[a-z0-9-]{3,80}$/;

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

  let body: CreateSeriesBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'JSON request body must be an object.' }, { status: 400 });
    }
    body = parsed as CreateSeriesBody;
  } catch (err) {
    console.warn('[api/studio/series POST] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const { data: creator, error: creatorError } = await supabase
    .from('creators')
    .select('id')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (creatorError || !creator) {
    return NextResponse.json(
      { error: 'Please complete your Creator Studio channel setup first.' },
      { status: 400 }
    );
  }

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  const logline = typeof body.logline === 'string' ? body.logline.trim() : '';
  const rawSlug = typeof body.slug === 'string' && body.slug.trim() ? body.slug : title;
  const slug = slugifyTitle(rawSlug);

  if (title.length < 2 || title.length > 120) {
    return NextResponse.json(
      { error: 'Series title must be between 2 and 120 characters.' },
      { status: 400 }
    );
  }

  if (logline.length < 5 || logline.length > 320) {
    return NextResponse.json(
      { error: 'Logline must be between 5 and 320 characters.' },
      { status: 400 }
    );
  }

  if (!SLUG_REGEX.test(slug)) {
    return NextResponse.json(
      { error: 'Slug must be 3–80 lowercase letters, numbers, or hyphens.' },
      { status: 400 }
    );
  }

  const genreTags = Array.isArray(body.genre_tags)
    ? body.genre_tags
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim())
    : [];

  if (genreTags.length === 0) {
    return NextResponse.json(
      { error: 'Select at least one genre tag so viewers can discover your series.' },
      { status: 400 }
    );
  }

  const formatType: SeriesFormat =
    typeof body.format_type === 'string' && VALID_FORMATS.has(body.format_type as SeriesFormat)
      ? (body.format_type as SeriesFormat)
      : 'serialized';

  const primaryAspectRatio: SeriesAspectRatio =
    typeof body.primary_aspect_ratio === 'string' &&
    VALID_RATIOS.has(body.primary_aspect_ratio as SeriesAspectRatio)
      ? (body.primary_aspect_ratio as SeriesAspectRatio)
      : '16:9';

  const coverPosterUrl =
    typeof body.cover_poster_url === 'string' && body.cover_poster_url.trim()
      ? isSafeExternalHttpUrl(body.cover_poster_url)
        ? body.cover_poster_url.trim()
        : null
      : null;

  if (typeof body.cover_poster_url === 'string' && body.cover_poster_url.trim() && !coverPosterUrl) {
    return NextResponse.json(
      { error: 'Cover poster URL must start with http:// or https://.' },
      { status: 400 }
    );
  }

  const { data: created, error: insertError } = await supabase
    .from('series')
    .insert({
      creator_id: creator.id,
      slug,
      title,
      logline,
      synopsis: typeof body.synopsis === 'string' ? body.synopsis.trim() || null : null,
      format_type: formatType,
      genre_tags: genreTags,
      primary_aspect_ratio: primaryAspectRatio,
      cover_poster_url: coverPosterUrl,
      is_published: typeof body.is_published === 'boolean' ? body.is_published : true,
    })
    .select('*')
    .single();

  if (insertError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(insertError, 'Unable to create series.') },
      { status: 400 }
    );
  }

  revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);

  return NextResponse.json({ series: created }, { status: 201 });
}
