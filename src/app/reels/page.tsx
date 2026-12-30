import type { Metadata } from 'next';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getCurrentUserContext } from '@/lib/data/queries';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { FALLBACK_TASTEMAKER_REELS } from '@/lib/community/reels-and-digest-engine';
import {
  clampMakerLevel,
  normalizeCreatorClassState,
  type MakerLevel,
  type ProfileClass,
} from '@/lib/constants/classes';
import type { CreatorTier } from '@/lib/types/database.types';
import type { PublicTastemakerReelCard } from '@/lib/types/phase10-community-pilots-hooks.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import { TastemakerReelsDirectory } from '@/components/reels/TastemakerReelsDirectory';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tastemaker Reels',
  description:
    'Discover curated synthetic cinema screening reels assembled by FableForge Collectors, Patrons, and Makers with transparent Show Bible notes.',
  openGraph: {
    title: 'Tastemaker Reels · FableForge',
    description:
      'Explore curated AI cinema screening reels, copy curator shelves into your Personal Vault, and discover verified Show Bibles.',
    type: 'website',
    siteName: 'FableForge',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Tastemaker Reels · FableForge',
    description:
      'Explore curated AI cinema screening reels and clone them to your Personal Vault.',
  },
};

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

interface RawShelfItemJoinRow {
  shelf_id: string;
  series_id: string;
  sort_order: number | null;
}

interface RawSeriesLiteRow {
  id: string;
  cover_poster_url: string | null;
  genre_tags: string[] | null;
}

interface RawCreatorRankRow {
  handle: string;
  tier?: CreatorTier | null;
  profile_class?: ProfileClass | null;
  maker_level?: number | null;
  maker_badge_active?: boolean | null;
}

function normalizeOwnerClass(raw: string | null | undefined): ProfileClass {
  if (raw === 'maker' || raw === 'patron' || raw === 'collector') {
    return raw;
  }
  return 'collector';
}

async function loadPublicTastemakerReels(): Promise<{
  reels: PublicTastemakerReelCard[];
  schema0010Applied: boolean;
}> {
  if (!isSupabaseConfigured()) {
    return {
      reels: FALLBACK_TASTEMAKER_REELS,
      schema0010Applied: false,
    };
  }

  try {
    const supabase = await createClient();

    const { data: shelfRows, error: shelfError } = await supabase
      .from('user_vault_shelves')
      .select(
        'id, slug, name, tagline, owner_handle, owner_display_name, owner_class, clone_count, updated_at'
      )
      .eq('is_public', true)
      .not('slug', 'is', null)
      .order('clone_count', { ascending: false })
      .order('updated_at', { ascending: false })
      .limit(60);

    if (shelfError) {
      if (isMissingSchemaError(shelfError)) {
        return {
          reels: FALLBACK_TASTEMAKER_REELS,
          schema0010Applied: false,
        };
      }
      const errMsg = `${shelfError.message ?? ''} ${shelfError.code ?? ''}`.toLowerCase();
      if (!errMsg.includes('invalid api key') && !errMsg.includes('401') && !errMsg.includes('jwt')) {
        console.warn('[reels/page] failed loading public shelves:', shelfError.message);
      }
      return {
        reels: FALLBACK_TASTEMAKER_REELS,
        schema0010Applied: false,
      };
    }

    const typedShelves = (shelfRows ?? []) as RawPublicShelfRow[];
    if (typedShelves.length === 0) {
      return {
        reels: [],
        schema0010Applied: true,
      };
    }

    const shelfIds = typedShelves.map((row) => row.id);
    const { data: itemRows, error: itemError } = await supabase
      .from('user_vault_shelf_items')
      .select('shelf_id, series_id, sort_order')
      .in('shelf_id', shelfIds)
      .order('sort_order', { ascending: true });

    if (itemError && isMissingSchemaError(itemError)) {
      return {
        reels: FALLBACK_TASTEMAKER_REELS,
        schema0010Applied: false,
      };
    }

    const typedItems = (itemRows ?? []) as RawShelfItemJoinRow[];
    const uniqueSeriesIds = Array.from(new Set(typedItems.map((item) => item.series_id)));

    const seriesMap = new Map<string, RawSeriesLiteRow>();
    if (uniqueSeriesIds.length > 0) {
      const { data: seriesRows, error: seriesError } = await supabase
        .from('series')
        .select('id, cover_poster_url, genre_tags')
        .in('id', uniqueSeriesIds)
        .eq('is_published', true);

      if (!seriesError && seriesRows) {
        for (const row of seriesRows as RawSeriesLiteRow[]) {
          seriesMap.set(row.id, row);
        }
      }
    }

    const uniqueOwnerHandles = Array.from(
      new Set(
        typedShelves
          .map((row) => row.owner_handle?.trim() ?? '')
          .filter(Boolean)
      )
    );
    const ownerMakerLevelMap = new Map<string, MakerLevel>();
    if (uniqueOwnerHandles.length > 0) {
      const rankRes = await supabase
        .from('creators')
        .select('handle, profile_class, maker_level, maker_badge_active')
        .in('handle', uniqueOwnerHandles);

      if (rankRes.error && isMissingSchemaError(rankRes.error)) {
        const fallbackRankRes = await supabase
          .from('creators')
          .select('handle, tier')
          .in('handle', uniqueOwnerHandles);
        if (fallbackRankRes.error) {
          console.warn(
            '[reels/page] owner rank fallback warning:',
            fallbackRankRes.error.message
          );
        } else if (fallbackRankRes.data) {
          for (const creator of fallbackRankRes.data as RawCreatorRankRow[]) {
            const normalized = normalizeCreatorClassState({
              tier: creator.tier ?? undefined,
            });
            if (normalized.profile_class === 'maker' && creator.handle.trim()) {
              ownerMakerLevelMap.set(
                creator.handle.trim().toLowerCase(),
                normalized.maker_level
              );
            }
          }
        }
      } else if (rankRes.error) {
        console.warn('[reels/page] owner rank query warning:', rankRes.error.message);
      } else if (rankRes.data) {
        for (const creator of rankRes.data as RawCreatorRankRow[]) {
          if (
            creator.handle.trim() &&
            creator.profile_class === 'maker' &&
            typeof creator.maker_level === 'number'
          ) {
            ownerMakerLevelMap.set(
              creator.handle.trim().toLowerCase(),
              clampMakerLevel(creator.maker_level)
            );
          }
        }
      }
    }

    const itemsByShelf = new Map<string, RawShelfItemJoinRow[]>();
    for (const item of typedItems) {
      const bucket = itemsByShelf.get(item.shelf_id) ?? [];
      bucket.push(item);
      itemsByShelf.set(item.shelf_id, bucket);
    }

    const reels: PublicTastemakerReelCard[] = typedShelves
      .filter((row): row is RawPublicShelfRow & { slug: string } => typeof row.slug === 'string' && row.slug.length > 0)
      .map((row) => {
        const shelfItems = itemsByShelf.get(row.id) ?? [];
        const posterUrls: string[] = [];
        const genreSet = new Set<string>();
        let publishedCount = 0;

        for (const item of shelfItems) {
          const series = seriesMap.get(item.series_id);
          if (!series) continue;
          publishedCount += 1;
          if (
            posterUrls.length < 3 &&
            series.cover_poster_url &&
            isSafeExternalHttpUrl(series.cover_poster_url)
          ) {
            posterUrls.push(series.cover_poster_url.trim());
          }
          for (const tag of series.genre_tags ?? []) {
            const cleanTag = tag.trim();
            if (cleanTag) genreSet.add(cleanTag);
          }
        }

        const ownerMakerLevel = row.owner_handle
          ? ownerMakerLevelMap.get(row.owner_handle.trim().toLowerCase())
          : undefined;

        return {
          id: row.id,
          slug: row.slug,
          name: row.name,
          tagline: row.tagline ?? '',
          ownerHandle: row.owner_handle,
          ownerDisplayName: row.owner_display_name?.trim() || 'Collector',
          ownerClass: normalizeOwnerClass(row.owner_class),
          ownerMakerLevel,
          itemCount: publishedCount,
          cloneCount: Math.max(0, row.clone_count ?? 0),
          posterUrls,
          genreTags: Array.from(genreSet).slice(0, 6),
          updatedAt: row.updated_at,
          source: 'database_0010',
        };
      });

    return {
      reels,
      schema0010Applied: true,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    if (!errMsg.includes('invalid api key') && !errMsg.includes('401') && !errMsg.includes('jwt')) {
      console.warn('[reels/page] unexpected error:', err);
    }
    return {
      reels: FALLBACK_TASTEMAKER_REELS,
      schema0010Applied: false,
    };
  }
}

export default async function TastemakerReelsPage() {
  const [{ reels, schema0010Applied }, { isCurator }] = await Promise.all([
    loadPublicTastemakerReels(),
    getCurrentUserContext(),
  ]);

  return (
    <TastemakerReelsDirectory
      initialReels={reels}
      schema0010Applied={schema0010Applied}
      isCurator={isCurator}
    />
  );
}
