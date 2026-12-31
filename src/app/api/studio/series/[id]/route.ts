import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { redactSecrets } from '@/lib/forge/byok-crypto';
import {
  collectSeriesR2KeysBeforeDelete,
  purgeR2KeysAndDrainOutbox,
} from '@/lib/forge/r2-vault-service';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import { isSafeExternalHttpUrl, slugifyTitle } from '@/lib/video/providers';
import type { SeriesAspectRatio, SeriesFormat } from '@/lib/types/database.types';

interface UpdateSeriesBody {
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
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function verifyOwnedSeries(
  supabase: Awaited<ReturnType<typeof createClient>>,
  seriesId: string,
  authUserId: string
): Promise<{ ok: boolean; errorStatus?: number; errorMessage?: string }> {
  const { data: creator } = await supabase
    .from('creators')
    .select('id')
    .eq('auth_user_id', authUserId)
    .maybeSingle();

  if (!creator) {
    return { ok: false, errorStatus: 403, errorMessage: 'Creator channel not found.' };
  }

  const { data: series } = await supabase
    .from('series')
    .select('id, creator_id')
    .eq('id', seriesId)
    .maybeSingle();

  if (!series) {
    return { ok: false, errorStatus: 404, errorMessage: 'Series not found.' };
  }

  if (series.creator_id !== creator.id) {
    return { ok: false, errorStatus: 403, errorMessage: 'You do not own this series.' };
  }

  return { ok: true };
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
    return NextResponse.json({ error: 'Invalid series id.' }, { status: 400 });
  }

  let body: UpdateSeriesBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'JSON request body must be an object.' }, { status: 400 });
    }
    body = parsed as UpdateSeriesBody;
  } catch (err) {
    console.warn('[api/studio/series/[id] PATCH] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const ownership = await verifyOwnedSeries(supabase, id, user.id);
  if (!ownership.ok) {
    return NextResponse.json(
      { error: ownership.errorMessage },
      { status: ownership.errorStatus ?? 403 }
    );
  }

  const updates: Record<string, unknown> = {};

  if (typeof body.title === 'string') {
    const title = body.title.trim();
    if (title.length < 2 || title.length > 120) {
      return NextResponse.json(
        { error: 'Series title must be between 2 and 120 characters.' },
        { status: 400 }
      );
    }
    updates.title = title;
  }

  if (typeof body.slug === 'string' && body.slug.trim()) {
    const slug = slugifyTitle(body.slug);
    if (!SLUG_REGEX.test(slug)) {
      return NextResponse.json(
        { error: 'Slug must be 3–80 lowercase letters, numbers, or hyphens.' },
        { status: 400 }
      );
    }
    updates.slug = slug;
  }

  if (typeof body.logline === 'string') {
    const logline = body.logline.trim();
    if (logline.length < 5 || logline.length > 320) {
      return NextResponse.json(
        { error: 'Logline must be between 5 and 320 characters.' },
        { status: 400 }
      );
    }
    updates.logline = logline;
  }

  if (body.synopsis !== undefined) {
    updates.synopsis =
      typeof body.synopsis === 'string' ? body.synopsis.trim() || null : null;
  }

  if (typeof body.format_type === 'string' && VALID_FORMATS.has(body.format_type as SeriesFormat)) {
    updates.format_type = body.format_type;
  }

  if (body.genre_tags !== undefined) {
    const genreTags = Array.isArray(body.genre_tags)
      ? body.genre_tags
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim())
      : [];
    if (genreTags.length === 0) {
      return NextResponse.json(
        { error: 'Select at least one genre tag.' },
        { status: 400 }
      );
    }
    updates.genre_tags = genreTags;
  }

  if (
    typeof body.primary_aspect_ratio === 'string' &&
    VALID_RATIOS.has(body.primary_aspect_ratio as SeriesAspectRatio)
  ) {
    updates.primary_aspect_ratio = body.primary_aspect_ratio;
  }

  if (body.cover_poster_url !== undefined) {
    if (typeof body.cover_poster_url === 'string' && body.cover_poster_url.trim()) {
      if (!isSafeExternalHttpUrl(body.cover_poster_url)) {
        return NextResponse.json(
          { error: 'Cover poster URL must start with http:// or https://.' },
          { status: 400 }
        );
      }
      updates.cover_poster_url = body.cover_poster_url.trim();
    } else {
      updates.cover_poster_url = null;
    }
  }

  if (typeof body.is_published === 'boolean') {
    updates.is_published = body.is_published;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: 'No valid update fields supplied.' }, { status: 400 });
  }

  const { data: updated, error: updateError } = await supabase
    .from('series')
    .update(updates)
    .eq('id', id)
    .select('*')
    .single();

  if (updateError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(updateError, 'Unable to update series.') },
      { status: 400 }
    );
  }

  revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);

  return NextResponse.json({ series: updated });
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
    return NextResponse.json({ error: 'Invalid series id.' }, { status: 400 });
  }

  const ownership = await verifyOwnedSeries(supabase, id, user.id);
  if (!ownership.ok) {
    return NextResponse.json(
      { error: ownership.errorMessage },
      { status: ownership.errorStatus ?? 403 }
    );
  }

  const adminClient = createAdminClient();
  const explicitKeys = await collectSeriesR2KeysBeforeDelete({
    db: adminClient ?? supabase,
    seriesId: id,
  });

  const { error: deleteError } = await supabase.from('series').delete().eq('id', id);

  if (deleteError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(deleteError, 'Unable to delete series.') },
      { status: 400 }
    );
  }

  let deletedR2Count = 0;
  try {
    const purgeRes = await purgeR2KeysAndDrainOutbox({
      supabaseAdmin: adminClient,
      db: supabase,
      explicitKeys,
      seriesId: id,
    });
    deletedR2Count = purgeRes.deletedR2Count;
  } catch (err) {
    console.warn(
      '[api/studio/series/[id] DELETE] R2 purge warning:',
      redactSecrets(err instanceof Error ? err.message : 'R2 purge failed')
    );
  }

  revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);

  return NextResponse.json({ deleted: true, id, deletedR2Count });
}
