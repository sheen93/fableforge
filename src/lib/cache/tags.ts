import { revalidateTag } from 'next/cache';

export const CACHE_TAGS = {
  FEED: 'ff-feed',
  EXPLORE: 'ff-explore',
  BOUNTIES: 'ff-bounties',
  SERIES: 'ff-series',
  CREATORS: 'ff-creators',
  ROSTER: 'ff-roster',
  REELS: 'ff-reels',
  COMMUNITY: 'ff-community',
} as const;

export type CacheTag = (typeof CACHE_TAGS)[keyof typeof CACHE_TAGS];

export function revalidateCatalogTags(tags: readonly string[]): void {
  const uniqueTags = Array.from(new Set(tags));
  for (const tag of uniqueTags) {
    try {
      revalidateTag(tag);
    } catch (err) {
      console.warn(`[cache] failed revalidating tag "${tag}":`, err);
    }
  }
}
