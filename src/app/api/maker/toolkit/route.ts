import { NextRequest, NextResponse } from 'next/server';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import type {
  MakerToolkitCategory,
  MakerToolkitItem,
} from '@/lib/types/phase4-bounties-maker.types';

const ALLOWED_CATEGORIES = new Set<MakerToolkitCategory>([
  'video_model',
  'image_model',
  'audio_voice',
  'editing_nle',
  'lora_checkpoint',
  'prompt_preset',
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ToolkitCreateBody {
  tool_name?: unknown;
  category?: unknown;
  tool_slug?: unknown;
  external_url?: unknown;
  preset_notes?: unknown;
  is_pinned?: unknown;
}

interface ToolkitDeleteBody {
  id?: unknown;
}

function sanitizeToolSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned.length > 0 ? cleaned : null;
}

function buildEphemeralItem(params: {
  userId: string | null;
  creatorId: string | null;
  toolName: string;
  category: MakerToolkitCategory;
  toolSlug: string | null;
  externalUrl: string | null;
  presetNotes: string | null;
  isPinned: boolean;
}): MakerToolkitItem {
  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  return {
    id: `local-${randomId}`,
    user_id: params.userId,
    creator_id: params.creatorId,
    tool_name: params.toolName,
    category: params.category,
    tool_slug: params.toolSlug,
    external_url: params.externalUrl,
    preset_notes: params.presetNotes,
    is_pinned: params.isPinned,
    created_at: new Date().toISOString(),
    source: 'local',
  };
}

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      items: [] as MakerToolkitItem[],
      schema0004Applied: false,
      configured: false,
    });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  const { data, error } = await supabase
    .from('maker_toolkit_items')
    .select('*')
    .eq('user_id', user.id)
    .order('is_pinned', { ascending: false })
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error)) {
      return NextResponse.json({
        items: [] as MakerToolkitItem[],
        schema0004Applied: false,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(error, 'Unable to load toolkit items.') },
      { status: 400 }
    );
  }

  const items: MakerToolkitItem[] = ((data ?? []) as MakerToolkitItem[]).map((row) => ({
    ...row,
    source: 'manual',
  }));

  return NextResponse.json({
    items,
    schema0004Applied: true,
  });
}

export async function POST(request: NextRequest) {
  const configured = isSupabaseConfigured();
  let userId: string | null = null;
  let supabaseClient: Awaited<ReturnType<typeof createClient>> | null = null;

  if (configured) {
    supabaseClient = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabaseClient.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }
    userId = user.id;
  }

  let body: ToolkitCreateBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ error: 'JSON request body must be an object.' }, { status: 400 });
    }
    body = parsed as ToolkitCreateBody;
  } catch (err) {
    console.warn('[api/maker/toolkit POST] invalid JSON body:', err);
    return NextResponse.json({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const toolName = typeof body.tool_name === 'string' ? body.tool_name.trim() : '';
  if (toolName.length < 1 || toolName.length > 80) {
    return NextResponse.json(
      { error: 'Tool or preset name must be between 1 and 80 characters.' },
      { status: 400 }
    );
  }

  const rawCategory = typeof body.category === 'string' ? body.category.trim() : '';
  if (!ALLOWED_CATEGORIES.has(rawCategory as MakerToolkitCategory)) {
    return NextResponse.json(
      { error: 'Invalid toolkit category.' },
      { status: 400 }
    );
  }
  const category = rawCategory as MakerToolkitCategory;

  const rawExternalUrl =
    typeof body.external_url === 'string' ? body.external_url.trim() : '';
  if (rawExternalUrl && !isSafeExternalHttpUrl(rawExternalUrl)) {
    return NextResponse.json(
      { error: 'External URL must start with http:// or https://.' },
      { status: 400 }
    );
  }
  const externalUrl = rawExternalUrl || null;

  const rawNotes = typeof body.preset_notes === 'string' ? body.preset_notes.trim() : '';
  const presetNotes = rawNotes ? rawNotes.slice(0, 2000) : null;

  const toolSlug =
    sanitizeToolSlug(body.tool_slug) ?? sanitizeToolSlug(toolName);
  const isPinned = typeof body.is_pinned === 'boolean' ? body.is_pinned : true;

  if (!configured || !supabaseClient || !userId) {
    const ephemeralItem = buildEphemeralItem({
      userId: null,
      creatorId: null,
      toolName,
      category,
      toolSlug,
      externalUrl,
      presetNotes,
      isPinned,
    });
    return NextResponse.json({
      ok: true,
      persistedToServer: false,
      migrationRequired: false,
      item: ephemeralItem,
    });
  }

  let creatorId: string | null = null;
  const { data: creatorRow, error: creatorLookupError } = await supabaseClient
    .from('creators')
    .select('id')
    .eq('auth_user_id', userId)
    .maybeSingle();

  if (creatorLookupError) {
    console.warn('[api/maker/toolkit POST] creator lookup warning:', creatorLookupError.message);
  } else if (creatorRow && typeof (creatorRow as { id?: unknown }).id === 'string') {
    creatorId = (creatorRow as { id: string }).id;
  }

  const { data: inserted, error: insertError } = await supabaseClient
    .from('maker_toolkit_items')
    .insert({
      user_id: userId,
      creator_id: creatorId,
      tool_name: toolName,
      category,
      tool_slug: toolSlug,
      external_url: externalUrl,
      preset_notes: presetNotes,
      is_pinned: isPinned,
    })
    .select('*')
    .single();

  if (insertError) {
    if (isMissingSchemaError(insertError)) {
      const ephemeralItem = buildEphemeralItem({
        userId,
        creatorId,
        toolName,
        category,
        toolSlug,
        externalUrl,
        presetNotes,
        isPinned,
      });
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migrationRequired: true,
        item: ephemeralItem,
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(insertError, 'Unable to save toolkit item.') },
      { status: 400 }
    );
  }

  const savedItem: MakerToolkitItem = {
    ...(inserted as MakerToolkitItem),
    source: 'manual',
  };

  return NextResponse.json(
    {
      ok: true,
      persistedToServer: true,
      migrationRequired: false,
      item: savedItem,
    },
    { status: 201 }
  );
}

export async function DELETE(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      ok: true,
      persistedToServer: false,
      migrationRequired: false,
    });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
  }

  let id = request.nextUrl.searchParams.get('id')?.trim() ?? '';
  if (!id) {
    try {
      const parsed: unknown = await request.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const body = parsed as ToolkitDeleteBody;
        if (typeof body.id === 'string') {
          id = body.id.trim();
        }
      }
    } catch (err) {
      console.warn('[api/maker/toolkit DELETE] optional JSON body absent or invalid:', err);
    }
  }

  if (!id) {
    return NextResponse.json({ error: 'Toolkit item id is required.' }, { status: 400 });
  }

  if (id.startsWith('local-')) {
    return NextResponse.json({
      ok: true,
      persistedToServer: false,
      migrationRequired: false,
    });
  }

  if (!UUID_REGEX.test(id)) {
    return NextResponse.json({ error: 'Invalid toolkit item id.' }, { status: 400 });
  }

  const { error: deleteError } = await supabase
    .from('maker_toolkit_items')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id);

  if (deleteError) {
    if (isMissingSchemaError(deleteError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migrationRequired: true,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(deleteError, 'Unable to delete toolkit item.') },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migrationRequired: false,
  });
}
