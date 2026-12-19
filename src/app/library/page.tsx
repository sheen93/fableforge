import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { getCurrentUserContext, getLibraryData } from '@/lib/data/queries';
import { createClient } from '@/lib/supabase/server';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type { ProfileClass } from '@/lib/constants/classes';
import type { SeriesAspectRatio } from '@/lib/types/database.types';
import type {
  SavedStackCloudItem,
  VaultShelf as CloudVaultShelf,
  VaultShelfItem,
} from '@/lib/types/phase10-community-pilots-hooks.types';
import { LibraryVault } from '@/components/library/LibraryVault';

export const metadata: Metadata = {
  title: 'Personal Vault',
  description:
    'Resume watching synthetic cinema, browse your saved series, episodes, Show Bible prompt stacks, followed auteurs, and publish Tastemaker Reels.',
};

interface RawCloudShelfRow {
  id: string;
  user_id: string;
  owner_handle: string | null;
  owner_display_name: string | null;
  owner_class: string | null;
  name: string;
  slug: string | null;
  tagline: string | null;
  is_public: boolean | null;
  clone_count: number | null;
  sort_order: number | null;
  created_at: string;
  updated_at: string;
}

interface RawCloudShelfItemRow {
  id: string;
  shelf_id: string;
  user_id: string;
  series_id: string;
  episode_id: string | null;
  curator_note: string | null;
  sort_order: number | null;
  created_at: string;
}

interface RawSeriesInfoRow {
  id: string;
  creator_id: string;
  slug: string;
  title: string;
  logline: string;
  cover_poster_url: string | null;
  primary_aspect_ratio: SeriesAspectRatio;
  genre_tags: string[] | null;
}

interface RawCreatorInfoRow {
  id: string;
  handle: string;
  display_name: string;
}

interface RawSavedStackRow {
  id: string;
  series_id: string;
  show_bible_id: string;
  created_at: string;
}

interface RawShowBibleToolsRow {
  id: string;
  generation_stack: unknown;
}

function normalizeOwnerClass(raw: string | null | undefined): ProfileClass {
  if (raw === 'maker' || raw === 'patron' || raw === 'collector') {
    return raw;
  }
  return 'collector';
}

function extractToolNames(rawStack: unknown): string[] {
  if (!Array.isArray(rawStack)) return [];
  const names: string[] = [];
  for (const entry of rawStack) {
    if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
      const toolName = (entry as Record<string, unknown>).tool_name;
      if (typeof toolName === 'string' && toolName.trim()) {
        names.push(toolName.trim());
      }
    }
  }
  return names.slice(0, 6);
}

async function loadCloudShelves(userId: string): Promise<{
  shelves: CloudVaultShelf[];
  schema0010Applied: boolean;
}> {
  try {
    const supabase = await createClient();
    const { data: shelfRows, error: shelfError } = await supabase
      .from('user_vault_shelves')
      .select(
        'id, user_id, owner_handle, owner_display_name, owner_class, name, slug, tagline, is_public, clone_count, sort_order, created_at, updated_at'
      )
      .eq('user_id', userId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (shelfError) {
      if (isMissingSchemaError(shelfError)) {
        return { shelves: [], schema0010Applied: false };
      }
      console.error('[library/page] failed loading cloud shelves:', shelfError);
      return { shelves: [], schema0010Applied: false };
    }

    const typedShelves = (shelfRows ?? []) as RawCloudShelfRow[];
    if (typedShelves.length === 0) {
      return { shelves: [], schema0010Applied: true };
    }

    const shelfIds = typedShelves.map((s) => s.id);
    const { data: itemRows, error: itemError } = await supabase
      .from('user_vault_shelf_items')
      .select(
        'id, shelf_id, user_id, series_id, episode_id, curator_note, sort_order, created_at'
      )
      .in('shelf_id', shelfIds)
      .order('sort_order', { ascending: true });

    if (itemError && isMissingSchemaError(itemError)) {
      return { shelves: [], schema0010Applied: false };
    }

    const typedItems = (itemRows ?? []) as RawCloudShelfItemRow[];
    const uniqueSeriesIds = Array.from(new Set(typedItems.map((item) => item.series_id)));

    const seriesMap = new Map<string, RawSeriesInfoRow>();
    const creatorMap = new Map<string, RawCreatorInfoRow>();

    if (uniqueSeriesIds.length > 0) {
      const { data: seriesRows } = await supabase
        .from('series')
        .select(
          'id, creator_id, slug, title, logline, cover_poster_url, primary_aspect_ratio, genre_tags'
        )
        .in('id', uniqueSeriesIds);

      if (seriesRows) {
        const typedSeries = seriesRows as RawSeriesInfoRow[];
        for (const s of typedSeries) {
          seriesMap.set(s.id, s);
        }

        const uniqueCreatorIds = Array.from(new Set(typedSeries.map((s) => s.creator_id)));
        if (uniqueCreatorIds.length > 0) {
          const { data: creatorRows } = await supabase
            .from('creators')
            .select('id, handle, display_name')
            .in('id', uniqueCreatorIds);

          if (creatorRows) {
            for (const c of creatorRows as RawCreatorInfoRow[]) {
              creatorMap.set(c.id, c);
            }
          }
        }
      }
    }

    const itemsByShelf = new Map<string, VaultShelfItem[]>();
    for (const row of typedItems) {
      const series = seriesMap.get(row.series_id);
      const creator = series ? creatorMap.get(series.creator_id) : undefined;
      const bucket = itemsByShelf.get(row.shelf_id) ?? [];
      bucket.push({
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
        series_genre_tags: series?.genre_tags ?? [],
        creator_handle: creator?.handle,
        creator_display_name: creator?.display_name,
      });
      itemsByShelf.set(row.shelf_id, bucket);
    }

    const shelves: CloudVaultShelf[] = typedShelves.map((row) => ({
      id: row.id,
      user_id: row.user_id,
      owner_handle: row.owner_handle,
      owner_display_name: row.owner_display_name?.trim() || 'Collector',
      owner_class: normalizeOwnerClass(row.owner_class),
      name: row.name,
      slug: row.slug,
      tagline: row.tagline ?? '',
      is_public: Boolean(row.is_public),
      clone_count: Math.max(0, row.clone_count ?? 0),
      sort_order: row.sort_order ?? 0,
      created_at: row.created_at,
      updated_at: row.updated_at,
      items: itemsByShelf.get(row.id) ?? [],
    }));

    return { shelves, schema0010Applied: true };
  } catch (err) {
    console.error('[library/page] unexpected cloud shelves error:', err);
    return { shelves: [], schema0010Applied: false };
  }
}

async function loadSavedStacks(userId: string): Promise<{
  stacks: SavedStackCloudItem[];
  schema0010Applied: boolean;
}> {
  try {
    const supabase = await createClient();
    // Explicitly select non-email columns only — NEVER expose viewer_email.
    const { data: stackRows, error: stackError } = await supabase
      .from('viewer_saved_stacks')
      .select('id, series_id, show_bible_id, created_at')
      .eq('viewer_user_id', userId)
      .order('created_at', { ascending: false })
      .limit(100);

    if (stackError) {
      if (isMissingSchemaError(stackError)) {
        return { stacks: [], schema0010Applied: false };
      }
      console.error('[library/page] failed loading saved stacks:', stackError);
      return { stacks: [], schema0010Applied: false };
    }

    const typedStacks = (stackRows ?? []) as RawSavedStackRow[];
    if (typedStacks.length === 0) {
      return { stacks: [], schema0010Applied: true };
    }

    const uniqueSeriesIds = Array.from(new Set(typedStacks.map((r) => r.series_id)));
    const uniqueBibleIds = Array.from(new Set(typedStacks.map((r) => r.show_bible_id)));

    const seriesMap = new Map<string, { slug: string; title: string; creator_id: string }>();
    const creatorMap = new Map<string, string>();
    const bibleToolsMap = new Map<string, string[]>();

    const [{ data: seriesRows }, { data: bibleRows }] = await Promise.all([
      supabase
        .from('series')
        .select('id, slug, title, creator_id')
        .in('id', uniqueSeriesIds),
      supabase
        .from('show_bibles')
        .select('id, generation_stack')
        .in('id', uniqueBibleIds),
    ]);

    if (seriesRows) {
      const typedSeries = seriesRows as Array<{
        id: string;
        slug: string;
        title: string;
        creator_id: string;
      }>;
      for (const s of typedSeries) {
        seriesMap.set(s.id, {
          slug: s.slug,
          title: s.title,
          creator_id: s.creator_id,
        });
      }

      const uniqueCreatorIds = Array.from(new Set(typedSeries.map((s) => s.creator_id)));
      if (uniqueCreatorIds.length > 0) {
        const { data: creatorRows } = await supabase
          .from('creators')
          .select('id, handle')
          .in('id', uniqueCreatorIds);

        if (creatorRows) {
          for (const c of creatorRows as Array<{ id: string; handle: string }>) {
            creatorMap.set(c.id, c.handle);
          }
        }
      }
    }

    if (bibleRows) {
      for (const b of bibleRows as RawShowBibleToolsRow[]) {
        bibleToolsMap.set(b.id, extractToolNames(b.generation_stack));
      }
    }

    const stacks: SavedStackCloudItem[] = typedStacks
      .map((row) => {
        const series = seriesMap.get(row.series_id);
        if (!series) return null;
        return {
          id: row.id,
          series_id: row.series_id,
          show_bible_id: row.show_bible_id,
          series_slug: series.slug,
          series_title: series.title,
          creator_handle: creatorMap.get(series.creator_id) ?? 'creator',
          tool_names: bibleToolsMap.get(row.show_bible_id) ?? [],
          created_at: row.created_at,
        };
      })
      .filter((item): item is SavedStackCloudItem => item !== null);

    return { stacks, schema0010Applied: true };
  } catch (err) {
    console.error('[library/page] unexpected saved stacks error:', err);
    return { stacks: [], schema0010Applied: false };
  }
}

export default async function LibraryPage() {
  const { isConfigured, user } = await getCurrentUserContext();

  if (!isConfigured) {
    return (
      <div className="px-4 sm:px-5 md:px-0 py-6">
        <div className="mx-auto max-w-lg rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-3">
          <span className="inline-flex rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
            Configuration
          </span>
          <h1 className="font-serif text-2xl font-medium text-[#191817]">
            Supabase Setup Required
          </h1>
          <p className="text-sm text-[#6E6A63]">
            Connect your Supabase credentials in{' '}
            <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-xs text-[#191817]">
              .env.local
            </code>{' '}
            to access your Personal Vault.
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    redirect('/login?next=/library');
  }

  const [libraryData, cloudShelvesResult, savedStacksResult] = await Promise.all([
    getLibraryData(user.id),
    loadCloudShelves(user.id),
    loadSavedStacks(user.id),
  ]);

  if (libraryData.error) {
    return (
      <div className="px-4 sm:px-5 md:px-0 py-6">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#C84B31]/10 text-[#C84B31]">
              <AlertCircle className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <h1 className="font-serif text-xl font-medium text-[#191817]">
                Unable to load Personal Vault
              </h1>
              <p className="text-sm text-[#6E6A63]">{libraryData.error}</p>
            </div>
          </div>
          <Link
            href="/library"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <RefreshCw className="h-4 w-4" />
            Retry
          </Link>
        </div>
      </div>
    );
  }

  const schema0010Applied =
    cloudShelvesResult.schema0010Applied && savedStacksResult.schema0010Applied;

  return (
    <LibraryVault
      data={libraryData}
      userEmail={user.email ?? 'Viewer'}
      initialCloudShelves={cloudShelvesResult.shelves}
      initialSavedStacks={savedStacksResult.stacks}
      schema0010Applied={schema0010Applied}
      isAuthenticated={true}
    />
  );
}
