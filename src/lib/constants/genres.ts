export type GenreGroupId = 'fiction' | 'non-fiction';

export interface GenreMeta {
  name: Exclude<DiscoveryGenre, 'All'>;
  label: string;
  slug: string;
  group: GenreGroupId;
  groupLabel: string;
  tagline: string;
  accentGradient: string;
}

export const DISCOVERY_GENRES = [
  'All',
  // Fiction & Cinema (11)
  'Cyberpunk',
  'Sci-Fi',
  'Fantasy',
  'Thriller',
  'Horror',
  'Action',
  'Drama',
  'Neo-Noir',
  'Experimental',
  'Comedy & Satire',
  'Anime & 2D Animation',
  // Non-Fiction & Craft (11)
  'Documentary',
  'History',
  'Science & Tech',
  'Educational & Explainer',
  'Biography',
  'Philosophy & Essays',
  'Nature & Wildlife',
  'Architecture & Design',
  'True Crime',
  'Music Video',
  'Spec Ad & Commercial',
] as const;

export type DiscoveryGenre = (typeof DISCOVERY_GENRES)[number];

export const SELECTABLE_GENRES = DISCOVERY_GENRES.filter(
  (g): g is Exclude<DiscoveryGenre, 'All'> => g !== 'All'
);

export const FICTION_GENRES: readonly Exclude<DiscoveryGenre, 'All'>[] = [
  'Cyberpunk',
  'Sci-Fi',
  'Fantasy',
  'Thriller',
  'Horror',
  'Action',
  'Drama',
  'Neo-Noir',
  'Experimental',
  'Comedy & Satire',
  'Anime & 2D Animation',
];

export const NON_FICTION_GENRES: readonly Exclude<DiscoveryGenre, 'All'>[] = [
  'Documentary',
  'History',
  'Science & Tech',
  'Educational & Explainer',
  'Biography',
  'Philosophy & Essays',
  'Nature & Wildlife',
  'Architecture & Design',
  'True Crime',
  'Music Video',
  'Spec Ad & Commercial',
];

export interface GenreGroup {
  id: GenreGroupId;
  label: string;
  description: string;
  genres: Exclude<DiscoveryGenre, 'All'>[];
}

export const GENRE_GROUPS: readonly GenreGroup[] = [
  {
    id: 'fiction',
    label: 'Fiction & Cinema',
    description: 'Narrative worlds, speculative anthologies, genre shorts, and directorial sequences.',
    genres: [...FICTION_GENRES],
  },
  {
    id: 'non-fiction',
    label: 'Non-Fiction & Craft',
    description: 'Documentaries, historical reconstructions, science explainers, essays, and commercial craft.',
    genres: [...NON_FICTION_GENRES],
  },
];

export const GENRE_METADATA: Record<Exclude<DiscoveryGenre, 'All'>, GenreMeta> = {
  Cyberpunk: {
    name: 'Cyberpunk',
    label: 'Cyberpunk',
    slug: 'cyberpunk',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Neon megacities, analog-digital decay, and synthetic memory.',
    accentGradient: 'from-[#F6ECE6] via-[#FAF8F4] to-[#FFFFFF]',
  },
  'Sci-Fi': {
    name: 'Sci-Fi',
    label: 'Sci-Fi',
    slug: 'sci-fi',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Off-world expeditions, speculative physics, and deep time.',
    accentGradient: 'from-[#E9EFEF] via-[#F7F6F2] to-[#FFFFFF]',
  },
  Fantasy: {
    name: 'Fantasy',
    label: 'Fantasy',
    slug: 'fantasy',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Mythic worldbuilding, arcane lore bibles, and high craft.',
    accentGradient: 'from-[#E6EFEA] via-[#F7F6F2] to-[#FFFFFF]',
  },
  Thriller: {
    name: 'Thriller',
    label: 'Thriller',
    slug: 'thriller',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Tightly edited tension, conspiracies, and razor-sharp pacing.',
    accentGradient: 'from-[#F4EBE6] via-[#FAF7F3] to-[#FFFFFF]',
  },
  Horror: {
    name: 'Horror',
    label: 'Horror',
    slug: 'horror',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Uncanny atmospheres, liminal corridors, and psychological dread.',
    accentGradient: 'from-[#F2E7E5] via-[#F8F5F1] to-[#FFFFFF]',
  },
  Action: {
    name: 'Action',
    label: 'Action',
    slug: 'action',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Kinetic choreography, dynamic camera pans, and high stakes.',
    accentGradient: 'from-[#EFECE2] via-[#FAF8F4] to-[#FFFFFF]',
  },
  Drama: {
    name: 'Drama',
    label: 'Drama',
    slug: 'drama',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Character-driven narratives and intimate human-guided performance.',
    accentGradient: 'from-[#ECEAE4] via-[#F7F5F0] to-[#FFFFFF]',
  },
  'Neo-Noir': {
    name: 'Neo-Noir',
    label: 'Neo-Noir',
    slug: 'neo-noir',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Chiaroscuro shadows, rain-slick alleys, and unreliable narrators.',
    accentGradient: 'from-[#E8E6E0] via-[#F5F3EE] to-[#FFFFFF]',
  },
  Experimental: {
    name: 'Experimental',
    label: 'Experimental',
    slug: 'experimental',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Boundary-pushing latent aesthetics and shifting aspect ratios.',
    accentGradient: 'from-[#EFEBE8] via-[#F8F6F2] to-[#FFFFFF]',
  },
  'Comedy & Satire': {
    name: 'Comedy & Satire',
    label: 'Comedy & Satire',
    slug: 'comedy-satire',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Deadpan surrealism, mockumentaries, and sharpest cultural parody.',
    accentGradient: 'from-[#F5EDE4] via-[#FAF8F3] to-[#FFFFFF]',
  },
  'Anime & 2D Animation': {
    name: 'Anime & 2D Animation',
    label: 'Anime & 2D Animation',
    slug: 'anime-2d-animation',
    group: 'fiction',
    groupLabel: 'Fiction & Cinema',
    tagline: 'Hand-drawn sakuga cel animation, ink linework, and painterly 2.5D worlds.',
    accentGradient: 'from-[#F9ECE8] via-[#FAF7F2] to-[#FFFFFF]',
  },
  Documentary: {
    name: 'Documentary',
    label: 'Documentary',
    slug: 'documentary',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Real-world investigations, archival essays, and non-fiction cinema.',
    accentGradient: 'from-[#E9EEEB] via-[#F7F6F2] to-[#FFFFFF]',
  },
  History: {
    name: 'History',
    label: 'History',
    slug: 'history',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Reconstructed civilizations, lost epochs, and historical chronicles.',
    accentGradient: 'from-[#F1ECE2] via-[#FAF8F3] to-[#FFFFFF]',
  },
  'Science & Tech': {
    name: 'Science & Tech',
    label: 'Science & Tech',
    slug: 'science-tech',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Cosmology, robotics, deep-tech visualizations, and future systems.',
    accentGradient: 'from-[#E8EEF1] via-[#F6F6F3] to-[#FFFFFF]',
  },
  'Educational & Explainer': {
    name: 'Educational & Explainer',
    label: 'Educational & Explainer',
    slug: 'educational-explainer',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Visual essays, concept breakdowns, and illustrated lecture series.',
    accentGradient: 'from-[#EDF0E8] via-[#F8F7F2] to-[#FFFFFF]',
  },
  Biography: {
    name: 'Biography',
    label: 'Biography',
    slug: 'biography',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Portraits of inventors, pioneers, artists, and transformative lives.',
    accentGradient: 'from-[#EFECE6] via-[#FAF8F4] to-[#FFFFFF]',
  },
  'Philosophy & Essays': {
    name: 'Philosophy & Essays',
    label: 'Philosophy & Essays',
    slug: 'philosophy-essays',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Contemplative cinema essays, dialectics, and aesthetic theory.',
    accentGradient: 'from-[#ECEAE4] via-[#F7F5F0] to-[#FFFFFF]',
  },
  'Nature & Wildlife': {
    name: 'Nature & Wildlife',
    label: 'Nature & Wildlife',
    slug: 'nature-wildlife',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Ecological field studies, geological spectacles, and paleontology.',
    accentGradient: 'from-[#E6EFEA] via-[#F7F7F3] to-[#FFFFFF]',
  },
  'Architecture & Design': {
    name: 'Architecture & Design',
    label: 'Architecture & Design',
    slug: 'architecture-design',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Spatial monographs, modernist monuments, and industrial form.',
    accentGradient: 'from-[#EBEAE4] via-[#F7F5F0] to-[#FFFFFF]',
  },
  'True Crime': {
    name: 'True Crime',
    label: 'True Crime',
    slug: 'true-crime',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Forensic case studies, cold-case timelines, and investigative dossiers.',
    accentGradient: 'from-[#F3E9E6] via-[#FAF6F4] to-[#FFFFFF]',
  },
  'Music Video': {
    name: 'Music Video',
    label: 'Music Video',
    slug: 'music-video',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Synesthetic audio-visual albums, performance pieces, and rhythm films.',
    accentGradient: 'from-[#F4ECEA] via-[#FAF7F5] to-[#FFFFFF]',
  },
  'Spec Ad & Commercial': {
    name: 'Spec Ad & Commercial',
    label: 'Spec Ad & Commercial',
    slug: 'spec-ad-commercial',
    group: 'non-fiction',
    groupLabel: 'Non-Fiction & Craft',
    tagline: 'Director-led spec spots, brand films, and commercial reel craft.',
    accentGradient: 'from-[#EFECE4] via-[#FAF8F4] to-[#FFFFFF]',
  },
};

export const GENRES: GenreMeta[] = SELECTABLE_GENRES.map((name) => GENRE_METADATA[name]);

export const GENRE_BY_SLUG: Record<string, GenreMeta> = Object.fromEntries(
  GENRES.map((meta) => [meta.slug, meta])
);

export function genreToThemeSlug(genre: string): string {
  const exact = GENRE_METADATA[genre as Exclude<DiscoveryGenre, 'All'>];
  if (exact) return exact.slug;

  return genre
    .trim()
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function themeSlugToGenre(slug: string): string {
  const normalized = slug.trim().toLowerCase();
  if (GENRE_BY_SLUG[normalized]) {
    return GENRE_BY_SLUG[normalized].name;
  }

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
  const slugCandidate = genreToThemeSlug(trimmed);
  if (GENRE_BY_SLUG[slugCandidate]) {
    return GENRE_BY_SLUG[slugCandidate].name;
  }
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
