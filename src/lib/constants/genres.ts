export const DISCOVERY_GENRES = [
  'All',
  'Cyberpunk',
  'Sci-Fi',
  'Fantasy',
  'Thriller',
  'Horror',
  'Action',
  'Drama',
  'Experimental',
  'Neo-Noir',
] as const;

export type DiscoveryGenre = (typeof DISCOVERY_GENRES)[number];

export const SELECTABLE_GENRES = DISCOVERY_GENRES.filter(
  (g): g is Exclude<DiscoveryGenre, 'All'> => g !== 'All'
);

export interface GenreMeta {
  name: Exclude<DiscoveryGenre, 'All'>;
  slug: string;
  tagline: string;
  accentGradient: string;
}

export const GENRE_METADATA: Record<Exclude<DiscoveryGenre, 'All'>, GenreMeta> = {
  Cyberpunk: {
    name: 'Cyberpunk',
    slug: 'cyberpunk',
    tagline: 'Neon megacities, analog-digital decay, and synthetic memory.',
    accentGradient: 'from-[#F6ECE6] via-[#FAF8F4] to-[#FFFFFF]',
  },
  'Sci-Fi': {
    name: 'Sci-Fi',
    slug: 'sci-fi',
    tagline: 'Off-world expeditions, speculative physics, and deep time.',
    accentGradient: 'from-[#E9EFEF] via-[#F7F6F2] to-[#FFFFFF]',
  },
  Fantasy: {
    name: 'Fantasy',
    slug: 'fantasy',
    tagline: 'Mythic worldbuilding, arcane lore bibles, and high craft.',
    accentGradient: 'from-[#E6EFEA] via-[#F7F6F2] to-[#FFFFFF]',
  },
  Thriller: {
    name: 'Thriller',
    slug: 'thriller',
    tagline: 'Tightly edited tension, conspiracies, and razor-sharp pacing.',
    accentGradient: 'from-[#F4EBE6] via-[#FAF7F3] to-[#FFFFFF]',
  },
  Horror: {
    name: 'Horror',
    slug: 'horror',
    tagline: 'Uncanny atmospheres, liminal corridors, and dread.',
    accentGradient: 'from-[#F2E7E5] via-[#F8F5F1] to-[#FFFFFF]',
  },
  Action: {
    name: 'Action',
    slug: 'action',
    tagline: 'Kinetic choreography, dynamic camera pans, and high stakes.',
    accentGradient: 'from-[#EFECE2] via-[#FAF8F4] to-[#FFFFFF]',
  },
  Drama: {
    name: 'Drama',
    slug: 'drama',
    tagline: 'Character-driven narratives and intimate human-guided performance.',
    accentGradient: 'from-[#ECEAE4] via-[#F7F5F0] to-[#FFFFFF]',
  },
  Experimental: {
    name: 'Experimental',
    slug: 'experimental',
    tagline: 'Boundary-pushing latent aesthetics and shifting aspect ratios.',
    accentGradient: 'from-[#EFEBE8] via-[#F8F6F2] to-[#FFFFFF]',
  },
  'Neo-Noir': {
    name: 'Neo-Noir',
    slug: 'neo-noir',
    tagline: 'Chiaroscuro shadows, rain-slick alleys, and unreliable narrators.',
    accentGradient: 'from-[#E8E6E0] via-[#F5F3EE] to-[#FFFFFF]',
  },
};

export function genreToThemeSlug(genre: string): string {
  return genre
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function themeSlugToGenre(slug: string): string {
  const normalized = slug.trim().toLowerCase();
  const matched = SELECTABLE_GENRES.find((genre) => genreToThemeSlug(genre) === normalized);
  if (matched) return matched;

  return normalized
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function normalizeGenreParam(param: string | undefined | null): string {
  if (!param) return 'All';
  const trimmed = param.trim();
  const match = DISCOVERY_GENRES.find(
    (g) => g.toLowerCase() === trimmed.toLowerCase() || genreToThemeSlug(g) === trimmed.toLowerCase()
  );
  return match ?? 'All';
}

export function matchesGenreFilter(genreTags: string[], selectedGenre: string): boolean {
  const target = selectedGenre.trim().toLowerCase();
  if (!target || target === 'all') return true;
  return genreTags.some((tag) => {
    const normalizedTag = tag.trim().toLowerCase();
    return normalizedTag === target || normalizedTag.includes(target);
  });
}
