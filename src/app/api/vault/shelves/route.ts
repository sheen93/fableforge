import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import {
  FALLBACK_TASTEMAKER_REEL_DETAILS,
  FALLBACK_TASTEMAKER_REELS,
  slugifyTastemakerReel,
} from '@/lib/community/reels-and-digest-engine';
import type { ProfileClass } from '@/lib/constants/classes';
import { normalizeCreatorClassState } from '@/lib/constants/classes';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { SeriesAspectRatio } from '@/lib/types/database.types';
import type {
  PublicTastemakerReelCard,
  PublicTastemakerReelDetail,
  PublicTastemakerReelItem,
  VaultShelf,
  VaultShelfItem,
} from '@/lib/types/phase10-community-pilots-hooks.types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_HYDRATE_SHELVES = 15;
const MAX_HYDRATE_ITEMS_PER_SHELF = 50;

interface RawShelfRow {
  id: string;
  user_id: string;
  owner_handle: string | null;
  owner_display_name: string;
  owner_class: string;
  name: string;
  slug: string | null;
  tagline: string;
  is_public: boolean;
  clone_count: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

interface RawShelfItemRow {
  id: string;
  shelf_id: string;
  user_id: string;
  series_id: string;
  episode_id: string | null;
  curator_note: string;
  sort_order: number;
  created_at: string;
}

interface SeriesLookupRow {
  id: string;
  creator_id: string;
  slug: string;
  title: string;
  logline: string;
  cover_poster_url: string | null;
  primary_aspect_ratio: SeriesAspectRatio;
  genre_tags: string[] | null;
}

interface CreatorLookupRow {
  id: string;
  handle: string;
  display_name: string;
}

interface OwnerCreatorRow {
  id: string;
  handle: string;
  display_name: string;
  tier?: string;
  profile_class?: ProfileClass;
  maker_level?: number;
  maker_badge_active?: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeOwnerClass(raw: string | null | undefined): ProfileClass {
  if (raw === 'maker' || raw === 'patron' || raw === 'collector') {
    return raw;
  }
  return 'collector';
}

function revalidateReelCaches(slug?: string | null): void {
  revalidateCatalogTags([CACHE_TAGS.REELS, CACHE_TAGS.EXPLORE]);
  try {
    revalidatePath('/reels');
    revalidatePath('/explore');
    if (slug) {
      revalidatePath(`/reels/${slug}`);
    }
  } catch (err) {
    console.warn('[api/vault/shelves] revalidatePath warning:', err);
  }
}

async function fetchOwnerProfile(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string
): Promise<{
  ownerHandle: string | null;
  ownerDisplayName: string;
  ownerClass: ProfileClass;
}> {
  const fullRes = await supabase
    .from('creators')
    .select('id, handle, display_name, tier, profile_class, maker_level, maker_badge_active')
    .eq('auth_user_id', userId)
    .maybeSingle();

  if (!fullRes.error && fullRes.data) {
    const row = fullRes.data as OwnerCreatorRow;
    const normalized = normalizeCreatorClassState({
      tier: row.tier as 'free' | 'founding_15' | 'pro_auteur' | 'studio' | undefined,
      profile_class: row.profile_class,
      maker_level: row.maker_level as 1 | 2 | 3 | 4 | 5 | undefined,
      maker_badge_active: row.maker_badge_active,
    });
    return {
      ownerHandle: row.handle,
      ownerDisplayName: row.display_name,
      ownerClass: normalized.profile_class,
    };
  }

  if (fullRes.error && isMissingSchemaError(fullRes.error)) {
    const fallbackRes = await supabase
      .from('creators')
      .select('id, handle, display_name, tier')
      .eq('auth_user_id', userId)
      .maybeSingle();
    if (fallbackRes.data) {
      const row = fallbackRes.data as OwnerCreatorRow;
      const normalized = normalizeCreatorClassState({
        tier: row.tier as 'free' | 'founding_15' | 'pro_auteur' | 'studio' | undefined,
      });
      return {
        ownerHandle: row.handle,
        ownerDisplayName: row.display_name,
        ownerClass: normalized.profile_class,
      };
    }
  }

  return {
    ownerHandle: null,
    ownerDisplayName: 'Collector',
    ownerClass: 'collector',
  };
}

async function enrichShelfItems(
  client: Awaited<ReturnType<typeof createClient>> | NonNullable<ReturnType<typeof createAdminClient>>,
  items: RawShelfItemRow[]
): Promise<{
  enrichedByShelf: Map<string, VaultShelfItem[]>;
  seriesMap: Map<string, SeriesLookupRow>;
  creatorMap: Map<string, CreatorLookupRow>;
}> {
  const enrichedByShelf = new Map<string, VaultShelfItem[]>();
  const seriesMap = new Map<string, SeriesLookupRow>();
  const creatorMap = new Map<string, CreatorLookupRow>();

  if (items.length === 0) {
    return { enrichedByShelf, seriesMap, creatorMap };
  }

  const seriesIds = Array.from(new Set(items.map((item) => item.series_id)));
  const { data: seriesRows, error: seriesErr } = await client
    .from('series')
    .select('id, creator_id, slug, title, logline, cover_poster_url, primary_aspect_ratio, genre_tags')
    .in('id', seriesIds);

  if (seriesErr) {
    console.warn('[api/vault/shelves] series enrichment warning:', seriesErr.message);
  }

  const creatorIdsSet = new Set<string>();
  for (const s of (seriesRows ?? []) as SeriesLookupRow[]) {
    seriesMap.set(s.id, s);
    if (s.creator_id) {
      creatorIdsSet.add(s.creator_id);
    }
  }

  const creatorIds = Array.from(creatorIdsSet);
  if (creatorIds.length > 0) {
    const { data: creatorRows, error: creatorErr } = await client
      .from('creators')
      .select('id, handle, display_name')
      .in('id', creatorIds);

    if (creatorErr) {
      console.warn('[api/vault/shelves] creator enrichment warning:', creatorErr.message);
    }

    for (const c of (creatorRows ?? []) as CreatorLookupRow[]) {
      creatorMap.set(c.id, c);
    }
  }

  for (const row of items) {
    const series = seriesMap.get(row.series_id);
    const creator = series ? creatorMap.get(series.creator_id) : undefined;
    const enriched: VaultShelfItem = {
      id: row.id,
      shelf_id: row.shelf_id,
      user_id: row.user_id,
      series_id: row.series_id,
      episode_id: row.episode_id,
      curator_note: row.curator_note ?? '',
      sort_order: row.sort_order ?? 0,
      created_at: row.created_at,
      series_slug: series?.slug,
      series_title: series?.title,
      series_logline: series?.logline,
      series_poster_url: series?.cover_poster_url ?? null,
      series_aspect_ratio: series?.primary_aspect_ratio,
      series_genre_tags: Array.isArray(series?.genre_tags) ? series.genre_tags : [],
      creator_handle: creator?.handle,
      creator_display_name: creator?.display_name,
    };

    const existing = enrichedByShelf.get(row.shelf_id) ?? [];
    existing.push(enriched);
    enrichedByShelf.set(row.shelf_id, existing);
  }

  return { enrichedByShelf, seriesMap, creatorMap };
}

function buildPublicReelCard(
  shelf: RawShelfRow,
  items: VaultShelfItem[]
): PublicTastemakerReelCard {
  const posterUrls = Array.from(
    new Set(
      items
        .map((item) => item.series_poster_url)
        .filter((url): url is string => typeof url === 'string' && url.length > 0)
    )
  ).slice(0, 4);

  const genreTags = Array.from(
    new Set(
      items.flatMap((item) =>
        Array.isArray(item.series_genre_tags) ? item.series_genre_tags : []
      )
    )
  ).slice(0, 6);

  return {
    id: shelf.id,
    slug: shelf.slug ?? shelf.id,
    name: shelf.name,
    tagline: shelf.tagline ?? '',
    ownerHandle: shelf.owner_handle,
    ownerDisplayName: shelf.owner_display_name,
    ownerClass: normalizeOwnerClass(shelf.owner_class),
    itemCount: items.length,
    cloneCount: shelf.clone_count ?? 0,
    posterUrls,
    genreTags,
    updatedAt: shelf.updated_at,
    source: 'database_0010',
  };
}

function buildPublicReelDetail(
  shelf: RawShelfRow,
  items: VaultShelfItem[]
): PublicTastemakerReelDetail {
  const detailItems: PublicTastemakerReelItem[] = items
    .filter((item) => Boolean(item.series_slug && item.series_title))
    .map((item) => ({
      seriesId: item.series_id,
      slug: item.series_slug ?? '',
      title: item.series_title ?? 'Untitled Series',
      logline: item.series_logline ?? '',
      posterUrl: item.series_poster_url ?? null,
      primaryAspectRatio: item.series_aspect_ratio ?? '16:9',
      genreTags: Array.isArray(item.series_genre_tags) ? item.series_genre_tags : [],
      creatorHandle: item.creator_handle ?? 'fableforge',
      creatorDisplayName: item.creator_display_name ?? 'Creator',
      curatorNote: item.curator_note ?? '',
      episodeId: item.episode_id,
    }));

  return {
    id: shelf.id,
    slug: shelf.slug ?? shelf.id,
    name: shelf.name,
    tagline: shelf.tagline ?? '',
    ownerHandle: shelf.owner_handle,
    ownerDisplayName: shelf.owner_display_name,
    ownerClass: normalizeOwnerClass(shelf.owner_class),
    cloneCount: shelf.clone_count ?? 0,
    updatedAt: shelf.updated_at,
    items: detailItems,
    source: 'database_0010',
  };
}

async function generateUniqueReelSlug(
  client: Awaited<ReturnType<typeof createClient>> | NonNullable<ReturnType<typeof createAdminClient>>,
  name: string,
  suffix: string
): Promise<string> {
  const base = slugifyTastemakerReel(name, suffix);
  const { data: existing } = await client
    .from('user_vault_shelves')
    .select('id')
    .eq('slug', base)
    .maybeSingle();

  if (!existing) {
    return base;
  }

  const rand = Math.floor(1000 + Math.random() * 8999);
  return `${base.slice(0, 84)}-${rand}`;
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const publicOnly = searchParams.get('publicOnly') === '1';
  const requestedSlug = searchParams.get('slug')?.trim().toLowerCase() ?? '';
  const isPublicMode = publicOnly || requestedSlug.length > 0;

  if (isPublicMode) {
    const matchedFallback = requestedSlug
      ? FALLBACK_TASTEMAKER_REEL_DETAILS[requestedSlug] ?? null
      : null;

    if (!isSupabaseConfigured()) {
      return NextResponse.json({
        ok: true,
        reels: FALLBACK_TASTEMAKER_REELS,
        reel: matchedFallback,
        schema0010Applied: false,
        migration0010Required: true,
      });
    }

    const supabase = await createClient();
    const reader = createAdminClient() ?? supabase;

    if (requestedSlug) {
      const { data: shelfRow, error: shelfErr } = await reader
        .from('user_vault_shelves')
        .select(
          'id, user_id, owner_handle, owner_display_name, owner_class, name, slug, tagline, is_public, clone_count, sort_order, created_at, updated_at'
        )
        .eq('is_public', true)
        .eq('slug', requestedSlug)
        .maybeSingle();

      if (shelfErr) {
        if (isMissingSchemaError(shelfErr)) {
          return NextResponse.json({
            ok: true,
            reels: FALLBACK_TASTEMAKER_REELS,
            reel: matchedFallback,
            schema0010Applied: false,
            migration0010Required: true,
          });
        }
        return NextResponse.json(
          { ok: false, error: getReadableSupabaseError(shelfErr, 'Unable to load tastemaker reel.') },
          { status: 400 }
        );
      }

      if (!shelfRow) {
        return NextResponse.json({
          ok: true,
          reel: matchedFallback,
          reels: [],
          schema0010Applied: true,
        });
      }

      const typedShelf = shelfRow as RawShelfRow;
      const { data: itemRows, error: itemsErr } = await reader
        .from('user_vault_shelf_items')
        .select('id, shelf_id, user_id, series_id, episode_id, curator_note, sort_order, created_at')
        .eq('shelf_id', typedShelf.id)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: false });

      if (itemsErr && isMissingSchemaError(itemsErr)) {
        return NextResponse.json({
          ok: true,
          reels: FALLBACK_TASTEMAKER_REELS,
          reel: matchedFallback,
          schema0010Applied: false,
          migration0010Required: true,
        });
      }

      const { enrichedByShelf } = await enrichShelfItems(
        reader,
        (itemRows ?? []) as RawShelfItemRow[]
      );
      const items = enrichedByShelf.get(typedShelf.id) ?? [];

      return NextResponse.json({
        ok: true,
        reel: buildPublicReelDetail(typedShelf, items),
        reels: [buildPublicReelCard(typedShelf, items)],
        schema0010Applied: true,
      });
    }

    const { data: shelvesData, error: shelvesErr } = await reader
      .from('user_vault_shelves')
      .select(
        'id, user_id, owner_handle, owner_display_name, owner_class, name, slug, tagline, is_public, clone_count, sort_order, created_at, updated_at'
      )
      .eq('is_public', true)
      .order('clone_count', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(60);

    if (shelvesErr) {
      if (isMissingSchemaError(shelvesErr)) {
        return NextResponse.json({
          ok: true,
          reels: FALLBACK_TASTEMAKER_REELS,
          reel: null,
          schema0010Applied: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(shelvesErr, 'Unable to load tastemaker reels.') },
        { status: 400 }
      );
    }

    const shelves = (shelvesData ?? []) as RawShelfRow[];
    if (shelves.length === 0) {
      return NextResponse.json({
        ok: true,
        reels: [] as PublicTastemakerReelCard[],
        reel: null,
        schema0010Applied: true,
      });
    }

    const shelfIds = shelves.map((s) => s.id);
    const { data: itemRows, error: itemsErr } = await reader
      .from('user_vault_shelf_items')
      .select('id, shelf_id, user_id, series_id, episode_id, curator_note, sort_order, created_at')
      .in('shelf_id', shelfIds)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (itemsErr && isMissingSchemaError(itemsErr)) {
      return NextResponse.json({
        ok: true,
        reels: FALLBACK_TASTEMAKER_REELS,
        reel: null,
        schema0010Applied: false,
        migration0010Required: true,
      });
    }

    const { enrichedByShelf } = await enrichShelfItems(
      reader,
      (itemRows ?? []) as RawShelfItemRow[]
    );

    const reels: PublicTastemakerReelCard[] = shelves.map((shelf) =>
      buildPublicReelCard(shelf, enrichedByShelf.get(shelf.id) ?? [])
    );

    return NextResponse.json({
      ok: true,
      reels,
      reel: null,
      schema0010Applied: true,
    });
  }

  // Personal authenticated Vault shelves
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

  const { data: shelvesData, error: shelvesErr } = await supabase
    .from('user_vault_shelves')
    .select(
      'id, user_id, owner_handle, owner_display_name, owner_class, name, slug, tagline, is_public, clone_count, sort_order, created_at, updated_at'
    )
    .eq('user_id', user.id)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (shelvesErr) {
    if (isMissingSchemaError(shelvesErr)) {
      return NextResponse.json({
        ok: true,
        shelves: [] as VaultShelf[],
        schema0010Applied: false,
        migration0010Required: true,
      });
    }
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(shelvesErr, 'Unable to load vault shelves.') },
      { status: 400 }
    );
  }

  const shelvesRows = (shelvesData ?? []) as RawShelfRow[];
  if (shelvesRows.length === 0) {
    return NextResponse.json({
      ok: true,
      shelves: [] as VaultShelf[],
      schema0010Applied: true,
    });
  }

  const shelfIds = shelvesRows.map((s) => s.id);
  const { data: itemRows, error: itemsErr } = await supabase
    .from('user_vault_shelf_items')
    .select('id, shelf_id, user_id, series_id, episode_id, curator_note, sort_order, created_at')
    .eq('user_id', user.id)
    .in('shelf_id', shelfIds)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });

  if (itemsErr && isMissingSchemaError(itemsErr)) {
    return NextResponse.json({
      ok: true,
      shelves: [] as VaultShelf[],
      schema0010Applied: false,
      migration0010Required: true,
    });
  }

  const { enrichedByShelf } = await enrichShelfItems(
    supabase,
    (itemRows ?? []) as RawShelfItemRow[]
  );

  const shelves: VaultShelf[] = shelvesRows.map((row) => ({
    ...row,
    owner_class: normalizeOwnerClass(row.owner_class),
    items: enrichedByShelf.get(row.id) ?? [],
  }));

  return NextResponse.json({
    ok: true,
    shelves,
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
    console.warn('[api/vault/shelves POST] invalid JSON:', err);
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const action = typeof body.action === 'string' ? body.action.trim() : '';

  if (action === 'hydrate_local_vault') {
    const rawShelves = Array.isArray(body.shelves) ? body.shelves : null;
    if (!rawShelves) {
      return NextResponse.json(
        { ok: false, error: 'shelves array is required for hydrate_local_vault.' },
        { status: 400 }
      );
    }

    const owner = await fetchOwnerProfile(supabase, user.id);
    const limitedShelves = rawShelves.slice(0, MAX_HYDRATE_SHELVES);

    const { data: existingShelves, error: existingErr } = await supabase
      .from('user_vault_shelves')
      .select('id, name')
      .eq('user_id', user.id);

    if (existingErr) {
      if (isMissingSchemaError(existingErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(existingErr, 'Unable to read existing shelves.') },
        { status: 400 }
      );
    }

    const shelfIdByName = new Map<string, string>();
    for (const row of (existingShelves ?? []) as Array<{ id: string; name: string }>) {
      shelfIdByName.set(row.name.trim().toLowerCase(), row.id);
    }

    let createdShelvesCount = 0;
    let syncedItemsCount = 0;

    for (let sIdx = 0; sIdx < limitedShelves.length; sIdx += 1) {
      const entry = limitedShelves[sIdx];
      if (!isPlainRecord(entry)) continue;
      const rawName = typeof entry.name === 'string' ? entry.name.trim().slice(0, 80) : '';
      if (!rawName) continue;
      const tagline = typeof entry.tagline === 'string' ? entry.tagline.trim().slice(0, 280) : '';

      let shelfId = shelfIdByName.get(rawName.toLowerCase());
      if (!shelfId) {
        const { data: insertedShelf, error: createErr } = await supabase
          .from('user_vault_shelves')
          .insert({
            user_id: user.id,
            owner_handle: owner.ownerHandle,
            owner_display_name: owner.ownerDisplayName,
            owner_class: owner.ownerClass,
            name: rawName,
            tagline,
            is_public: false,
            sort_order: sIdx,
          })
          .select('id')
          .single();

        if (createErr) {
          if (isMissingSchemaError(createErr)) {
            return NextResponse.json({
              ok: true,
              persistedToServer: false,
              migration0010Required: true,
            });
          }
          console.warn('[api/vault/shelves hydrate] shelf insert warning:', createErr.message);
          continue;
        }
        shelfId = (insertedShelf as { id: string }).id;
        shelfIdByName.set(rawName.toLowerCase(), shelfId);
        createdShelvesCount += 1;
      }

      const rawItems = Array.isArray(entry.items)
        ? entry.items.slice(0, MAX_HYDRATE_ITEMS_PER_SHELF)
        : [];
      for (let iIdx = 0; iIdx < rawItems.length; iIdx += 1) {
        const item = rawItems[iIdx];
        if (!isPlainRecord(item)) continue;
        const seriesId = typeof item.seriesId === 'string' ? item.seriesId.trim() : '';
        if (!UUID_RE.test(seriesId)) continue;
        const episodeId =
          typeof item.episodeId === 'string' && UUID_RE.test(item.episodeId.trim())
            ? item.episodeId.trim()
            : null;
        const curatorNote =
          typeof item.curatorNote === 'string' ? item.curatorNote.trim().slice(0, 500) : '';

        const { error: upsertItemErr } = await supabase
          .from('user_vault_shelf_items')
          .upsert(
            {
              shelf_id: shelfId,
              user_id: user.id,
              series_id: seriesId,
              episode_id: episodeId,
              curator_note: curatorNote,
              sort_order: iIdx,
            },
            { onConflict: 'shelf_id,series_id', ignoreDuplicates: true }
          );

        if (upsertItemErr) {
          if (isMissingSchemaError(upsertItemErr)) {
            return NextResponse.json({
              ok: true,
              persistedToServer: false,
              migration0010Required: true,
            });
          }
          console.warn('[api/vault/shelves hydrate] item upsert warning:', upsertItemErr.message);
        } else {
          syncedItemsCount += 1;
        }
      }
    }

    revalidateReelCaches();
    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      createdShelvesCount,
      syncedItemsCount,
    });
  }

  if (action === 'create_shelf') {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 1 || name.length > 80) {
      return NextResponse.json(
        { ok: false, error: 'Shelf name must be between 1 and 80 characters.' },
        { status: 400 }
      );
    }
    const tagline =
      typeof body.tagline === 'string' ? body.tagline.trim().slice(0, 280) : '';
    const isPublic = typeof body.is_public === 'boolean' ? body.is_public : false;

    const owner = await fetchOwnerProfile(supabase, user.id);
    const suffix = owner.ownerHandle ?? user.id.slice(0, 6);
    const requestedSlug = typeof body.slug === 'string' ? body.slug.trim() : '';
    const slug =
      isPublic || requestedSlug.length > 0
        ? await generateUniqueReelSlug(
            supabase,
            requestedSlug.length > 0 ? requestedSlug : name,
            requestedSlug.length > 0 ? '' : suffix
          )
        : null;

    const { data: created, error: createErr } = await supabase
      .from('user_vault_shelves')
      .insert({
        user_id: user.id,
        owner_handle: owner.ownerHandle,
        owner_display_name: owner.ownerDisplayName,
        owner_class: owner.ownerClass,
        name,
        slug,
        tagline,
        is_public: isPublic,
      })
      .select(
        'id, user_id, owner_handle, owner_display_name, owner_class, name, slug, tagline, is_public, clone_count, sort_order, created_at, updated_at'
      )
      .single();

    if (createErr) {
      if (isMissingSchemaError(createErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(createErr, 'Unable to create vault shelf.') },
        { status: 400 }
      );
    }

    const row = created as RawShelfRow;
    revalidateReelCaches(row.slug);

    const shelf: VaultShelf = {
      ...row,
      owner_class: normalizeOwnerClass(row.owner_class),
      items: [],
    };
    return NextResponse.json({ ok: true, persistedToServer: true, shelf }, { status: 201 });
  }

  if (action === 'add_item') {
    const shelfId = typeof body.shelfId === 'string' ? body.shelfId.trim() : '';
    const seriesId = typeof body.seriesId === 'string' ? body.seriesId.trim() : '';
    if (!UUID_RE.test(shelfId) || !UUID_RE.test(seriesId)) {
      return NextResponse.json(
        { ok: false, error: 'Valid shelfId and seriesId UUIDs are required.' },
        { status: 400 }
      );
    }
    const episodeId =
      typeof body.episodeId === 'string' && body.episodeId.trim()
        ? body.episodeId.trim()
        : null;
    if (episodeId && !UUID_RE.test(episodeId)) {
      return NextResponse.json({ ok: false, error: 'Invalid episodeId UUID.' }, { status: 400 });
    }
    const curatorNote =
      typeof body.curatorNote === 'string' ? body.curatorNote.trim().slice(0, 500) : '';

    const { data: ownedShelf, error: shelfCheckErr } = await supabase
      .from('user_vault_shelves')
      .select('id, slug')
      .eq('id', shelfId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (shelfCheckErr) {
      if (isMissingSchemaError(shelfCheckErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(shelfCheckErr, 'Unable to verify shelf.') },
        { status: 400 }
      );
    }

    if (!ownedShelf) {
      return NextResponse.json(
        { ok: false, error: 'Vault shelf not found or not owned by you.' },
        { status: 404 }
      );
    }

    const { data: savedItem, error: upsertErr } = await supabase
      .from('user_vault_shelf_items')
      .upsert(
        {
          shelf_id: shelfId,
          user_id: user.id,
          series_id: seriesId,
          episode_id: episodeId,
          curator_note: curatorNote,
        },
        { onConflict: 'shelf_id,series_id' }
      )
      .select('id, shelf_id, user_id, series_id, episode_id, curator_note, sort_order, created_at')
      .single();

    if (upsertErr) {
      if (isMissingSchemaError(upsertErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(upsertErr, 'Unable to add item to shelf.') },
        { status: 400 }
      );
    }

    await supabase
      .from('user_vault_shelves')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', shelfId)
      .eq('user_id', user.id);

    revalidateReelCaches((ownedShelf as { slug: string | null }).slug);
    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      item: savedItem as RawShelfItemRow,
    });
  }

  if (action === 'remove_item') {
    const itemId = typeof body.itemId === 'string' ? body.itemId.trim() : '';
    if (!UUID_RE.test(itemId)) {
      return NextResponse.json({ ok: false, error: 'Valid itemId UUID is required.' }, { status: 400 });
    }

    const { error: deleteErr } = await supabase
      .from('user_vault_shelf_items')
      .delete()
      .eq('id', itemId)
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
        { ok: false, error: getReadableSupabaseError(deleteErr, 'Unable to remove shelf item.') },
        { status: 400 }
      );
    }

    revalidateReelCaches();
    return NextResponse.json({ ok: true, persistedToServer: true });
  }

  if (action === 'clone_reel') {
    const sourceSlug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    const sourceShelfId = typeof body.shelfId === 'string' ? body.shelfId.trim() : '';

    if (!sourceSlug && (!sourceShelfId || !UUID_RE.test(sourceShelfId))) {
      return NextResponse.json(
        { ok: false, error: 'Provide a valid public reel slug or shelfId to clone.' },
        { status: 400 }
      );
    }

    const query = supabase
      .from('user_vault_shelves')
      .select('id, name, tagline, slug, clone_count, is_public')
      .eq('is_public', true);

    const { data: sourceShelf, error: sourceErr } = sourceSlug
      ? await query.eq('slug', sourceSlug).maybeSingle()
      : await query.eq('id', sourceShelfId).maybeSingle();

    if (sourceErr) {
      if (isMissingSchemaError(sourceErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(sourceErr, 'Unable to locate reel to clone.') },
        { status: 400 }
      );
    }

    if (!sourceShelf) {
      return NextResponse.json(
        { ok: false, error: 'Public tastemaker reel not found.' },
        { status: 404 }
      );
    }

    const typedSource = sourceShelf as {
      id: string;
      name: string;
      tagline: string;
      slug: string | null;
      clone_count: number;
    };

    const owner = await fetchOwnerProfile(supabase, user.id);

    const { data: existingNames } = await supabase
      .from('user_vault_shelves')
      .select('name')
      .eq('user_id', user.id);

    const taken = new Set(
      ((existingNames ?? []) as Array<{ name: string }>).map((r) => r.name.trim().toLowerCase())
    );
    let clonedName = typedSource.name.slice(0, 72);
    if (taken.has(clonedName.toLowerCase())) {
      let attempt = 2;
      while (taken.has(`${clonedName} (${attempt})`.toLowerCase()) && attempt < 50) {
        attempt += 1;
      }
      clonedName = `${clonedName} (${attempt})`.slice(0, 80);
    }

    const { data: createdShelf, error: createErr } = await supabase
      .from('user_vault_shelves')
      .insert({
        user_id: user.id,
        owner_handle: owner.ownerHandle,
        owner_display_name: owner.ownerDisplayName,
        owner_class: owner.ownerClass,
        name: clonedName,
        tagline: typedSource.tagline ?? '',
        is_public: false,
      })
      .select(
        'id, user_id, owner_handle, owner_display_name, owner_class, name, slug, tagline, is_public, clone_count, sort_order, created_at, updated_at'
      )
      .single();

    if (createErr) {
      if (isMissingSchemaError(createErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(createErr, 'Unable to clone reel into Vault.') },
        { status: 400 }
      );
    }

    const newShelf = createdShelf as RawShelfRow;

    const { data: sourceItems } = await supabase
      .from('user_vault_shelf_items')
      .select('series_id, episode_id, curator_note, sort_order')
      .eq('shelf_id', typedSource.id)
      .order('sort_order', { ascending: true });

    const itemsToCopy = (sourceItems ?? []) as Array<{
      series_id: string;
      episode_id: string | null;
      curator_note: string;
      sort_order: number;
    }>;

    if (itemsToCopy.length > 0) {
      const insertPayload = itemsToCopy.slice(0, MAX_HYDRATE_ITEMS_PER_SHELF).map((item, idx) => ({
        shelf_id: newShelf.id,
        user_id: user.id,
        series_id: item.series_id,
        episode_id: item.episode_id,
        curator_note: item.curator_note ?? '',
        sort_order: item.sort_order ?? idx,
      }));
      const { error: copyErr } = await supabase
        .from('user_vault_shelf_items')
        .upsert(insertPayload, { onConflict: 'shelf_id,series_id', ignoreDuplicates: true });

      if (copyErr) {
        console.warn('[api/vault/shelves clone] copy items warning:', copyErr.message);
      }
    }

    const adminClient = createAdminClient();
    const nextCloneCount = (typedSource.clone_count ?? 0) + 1;
    if (adminClient) {
      const { error: bumpErr } = await adminClient
        .from('user_vault_shelves')
        .update({ clone_count: nextCloneCount })
        .eq('id', typedSource.id);
      if (bumpErr) {
        console.warn('[api/vault/shelves clone] clone_count bump warning:', bumpErr.message);
      }
    }

    revalidateReelCaches(typedSource.slug);

    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      cloneCount: nextCloneCount,
      shelf: {
        ...newShelf,
        owner_class: normalizeOwnerClass(newShelf.owner_class),
        items: [],
      } satisfies VaultShelf,
    });
  }

  return NextResponse.json(
    { ok: false, error: 'Unsupported vault shelf action.' },
    { status: 400 }
  );
}

export async function PATCH(request: NextRequest) {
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
    console.warn('[api/vault/shelves PATCH] invalid JSON:', err);
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const id = typeof body.id === 'string' ? body.id.trim() : '';
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: 'Valid shelf id UUID is required.' }, { status: 400 });
  }

  const { data: existing, error: existingErr } = await supabase
    .from('user_vault_shelves')
    .select('id, name, slug, is_public, owner_handle')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();

  if (existingErr) {
    if (isMissingSchemaError(existingErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0010Required: true,
      });
    }
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(existingErr, 'Unable to read shelf.') },
      { status: 400 }
    );
  }

  if (!existing) {
    return NextResponse.json(
      { ok: false, error: 'Vault shelf not found or not owned by you.' },
      { status: 404 }
    );
  }

  const typedExisting = existing as {
    id: string;
    name: string;
    slug: string | null;
    is_public: boolean;
    owner_handle: string | null;
  };

  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (typeof body.name === 'string') {
    const cleanName = body.name.trim();
    if (cleanName.length < 1 || cleanName.length > 80) {
      return NextResponse.json(
        { ok: false, error: 'Shelf name must be between 1 and 80 characters.' },
        { status: 400 }
      );
    }
    updatePayload.name = cleanName;
  }

  if (typeof body.tagline === 'string') {
    updatePayload.tagline = body.tagline.trim().slice(0, 280);
  }

  const nextIsPublic =
    typeof body.is_public === 'boolean' ? body.is_public : typedExisting.is_public;
  if (typeof body.is_public === 'boolean') {
    updatePayload.is_public = nextIsPublic;
  }

  if (typeof body.slug === 'string' && body.slug.trim().length > 0) {
    const sanitized = slugifyTastemakerReel(body.slug.trim(), '');
    if (sanitized !== typedExisting.slug) {
      updatePayload.slug = await generateUniqueReelSlug(supabase, sanitized, '');
    }
  } else if (nextIsPublic && !typedExisting.slug) {
    const baseName =
      typeof updatePayload.name === 'string' ? updatePayload.name : typedExisting.name;
    updatePayload.slug = await generateUniqueReelSlug(
      supabase,
      baseName,
      typedExisting.owner_handle ?? user.id.slice(0, 6)
    );
  }

  const { data: updated, error: updateErr } = await supabase
    .from('user_vault_shelves')
    .update(updatePayload)
    .eq('id', id)
    .eq('user_id', user.id)
    .select(
      'id, user_id, owner_handle, owner_display_name, owner_class, name, slug, tagline, is_public, clone_count, sort_order, created_at, updated_at'
    )
    .single();

  if (updateErr) {
    if (isMissingSchemaError(updateErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0010Required: true,
      });
    }
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(updateErr, 'Unable to update vault shelf.') },
      { status: 400 }
    );
  }

  const updatedRow = updated as RawShelfRow;
  revalidateReelCaches(typedExisting.slug);
  if (updatedRow.slug && updatedRow.slug !== typedExisting.slug) {
    revalidateReelCaches(updatedRow.slug);
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    shelf: {
      ...updatedRow,
      owner_class: normalizeOwnerClass(updatedRow.owner_class),
      items: [],
    } satisfies VaultShelf,
  });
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

  let id = request.nextUrl.searchParams.get('id')?.trim() ?? '';
  if (!id) {
    try {
      const parsed: unknown = await request.json();
      if (isPlainRecord(parsed) && typeof parsed.id === 'string') {
        id = parsed.id.trim();
      }
    } catch (err) {
      console.warn('[api/vault/shelves DELETE] optional JSON body absent or invalid:', err);
    }
  }

  if (!UUID_RE.test(id)) {
    return NextResponse.json({ ok: false, error: 'Valid shelf id UUID is required.' }, { status: 400 });
  }

  const { data: deleted, error: deleteErr } = await supabase
    .from('user_vault_shelves')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
    .select('id, slug')
    .maybeSingle();

  if (deleteErr) {
    if (isMissingSchemaError(deleteErr)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0010Required: true,
      });
    }
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(deleteErr, 'Unable to delete vault shelf.') },
      { status: 400 }
    );
  }

  revalidateReelCaches((deleted as { slug?: string | null } | null)?.slug ?? null);
  return NextResponse.json({ ok: true, persistedToServer: true });
}
