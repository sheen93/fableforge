import type {
  Creator,
  Episode,
  Series,
  SeriesRatingSummary,
} from '@/lib/types/database.types';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

/**
 * Safely serializes JSON-LD payloads for <script type="application/ld+json">,
 * escaping `<` as `\u003c` to prevent script breakout XSS.
 */
export function serializeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}

export function buildSeriesPageJsonLd(params: {
  series: Pick<Series, 'slug' | 'title' | 'logline' | 'genre_tags' | 'created_at'>;
  creatorHandle: string;
  creatorName: string;
  episodes: Pick<
    Episode,
    'season_number' | 'episode_number' | 'title' | 'summary' | 'duration_seconds'
  >[];
  ratingSummary: SeriesRatingSummary;
}): Record<string, unknown> {
  const origin = getCanonicalSiteOrigin();
  const seriesUrl = `${origin}/series/${encodeURIComponent(params.series.slug)}`;
  const creatorUrl = `${origin}/creator/${encodeURIComponent(params.creatorHandle)}`;

  const tvSeriesNode: Record<string, unknown> = {
    '@type': 'TVSeries',
    '@id': seriesUrl,
    url: seriesUrl,
    name: params.series.title,
    description: params.series.logline,
    datePublished: params.series.created_at,
    ...(params.series.genre_tags.length > 0 ? { genre: params.series.genre_tags } : {}),
    creator: {
      '@type': 'Person',
      name: params.creatorName,
      alternateName: `@${params.creatorHandle}`,
      url: creatorUrl,
    },
    numberOfEpisodes: params.episodes.length,
    episode: params.episodes.map((ep) => ({
      '@type': 'TVEpisode',
      episodeNumber: ep.episode_number,
      seasonNumber: ep.season_number,
      name: ep.title,
      url: `${seriesUrl}?ep=${ep.episode_number}`,
      ...(ep.summary ? { description: ep.summary } : {}),
      ...(ep.duration_seconds > 0 ? { timeRequired: `PT${ep.duration_seconds}S` } : {}),
    })),
    ...(params.ratingSummary.count > 0 && params.ratingSummary.average !== null
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: params.ratingSummary.average,
            ratingCount: params.ratingSummary.count,
            bestRating: 10,
            worstRating: 1,
          },
        }
      : {}),
  };

  const breadcrumbNode: Record<string, unknown> = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: origin,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Explore',
        item: `${origin}/explore`,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: params.series.title,
        item: seriesUrl,
      },
    ],
  };

  return {
    '@context': 'https://schema.org',
    '@graph': [tvSeriesNode, breadcrumbNode],
  };
}

export function buildCreatorProfileJsonLd(params: {
  creator: Pick<
    Creator,
    'handle' | 'display_name' | 'bio' | 'x_handle' | 'reddit_handle' | 'youtube_channel_url'
  >;
  publishedSeries: Pick<Series, 'slug' | 'title' | 'logline'>[];
}): Record<string, unknown> {
  const origin = getCanonicalSiteOrigin();
  const profileUrl = `${origin}/creator/${encodeURIComponent(params.creator.handle)}`;

  const sameAs: string[] = [];
  if (params.creator.x_handle) {
    const cleanX = params.creator.x_handle.replace(/^@+/, '').trim();
    if (/^[a-zA-Z0-9_]{1,50}$/.test(cleanX)) {
      sameAs.push(`https://x.com/${cleanX}`);
    }
  }
  if (params.creator.reddit_handle) {
    const cleanReddit = params.creator.reddit_handle.replace(/^u\//i, '').trim();
    if (/^[a-zA-Z0-9_-]{1,50}$/.test(cleanReddit)) {
      sameAs.push(`https://www.reddit.com/user/${cleanReddit}`);
    }
  }
  if (isSafeExternalHttpUrl(params.creator.youtube_channel_url)) {
    sameAs.push(params.creator.youtube_channel_url!.trim());
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    '@id': profileUrl,
    url: profileUrl,
    name: `${params.creator.display_name} (@${params.creator.handle}) · FableForge`,
    mainEntity: {
      '@type': 'Person',
      name: params.creator.display_name,
      alternateName: `@${params.creator.handle}`,
      url: profileUrl,
      ...(params.creator.bio ? { description: params.creator.bio } : {}),
      ...(sameAs.length > 0 ? { sameAs } : {}),
    },
    ...(params.publishedSeries.length > 0
      ? {
          hasPart: {
            '@type': 'ItemList',
            numberOfItems: params.publishedSeries.length,
            itemListElement: params.publishedSeries.map((s, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              url: `${origin}/series/${encodeURIComponent(s.slug)}`,
              name: s.title,
              description: s.logline,
            })),
          },
        }
      : {}),
  };
}

export function buildAnthologyCollectionJsonLd(params: {
  themeSlug: string;
  genreTitle: string;
  description: string;
  seriesList: Pick<Series, 'slug' | 'title' | 'logline'>[];
}): Record<string, unknown> {
  const origin = getCanonicalSiteOrigin();
  const anthologyUrl = `${origin}/anthology/${encodeURIComponent(params.themeSlug)}`;

  const collectionNode: Record<string, unknown> = {
    '@type': 'CollectionPage',
    '@id': anthologyUrl,
    url: anthologyUrl,
    name: `${params.genreTitle} Anthology & Series · FableForge`,
    description: params.description,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: params.seriesList.length,
      itemListElement: params.seriesList.map((series, idx) => ({
        '@type': 'ListItem',
        position: idx + 1,
        url: `${origin}/series/${encodeURIComponent(series.slug)}`,
        name: series.title,
        description: series.logline,
      })),
    },
  };

  const breadcrumbNode: Record<string, unknown> = {
    '@type': 'BreadcrumbList',
    itemListElement: [
      {
        '@type': 'ListItem',
        position: 1,
        name: 'Home',
        item: origin,
      },
      {
        '@type': 'ListItem',
        position: 2,
        name: 'Explore',
        item: `${origin}/explore`,
      },
      {
        '@type': 'ListItem',
        position: 3,
        name: `${params.genreTitle} Anthology`,
        item: anthologyUrl,
      },
    ],
  };

  return {
    '@context': 'https://schema.org',
    '@graph': [collectionNode, breadcrumbNode],
  };
}
