'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Play,
  Star,
  Layers,
  Film,
  ShieldCheck,
  ExternalLink,
  Clapperboard,
  Cpu,
  ArrowUpDown,
} from 'lucide-react';
import type { CreatorChannelData } from '@/lib/types/database.types';
import {
  formatDuration,
  getEpisodeThumbnailUrl,
  isSafeExternalHttpUrl,
} from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';
import { FollowCreatorButton } from '@/components/social/FollowCreatorButton';

interface CreatorChannelViewProps {
  data: CreatorChannelData;
  isOwner: boolean;
  isAuthenticated: boolean;
}

type ChannelTab = 'series' | 'videos' | 'about';
type VideoSort = 'newest' | 'top_rated';

export function CreatorChannelView({
  data,
  isOwner,
  isAuthenticated,
}: CreatorChannelViewProps) {
  const {
    creator,
    bannerImageUrl,
    seriesList,
    allEpisodes,
    aggregatedTools,
    uscoVerifiedCount,
    isFollowing,
  } = data;

  const [activeTab, setActiveTab] = useState<ChannelTab>('series');
  const [videoSort, setVideoSort] = useState<VideoSort>('newest');

  const sortedVideos = useMemo(() => {
    const copy = [...allEpisodes];
    if (videoSort === 'top_rated') {
      copy.sort((a, b) => (b.seriesRatingAverage ?? 0) - (a.seriesRatingAverage ?? 0));
    } else {
      copy.sort(
        (a, b) =>
          new Date(b.episode.created_at).getTime() - new Date(a.episode.created_at).getTime()
      );
    }
    return copy;
  }, [allEpisodes, videoSort]);

  const initials = creator.display_name.slice(0, 2).toUpperCase();
  const safeYoutubeUrl = isSafeExternalHttpUrl(creator.youtube_channel_url)
    ? creator.youtube_channel_url
    : null;
  const xHandleClean = creator.x_handle?.replace(/^@+/, '').trim() || null;

  return (
    <div className="space-y-6">
      {/* YouTube-Style Channel Header */}
      <section className="overflow-hidden rounded-2xl border border-[#1E2433] bg-[#12151E]">
        <div className="relative h-36 sm:h-52 w-full bg-gradient-to-br from-[#F59E0B]/20 via-[#161B26] to-[#090A0F]">
          {bannerImageUrl && (
            <SafeImage
              src={bannerImageUrl}
              alt={`${creator.display_name} channel banner`}
              className="h-full w-full object-cover opacity-65"
              fallback={<div className="h-full w-full" />}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#12151E] via-[#12151E]/40 to-transparent" />
        </div>

        <div className="relative -mt-12 sm:-mt-14 px-4 sm:px-6 pb-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="flex flex-col sm:flex-row sm:items-end gap-4">
              <div className="flex h-24 w-24 sm:h-28 sm:w-28 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-[#12151E] bg-[#161B26] text-2xl font-bold text-[#F59E0B] shadow-xl">
                <SafeImage
                  src={creator.avatar_url}
                  alt={creator.display_name}
                  className="h-full w-full object-cover"
                  fallback={<span>{initials}</span>}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl sm:text-3xl font-bold text-[#F8FAFC]">
                    {creator.display_name}
                  </h1>
                  {uscoVerifiedCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#10B981]/40 bg-[#10B981]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#10B981]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      {uscoVerifiedCount} USCO Logged
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs text-[#94A3B8]">
                  <span className="font-mono text-[#F59E0B]">@{creator.handle}</span>
                  <span>•</span>
                  <span>
                    {seriesList.length} {seriesList.length === 1 ? 'Series' : 'Series'}
                  </span>
                  <span>•</span>
                  <span>
                    {allEpisodes.length} {allEpisodes.length === 1 ? 'Video' : 'Videos'}
                  </span>
                </div>

                {creator.bio && (
                  <p className="max-w-2xl text-xs sm:text-sm text-[#94A3B8] leading-relaxed pt-1">
                    {creator.bio}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {xHandleClean && (
                <a
                  href={`https://x.com/${encodeURIComponent(xHandleClean)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#1E2433] bg-[#161B26] px-3.5 text-xs font-medium text-[#F8FAFC] hover:border-[#F59E0B]/50"
                >
                  X / @{xHandleClean}
                  <ExternalLink className="h-3.5 w-3.5 text-[#94A3B8]" />
                </a>
              )}
              {safeYoutubeUrl && (
                <a
                  href={safeYoutubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#1E2433] bg-[#161B26] px-3.5 text-xs font-medium text-[#F8FAFC] hover:border-[#F59E0B]/50"
                >
                  YouTube
                  <ExternalLink className="h-3.5 w-3.5 text-[#94A3B8]" />
                </a>
              )}
              {isOwner ? (
                <Link
                  href="/studio"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F] hover:bg-[#F59E0B]/90"
                >
                  <Clapperboard className="h-4 w-4" />
                  Edit Channel & Upload
                </Link>
              ) : (
                <FollowCreatorButton
                  creatorId={creator.id}
                  initialFollowing={isFollowing}
                  isAuthenticated={isAuthenticated}
                />
              )}
            </div>
          </div>
        </div>

        {/* Channel Navigation Tabs */}
        <div
          role="tablist"
          aria-label="Creator Channel Sections"
          className="flex items-center gap-1 overflow-x-auto border-t border-[#1E2433] bg-[#090A0F]/60 px-3 sm:px-6"
        >
          {(
            [
              { key: 'series', label: 'Playlists & Series', count: seriesList.length },
              { key: 'videos', label: 'All Videos', count: allEpisodes.length },
              { key: 'about', label: 'About & AI Stack', count: aggregatedTools.length },
            ] as const
          ).map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex min-h-12 shrink-0 items-center gap-2 border-b-2 px-4 text-xs sm:text-sm font-semibold transition ${
                  active
                    ? 'border-[#F59E0B] text-[#F8FAFC]'
                    : 'border-transparent text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                <span>{tab.label}</span>
                <span className="rounded-full bg-[#161B26] px-2 py-0.5 text-[10px] text-[#94A3B8]">
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Tab 1: Playlists & Series */}
      {activeTab === 'series' && (
        <section>
          {seriesList.length === 0 ? (
            <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-10 text-center space-y-3">
              <Layers className="mx-auto h-8 w-8 text-[#F59E0B]" />
              <h2 className="text-base font-bold text-[#F8FAFC]">No published series yet</h2>
              <p className="text-xs sm:text-sm text-[#94A3B8]">
                {isOwner
                  ? 'Head to Creator Studio to publish your first serialized show or anthology playlist.'
                  : `@${creator.handle} hasn’t published a series yet. Check back soon!`}
              </p>
              {isOwner && (
                <Link
                  href="/studio"
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F]"
                >
                  <Clapperboard className="h-4 w-4" />
                  Create First Series
                </Link>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {seriesList.map(({ series, episodes, ratingSummary }) => {
                const leadEp = episodes[0] ?? null;
                const thumb =
                  series.cover_poster_url ||
                  (leadEp ? getEpisodeThumbnailUrl(leadEp) : null);

                return (
                  <div
                    key={series.id}
                    className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#1E2433] bg-[#12151E] hover:border-[#F59E0B]/50 transition"
                  >
                    <div>
                      <Link
                        href={`/series/${series.slug}?ep=${leadEp?.episode_number ?? 1}`}
                        className="relative block aspect-video w-full bg-[#090A0F] overflow-hidden"
                      >
                        <SafeImage
                          src={thumb}
                          alt={series.title}
                          className="h-full w-full object-cover"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-[#161B26] to-[#090A0F]">
                              <Film className="h-8 w-8 text-[#F59E0B]/70" />
                            </div>
                          }
                        />
                        <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
                          <span className="rounded bg-[#090A0F]/85 border border-white/10 px-2 py-0.5 font-mono text-[11px] text-[#F59E0B]">
                            {series.primary_aspect_ratio}
                          </span>
                          <span className="rounded bg-[#090A0F]/85 border border-white/10 px-2 py-0.5 text-[11px] text-[#F8FAFC]">
                            {episodes.length} {episodes.length === 1 ? 'Ep' : 'Eps'}
                          </span>
                        </div>
                      </Link>

                      <div className="p-4 space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="uppercase tracking-wider font-semibold text-[#94A3B8]">
                            {series.format_type === 'anthology' ? 'Anthology Playlist' : 'Series'}
                          </span>
                          {ratingSummary.average !== null && (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#F59E0B]">
                              <Star className="h-3.5 w-3.5 fill-[#F59E0B]" />
                              {ratingSummary.average.toFixed(1)}
                            </span>
                          )}
                        </div>

                        <h2 className="text-base font-bold text-[#F8FAFC] line-clamp-1">
                          {series.title}
                        </h2>
                        <p className="text-xs text-[#94A3B8] line-clamp-2 leading-relaxed">
                          {series.logline}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#1E2433] px-4 py-3">
                      <span className="text-[11px] text-[#94A3B8] truncate">
                        {series.genre_tags.slice(0, 2).join(' • ')}
                      </span>
                      <Link
                        href={`/series/${series.slug}?ep=${leadEp?.episode_number ?? 1}`}
                        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-[#F59E0B] px-3.5 text-xs font-bold text-[#090A0F] hover:bg-[#F59E0B]/90"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Play All
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tab 2: All Videos */}
      {activeTab === 'videos' && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">
              All Published Episodes ({sortedVideos.length})
            </h2>
            <button
              type="button"
              onClick={() =>
                setVideoSort((prev) => (prev === 'newest' ? 'top_rated' : 'newest'))
              }
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#1E2433] bg-[#12151E] px-3.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]/50"
            >
              <ArrowUpDown className="h-3.5 w-3.5 text-[#F59E0B]" />
              {videoSort === 'newest' ? 'Newest First' : 'Top Rated Series'}
            </button>
          </div>

          {sortedVideos.length === 0 ? (
            <div className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-10 text-center text-sm text-[#94A3B8]">
              No videos have been uploaded to this channel yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {sortedVideos.map(({ episode, seriesSlug, seriesTitle }) => {
                const thumb = getEpisodeThumbnailUrl(episode);
                return (
                  <Link
                    key={episode.id}
                    href={`/series/${seriesSlug}?ep=${episode.episode_number}`}
                    className="group overflow-hidden rounded-2xl border border-[#1E2433] bg-[#12151E] hover:border-[#F59E0B]/50 transition"
                  >
                    <div className="relative aspect-video w-full bg-[#090A0F]">
                      <SafeImage
                        src={thumb}
                        alt={episode.title}
                        className="h-full w-full object-cover"
                        fallback={
                          <div className="flex h-full w-full items-center justify-center bg-[#161B26]">
                            <Film className="h-7 w-7 text-[#F59E0B]/70" />
                          </div>
                        }
                      />
                      <div className="absolute bottom-2 right-2 rounded bg-[#090A0F]/85 px-2 py-0.5 text-[11px] font-mono text-[#F8FAFC]">
                        {formatDuration(episode.duration_seconds)}
                      </div>
                      <div className="absolute bottom-2 left-2 rounded bg-[#090A0F]/85 px-2 py-0.5 text-[11px] font-mono text-[#F59E0B]">
                        {episode.aspect_ratio}
                      </div>
                    </div>

                    <div className="p-3.5 space-y-1">
                      <p className="text-[11px] font-medium text-[#F59E0B] truncate">
                        {seriesTitle} • Ep {episode.episode_number}
                      </p>
                      <h3 className="text-sm font-bold text-[#F8FAFC] group-hover:text-[#F59E0B] line-clamp-1">
                        {episode.title}
                      </h3>
                      {episode.summary && (
                        <p className="text-xs text-[#94A3B8] line-clamp-2">{episode.summary}</p>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tab 3: About & AI Stack */}
      {activeTab === 'about' && (
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-1 rounded-2xl border border-[#1E2433] bg-[#12151E] p-5 space-y-4">
            <h2 className="text-base font-bold text-[#F8FAFC]">Channel Provenance</h2>
            <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
              {creator.bio || 'No creator bio added yet.'}
            </p>
            <div className="rounded-xl border border-[#10B981]/30 bg-[#10B981]/10 p-4 space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#10B981]">
                <ShieldCheck className="h-4 w-4" />
                USCO Human-Guided Verification
              </div>
              <p className="text-xs text-[#94A3B8]">
                {uscoVerifiedCount} of {seriesList.length} published series carry documented
                human-authorship ledgers.
              </p>
            </div>
          </div>

          <div className="lg:col-span-2 rounded-2xl border border-[#1E2433] bg-[#12151E] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Cpu className="h-5 w-5 text-[#F59E0B]" />
              <h2 className="text-base font-bold text-[#F8FAFC]">Verified AI Production Stack</h2>
            </div>

            {aggregatedTools.length === 0 ? (
              <p className="text-xs sm:text-sm text-[#94A3B8]">
                No AI workflow tools logged in this creator’s Show Bibles yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {aggregatedTools.map((tool) => (
                  <div
                    key={tool.tool_slug}
                    className="flex items-center justify-between gap-3 rounded-xl border border-[#1E2433] bg-[#090A0F] p-3.5"
                  >
                    <div className="min-w-0">
                      <span className="text-[10px] uppercase tracking-wider text-[#94A3B8]">
                        {tool.category}
                      </span>
                      <h3 className="text-sm font-semibold text-[#F8FAFC] truncate">
                        {tool.tool_name}
                      </h3>
                      <p className="text-[11px] text-[#94A3B8] truncate">
                        Used in {tool.seriesTitle}
                      </p>
                    </div>
                    <a
                      href={`/api/out?tool=${encodeURIComponent(tool.tool_slug)}&series=${encodeURIComponent(tool.seriesSlug)}&creator=${encodeURIComponent(creator.handle)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-[#F59E0B]/40 bg-[#F59E0B]/15 px-3 text-xs font-semibold text-[#F59E0B] hover:bg-[#F59E0B] hover:text-[#090A0F] transition"
                    >
                      Try Tool
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
