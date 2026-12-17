'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Play,
  Bookmark,
  Star,
  Users,
  Film,
  Clock,
  AlertTriangle,
  Compass,
} from 'lucide-react';
import type {
  LibraryVaultData,
  LocalWatchProgressEntry,
} from '@/lib/types/database.types';
import { readLocalWatchProgress } from '@/lib/storage/watch-progress';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';
import { matchesGenreFilter } from '@/lib/constants/genres';
import { SafeImage } from '@/components/ui/SafeImage';
import { BookmarkButton } from '@/components/social/BookmarkButton';

interface LibraryVaultProps {
  data: LibraryVaultData;
  userEmail: string;
}

export function LibraryVault({ data, userEmail }: LibraryVaultProps) {
  const [localProgress, setLocalProgress] = useState<LocalWatchProgressEntry[]>([]);
  const [savedGenreFilter, setSavedGenreFilter] = useState<string>('All');
  const [removedSeriesIds, setRemovedSeriesIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    setLocalProgress(readLocalWatchProgress());
  }, []);

  const continueWatching = useMemo(() => {
    const bySeries = new Map<string, LocalWatchProgressEntry>();

    for (const item of data.continueWatching) {
      bySeries.set(item.seriesId, item);
    }

    for (const localItem of localProgress) {
      const existing = bySeries.get(localItem.seriesId);
      if (
        !existing ||
        new Date(localItem.updatedAt).getTime() > new Date(existing.updatedAt).getTime()
      ) {
        bySeries.set(localItem.seriesId, localItem);
      }
    }

    return Array.from(bySeries.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }, [data.continueWatching, localProgress]);

  const activeSavedSeries = useMemo(
    () => data.savedSeries.filter((entry) => !removedSeriesIds.has(entry.series.id)),
    [data.savedSeries, removedSeriesIds]
  );

  const savedGenres = useMemo(() => {
    const set = new Set<string>(['All']);
    for (const entry of activeSavedSeries) {
      for (const tag of entry.series.genre_tags ?? []) {
        set.add(tag);
      }
    }
    return Array.from(set);
  }, [activeSavedSeries]);

  const filteredSavedSeries = useMemo(
    () =>
      activeSavedSeries.filter((entry) =>
        matchesGenreFilter(entry.series.genre_tags ?? [], savedGenreFilter)
      ),
    [activeSavedSeries, savedGenreFilter]
  );

  const hasAnyContent =
    continueWatching.length > 0 ||
    activeSavedSeries.length > 0 ||
    data.followedCreators.length > 0 ||
    data.ratedShows.length > 0;

  return (
    <div className="space-y-8">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#1E2433] pb-5">
        <div>
          <span className="text-xs font-semibold uppercase tracking-wider text-[#F59E0B]">
            Personal Vault
          </span>
          <h1 className="mt-1 text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
            My Saved Library
          </h1>
          <p className="mt-1 text-xs text-[#94A3B8]">
            Signed in as <span className="text-[#F8FAFC]">{userEmail}</span>
          </p>
        </div>

        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#1E2433] bg-[#12151E] px-4 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]/50"
        >
          <Compass className="h-4 w-4 text-[#F59E0B]" />
          Discover More Cinema
        </Link>
      </section>

      {data.migration0002Missing && (
        <div className="flex items-start gap-3 rounded-2xl border border-[#F59E0B]/40 bg-[#F59E0B]/10 p-4 text-xs text-[#F8FAFC]">
          <AlertTriangle className="h-5 w-5 shrink-0 text-[#F59E0B] mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[#F59E0B]">
              Cloud Library Sync Pending Migration 0002
            </p>
            <p className="text-[#94A3B8]">
              Run <code>supabase/migrations/0002_mvp_feed_library_pwa.sql</code> in your Supabase
              SQL Editor to persist bookmarks, followed creators, watch history, and 1–10 ratings
              across devices. Your device-local Continue Watching queue remains active below.
            </p>
          </div>
        </div>
      )}

      {!hasAnyContent && (
        <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-10 text-center space-y-4">
          <Bookmark className="mx-auto h-9 w-9 text-[#F59E0B]" />
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[#F8FAFC]">Your personal vault is empty</h2>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-[#94A3B8]">
              Start watching any series, bookmark shows from the discovery feed, follow your
              favorite AI auteurs, or rate shows 1–10 stars.
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-5 text-xs font-bold text-[#090A0F]"
          >
            <Play className="h-4 w-4 fill-current" />
            Browse Discovery Stream
          </Link>
        </div>
      )}

      {/* Swimlane 1: Continue Watching */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="inline-flex items-center gap-2 text-base sm:text-lg font-bold text-[#F8FAFC]">
            <Clock className="h-4 w-4 text-[#F59E0B]" />
            Continue Watching
          </h2>
          <span className="text-xs text-[#94A3B8]">{continueWatching.length} in queue</span>
        </div>

        {continueWatching.length === 0 ? (
          <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-6 text-xs text-[#94A3B8]">
            Episodes you play will appear here for instant 1-tap resume.
          </div>
        ) : (
          <div className="no-scrollbar flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory">
            {continueWatching.map((entry) => {
              const thumb =
                entry.seriesPosterUrl ||
                entry.thumbnailUrl ||
                getEpisodeThumbnailUrl({
                  thumbnail_url: entry.thumbnailUrl,
                  video_provider: entry.videoProvider,
                  video_external_id: entry.videoExternalId,
                });

              return (
                <Link
                  key={entry.seriesId}
                  href={`/series/${entry.seriesSlug}?ep=${entry.episodeNumber}`}
                  className="group snap-start shrink-0 w-[260px] sm:w-[290px] overflow-hidden rounded-2xl border border-[#1E2433] bg-[#12151E] hover:border-[#F59E0B]/60 transition"
                >
                  <div className="relative aspect-video w-full bg-[#090A0F]">
                    <SafeImage
                      src={thumb}
                      alt={entry.seriesTitle}
                      className="h-full w-full object-cover"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-[#161B26]">
                          <Film className="h-7 w-7 text-[#F59E0B]/70" />
                        </div>
                      }
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#090A0F]/85 via-transparent to-transparent" />
                    <span className="absolute bottom-2 left-2 rounded-md bg-[#F59E0B] px-2 py-0.5 text-[11px] font-bold text-[#090A0F]">
                      Resume Ep {entry.episodeNumber}
                    </span>
                    <span className="absolute bottom-2 right-2 rounded bg-[#090A0F]/85 px-2 py-0.5 font-mono text-[10px] text-[#F8FAFC]">
                      {entry.aspectRatio}
                    </span>
                  </div>
                  <div className="p-3.5 space-y-1">
                    <h3 className="truncate text-sm font-bold text-[#F8FAFC] group-hover:text-[#F59E0B]">
                      {entry.seriesTitle}
                    </h3>
                    <p className="truncate text-xs text-[#94A3B8]">
                      Ep {entry.episodeNumber}: {entry.episodeTitle}
                    </p>
                    <p className="text-[11px] text-[#94A3B8]">@{entry.creatorHandle}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Swimlane 2: My Saved Series & Playlists */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="inline-flex items-center gap-2 text-base sm:text-lg font-bold text-[#F8FAFC]">
            <Bookmark className="h-4 w-4 text-[#F59E0B]" />
            Saved Series & Playlists
          </h2>
          {savedGenres.length > 1 && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
              {savedGenres.map((genre) => (
                <button
                  key={genre}
                  type="button"
                  onClick={() => setSavedGenreFilter(genre)}
                  className={`min-h-9 shrink-0 rounded-full px-3 text-xs font-semibold transition ${
                    savedGenreFilter === genre
                      ? 'bg-[#F59E0B] text-[#090A0F]'
                      : 'border border-[#1E2433] bg-[#12151E] text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  {genre}
                </button>
              ))}
            </div>
          )}
        </div>

        {filteredSavedSeries.length === 0 ? (
          <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-6 text-xs text-[#94A3B8]">
            Tap the Bookmark icon on any feed card or series theater to save playlists here.
          </div>
        ) : (
          <div className="no-scrollbar flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory">
            {filteredSavedSeries.map(
              ({ series, creator, episodesCount, leadEpisode, ratingSummary }) => {
                const thumb =
                  series.cover_poster_url ||
                  (leadEpisode ? getEpisodeThumbnailUrl(leadEpisode) : null);

                return (
                  <div
                    key={series.id}
                    className="snap-start shrink-0 w-[260px] sm:w-[290px] flex flex-col justify-between overflow-hidden rounded-2xl border border-[#1E2433] bg-[#12151E]"
                  >
                    <div>
                      <Link
                        href={`/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`}
                        className="relative block aspect-video w-full bg-[#090A0F]"
                      >
                        <SafeImage
                          src={thumb}
                          alt={series.title}
                          className="h-full w-full object-cover"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center bg-[#161B26]">
                              <Film className="h-7 w-7 text-[#F59E0B]/70" />
                            </div>
                          }
                        />
                        <span className="absolute bottom-2 left-2 rounded bg-[#090A0F]/85 px-2 py-0.5 font-mono text-[10px] text-[#F59E0B]">
                          {episodesCount} {episodesCount === 1 ? 'Ep' : 'Eps'}
                        </span>
                      </Link>
                      <div className="p-3.5 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <Link
                            href={`/creator/${creator.handle}`}
                            className="text-[#94A3B8] hover:text-[#F59E0B] truncate"
                          >
                            @{creator.handle}
                          </Link>
                          {ratingSummary.average !== null && (
                            <span className="inline-flex items-center gap-1 text-[#F59E0B] font-semibold">
                              <Star className="h-3 w-3 fill-[#F59E0B]" />
                              {ratingSummary.average.toFixed(1)}
                            </span>
                          )}
                        </div>
                        <Link
                          href={`/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`}
                          className="block truncate text-sm font-bold text-[#F8FAFC] hover:text-[#F59E0B]"
                        >
                          {series.title}
                        </Link>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#1E2433] px-3.5 py-2.5">
                      <BookmarkButton
                        seriesId={series.id}
                        initialBookmarked={true}
                        isAuthenticated={true}
                        variant="icon"
                        onToggle={(saved) => {
                          if (!saved) {
                            setRemovedSeriesIds((prev) => new Set(prev).add(series.id));
                          }
                        }}
                      />
                      <Link
                        href={`/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#F59E0B] px-3.5 text-xs font-bold text-[#090A0F]"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Watch
                      </Link>
                    </div>
                  </div>
                );
              }
            )}
          </div>
        )}
      </section>

      {/* Swimlane 3: Followed Artists */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="inline-flex items-center gap-2 text-base sm:text-lg font-bold text-[#F8FAFC]">
            <Users className="h-4 w-4 text-[#F59E0B]" />
            Followed Artists
          </h2>
          <span className="text-xs text-[#94A3B8]">{data.followedCreators.length} channels</span>
        </div>

        {data.followedCreators.length === 0 ? (
          <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-6 text-xs text-[#94A3B8]">
            Follow creators from their channel page to keep their newest releases here.
          </div>
        ) : (
          <div className="no-scrollbar flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory">
            {data.followedCreators.map(({ creator, seriesCount }) => {
              const initials = creator.display_name.slice(0, 2).toUpperCase();
              return (
                <Link
                  key={creator.id}
                  href={`/creator/${creator.handle}`}
                  className="snap-start shrink-0 w-36 flex flex-col items-center rounded-2xl border border-[#1E2433] bg-[#12151E] p-4 text-center hover:border-[#F59E0B]/60 transition"
                >
                  <span className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border-2 border-[#F59E0B]/40 bg-[#161B26] text-base font-bold text-[#F59E0B]">
                    <SafeImage
                      src={creator.avatar_url}
                      alt={creator.display_name}
                      className="h-full w-full object-cover"
                      fallback={<span>{initials}</span>}
                    />
                  </span>
                  <span className="mt-2.5 w-full truncate text-xs font-bold text-[#F8FAFC]">
                    {creator.display_name}
                  </span>
                  <span className="w-full truncate font-mono text-[11px] text-[#F59E0B]">
                    @{creator.handle}
                  </span>
                  <span className="mt-1 text-[10px] text-[#94A3B8]">
                    {seriesCount} {seriesCount === 1 ? 'series' : 'series'}
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Swimlane 4: My Rated Shows */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="inline-flex items-center gap-2 text-base sm:text-lg font-bold text-[#F8FAFC]">
            <Star className="h-4 w-4 text-[#F59E0B] fill-[#F59E0B]" />
            Top Rated by You
          </h2>
          <span className="text-xs text-[#94A3B8]">{data.ratedShows.length} rated</span>
        </div>

        {data.ratedShows.length === 0 ? (
          <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-6 text-xs text-[#94A3B8]">
            Rate any series 1–10 stars to track your favorites here.
          </div>
        ) : (
          <div className="no-scrollbar flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory">
            {data.ratedShows.map(({ series, creator, leadEpisode, userRating }) => {
              const thumb =
                series.cover_poster_url ||
                (leadEpisode ? getEpisodeThumbnailUrl(leadEpisode) : null);

              return (
                <Link
                  key={series.id}
                  href={`/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`}
                  className="group snap-start shrink-0 w-[250px] overflow-hidden rounded-2xl border border-[#1E2433] bg-[#12151E] hover:border-[#F59E0B]/60 transition"
                >
                  <div className="relative aspect-video w-full bg-[#090A0F]">
                    <SafeImage
                      src={thumb}
                      alt={series.title}
                      className="h-full w-full object-cover"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-[#161B26]">
                          <Film className="h-7 w-7 text-[#F59E0B]/70" />
                        </div>
                      }
                    />
                    <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-lg bg-[#F59E0B] px-2 py-0.5 text-xs font-extrabold text-[#090A0F]">
                      <Star className="h-3 w-3 fill-current" />
                      {userRating} / 10
                    </span>
                  </div>
                  <div className="p-3.5 space-y-1">
                    <h3 className="truncate text-sm font-bold text-[#F8FAFC] group-hover:text-[#F59E0B]">
                      {series.title}
                    </h3>
                    <p className="text-xs text-[#94A3B8] truncate">@{creator.handle}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
