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
    accentGradient: 'from-amber-500/20 via-[#161B26] to-[#12151E]',
  },
  'Sci-Fi': {
    name: 'Sci-Fi',
    slug: 'sci-fi',
    tagline: 'Off-world expeditions, speculative physics, and deep time.',
    accentGradient: 'from-cyan-500/20 via-[#161B26] to-[#12151E]',
  },
  Fantasy: {
    name: 'Fantasy',
    slug: 'fantasy',
    tagline: 'Mythic worldbuilding, arcane lore bibles, and high craft.',
    accentGradient: 'from-emerald-500/20 via-[#161B26] to-[#12151E]',
  },
  Thriller: {
    name: 'Thriller',
    slug: 'thriller',
    tagline: 'Tightly edited tension, conspiracies, and razor-sharp pacing.',
    accentGradient: 'from-orange-500/20 via-[#161B26] to-[#12151E]',
  },
  Horror: {
    name: 'Horror',
    slug: 'horror',
    tagline: 'Uncanny atmospheres, liminal corridors, and dread.',
    accentGradient: 'from-rose-500/20 via-[#161B26] to-[#12151E]',
  },
  Action: {
    name: 'Action',
    slug: 'action',
    tagline: 'Kinetic choreography, dynamic camera pans, and high stakes.',
    accentGradient: 'from-yellow-500/20 via-[#161B26] to-[#12151E]',
  },
  Drama: {
    name: 'Drama',
    slug: 'drama',
    tagline: 'Character-driven narratives and intimate human-guided performance.',
    accentGradient: 'from-indigo-500/20 via-[#161B26] to-[#12151E]',
  },
  Experimental: {
    name: 'Experimental',
    slug: 'experimental',
    tagline: 'Boundary-pushing latent aesthetics and shifting aspect ratios.',
    accentGradient: 'from-fuchsia-500/20 via-[#161B26] to-[#12151E]',
  },
  'Neo-Noir': {
    name: 'Neo-Noir',
    slug: 'neo-noir',
    tagline: 'Chiaroscuro shadows, rain-slick alleys, and unreliable narrators.',
    accentGradient: 'from-slate-500/25 via-[#161B26] to-[#12151E]',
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
