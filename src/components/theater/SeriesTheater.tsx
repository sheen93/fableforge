'use client';

import { useEffect, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import type { Episode, ShowBible } from '@/lib/types/database.types';
import { SequentialPlayer, type SeekRequest } from '@/components/player/SequentialPlayer';
import { ShowBibleTabs } from '@/components/showbible/ShowBibleTabs';
import { recordWatchProgress } from '@/lib/storage/watch-progress';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';

interface SeriesTheaterProps {
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  seriesPosterUrl: string | null;
  creatorHandle: string;
  uscoVerified: boolean;
  episodes: Episode[];
  showBibles: ShowBible[];
  initialEpisodeIndex: number;
  isAuthenticated: boolean;
}

export function SeriesTheater({
  seriesId,
  seriesSlug,
  seriesTitle,
  seriesPosterUrl,
  creatorHandle,
  uscoVerified,
  episodes,
  showBibles,
  initialEpisodeIndex,
  isAuthenticated,
}: SeriesTheaterProps) {
  const safeInitialIndex =
    initialEpisodeIndex >= 0 && initialEpisodeIndex < episodes.length
      ? initialEpisodeIndex
      : 0;

  const [currentIndex, setCurrentIndex] = useState(safeInitialIndex);
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);
  const [mobileBibleOpen, setMobileBibleOpen] = useState(false);

  const activeEpisode = episodes[currentIndex];
  const episodeSpecificBible = activeEpisode
    ? showBibles.find((b) => b.episode_id === activeEpisode.id)
    : undefined;
  const seriesDefaultBible =
    showBibles.find((b) => b.episode_id === null) ?? showBibles[0] ?? null;
  const activeShowBible = episodeSpecificBible ?? seriesDefaultBible;

  useEffect(() => {
    if (!activeEpisode) return;

    if (typeof window !== 'undefined') {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('ep', String(activeEpisode.episode_number));
      window.history.replaceState(null, '', nextUrl.toString());
    }

    void recordWatchProgress(
      {
        seriesId,
        seriesSlug,
        seriesTitle,
        seriesPosterUrl,
        creatorHandle,
        episodeId: activeEpisode.id,
        episodeNumber: activeEpisode.episode_number,
        seasonNumber: activeEpisode.season_number,
        episodeTitle: activeEpisode.title,
        videoProvider: activeEpisode.video_provider,
        videoExternalId: activeEpisode.video_external_id,
        aspectRatio: activeEpisode.aspect_ratio,
        thumbnailUrl: getEpisodeThumbnailUrl(activeEpisode),
        lastPositionSeconds: 0,
        updatedAt: new Date().toISOString(),
      },
      isAuthenticated
    );
  }, [
    activeEpisode,
    creatorHandle,
    isAuthenticated,
    seriesId,
    seriesPosterUrl,
    seriesSlug,
    seriesTitle,
  ]);

  const handleSeekToTimestamp = (seconds: number) => {
    setSeekRequest({ seconds, nonce: Date.now() });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-8">
        <SequentialPlayer
          episodes={episodes}
          currentIndex={currentIndex}
          onSelectIndex={setCurrentIndex}
          seekRequest={seekRequest}
        />
      </div>

      {/* Mobile Collapsible Show Bible Accordion */}
      <div className="lg:hidden space-y-3">
        <button
          type="button"
          onClick={() => setMobileBibleOpen((prev) => !prev)}
          aria-expanded={mobileBibleOpen}
          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border border-[#1E2433] bg-[#12151E] px-4 py-3 text-left"
        >
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-4 w-4 text-[#F59E0B]" />
            <div>
              <span className="block text-xs font-bold text-[#F8FAFC]">
                Show Bible, Prompts & AI Stack
              </span>
              <span className="block text-[11px] text-[#94A3B8]">
                {mobileBibleOpen ? 'Tap to collapse' : 'Tap to inspect provenance & tools'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {uscoVerified && (
              <ShieldCheck className="h-4 w-4 text-[#10B981]" aria-label="USCO Verified" />
            )}
            {mobileBibleOpen ? (
              <ChevronUp className="h-4 w-4 text-[#94A3B8]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#94A3B8]" />
            )}
          </div>
        </button>

        {mobileBibleOpen && (
          <ShowBibleTabs
            showBible={activeShowBible}
            seriesSlug={seriesSlug}
            creatorHandle={creatorHandle}
            uscoVerified={uscoVerified}
            onSeekToTimestamp={handleSeekToTimestamp}
          />
        )}
      </div>

      {/* Desktop Sticky Show Bible Panel */}
      <div className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20">
        <ShowBibleTabs
          showBible={activeShowBible}
          seriesSlug={seriesSlug}
          creatorHandle={creatorHandle}
          uscoVerified={uscoVerified}
          onSeekToTimestamp={handleSeekToTimestamp}
        />
      </div>
    </div>
  );
}
