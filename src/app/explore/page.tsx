import type { Metadata } from 'next';
import Link from 'next/link';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { FALLBACK_TASTEMAKER_REELS } from '@/lib/community/reels-and-digest-engine';
import type { ProfileClass } from '@/lib/constants/classes';
import {
  getCachedOpenCanonBounties,
  getExploreDirectoryData,
} from '@/lib/data/queries';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { PublicTastemakerReelCard } from '@/lib/types/phase10-community-pilots-hooks.types';
import { ExploreDirectory } from '@/components/explore/ExploreDirectory';

export const metadata: Metadata = {
  title: 'Explore Worlds & Auteurs',
  description:
    'Browse synthetic cinema genres, curated storyboards, AI tool stacks, and director channels on FableForge.',
};

interface ExplorePageProps {
  searchParams: Promise<{ q?: string }>;
}

interface RawPublicShelfRow {
  id: string;
  slug: string | null;
  name: string;
  tagline: string | null;
  owner_handle: string | null;
  owner_display_name: string | null;
  owner_class: string | null;
  clone_count: number | null;
  updated_at: string;
}

interface RawShelfItemRow {
  shelf_id: string;
  series_id: string;
}

function normalizeOwnerClass(raw: string | null | undefined): ProfileClass {
  if (raw === 'maker' || raw === 'patron' || raw === 'collector') {
    return raw;
  }
  return 'collector';
}

async function fetchPublicTastemakerReelsForExplore(): Promise<{
  shelves: RawPublicShelfRow[];
  items: RawShelfItemRow[];
  schema0010Applied: boolean;
}> {
  if (!isSupabaseConfigured()) {
    return { shelves: [], items: [], schema0010Applied: false };
  }

  try {
    const supabase = await createClient();
    const { data: shelfData, error: shelfError } = await supabase
      .from('user_vault_shelves')
      .select(
        'id, slug, name, tagline, owner_handle, owner_display_name, owner_class, clone_count, updated_at'
      )
      .eq('is_public', true)
      .not('slug', 'is', null)
      .order('updated_at', { ascending: false })
      .limit(6);

    if (shelfError) {
      if (isMissingSchemaError(shelfError)) {
        return { shelves: [], items: [], schema0010Applied: false };
      }
      console.warn('[explore/page] public tastemaker shelves warning:', shelfError.message);
      return { shelves: [], items: [], schema0010Applied: true };
    }

    const shelves = ((shelfData ?? []) as RawPublicShelfRow[]).filter(
      (s) => typeof s.slug === 'string' && s.slug.trim().length > 0
    );

    if (shelves.length === 0) {
      return { shelves: [], items: [], schema0010Applied: true };
    }

    const shelfIds = shelves.map((s) => s.id);
    const { data: itemsData, error: itemsError } = await supabase
      .from('user_vault_shelf_items')
      .select('shelf_id, series_id')
      .in('shelf_id', shelfIds)
      .order('sort_order', { ascending: true });

    if (itemsError) {
      if (isMissingSchemaError(itemsError)) {
        return { shelves, items: [], schema0010Applied: false };
      }
      console.warn('[explore/page] tastemaker shelf items warning:', itemsError.message);
      return { shelves, items: [], schema0010Applied: true };
    }

    return {
      shelves,
      items: (itemsData ?? []) as RawShelfItemRow[],
      schema0010Applied: true,
    };
  } catch (err) {
    console.warn('[explore/page] unexpected error fetching tastemaker reels:', err);
    return { shelves: [], items: [], schema0010Applied: false };
  }
}

export default async function ExplorePage({ searchParams }: ExplorePageProps) {
  const [
    params,
    { seriesItems, creators, error },
    { bounties, schema0004Applied },
    reelsResult,
  ] = await Promise.all([
    searchParams,
    getExploreDirectoryData(),
    getCachedOpenCanonBounties(),
    fetchPublicTastemakerReelsForExplore(),
  ]);

  const openBounties = bounties.filter((bounty) => bounty.status === 'open');

  const seriesMetaById = new Map<
    string,
    { posterUrl: string | null; genreTags: string[] }
  >();
  for (const entry of seriesItems) {
    seriesMetaById.set(entry.series.id, {
      posterUrl: entry.series.cover_poster_url ?? null,
      genreTags: Array.isArray(entry.series.genre_tags) ? entry.series.genre_tags : [],
    });
  }

  let tastemakerReels: PublicTastemakerReelCard[] = [];
  if (reelsResult.schema0010Applied && reelsResult.shelves.length > 0) {
    const itemsByShelf = new Map<string, RawShelfItemRow[]>();
    for (const item of reelsResult.items) {
      const bucket = itemsByShelf.get(item.shelf_id) ?? [];
      bucket.push(item);
      itemsByShelf.set(item.shelf_id, bucket);
    }

    tastemakerReels = reelsResult.shelves.map((shelf) => {
      const shelfItems = itemsByShelf.get(shelf.id) ?? [];
      const posterUrls: string[] = [];
      const genreSet = new Set<string>();
      for (const item of shelfItems) {
        const meta = seriesMetaById.get(item.series_id);
        if (!meta) continue;
        if (meta.posterUrl && posterUrls.length < 4 && !posterUrls.includes(meta.posterUrl)) {
          posterUrls.push(meta.posterUrl);
        }
        for (const tag of meta.genreTags) {
          if (genreSet.size < 4) genreSet.add(tag);
        }
      }

      return {
        id: shelf.id,
        slug: shelf.slug!.trim(),
        name: shelf.name,
        tagline: shelf.tagline ?? '',
        ownerHandle: shelf.owner_handle,
        ownerDisplayName: shelf.owner_display_name || 'Collector',
        ownerClass: normalizeOwnerClass(shelf.owner_class),
        itemCount: shelfItems.length,
        cloneCount: typeof shelf.clone_count === 'number' ? shelf.clone_count : 0,
        posterUrls,
        genreTags: Array.from(genreSet),
        updatedAt: shelf.updated_at,
        source: 'database_0010',
      };
    });
  }

  if (tastemakerReels.length === 0) {
    tastemakerReels = FALLBACK_TASTEMAKER_REELS;
  }

  return (
    <div className="space-y-4">
      {error && (
        <div className="px-4 pt-4 md:px-0 md:pt-0">
          <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-5 flex flex-wrap items-center justify-between gap-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[#C84B31]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <h2 className="font-serif text-lg font-medium text-[#191817]">
                  Live series feed unavailable — browse curated categories below
                </h2>
              </div>
              <p className="text-xs text-[#6E6A63] leading-relaxed">{error}</p>
            </div>
            <Link
              href="/explore"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <RefreshCw className="h-4 w-4" />
              Retry Explore
            </Link>
          </div>
        </div>
      )}

      <ExploreDirectory
        initialQuery={params.q ?? ''}
        seriesItems={seriesItems}
        creators={creators}
        openBounties={openBounties}
        schema0004Applied={schema0004Applied}
        tastemakerReels={tastemakerReels}
        schema0010Applied={reelsResult.schema0010Applied}
      />
    </div>
  );
}
