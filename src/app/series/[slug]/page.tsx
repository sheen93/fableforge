import { notFound } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Award, ShieldCheck } from 'lucide-react';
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
import { SeriesTheater } from '@/components/theater/SeriesTheater';
import { BookmarkButton } from '@/components/social/BookmarkButton';
import { SeriesRatingControl } from '@/components/social/SeriesRatingControl';

interface SeriesPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ep?: string }>;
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
      creators ( id, handle, display_name, bio, tier, is_claimed )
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

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#1E2433] pb-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/"
              className="inline-flex min-h-9 items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC] transition"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Feed
            </Link>
            {series.usco_human_authorship_verified && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/30 bg-[#10B981]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#10B981]">
                <ShieldCheck className="h-3.5 w-3.5" />
                USCO Human-Guided
              </span>
            )}
          </div>

          <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">{series.title}</h1>
          <p className="max-w-3xl text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
            {series.logline}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Link
            href={`/creator/${creatorHandle}`}
            className="inline-flex min-h-11 items-center rounded-xl border border-[#1E2433] bg-[#12151E] px-3.5 text-[#94A3B8] hover:border-[#F59E0B]/50 hover:text-[#F8FAFC] transition"
          >
            Auteur: <strong className="ml-1 text-[#F59E0B]">@{creatorHandle}</strong>
          </Link>

          <SeriesRatingControl
            seriesId={series.id}
            initialSummary={interactionState.ratingSummary}
            isAuthenticated={Boolean(user)}
          />

          <BookmarkButton
            seriesId={series.id}
            initialBookmarked={interactionState.isBookmarked}
            isAuthenticated={Boolean(user)}
            variant="pill"
          />

          <span className="hidden sm:inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#1E2433] bg-[#12151E] px-3.5 text-[#F59E0B]">
            <Award className="h-3.5 w-3.5" />
            {series.endorsement_consistency + series.endorsement_lore + series.endorsement_sound}{' '}
            Craft
          </span>
        </div>
      </div>

      <SeriesTheater
        seriesId={series.id}
        seriesSlug={series.slug}
        seriesTitle={series.title}
        seriesPosterUrl={series.cover_poster_url}
        creatorHandle={creatorHandle}
        uscoVerified={Boolean(series.usco_human_authorship_verified)}
        episodes={episodes}
        showBibles={showBibles}
        initialEpisodeIndex={initialEpisodeIndex}
        isAuthenticated={Boolean(user)}
      />
    </div>
  );
}
