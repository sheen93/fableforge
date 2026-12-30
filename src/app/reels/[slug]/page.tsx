import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { getCurrentUserContext } from '@/lib/data/queries';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import {
  FALLBACK_TASTEMAKER_REELS,
  FALLBACK_TASTEMAKER_REEL_DETAILS,
} from '@/lib/community/reels-and-digest-engine';
import {
  clampMakerLevel,
  normalizeCreatorClassState,
  type MakerLevel,
  type ProfileClass,
} from '@/lib/constants/classes';
import type { CreatorTier, SeriesAspectRatio } from '@/lib/types/database.types';
import type {
  PublicTastemakerReelDetail,
  PublicTastemakerReelItem,
} from '@/lib/types/phase10-community-pilots-hooks.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import { TastemakerReelDetailView } from '@/components/reels/TastemakerReelDetailView';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ slug: string }>;
}

interface RawShelfDetailRow {
  id: string;
  slug: string;
  name: string;
  tagline: string | null;
  owner_handle: string | null;
  owner_display_name: string | null;
  owner_class: string | null;
  clone_count: number | null;
  updated_at: string;
}

interface RawShelfItemDetailRow {
  series_id: string;
  episode_id: string | null;
  curator_note: string | null;
  sort_order: number | null;
}

interface RawSeriesDetailRow {
  id: string;
  creator_id: string;
  slug: string;
  title: string;
  logline: string;
  cover_poster_url: string | null;
  primary_aspect_ratio: SeriesAspectRatio;
  genre_tags: string[] | null;
}

interface RawCreatorLiteRow {
  id: string;
  handle: string;
  display_name: string;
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

function resolveFallbackReelDetail(slug: string): PublicTastemakerReelDetail | null {
  const exact = FALLBACK_TASTEMAKER_REEL_DETAILS[slug];
  if (exact) return exact;

  const matchedCard = FALLBACK_TASTEMAKER_REELS.find((card) => card.slug === slug);
  if (!matchedCard) return null;

  return {
    id: matchedCard.id,
    slug: matchedCard.slug,
    name: matchedCard.name,
    tagline: matchedCard.tagline,
    ownerHandle: matchedCard.ownerHandle,
    ownerDisplayName: matchedCard.ownerDisplayName,
    ownerClass: matchedCard.ownerClass,
    ownerMakerLevel: matchedCard.ownerMakerLevel,
    cloneCount: matchedCard.cloneCount,
    updatedAt: matchedCard.updatedAt,
    items: [],
    source: 'fallback',
  };
}

async function loadPublicReelDetail(slug: string): Promise<{
  reel: PublicTastemakerReelDetail | null;
  schema0010Applied: boolean;
}> {
  if (!isSupabaseConfigured()) {
    return {
      reel: resolveFallbackReelDetail(slug),
      schema0010Applied: false,
    };
  }

  try {
    const supabase = await createClient();

    const { data: shelfRow, error: shelfError } = await supabase
      .from('user_vault_shelves')
      .select(
        'id, slug, name, tagline, owner_handle, owner_display_name, owner_class, clone_count, updated_at'
      )
      .eq('slug', slug)
      .eq('is_public', true)
      .maybeSingle();

    if (shelfError) {
      if (isMissingSchemaError(shelfError)) {
        return {
          reel: resolveFallbackReelDetail(slug),
          schema0010Applied: false,
        };
      }
      const errMsg = `${shelfError.message ?? ''} ${shelfError.code ?? ''}`.toLowerCase();
      if (!errMsg.includes('invalid api key') && !errMsg.includes('401') && !errMsg.includes('jwt')) {
        console.warn('[reels/[slug]] failed loading shelf:', shelfError.message);
      }
      return {
        reel: resolveFallbackReelDetail(slug),
        schema0010Applied: false,
      };
    }

    if (!shelfRow) {
      return {
        reel: resolveFallbackReelDetail(slug),
        schema0010Applied: true,
      };
    }

    const typedShelf = shelfRow as RawShelfDetailRow;

    const { data: itemRows, error: itemError } = await supabase
      .from('user_vault_shelf_items')
      .select('series_id, episode_id, curator_note, sort_order')
      .eq('shelf_id', typedShelf.id)
      .order('sort_order', { ascending: true });

    if (itemError && isMissingSchemaError(itemError)) {
      return {
        reel: resolveFallbackReelDetail(slug),
        schema0010Applied: false,
      };
    }

    const typedItems = (itemRows ?? []) as RawShelfItemDetailRow[];
    const uniqueSeriesIds = Array.from(new Set(typedItems.map((item) => item.series_id)));

    const seriesMap = new Map<string, RawSeriesDetailRow>();
    const creatorMap = new Map<string, RawCreatorLiteRow>();

    if (uniqueSeriesIds.length > 0) {
      const { data: seriesRows, error: seriesError } = await supabase
        .from('series')
        .select(
          'id, creator_id, slug, title, logline, cover_poster_url, primary_aspect_ratio, genre_tags'
        )
        .in('id', uniqueSeriesIds)
        .eq('is_published', true);

      if (!seriesError && seriesRows) {
        const typedSeries = seriesRows as RawSeriesDetailRow[];
        for (const row of typedSeries) {
          seriesMap.set(row.id, row);
        }

        const uniqueCreatorIds = Array.from(new Set(typedSeries.map((row) => row.creator_id)));
        if (uniqueCreatorIds.length > 0) {
          const { data: creatorRows } = await supabase
            .from('creators')
            .select('id, handle, display_name')
            .in('id', uniqueCreatorIds);

          if (creatorRows) {
            for (const creator of creatorRows as RawCreatorLiteRow[]) {
              creatorMap.set(creator.id, creator);
            }
          }
        }
      }
    }

    const items: PublicTastemakerReelItem[] = [];
    for (const item of typedItems) {
      const series = seriesMap.get(item.series_id);
      if (!series) continue;
      const creator = creatorMap.get(series.creator_id);
      items.push({
        seriesId: series.id,
        slug: series.slug,
        title: series.title,
        logline: series.logline,
        posterUrl:
          series.cover_poster_url && isSafeExternalHttpUrl(series.cover_poster_url)
            ? series.cover_poster_url.trim()
            : null,
        primaryAspectRatio: series.primary_aspect_ratio,
        genreTags: series.genre_tags ?? [],
        creatorHandle: creator?.handle ?? 'creator',
        creatorDisplayName: creator?.display_name ?? 'FableForge Auteur',
        curatorNote: item.curator_note ?? '',
        episodeId: item.episode_id,
      });
    }

    let ownerMakerLevel: MakerLevel | undefined;
    const ownerHandleTrimmed = typedShelf.owner_handle?.trim() ?? '';
    if (ownerHandleTrimmed) {
      const rankRes = await supabase
        .from('creators')
        .select('handle, profile_class, maker_level, maker_badge_active')
        .eq('handle', ownerHandleTrimmed)
        .maybeSingle();

      if (rankRes.error && isMissingSchemaError(rankRes.error)) {
        const fallbackRankRes = await supabase
          .from('creators')
          .select('handle, tier')
          .eq('handle', ownerHandleTrimmed)
          .maybeSingle();
        if (fallbackRankRes.error) {
          console.warn(
            '[reels/[slug]] owner rank fallback warning:',
            fallbackRankRes.error.message
          );
        } else if (fallbackRankRes.data) {
          const creator = fallbackRankRes.data as RawCreatorRankRow;
          const normalized = normalizeCreatorClassState({
            tier: creator.tier ?? undefined,
          });
          if (normalized.profile_class === 'maker') {
            ownerMakerLevel = normalized.maker_level;
          }
        }
      } else if (rankRes.error) {
        console.warn('[reels/[slug]] owner rank query warning:', rankRes.error.message);
      } else if (rankRes.data) {
        const creator = rankRes.data as RawCreatorRankRow;
        if (
          creator.profile_class === 'maker' &&
          typeof creator.maker_level === 'number'
        ) {
          ownerMakerLevel = clampMakerLevel(creator.maker_level);
        }
      }
    }

    return {
      reel: {
        id: typedShelf.id,
        slug: typedShelf.slug,
        name: typedShelf.name,
        tagline: typedShelf.tagline ?? '',
        ownerHandle: typedShelf.owner_handle,
        ownerDisplayName: typedShelf.owner_display_name?.trim() || 'Collector',
        ownerClass: normalizeOwnerClass(typedShelf.owner_class),
        ownerMakerLevel,
        cloneCount: Math.max(0, typedShelf.clone_count ?? 0),
        updatedAt: typedShelf.updated_at,
        items,
        source: 'database_0010',
      },
      schema0010Applied: true,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
    if (!errMsg.includes('invalid api key') && !errMsg.includes('401') && !errMsg.includes('jwt')) {
      console.warn('[reels/[slug]] unexpected error:', err);
    }
    return {
      reel: resolveFallbackReelDetail(slug),
      schema0010Applied: false,
    };
  }
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const { reel } = await loadPublicReelDetail(slug);

  if (!reel) {
    return {
      title: 'Reel Not Found',
      description: 'The requested Tastemaker Reel could not be found.',
    };
  }

  return {
    title: `${reel.name} · Tastemaker Reel`,
    description:
      reel.tagline ||
      `Curated synthetic cinema reel by ${reel.ownerDisplayName} on FableForge.`,
    openGraph: {
      title: `${reel.name} · Tastemaker Reel`,
      description:
        reel.tagline ||
        `Curated synthetic cinema reel by ${reel.ownerDisplayName} on FableForge.`,
      type: 'website',
      siteName: 'FableForge',
    },
  };
}

export default async function TastemakerReelDetailPage({ params }: PageProps) {
  const { slug } = await params;
  const [{ reel, schema0010Applied }, { user, isCurator }] = await Promise.all([
    loadPublicReelDetail(slug),
    getCurrentUserContext(),
  ]);

  if (!reel) {
    notFound();
  }

  return (
    <TastemakerReelDetailView
      reel={reel}
      isAuthenticated={Boolean(user)}
      schema0010Applied={schema0010Applied}
      isCurator={isCurator}
    />
  );
}
