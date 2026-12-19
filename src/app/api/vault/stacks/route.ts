import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { SavedStackCloudItem } from '@/lib/types/phase10-community-pilots-hooks.types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface RawSavedStackRow {
  id: string;
  series_id: string;
  show_bible_id: string;
  created_at: string;
}

interface SeriesRow {
  id: string;
  creator_id: string;
  slug: string;
  title: string;
}

interface CreatorRow {
  id: string;
  handle: string;
}

interface ShowBibleStackRow {
  id: string;
  generation_stack: unknown;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractToolNames(rawStack: unknown): string[] {
  if (!Array.isArray(rawStack)) return [];
  const names: string[] = [];
  for (const entry of rawStack) {
    if (isPlainRecord(entry) && typeof entry.tool_name === 'string') {
      const clean = entry.tool_name.trim();
      if (clean) names.push(clean);
    }
  }
  return Array.from(new Set(names));
}

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
  }

  const db = createAdminClient() ?? supabase;

  const { data: rows, error } = await db
    .from('viewer_saved_stacks')
    .select('id, series_id, show_bible_id, created_at')
    .eq('viewer_user_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error)) {
      return NextResponse.json({
        ok: true,
        stacks: [] as SavedStackCloudItem[],
        schema0010Applied: false,
        migration0010Required: true,
      });
    }
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(error, 'Unable to load saved stacks.') },
      { status: 400 }
    );
  }

  const stackRows = (rows ?? []) as RawSavedStackRow[];
  if (stackRows.length === 0) {
    return NextResponse.json({
      ok: true,
      stacks: [] as SavedStackCloudItem[],
      schema0010Applied: true,
    });
  }

  const seriesIds = Array.from(new Set(stackRows.map((r) => r.series_id)));
  const bibleIds = Array.from(new Set(stackRows.map((r) => r.show_bible_id)));

  const [seriesRes, biblesRes] = await Promise.all([
    db.from('series').select('id, creator_id, slug, title').in('id', seriesIds),
    db.from('show_bibles').select('id, generation_stack').in('id', bibleIds),
  ]);

  const seriesMap = new Map<string, SeriesRow>();
  const creatorIds = new Set<string>();
  for (const s of (seriesRes.data ?? []) as SeriesRow[]) {
    seriesMap.set(s.id, s);
    if (s.creator_id) creatorIds.add(s.creator_id);
  }

  const creatorMap = new Map<string, CreatorRow>();
  if (creatorIds.size > 0) {
    const { data: creatorsData } = await db
      .from('creators')
      .select('id, handle')
      .in('id', Array.from(creatorIds));
    for (const c of (creatorsData ?? []) as CreatorRow[]) {
      creatorMap.set(c.id, c);
    }
  }

  const bibleToolsMap = new Map<string, string[]>();
  for (const b of (biblesRes.data ?? []) as ShowBibleStackRow[]) {
    bibleToolsMap.set(b.id, extractToolNames(b.generation_stack));
  }

  const stacks: SavedStackCloudItem[] = stackRows.map((row) => {
    const series = seriesMap.get(row.series_id);
    const creator = series ? creatorMap.get(series.creator_id) : undefined;
    return {
      id: row.id,
      series_id: row.series_id,
      show_bible_id: row.show_bible_id,
      series_slug: series?.slug ?? '',
      series_title: series?.title ?? 'Untitled Series',
      creator_handle: creator?.handle ?? 'fableforge',
      tool_names: bibleToolsMap.get(row.show_bible_id) ?? [],
      created_at: row.created_at,
    };
  });

  return NextResponse.json({
    ok: true,
    stacks,
    schema0010Applied: true,
  });
}

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainRecord(parsed)) {
      return NextResponse.json(
        { ok: false, error: 'JSON request body must be an object.' },
        { status: 400 }
      );
    }
    body = parsed;
  } catch (err) {
    console.warn('[api/vault/stacks POST] invalid JSON:', err);
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
  const showBibleId = typeof body.showBibleId === 'string' ? body.showBibleId.trim() : '';

  if (!UUID_RE.test(seriesId) || !UUID_RE.test(showBibleId)) {
    return NextResponse.json(
      { ok: false, error: 'Valid seriesId and showBibleId UUIDs are required.' },
      { status: 400 }
    );
  }

  const db = createAdminClient() ?? supabase;
  // Never expose viewer_email back to clients; required only by NOT NULL legacy schema constraint.
  const serverSideEmail = user.email?.trim().toLowerCase() || `${user.id}@vault.local`;

  const { data: existingByUser, error: existingErr } = await db
    .from('viewer_saved_stacks')
    .select('id, series_id, show_bible_id, created_at')
    .eq('viewer_user_id', user.id)
    .eq('show_bible_id', showBibleId)
    .maybeSingle();

  if (existingErr) {
    if (isMissingSchemaError(existingErr)) {
      return NextResponse.json({
        ok: true,
        saved: true,
        persistedToServer: false,
        migration0010Required: true,
      });
    }
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(existingErr, 'Unable to verify saved stack.') },
      { status: 400 }
    );
  }

  if (existingByUser) {
    return NextResponse.json({
      ok: true,
      saved: true,
      persistedToServer: true,
      stack: existingByUser as RawSavedStackRow,
    });
  }

  const { data: inserted, error: insertErr } = await db
    .from('viewer_saved_stacks')
    .upsert(
      {
        viewer_user_id: user.id,
        viewer_email: serverSideEmail,
        series_id: seriesId,
        show_bible_id: showBibleId,
      },
      { onConflict: 'viewer_email,show_bible_id' }
    )
    .select('id, series_id, show_bible_id, created_at')
    .single();

  if (insertErr) {
    if (isMissingSchemaError(insertErr)) {
      return NextResponse.json({
        ok: true,
        saved: true,
        persistedToServer: false,
        migration0010Required: true,
      });
    }
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(insertErr, 'Unable to save stack.') },
      { status: 400 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      saved: true,
      persistedToServer: true,
      stack: inserted as RawSavedStackRow,
    },
    { status: 201 }
  );
}

export async function DELETE(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
  }

  const id = request.nextUrl.searchParams.get('id')?.trim() ?? '';
  const seriesId = request.nextUrl.searchParams.get('seriesId')?.trim() ?? '';

  if ((!id || !UUID_RE.test(id)) && (!seriesId || !UUID_RE.test(seriesId))) {
    return NextResponse.json(
      { ok: false, error: 'Provide a valid id or seriesId query parameter.' },
      { status: 400 }
    );
  }

  const db = createAdminClient() ?? supabase;
  const baseQuery = db
    .from('viewer_saved_stacks')
    .delete()
    .eq('viewer_user_id', user.id);

  const { error: deleteErr } = id && UUID_RE.test(id)
    ? await baseQuery.eq('id', id)
    : await baseQuery.eq('series_id', seriesId);

  if (deleteErr) {
    if (isMissingSchemaError(deleteErr)) {
      return NextResponse.json({
        ok: true,
        saved: false,
        persistedToServer: false,
        migration0010Required: true,
      });
    }
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(deleteErr, 'Unable to remove saved stack.') },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    saved: false,
    persistedToServer: true,
  });
}
