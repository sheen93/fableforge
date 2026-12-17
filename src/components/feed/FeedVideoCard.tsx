'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  Play,
  Volume2,
  VolumeX,
  BookOpen,
  ShieldCheck,
  ArrowRight,
  Film,
  Layers,
} from 'lucide-react';
import type { AspectRatio, FeedSeriesItem } from '@/lib/types/database.types';
import {
  formatDuration,
  getEpisodeThumbnailUrl,
  getPreviewEmbedUrl,
} from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';
import { BookmarkButton } from '@/components/social/BookmarkButton';
import { SeriesRatingControl } from '@/components/social/SeriesRatingControl';

interface FeedVideoCardProps {
  item: FeedSeriesItem;
  isActivePreview: boolean;
  isAuthenticated: boolean;
  registerCardRef: (seriesId: string, node: HTMLElement | null) => void;
  onRequestPlay: (seriesId: string) => void;
  onOpenShowBible: (item: FeedSeriesItem) => void;
}

const VIEWPORT_RATIO_CLASSES: Record<AspectRatio, string> = {
  '9:16': 'mx-auto w-full max-w-[340px] sm:max-w-[370px] aspect-[9/16] max-h-[68vh]',
  '4:3': 'w-full aspect-[4/3]',
  '16:9': 'w-full aspect-video',
  '2.35:1': 'w-full aspect-[235/100]',
  '1:1': 'mx-auto w-full max-w-[460px] aspect-square',
};

export function FeedVideoCard({
  item,
  isActivePreview,
  isAuthenticated,
  registerCardRef,
  onRequestPlay,
  onOpenShowBible,
}: FeedVideoCardProps) {
  const { series, creator, episodes, leadEpisode, ratingSummary, isBookmarked } = item;
  const [isMuted, setIsMuted] = useState(true);

  const aspectRatio: AspectRatio = leadEpisode?.aspect_ratio ?? '16:9';
  const thumbnailUrl = leadEpisode
    ? getEpisodeThumbnailUrl(leadEpisode) ?? series.cover_poster_url
    : series.cover_poster_url;

  const primaryGenre = series.genre_tags[0] ?? 'Cinema';
  const episodeBadgeText =
    series.format_type === 'anthology'
      ? `Anthology • ${episodes.length} ${episodes.length === 1 ? 'Short' : 'Shorts'}`
      : episodes.length > 0
        ? `Series • Ep ${leadEpisode?.episode_number ?? 1} of ${episodes.length}`
        : 'Series • Coming Soon';

  const watchHref = `/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`;
  const creatorInitials = creator.display_name.slice(0, 2).toUpperCase();

  return (
    <article
      ref={(node) => registerCardRef(series.id, node)}
      data-series-id={series.id}
      className="rounded-2xl border border-[#1E2433] bg-[#12151E] shadow-xl overflow-hidden"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[#1E2433]/80">
        <Link
          href={`/creator/${creator.handle}`}
          className="flex min-h-11 items-center gap-2.5 min-w-0 group"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#1E2433] bg-[#161B26] text-xs font-bold text-[#F59E0B]">
            <SafeImage
              src={creator.avatar_url}
              alt={creator.display_name}
              className="h-full w-full object-cover"
              fallback={<span>{creatorInitials}</span>}
            />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-semibold text-[#F8FAFC] group-hover:text-[#F59E0B] transition">
                @{creator.handle}
              </span>
              {series.usco_human_authorship_verified && (
                <span
                  title="USCO Human-Guided Provenance Logged"
                  className="inline-flex items-center text-[#10B981]"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                </span>
              )}
            </div>
            <p className="truncate text-[11px] text-[#94A3B8]">{episodeBadgeText}</p>
          </div>
        </Link>

        <span className="shrink-0 rounded-full border border-[#1E2433] bg-[#161B26] px-2.5 py-1 text-[11px] font-medium text-[#F59E0B]">
          {primaryGenre}
        </span>
      </div>

      {/* Smart Cinema Viewport */}
      <div className="bg-[#090A0F] px-2 py-2 sm:px-3 sm:py-3">
        <div
          className={`relative overflow-hidden rounded-xl border border-[#1E2433] bg-black ${VIEWPORT_RATIO_CLASSES[aspectRatio]}`}
        >
          {isActivePreview && leadEpisode ? (
            <>
              <iframe
                key={`${leadEpisode.id}-${isMuted ? 'muted' : 'unmuted'}`}
                src={getPreviewEmbedUrl(
                  leadEpisode.video_provider,
                  leadEpisode.video_external_id,
                  isMuted
                )}
                title={`${series.title} — ${leadEpisode.title}`}
                className="h-full w-full border-0"
                allow="autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
              />
              <button
                type="button"
                onClick={() => setIsMuted((prev) => !prev)}
                aria-label={isMuted ? 'Unmute preview' : 'Mute preview'}
                className="absolute bottom-3 right-3 z-10 inline-flex min-h-11 min-w-11 items-center justify-center rounded-full border border-white/15 bg-[#090A0F]/80 text-[#F8FAFC] backdrop-blur-md hover:border-[#F59E0B] hover:text-[#F59E0B] transition"
              >
                {isMuted ? <VolumeX className="h-5 w-5" /> : <Volume2 className="h-5 w-5" />}
              </button>
            </>
          ) : (
            <div className="relative h-full w-full">
              <SafeImage
                src={thumbnailUrl}
                alt={series.title}
                className="h-full w-full object-cover"
                fallback={
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-[#161B26] via-[#12151E] to-[#090A0F] p-6 text-center">
                    <Film className="h-10 w-10 text-[#F59E0B]/70" />
                    <span className="text-xs font-medium text-[#94A3B8]">
                      {series.title}
                    </span>
                  </div>
                }
              />

              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#090A0F]/85 via-transparent to-[#090A0F]/30" />

              {leadEpisode ? (
                <button
                  type="button"
                  onClick={() => onRequestPlay(series.id)}
                  aria-label={`Play preview for ${series.title}`}
                  className="absolute inset-0 flex items-center justify-center group"
                >
                  <span className="flex h-16 w-16 items-center justify-center rounded-full border border-[#F59E0B]/60 bg-[#090A0F]/80 text-[#F59E0B] shadow-2xl backdrop-blur-md transition group-hover:scale-105 group-hover:bg-[#F59E0B] group-hover:text-[#090A0F]">
                    <Play className="h-7 w-7 fill-current ml-0.5" />
                  </span>
                </button>
              ) : (
                <Link
                  href={watchHref}
                  className="absolute inset-0 flex items-center justify-center"
                >
                  <span className="rounded-xl border border-[#1E2433] bg-[#090A0F]/85 px-4 py-2 text-xs font-semibold text-[#F8FAFC]">
                    Inspect Series
                  </span>
                </Link>
              )}

              <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2">
                <span className="rounded-md border border-white/10 bg-[#090A0F]/85 px-2 py-0.5 font-mono text-[11px] text-[#F59E0B]">
                  {aspectRatio}
                </span>
                {leadEpisode && (
                  <span className="rounded-md border border-white/10 bg-[#090A0F]/85 px-2 py-0.5 text-[11px] text-[#F8FAFC]">
                    {formatDuration(leadEpisode.duration_seconds)}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Action & Rating Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-[#1E2433]/80 bg-[#161B26]/40">
        <div className="flex flex-wrap items-center gap-2">
          <SeriesRatingControl
            seriesId={series.id}
            initialSummary={ratingSummary}
            isAuthenticated={isAuthenticated}
          />
          <BookmarkButton
            seriesId={series.id}
            initialBookmarked={isBookmarked}
            isAuthenticated={isAuthenticated}
            variant="icon"
          />
          <button
            type="button"
            onClick={() => onOpenShowBible(item)}
            aria-label={`Inspect Show Bible for ${series.title}`}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#1E2433] bg-[#161B26] px-3 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]/50 hover:text-[#F59E0B] transition"
          >
            <BookOpen className="h-4 w-4 text-[#F59E0B]" />
            <span className="hidden sm:inline">Show Bible</span>
          </button>
        </div>

        <Link
          href={watchHref}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F] hover:bg-[#F59E0B]/90 transition"
        >
          <span>Watch Playlist</span>
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {/* Caption */}
      <div className="px-4 pb-4 pt-2 space-y-2">
        <div className="flex items-start justify-between gap-2">
          <Link href={watchHref} className="group">
            <h2 className="text-base sm:text-lg font-bold text-[#F8FAFC] group-hover:text-[#F59E0B] transition">
              {series.title}
            </h2>
          </Link>
          <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-[#94A3B8]">
            <Layers className="h-3.5 w-3.5 text-[#F59E0B]" />
            {episodes.length} {episodes.length === 1 ? 'Ep' : 'Eps'}
          </span>
        </div>

        <p className="text-xs sm:text-sm text-[#94A3B8] line-clamp-2 leading-relaxed">
          {series.logline}
        </p>

        {series.genre_tags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {series.genre_tags.map((tag) => (
              <span
                key={tag}
                className="rounded-md border border-[#1E2433] bg-[#090A0F] px-2 py-0.5 text-[11px] text-[#94A3B8]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
