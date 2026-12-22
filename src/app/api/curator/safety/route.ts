import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { logStaffAudit, requireStaffCapability } from '@/lib/auth/staff-rbac';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { SafetyLoreModerationRow } from '@/lib/types/ops-rbac.types';
import type { LoreEntryKind } from '@/lib/types/phase10-community-pilots-hooks.types';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_LORE_KINDS = new Set<LoreEntryKind>([
  'technical_qa',
  'lore_theory',
  'continuity_spot',
]);

interface RawLoreModerationDbRow {
  id: string;
  series_id: string;
  episode_number: number | null;
  author_display_name: string;
  author_handle: string | null;
  author_class: string;
  entry_kind: string;
  headline: string;
  body: string;
  director_reply: string | null;
  is_canonized: boolean;
  helpful_count: number;
  created_at: string;
}

interface SeriesLookupRow {
  id: string;
  slug: string;
  title: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeLoreKind(value: string): LoreEntryKind {
  return VALID_LORE_KINDS.has(value as LoreEntryKind)
    ? (value as LoreEntryKind)
    : 'lore_theory';
}

export async function GET() {
  const guard = await requireStaffCapability('safety:read');
  if (!guard.ok) {
    return guard.response;
  }

  const { adminClient } = guard;

  const { data: loreData, error: loreError } = await adminClient
    .from('series_lore_posts')
    .select(
      'id, series_id, episode_number, author_display_name, author_handle, author_class, entry_kind, headline, body, director_reply, is_canonized, helpful_count, created_at'
    )
    .order('created_at', { ascending: false })
    .limit(60);

  if (loreError) {
    if (isMissingSchemaError(loreError)) {
      return NextResponse.json({
        ok: true,
        schema0010Applied: false,
        posts: [] as SafetyLoreModerationRow[],
      });
    }
    console.error('[api/curator/safety GET] Lore query failed:', loreError);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(
          loreError,
          'Unable to load recent Lore Q&A posts.'
        ),
        code: 'lore_query_failed',
      },
      { status: 500 }
    );
  }

  const rawPosts = (loreData ?? []) as RawLoreModerationDbRow[];
  const seriesIds = Array.from(new Set(rawPosts.map((row) => row.series_id)));
  const seriesMap = new Map<string, SeriesLookupRow>();

  if (seriesIds.length > 0) {
    const { data: seriesData, error: seriesError } = await adminClient
      .from('series')
      .select('id, slug, title')
      .in('id', seriesIds);

    if (seriesError) {
      console.warn(
        '[api/curator/safety GET] Series enrichment warning:',
        seriesError.message
      );
    } else {
      for (const row of (seriesData ?? []) as SeriesLookupRow[]) {
        seriesMap.set(row.id, row);
      }
    }
  }

  const posts: SafetyLoreModerationRow[] = rawPosts.map((row) => {
    const series = seriesMap.get(row.series_id);
    return {
      id: row.id,
      series_id: row.series_id,
      series_slug: series?.slug ?? '',
      series_title: series?.title ?? 'Unknown Series',
      episode_number: row.episode_number,
      author_display_name: row.author_display_name,
      author_handle: row.author_handle,
      author_class: row.author_class,
      entry_kind: normalizeLoreKind(row.entry_kind),
      headline: row.headline,
      body: row.body,
      director_reply: row.director_reply,
      is_canonized: Boolean(row.is_canonized),
      helpful_count: Number(row.helpful_count ?? 0),
      created_at: row.created_at,
    };
  });

  return NextResponse.json({
    ok: true,
    schema0010Applied: true,
    posts,
  });
}

export async function DELETE(request: Request) {
  const guard = await requireStaffCapability('safety:moderate_community');
  if (!guard.ok) {
    return guard.response;
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainRecord(parsed)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Request payload must be a JSON object.',
          code: 'invalid_payload',
        },
        { status: 400 }
      );
    }
    body = parsed;
  } catch (err) {
    console.warn('[api/curator/safety DELETE] Invalid JSON body:', err);
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.', code: 'invalid_json' },
      { status: 400 }
    );
  }

  const postId = typeof body.postId === 'string' ? body.postId.trim() : '';
  if (!UUID_PATTERN.test(postId)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Valid postId UUID is required.',
        code: 'invalid_post_id',
      },
      { status: 400 }
    );
  }

  const { adminClient } = guard;

  const { data: existingPost, error: lookupError } = await adminClient
    .from('series_lore_posts')
    .select('id, series_id, headline')
    .eq('id', postId)
    .maybeSingle();

  if (lookupError) {
    if (isMissingSchemaError(lookupError)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Apply migration 0010 in Supabase SQL Editor to moderate Lore posts.',
          migration0010Required: true,
        },
        { status: 503 }
      );
    }
    console.error('[api/curator/safety DELETE] Lore lookup failed:', lookupError);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(lookupError, 'Unable to load Lore post.'),
        code: 'lore_lookup_failed',
      },
      { status: 500 }
    );
  }

  if (!existingPost) {
    return NextResponse.json(
      { ok: false, error: 'Lore post not found.', code: 'not_found' },
      { status: 404 }
    );
  }

  const typedPost = existingPost as {
    id: string;
    series_id: string;
    headline: string;
  };

  let seriesSlug: string | null = null;
  const { data: seriesRow, error: seriesErr } = await adminClient
    .from('series')
    .select('slug')
    .eq('id', typedPost.series_id)
    .maybeSingle();

  if (seriesErr) {
    console.warn(
      '[api/curator/safety DELETE] Series slug lookup warning:',
      seriesErr.message
    );
  } else if (seriesRow) {
    seriesSlug = (seriesRow as { slug: string }).slug;
  }

  const { error: deleteError } = await adminClient
    .from('series_lore_posts')
    .delete()
    .eq('id', postId);

  if (deleteError) {
    if (isMissingSchemaError(deleteError)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Apply migration 0010 in Supabase SQL Editor to moderate Lore posts.',
          migration0010Required: true,
        },
        { status: 503 }
      );
    }
    console.error('[api/curator/safety DELETE] Lore delete failed:', deleteError);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(deleteError, 'Unable to delete Lore post.'),
        code: 'lore_delete_failed',
      },
      { status: 500 }
    );
  }

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: 'safety:moderate_community',
      action: 'safety.delete_lore_post',
      targetType: 'series_lore_post',
      targetId: postId,
      metadata: {
        seriesId: typedPost.series_id,
        seriesSlug,
        headline: typedPost.headline,
      },
    },
    adminClient
  );

  try {
    revalidateCatalogTags([CACHE_TAGS.COMMUNITY]);
    revalidatePath('/curator/safety');
    if (seriesSlug) {
      revalidatePath(`/series/${seriesSlug}`);
    }
  } catch (err) {
    console.warn('[api/curator/safety DELETE] revalidatePath warning:', err);
  }

  return NextResponse.json({
    ok: true,
    deletedId: postId,
  });
}
