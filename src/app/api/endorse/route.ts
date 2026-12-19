import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { EndorsementCategory } from '@/lib/types/phase10-community-pilots-hooks.types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_CATEGORIES = new Set<EndorsementCategory>(['consistency', 'lore', 'sound']);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
    return NextResponse.json(
      { ok: false, error: 'Authentication required to endorse craft.' },
      { status: 401 }
    );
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
    console.warn('[api/endorse POST] invalid JSON:', err);
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
  const categoryRaw = typeof body.category === 'string' ? body.category.trim().toLowerCase() : '';

  if (!UUID_RE.test(seriesId) || !VALID_CATEGORIES.has(categoryRaw as EndorsementCategory)) {
    return NextResponse.json(
      { ok: false, error: 'Provide a valid seriesId and category (consistency | lore | sound).' },
      { status: 400 }
    );
  }
  const category = categoryRaw as EndorsementCategory;

  const { data: existing, error: lookupErr } = await supabase
    .from('series_endorsements')
    .select('id')
    .eq('series_id', seriesId)
    .eq('user_id', user.id)
    .eq('category', category)
    .maybeSingle();

  if (lookupErr) {
    if (isMissingSchemaError(lookupErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0010Required: true,
      });
    }
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(lookupErr, 'Unable to read endorsement state.') },
      { status: 400 }
    );
  }

  if (existing && typeof (existing as { id?: unknown }).id === 'string') {
    const { error: deleteErr } = await supabase
      .from('series_endorsements')
      .delete()
      .eq('id', (existing as { id: string }).id)
      .eq('user_id', user.id);

    if (deleteErr) {
      if (isMissingSchemaError(deleteErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(deleteErr, 'Unable to remove endorsement.') },
        { status: 400 }
      );
    }
  } else {
    const { error: insertErr } = await supabase.from('series_endorsements').insert({
      series_id: seriesId,
      user_id: user.id,
      category,
    });

    if (insertErr) {
      if (isMissingSchemaError(insertErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(insertErr, 'Unable to record endorsement.') },
        { status: 400 }
      );
    }
  }

  const [seriesRes, viewerRes] = await Promise.all([
    supabase
      .from('series')
      .select('endorsement_consistency, endorsement_lore, endorsement_sound')
      .eq('id', seriesId)
      .maybeSingle(),
    supabase
      .from('series_endorsements')
      .select('category')
      .eq('series_id', seriesId)
      .eq('user_id', user.id),
  ]);

  const counts = (seriesRes.data ?? {}) as {
    endorsement_consistency?: number;
    endorsement_lore?: number;
    endorsement_sound?: number;
  };

  const viewerEndorsedCategories: EndorsementCategory[] = ((viewerRes.data ?? []) as Array<{ category: string }>)
    .map((r) => r.category)
    .filter((c): c is EndorsementCategory => VALID_CATEGORIES.has(c as EndorsementCategory));

  revalidateCatalogTags([CACHE_TAGS.SERIES, CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE]);

  return NextResponse.json({
    ok: true,
    consistency: counts.endorsement_consistency ?? 0,
    lore: counts.endorsement_lore ?? 0,
    sound: counts.endorsement_sound ?? 0,
    viewerEndorsedCategories,
    persistedToServer: true,
  });
}
