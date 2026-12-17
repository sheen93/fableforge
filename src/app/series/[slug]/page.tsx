import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  getCurrentUserContext,
  getSeriesInteractionState,
} from '@/lib/data/queries';
import {
  normalizeShowBible,
  type Episode,
  type RawShowBibleRow,
} from '@/lib/types/database.types';
import { buildSeriesPageJsonLd, serializeJsonLd } from '@/lib/seo/json-ld';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import { SeriesTheater } from '@/components/theater/SeriesTheater';
import type { ShowBibleTabKey } from '@/components/showbible/ShowBibleTabs';

interface SeriesPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ep?: string; tab?: string }>;
}

function normalizeTabParam(rawTab: string | undefined): ShowBibleTabKey | undefined {
  if (!rawTab) return undefined;
  const normalized = rawTab.trim().toLowerCase();
  if (normalized === 'prompts') return 'prompts';
  if (normalized === 'stack' || normalized === 'tools') return 'stack';
  if (normalized === 'characters' || normalized === 'cast') return 'characters';
  if (normalized === 'lore') return 'lore';
  if (normalized === 'usco' || normalized === 'provenance') return 'usco';
  return undefined;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  if (!isSupabaseConfigured()) {
    return {
      title: 'Series Theater',
    };
  }

  const { slug } = await params;
  const supabase = await createClient();

  const { data: series } = await supabase
    .from('series')
    .select('slug, title, logline')
    .eq('slug', slug)
    .maybeSingle();

  if (!series) {
    return {
      title: 'Series Not Found',
    };
  }

  const origin = getCanonicalSiteOrigin();
  const canonicalUrl = `${origin}/series/${encodeURIComponent(series.slug)}`;

  return {
    title: series.title,
    description: series.logline,
    alternates: {
      canonical: canonicalUrl,
    },
    openGraph: {
      title: series.title,
      description: series.logline,
      type: 'video.tv_show',
      url: canonicalUrl,
    },
    twitter: {
      card: 'summary_large_image',
      title: series.title,
      description: series.logline,
    },
  };
}

export default async function SeriesPage({ params, searchParams }: SeriesPageProps) {
  if (!isSupabaseConfigured()) {
    notFound();
  }

  const [{ slug }, queryParams, { user }] = await Promise.all([
    params,
    searchParams,
    getCurrentUserContext(),
  ]);

  const supabase = await createClient();

  const { data: series, error: seriesError } = await supabase
    .from('series')
    .select(
      `
      *,
      creators ( id, handle, display_name, bio, avatar_url, tier, is_claimed )
    `
    )
    .eq('slug', slug)
    .maybeSingle();

  if (seriesError || !series) {
    notFound();
  }

  const creator = Array.isArray(series.creators) ? series.creators[0] : series.creators;
  const creatorId = creator?.id ?? series.creator_id;
  const creatorHandle = creator?.handle ?? 'unknown';
  const creatorName = creator?.display_name ?? creatorHandle;
  const creatorAvatarUrl = creator?.avatar_url ?? null;

  const [episodesRes, biblesRes, interactionState] = await Promise.all([
    supabase
      .from('episodes')
      .select('*')
      .eq('series_id', series.id)
      .order('season_number', { ascending: true })
      .order('episode_number', { ascending: true }),
    supabase.from('show_bibles').select('*').eq('series_id', series.id),
    getSeriesInteractionState(series.id, creatorId, user?.id ?? null),
  ]);

  const episodes = (episodesRes.data ?? []) as Episode[];
  const showBibles = ((biblesRes.data ?? []) as RawShowBibleRow[]).map(normalizeShowBible);

  const requestedEp = Number.parseInt(queryParams.ep ?? '', 10);
  const matchedIndex = Number.isInteger(requestedEp)
    ? episodes.findIndex((ep) => ep.episode_number === requestedEp)
    : -1;
  const initialEpisodeIndex = matchedIndex >= 0 ? matchedIndex : 0;
  const initialTab = normalizeTabParam(queryParams.tab);

  const genreTags = Array.isArray(series.genre_tags) ? (series.genre_tags as string[]) : [];

  const tvSeriesJsonLd = buildSeriesPageJsonLd({
    series: {
      slug: series.slug,
      title: series.title,
      logline: series.logline,
      genre_tags: genreTags,
      created_at: String(series.created_at ?? ''),
    },
    creatorHandle,
    creatorName,
    episodes,
    ratingSummary: interactionState.ratingSummary,
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(tvSeriesJsonLd),
        }}
      />

      <SeriesTheater
        seriesId={series.id}
        seriesSlug={series.slug}
        seriesTitle={series.title}
        seriesLogline={series.logline}
        seriesSynopsis={series.synopsis}
        seriesPosterUrl={series.cover_poster_url}
        genreTags={genreTags}
        endorsements={{
          consistency: Number(series.endorsement_consistency ?? 0),
          lore: Number(series.endorsement_lore ?? 0),
          sound: Number(series.endorsement_sound ?? 0),
        }}
        creatorHandle={creatorHandle}
        creatorName={creatorName}
        creatorAvatarUrl={creatorAvatarUrl}
        uscoVerified={Boolean(series.usco_human_authorship_verified)}
        episodes={episodes}
        showBibles={showBibles}
        initialEpisodeIndex={initialEpisodeIndex}
        initialTab={initialTab}
        ratingSummary={interactionState.ratingSummary}
        initialBookmarked={interactionState.isBookmarked}
        isAuthenticated={Boolean(user)}
      />
    </>
  );
}
