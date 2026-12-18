import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { isSafeExternalHttpUrl, sanitizeHandle } from '@/lib/video/providers';

interface CreatorPayload {
  handle?: unknown;
  display_name?: unknown;
  bio?: unknown;
  avatar_url?: unknown;
  x_handle?: unknown;
  youtube_channel_url?: unknown;
}

const HANDLE_PATTERN = /^[a-z0-9_]{2,32}$/;

function optionalSafeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return isSafeExternalHttpUrl(trimmed) ? trimmed : null;
}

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

  let body: CreatorPayload;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'JSON request body must be an object.' }, { status: 400 });
    }
    body = parsed as CreatorPayload;
  } catch (err) {
    console.warn('[api/studio/creator POST] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const rawHandle = typeof body.handle === 'string' ? body.handle : '';
  const handle = sanitizeHandle(rawHandle);
  const displayName = typeof body.display_name === 'string' ? body.display_name.trim() : '';

  if (!HANDLE_PATTERN.test(handle)) {
    return NextResponse.json(
      {
        error:
          'Handle must be 2–32 lowercase characters using only letters, numbers, and underscores.',
      },
      { status: 400 }
    );
  }

  if (displayName.length < 2 || displayName.length > 80) {
    return NextResponse.json(
      { error: 'Display name must be between 2 and 80 characters.' },
      { status: 400 }
    );
  }

  if (typeof body.avatar_url === 'string' && body.avatar_url.trim() && !optionalSafeUrl(body.avatar_url)) {
    return NextResponse.json(
      { error: 'Avatar URL must be a valid http:// or https:// image link.' },
      { status: 400 }
    );
  }

  if (
    typeof body.youtube_channel_url === 'string' &&
    body.youtube_channel_url.trim() &&
    !optionalSafeUrl(body.youtube_channel_url)
  ) {
    return NextResponse.json(
      { error: 'YouTube channel URL must start with http:// or https://.' },
      { status: 400 }
    );
  }

  const { data: existingCreator } = await supabase
    .from('creators')
    .select('*')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (existingCreator) {
    return NextResponse.json({ creator: existingCreator });
  }

  const baseFields = {
    auth_user_id: user.id,
    handle,
    display_name: displayName,
    bio: typeof body.bio === 'string' ? body.bio.trim().slice(0, 2000) || null : null,
    avatar_url: optionalSafeUrl(body.avatar_url),
    x_handle:
      typeof body.x_handle === 'string'
        ? body.x_handle.trim().replace(/^@+/, '').slice(0, 64) || null
        : null,
    youtube_channel_url: optionalSafeUrl(body.youtube_channel_url),
    is_claimed: true,
  };

  let { data: inserted, error: insertError } = await supabase
    .from('creators')
    .insert({
      ...baseFields,
      profile_class: 'maker',
      maker_level: 1,
      maker_badge_active: false,
    })
    .select('*')
    .single();

  if (insertError && isMissingSchemaError(insertError)) {
    const fallbackRes = await supabase
      .from('creators')
      .insert(baseFields)
      .select('*')
      .single();
    inserted = fallbackRes.data;
    insertError = fallbackRes.error;
  }

  if (insertError) {
    if (insertError.code === '42501') {
      return NextResponse.json(
        {
          error:
            'Creator self-onboarding requires running migration 0002_mvp_feed_library_pwa.sql in Supabase SQL Editor.',
          migrationRequired: true,
        },
        { status: 403 }
      );
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(insertError, 'Unable to create creator channel.') },
      { status: 400 }
    );
  }

  revalidateCatalogTags([CACHE_TAGS.CREATORS, CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE]);

  return NextResponse.json({ creator: inserted }, { status: 201 });
}

export async function PATCH(request: NextRequest) {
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

  let body: CreatorPayload;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'JSON request body must be an object.' }, { status: 400 });
    }
    body = parsed as CreatorPayload;
  } catch (err) {
    console.warn('[api/studio/creator PATCH] invalid JSON:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const displayName = typeof body.display_name === 'string' ? body.display_name.trim() : '';
  if (displayName.length < 2 || displayName.length > 80) {
    return NextResponse.json(
      { error: 'Display name must be between 2 and 80 characters.' },
      { status: 400 }
    );
  }

  if (typeof body.avatar_url === 'string' && body.avatar_url.trim() && !optionalSafeUrl(body.avatar_url)) {
    return NextResponse.json(
      { error: 'Avatar URL must be a valid http:// or https:// image link.' },
      { status: 400 }
    );
  }

  if (
    typeof body.youtube_channel_url === 'string' &&
    body.youtube_channel_url.trim() &&
    !optionalSafeUrl(body.youtube_channel_url)
  ) {
    return NextResponse.json(
      { error: 'YouTube channel URL must start with http:// or https://.' },
      { status: 400 }
    );
  }

  const updateFields: Record<string, string | null> = {
    display_name: displayName,
    bio: typeof body.bio === 'string' ? body.bio.trim().slice(0, 2000) || null : null,
    avatar_url: optionalSafeUrl(body.avatar_url),
    x_handle:
      typeof body.x_handle === 'string'
        ? body.x_handle.trim().replace(/^@+/, '').slice(0, 64) || null
        : null,
    youtube_channel_url: optionalSafeUrl(body.youtube_channel_url),
    updated_at: new Date().toISOString(),
  };

  if (typeof body.handle === 'string' && body.handle.trim()) {
    const cleanHandle = sanitizeHandle(body.handle);
    if (!HANDLE_PATTERN.test(cleanHandle)) {
      return NextResponse.json(
        {
          error:
            'Handle must be 2–32 lowercase characters using only letters, numbers, and underscores.',
        },
        { status: 400 }
      );
    }
    updateFields.handle = cleanHandle;
  }

  const { data: updated, error: updateError } = await supabase
    .from('creators')
    .update(updateFields)
    .eq('auth_user_id', user.id)
    .select('*')
    .single();

  if (updateError) {
    return NextResponse.json(
      { error: getReadableSupabaseError(updateError, 'Unable to update creator profile.') },
      { status: 400 }
    );
  }

  revalidateCatalogTags([CACHE_TAGS.CREATORS, CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE]);

  return NextResponse.json({ creator: updated });
}
