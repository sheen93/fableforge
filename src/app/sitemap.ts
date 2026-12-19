import type { MetadataRoute } from 'next';
import { SELECTABLE_GENRES, genreToThemeSlug } from '@/lib/constants/genres';
import { getCachedOpenCanonBounties } from '@/lib/data/queries';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import { getPublicStudioRosterSnapshot } from '@/lib/studio-bridge/queries';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

interface SitemapSeriesRow {
  slug: string;
  creator_id: string;
  created_at: string;
}

interface SitemapCreatorRow {
  id: string;
  handle: string;
  updated_at: string | null;
  created_at: string;
}

function toValidDate(raw: string | null | undefined): Date {
  if (raw) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed;
    }
  }
  return new Date();
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const origin = getCanonicalSiteOrigin();

  const staticRoutes: MetadataRoute.Sitemap = [
    {
      url: `${origin}/`,
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${origin}/explore`,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${origin}/bounties`,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${origin}/roster`,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${origin}/reels`,
      changeFrequency: 'daily',
      priority: 0.85,
    },
    {
      url: `${origin}/privacy`,
      changeFrequency: 'monthly',
      priority: 0.3,
    },
    {
      url: `${origin}/terms`,
      changeFrequency: 'monthly',
      priority: 0.3,
    },
    ...SELECTABLE_GENRES.map((genre) => ({
      url: `${origin}/anthology/${genreToThemeSlug(genre)}`,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
  ];

  const bountyResult = await getCachedOpenCanonBounties();
  const bountyEntries: MetadataRoute.Sitemap = bountyResult.bounties
    .filter((bounty) => Boolean(bounty.slug))
    .map((bounty) => ({
      url: `${origin}/bounties/${encodeURIComponent(bounty.slug)}`,
      lastModified: toValidDate(bounty.created_at),
      changeFrequency: 'daily' as const,
      priority: 0.85,
    }));

  const pitchEntries: MetadataRoute.Sitemap = [];
  try {
    const rosterSnapshot = await getPublicStudioRosterSnapshot();
    for (const card of rosterSnapshot.cards) {
      if (!card.handle || card.profileSource === 'fallback') continue;
      pitchEntries.push({
        url: `${origin}/creator/${encodeURIComponent(card.handle)}/pitch`,
        changeFrequency: 'weekly' as const,
        priority: 0.82,
      });
    }
  } catch (err) {
    console.warn('[sitemap] unable to load studio bridge pitch entries:', err);
  }

  if (!isSupabaseConfigured()) {
    return [...staticRoutes, ...bountyEntries, ...pitchEntries];
  }

  const reelEntries: MetadataRoute.Sitemap = [];
  try {
    const supabase = await createClient();

    const [seriesRes, reelRes] = await Promise.all([
      supabase
        .from('series')
        .select('slug, creator_id, created_at')
        .eq('is_published', true)
        .order('created_at', { ascending: false }),
      supabase
        .from('user_vault_shelves')
        .select('slug, updated_at, created_at')
        .eq('is_public', true)
        .order('updated_at', { ascending: false })
        .limit(100),
    ]);

    if (!reelRes.error && Array.isArray(reelRes.data)) {
      for (const reel of reelRes.data as Array<{
        slug: string | null;
        updated_at: string | null;
        created_at: string;
      }>) {
        if (!reel.slug) continue;
        reelEntries.push({
          url: `${origin}/reels/${encodeURIComponent(reel.slug)}`,
          lastModified: toValidDate(reel.updated_at || reel.created_at),
          changeFrequency: 'weekly',
          priority: 0.78,
        });
      }
    } else if (reelRes.error && !isMissingSchemaError(reelRes.error)) {
      console.warn('[sitemap] unable to load public tastemaker reels:', reelRes.error.message);
    }

    const { data: seriesRows, error: seriesError } = seriesRes;

    if (seriesError) {
      console.warn('[sitemap] unable to load published series:', seriesError.message);
      return [...staticRoutes, ...bountyEntries, ...pitchEntries, ...reelEntries];
    }

    const typedSeries = (seriesRows ?? []) as SitemapSeriesRow[];
    const publishingCreatorIds = new Set<string>();
    const seriesEntries: MetadataRoute.Sitemap = [];

    for (const row of typedSeries) {
      if (!row.slug) continue;
      if (row.creator_id) {
        publishingCreatorIds.add(row.creator_id);
      }
      const lastModified = toValidDate(row.created_at);
      const encodedSlug = encodeURIComponent(row.slug);

      seriesEntries.push(
        {
          url: `${origin}/series/${encodedSlug}`,
          lastModified,
          changeFrequency: 'weekly',
          priority: 0.9,
        },
        {
          url: `${origin}/series/${encodedSlug}/certificate`,
          lastModified,
          changeFrequency: 'monthly',
          priority: 0.7,
        }
      );
    }

    const creatorEntries: MetadataRoute.Sitemap = [];

    if (publishingCreatorIds.size > 0) {
      const { data: creatorRows, error: creatorError } = await supabase
        .from('creators')
        .select('id, handle, updated_at, created_at')
        .in('id', Array.from(publishingCreatorIds));

      if (creatorError) {
        console.warn('[sitemap] unable to load owning creators:', creatorError.message);
      } else {
        for (const creator of (creatorRows ?? []) as SitemapCreatorRow[]) {
          if (!creator.handle || !publishingCreatorIds.has(creator.id)) continue;
          creatorEntries.push({
            url: `${origin}/creator/${encodeURIComponent(creator.handle)}`,
            lastModified: toValidDate(creator.updated_at || creator.created_at),
            changeFrequency: 'weekly',
            priority: 0.8,
          });
        }
      }
    }

    return [
      ...staticRoutes,
      ...bountyEntries,
      ...pitchEntries,
      ...reelEntries,
      ...seriesEntries,
      ...creatorEntries,
    ];
  } catch (err) {
    console.warn('[sitemap] failed to load dynamic entries:', err);
    return [...staticRoutes, ...bountyEntries, ...pitchEntries, ...reelEntries];
  }
}
