import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError, isMissingTableError } from '@/lib/supabase/errors';

interface ProgressBody {
  seriesId?: unknown;
  episodeId?: unknown;
  lastPositionSeconds?: unknown;
}

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: true, persistedToServer: false });
  }

  let body: ProgressBody;
  try {
    body = (await request.json()) as ProgressBody;
  } catch (err) {
    console.warn('[api/progress] invalid JSON body:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
  const episodeId = typeof body.episodeId === 'string' ? body.episodeId.trim() : '';
  const lastPositionSeconds =
    typeof body.lastPositionSeconds === 'number' && Number.isFinite(body.lastPositionSeconds)
      ? Math.max(0, Math.floor(body.lastPositionSeconds))
      : 0;

  if (!seriesId || !episodeId) {
    return NextResponse.json({ error: 'seriesId and episodeId are required.' }, { status: 400 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ ok: true, persistedToServer: false });
  }

  const { error: upsertError } = await supabase.from('watch_progress').upsert(
    {
      user_id: user.id,
      series_id: seriesId,
      episode_id: episodeId,
      last_position_seconds: lastPositionSeconds,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,series_id' }
  );

  if (upsertError) {
    if (isMissingTableError(upsertError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migrationRequired: true,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(upsertError, 'Unable to record watch progress.') },
      { status: 400 }
    );
  }

  return NextResponse.json({ ok: true, persistedToServer: true });
}
