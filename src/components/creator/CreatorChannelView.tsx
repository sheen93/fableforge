'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  BookOpen,
  Briefcase,
  ChevronDown,
  Clapperboard,
  Cpu,
  ExternalLink,
  FileCheck2,
  Film,
  Folder,
  Layers,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { normalizeCreatorClassState } from '@/lib/constants/classes';
import type {
  AspectRatio,
  CreatorChannelData,
  Episode,
  Series,
  ShowBible,
} from '@/lib/types/database.types';
import {
  formatDuration,
  getEpisodeThumbnailUrl,
  isSafeExternalHttpUrl,
} from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';
import { FollowCreatorButton } from '@/components/social/FollowCreatorButton';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';

interface CreatorChannelViewProps {
  data: CreatorChannelData;
  isOwner: boolean;
  isAuthenticated: boolean;
}

type ChannelTab = 'playlists' | 'episodes' | 'blueprints' | 'about';
type CatalogSort = 'featured' | 'recent' | 'top_rated';

const ASPECT_RATIO_ORDER: readonly AspectRatio[] = [
  '2.35:1',
  '4:3',
  '9:16',
  '16:9',
  '1:1',
];

function parseValidTimestamp(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const parsed = Date.parse(isoDate);
  return Number.isFinite(parsed) ? parsed : null;
}

function getLatestIsoDate(candidates: Array<string | null | undefined>): string | null {
  let latestMs = -1;
  let latestIso: string | null = null;
  for (const candidate of candidates) {
    const ms = parseValidTimestamp(candidate);
    if (ms !== null && ms > latestMs) {
      latestMs = ms;
      latestIso = candidate ?? null;
    }
  }
  return latestIso;
}

function formatRelativeRecency(isoDate: string | null | undefined): string {
  const timestamp = parseValidTimestamp(isoDate);
  if (timestamp === null) return 'recently';
  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSeconds < 60) return 'just now';
  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  const diffMonths = Math.floor(diffDays / 30);
  if (diffMonths < 12) return `${diffMonths}mo ago`;
  const diffYears = Math.floor(diffMonths / 12);
  return `${diffYears}y ago`;
}

function getSeriesRatioSummary(series: Series, episodes: Episode[]): string {
  if (series.primary_aspect_ratio !== 'mixed') {
    return series.primary_aspect_ratio;
  }
  const uniqueRatios = Array.from(new Set(episodes.map((ep) => ep.aspect_ratio)));
  if (uniqueRatios.length === 1) {
    return uniqueRatios[0];
  }
  return 'Mixed ratio';
}

function getSeriesUpdatedAt(
  series: Series,
  episodes: Episode[],
  showBible: ShowBible | null
): string {
  return (
    getLatestIsoDate([
      series.created_at,
      showBible?.updated_at,
      ...episodes.map((ep) => ep.created_at),
    ]) ?? series.created_at
  );
}

function matchesSeriesAspectFilter(
  series: Series,
  episodes: Episode[],
  ratio: AspectRatio
): boolean {
  if (series.primary_aspect_ratio === ratio) return true;
  return episodes.some((ep) => ep.aspect_ratio === ratio);
}

function matchesFilterKey(
  filterKey: string,
  series: Series,
  episodes: Episode[],
  episodeRatio?: AspectRatio
): boolean {
  if (filterKey === 'all') return true;
  if (filterKey === 'format:serialized') return series.format_type === 'serialized';
  if (filterKey === 'format:anthology') return series.format_type === 'anthology';
  if (filterKey === 'format:character_hub') return series.format_type === 'character_hub';
  if (filterKey.startsWith('genre:')) {
    const targetGenre = filterKey.slice('genre:'.length).toLowerCase();
    return (series.genre_tags ?? []).some((tag) => tag.trim().toLowerCase() === targetGenre);
  }
  if (filterKey.startsWith('ratio:')) {
    const targetRatio = filterKey.slice('ratio:'.length) as AspectRatio;
    if (episodeRatio) {
      return episodeRatio === targetRatio;
    }
    return matchesSeriesAspectFilter(series, episodes, targetRatio);
  }
  return true;
}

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

  const blueprints = useMemo(() => data.blueprints ?? [], [data.blueprints]);

  const [activeTab, setActiveTab] = useState<ChannelTab>('playlists');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<CatalogSort>('featured');

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (searchOpen) {
      searchInputRef.current?.focus();
    }
  }, [searchOpen]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const latestActivityAt = useMemo(() => {
    return (
      getLatestIsoDate([
        creator.created_at,
        ...seriesList.map((entry) => entry.series.created_at),
        ...seriesList.map((entry) => entry.showBible?.updated_at),
        ...allEpisodes.map((entry) => entry.episode.created_at),
      ]) ?? creator.created_at
    );
  }, [creator.created_at, seriesList, allEpisodes]);

  const seriesMetaById = useMemo(() => {
    const map = new Map<
      string,
      {
        series: Series;
        episodes: Episode[];
        updatedAt: string;
        ratingAvg: number | null;
        ratingCount: number;
      }
    >();
    for (const entry of seriesList) {
      map.set(entry.series.id, {
        series: entry.series,
        episodes: entry.episodes,
        updatedAt: getSeriesUpdatedAt(entry.series, entry.episodes, entry.showBible),
        ratingAvg: entry.ratingSummary.average,
        ratingCount: entry.ratingSummary.count,
      });
    }
    return map;
  }, [seriesList]);

  const dynamicFilterChips = useMemo(() => {
    const serializedCount = seriesList.filter(
      (entry) => entry.series.format_type === 'serialized'
    ).length;
    const anthologyCount = seriesList.filter(
      (entry) => entry.series.format_type === 'anthology'
    ).length;
    const characterHubCount = seriesList.filter(
      (entry) => entry.series.format_type === 'character_hub'
    ).length;

    const genreOrder: string[] = [];
    const seenGenres = new Set<string>();
    for (const entry of seriesList) {
      for (const rawTag of entry.series.genre_tags ?? []) {
        const cleanTag = rawTag.trim();
        if (!cleanTag) continue;
        const lower = cleanTag.toLowerCase();
        if (!seenGenres.has(lower)) {
          seenGenres.add(lower);
          genreOrder.push(cleanTag);
        }
      }
    }

    const presentRatios = new Set<AspectRatio>();
    for (const entry of seriesList) {
      if (entry.series.primary_aspect_ratio !== 'mixed') {
        presentRatios.add(entry.series.primary_aspect_ratio);
      }
      for (const ep of entry.episodes) {
        presentRatios.add(ep.aspect_ratio);
      }
    }

    const chips: Array<{ key: string; label: string }> = [
      {
        key: 'all',
        label: `All · ${seriesList.length}`,
      },
      {
        key: 'format:serialized',
        label: serializedCount > 0 ? `Serialized · ${serializedCount}` : 'Serialized',
      },
      {
        key: 'format:anthology',
        label: anthologyCount > 0 ? `Anthologies · ${anthologyCount}` : 'Anthologies',
      },
    ];

    if (characterHubCount > 0) {
      chips.push({
        key: 'format:character_hub',
        label: `Character Hubs · ${characterHubCount}`,
      });
    }

    for (const genre of genreOrder) {
      chips.push({
        key: `genre:${genre}`,
        label: genre,
      });
    }

    for (const ratio of ASPECT_RATIO_ORDER) {
      if (presentRatios.has(ratio)) {
        chips.push({
          key: `ratio:${ratio}`,
          label: ratio,
        });
      }
    }

    return chips;
  }, [seriesList]);

  const filteredPlaylists = useMemo(() => {
    const items = seriesList
      .map((entry) => ({
        ...entry,
        updatedAt: getSeriesUpdatedAt(entry.series, entry.episodes, entry.showBible),
      }))
      .filter((entry) => {
        if (!matchesFilterKey(activeFilter, entry.series, entry.episodes)) {
          return false;
        }
        if (!normalizedQuery) return true;
        const toolText = (entry.showBible?.generation_stack ?? [])
          .map((t) => t.tool_name)
          .join(' ');
        const episodeTitles = entry.episodes.map((ep) => ep.title).join(' ');
        const haystack = [
          entry.series.title,
          entry.series.logline,
          entry.series.format_type,
          ...(entry.series.genre_tags ?? []),
          entry.series.primary_aspect_ratio,
          toolText,
          episodeTitles,
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(normalizedQuery);
      });

    items.sort((a, b) => {
      if (sortMode === 'recent') {
        return (parseValidTimestamp(b.updatedAt) ?? 0) - (parseValidTimestamp(a.updatedAt) ?? 0);
      }
      if (sortMode === 'top_rated') {
        const avgDiff = (b.ratingSummary.average ?? -1) - (a.ratingSummary.average ?? -1);
        if (avgDiff !== 0) return avgDiff;
        const countDiff = b.ratingSummary.count - a.ratingSummary.count;
        if (countDiff !== 0) return countDiff;
        return (parseValidTimestamp(b.updatedAt) ?? 0) - (parseValidTimestamp(a.updatedAt) ?? 0);
      }
      const featuredDiff = Number(b.series.is_featured) - Number(a.series.is_featured);
      if (featuredDiff !== 0) return featuredDiff;
      return (
        (parseValidTimestamp(b.series.created_at) ?? 0) -
        (parseValidTimestamp(a.series.created_at) ?? 0)
      );
    });

    return items;
  }, [seriesList, activeFilter, normalizedQuery, sortMode]);

  const filteredEpisodes = useMemo(() => {
    const items = allEpisodes.filter((entry) => {
      const parentMeta = seriesMetaById.get(entry.episode.series_id);
      if (parentMeta) {
        if (
          !matchesFilterKey(
            activeFilter,
            parentMeta.series,
            parentMeta.episodes,
            entry.episode.aspect_ratio
          )
        ) {
          return false;
        }
      } else if (activeFilter.startsWith('ratio:')) {
        const targetRatio = activeFilter.slice('ratio:'.length);
        if (entry.episode.aspect_ratio !== targetRatio) return false;
      } else if (activeFilter !== 'all') {
        return false;
      }

      if (!normalizedQuery) return true;
      const haystack = [
        entry.episode.title,
        entry.episode.summary ?? '',
        entry.seriesTitle,
        entry.episode.aspect_ratio,
        ...(parentMeta?.series.genre_tags ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });

    const copy = [...items];
    copy.sort((a, b) => {
      if (sortMode === 'recent') {
        return (
          (parseValidTimestamp(b.episode.created_at) ?? 0) -
          (parseValidTimestamp(a.episode.created_at) ?? 0)
        );
      }
      if (sortMode === 'top_rated') {
        const avgDiff = (b.seriesRatingAverage ?? -1) - (a.seriesRatingAverage ?? -1);
        if (avgDiff !== 0) return avgDiff;
        return (
          (parseValidTimestamp(b.episode.created_at) ?? 0) -
          (parseValidTimestamp(a.episode.created_at) ?? 0)
        );
      }
      const aFeatured = seriesMetaById.get(a.episode.series_id)?.series.is_featured ?? false;
      const bFeatured = seriesMetaById.get(b.episode.series_id)?.series.is_featured ?? false;
      const featuredDiff = Number(bFeatured) - Number(aFeatured);
      if (featuredDiff !== 0) return featuredDiff;
      return (
        (parseValidTimestamp(b.episode.created_at) ?? 0) -
        (parseValidTimestamp(a.episode.created_at) ?? 0)
      );
    });

    return copy;
  }, [allEpisodes, seriesMetaById, activeFilter, normalizedQuery, sortMode]);

  const filteredBlueprints = useMemo(() => {
    const items = blueprints.filter((entry) => {
      const parentMeta = seriesMetaById.get(entry.series.id);
      const eps = parentMeta?.episodes ?? [];
      if (!matchesFilterKey(activeFilter, entry.series, eps)) {
        return false;
      }
      if (!normalizedQuery) return true;
      const toolsText = entry.showBible.generation_stack
        .map((t) => `${t.tool_name} ${t.category}`)
        .join(' ');
      const charsText = entry.showBible.character_sheets
        .map((c) => `${c.name} ${c.sref_code ?? ''}`)
        .join(' ');
      const haystack = [
        entry.series.title,
        entry.series.logline,
        ...(entry.series.genre_tags ?? []),
        entry.showBible.world_lore_markdown ?? '',
        toolsText,
        charsText,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });

    const copy = [...items];
    copy.sort((a, b) => {
      const metaA = seriesMetaById.get(a.series.id);
      const metaB = seriesMetaById.get(b.series.id);
      if (sortMode === 'recent') {
        return (
          (parseValidTimestamp(b.showBible.updated_at) ?? 0) -
          (parseValidTimestamp(a.showBible.updated_at) ?? 0)
        );
      }
      if (sortMode === 'top_rated') {
        const avgDiff = (metaB?.ratingAvg ?? -1) - (metaA?.ratingAvg ?? -1);
        if (avgDiff !== 0) return avgDiff;
        return (
          (parseValidTimestamp(b.showBible.updated_at) ?? 0) -
          (parseValidTimestamp(a.showBible.updated_at) ?? 0)
        );
      }
      const featuredDiff = Number(b.series.is_featured) - Number(a.series.is_featured);
      if (featuredDiff !== 0) return featuredDiff;
      return (
        (parseValidTimestamp(b.showBible.updated_at) ?? 0) -
        (parseValidTimestamp(a.showBible.updated_at) ?? 0)
      );
    });

    return copy;
  }, [blueprints, seriesMetaById, activeFilter, normalizedQuery, sortMode]);

  const totalManualCraftHours = useMemo(() => {
    return blueprints.reduce((sum, bp) => {
      const hours = bp.showBible.human_authorship_log.manual_inpainting_hours;
      return sum + (typeof hours === 'number' && Number.isFinite(hours) ? hours : 0);
    }, 0);
  }, [blueprints]);

  const initials = creator.display_name.slice(0, 2).toUpperCase();
  const safeYoutubeUrl = isSafeExternalHttpUrl(creator.youtube_channel_url)
    ? creator.youtube_channel_url
    : null;
  const xHandleClean = creator.x_handle?.replace(/^@+/, '').trim() || null;
  const isVerifiedCreator = uscoVerifiedCount > 0 || creator.is_claimed;
  const normalizedClass = normalizeCreatorClassState(creator);
  const canShowCommercialPitchSheet =
    normalizedClass.studio_bridge_eligible ||
    (normalizedClass.profile_class === 'maker' &&
      normalizedClass.maker_badge_active &&
      normalizedClass.maker_level >= 4) ||
    creator.tier === 'studio' ||
    creator.tier === 'pro_auteur' ||
    creator.tier === 'founding_15';
  const hasActiveFilters = activeFilter !== 'all' || normalizedQuery.length > 0;

  const resetCatalogFilters = () => {
    setActiveFilter('all');
    setSearchQuery('');
  };

  return (
    <div className="flex flex-col gap-3 sm:gap-6 pb-8">
      {/* A24-Style Director Header */}
      <header className="relative">
        <div className="relative h-24 sm:h-52 md:h-60 w-full overflow-hidden bg-[#161514] md:rounded-2xl">
          {bannerImageUrl ? (
            <SafeImage
              src={bannerImageUrl}
              alt={`${creator.display_name} cinema banner`}
              loading="eager"
              className="h-full w-full object-cover"
              fallback={<div className="h-full w-full bg-[#161514]" />}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-[#161514]">
              <Film className="h-8 w-8 sm:h-10 sm:w-10 text-[#FAF9F6]/20" aria-hidden="true" />
            </div>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-[#F6F4EF]/35 to-[#F6F4EF]" />
        </div>

        <div className="relative z-10 -mt-10 sm:-mt-14 px-3.5 sm:px-6 flex flex-col gap-2 sm:gap-4">
          {/* Avatar + Action Row */}
          <div className="flex flex-row items-end justify-between gap-2.5 sm:gap-4">
            <div className="flex h-14 w-14 sm:h-24 sm:w-24 shrink-0 items-center justify-center overflow-hidden rounded-full border-4 border-[#F6F4EF] bg-[#ECE9E1] font-serif text-lg sm:text-2xl font-medium text-[#191817] shadow-sm">
              <SafeImage
                src={creator.avatar_url}
                alt={creator.display_name}
                loading="eager"
                className="h-full w-full object-cover"
                fallback={<span>{initials}</span>}
              />
            </div>

            <div className="flex min-w-0 flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap items-center gap-2 sm:gap-2.5">
              {isOwner ? (
                <Link
                  href="/forge"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-full bg-[#191817] px-4 sm:px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity whitespace-nowrap"
                >
                  <Clapperboard className="h-4 w-4" aria-hidden="true" />
                  Edit Channel &amp; Forge
                </Link>
              ) : (
                <div className="shrink-0">
                  <FollowCreatorButton
                    creatorId={creator.id}
                    initialFollowing={isFollowing}
                    isAuthenticated={isAuthenticated}
                  />
                </div>
              )}

              {xHandleClean && (
                <a
                  href={`https://x.com/${encodeURIComponent(xHandleClean)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 sm:px-4 text-xs font-medium text-[#191817] hover:border-[#DCD9D0] hover:bg-[#FAF9F6] transition-colors whitespace-nowrap"
                >
                  <span>X / @{xHandleClean}</span>
                  <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                </a>
              )}

              {safeYoutubeUrl && (
                <a
                  href={safeYoutubeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 sm:px-4 text-xs font-medium text-[#191817] hover:border-[#DCD9D0] hover:bg-[#FAF9F6] transition-colors whitespace-nowrap"
                >
                  <span>YouTube</span>
                  <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>

          {/* Director Name, Handle, Recency & Bio */}
          <div className="space-y-1 sm:space-y-1.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
              <h1 className="font-serif text-[22px] sm:text-4xl font-medium tracking-tight text-[#191817] leading-[1.15]">
                {creator.display_name}
              </h1>
              {isVerifiedCreator && (
                <span
                  title={
                    uscoVerifiedCount > 0
                      ? `${uscoVerifiedCount} USCO-verified human authorship ${
                          uscoVerifiedCount === 1 ? 'log' : 'logs'
                        }`
                      : 'Verified creator channel'
                  }
                  aria-label="Verified director"
                  className="inline-flex items-center text-[#3B6E5C]"
                >
                  <BadgeCheck
                    className="h-5 w-5 fill-[#E6EFEA] text-[#3B6E5C]"
                    strokeWidth={2}
                  />
                </span>
              )}
              <ClassBadgePill creator={creator} size="md" />
              {canShowCommercialPitchSheet && (
                <Link
                  href={`/creator/${encodeURIComponent(creator.handle)}/pitch`}
                  className="inline-flex min-h-[44px] md:min-h-[30px] items-center gap-1.5 rounded-full border border-[#C84B31]/35 bg-[#F9ECE8] px-3.5 py-1 text-xs font-semibold text-[#A63A22] hover:bg-[#A63A22] hover:text-[#FAF9F6] transition-colors whitespace-nowrap"
                >
                  <Briefcase className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Commercial Pitch Sheet ↗</span>
                </Link>
              )}
            </div>

            <p className="text-xs sm:text-sm text-[#6E6A63] leading-tight sm:leading-normal tabular-nums">
              <span className="font-medium">@{creator.handle}</span> ·{' '}
              {seriesList.length} {seriesList.length === 1 ? 'Playlist' : 'Playlists'} ·{' '}
              {allEpisodes.length} {allEpisodes.length === 1 ? 'Episode' : 'Episodes'} · Active{' '}
              <span suppressHydrationWarning>{formatRelativeRecency(latestActivityAt)}</span>
            </p>

            {creator.bio && (
              <p className="max-w-2xl pt-0 sm:pt-1 text-xs sm:text-sm text-[#6E6A63] leading-snug sm:leading-relaxed text-pretty line-clamp-2 sm:line-clamp-none">
                {creator.bio}
              </p>
            )}
          </div>
        </div>
      </header>

      {/* Signature Tools Horizontal Strip (below tabs on mobile for <=340px fold, above tabs on md+) */}
      {(aggregatedTools.length > 0 || uscoVerifiedCount > 0) && (
        <section aria-label="Signature Tools" className="order-2 md:order-1 px-3.5 sm:px-6 space-y-2">
          <span className="block text-xs font-medium text-[#6E6A63]">Signature Tools</span>
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
            {aggregatedTools.map((tool) => (
              <a
                key={tool.tool_slug}
                href={`/api/out?tool=${encodeURIComponent(tool.tool_slug)}&series=${encodeURIComponent(tool.seriesSlug)}&creator=${encodeURIComponent(creator.handle)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3.5 py-1.5 text-xs font-medium text-[#191817] hover:bg-[#E2DFD7] transition-colors"
              >
                <span>{tool.tool_name}</span>
                <ExternalLink className="h-3 w-3 text-[#57534E]" aria-hidden="true" />
              </a>
            ))}

            {uscoVerifiedCount > 0 && (
              <span className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#E6EFEA] px-3.5 py-1.5 text-xs font-medium text-[#3B6E5C]">
                <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                <span className="tabular-nums">
                  {uscoVerifiedCount} USCO {uscoVerifiedCount === 1 ? 'Log' : 'Logs'}
                </span>
              </span>
            )}
          </div>
        </section>
      )}

      {/* Scalable Multi-Playlist Catalog Navigator */}
      <section className="order-1 md:order-2 px-3.5 sm:px-6 space-y-3 sm:space-y-4">
        {/* Row 1: Underlined Section Tabs + In-Channel Search Toggle */}
        <div className="flex items-center justify-between gap-2 border-b border-[#E2DFD7]">
          <div
            role="tablist"
            aria-label="Channel catalog sections"
            className="flex items-center gap-3 sm:gap-6 overflow-x-auto no-scrollbar"
          >
            {(
              [
                {
                  key: 'playlists',
                  label: `Playlists (${seriesList.length})`,
                },
                {
                  key: 'episodes',
                  label: `All Episodes (${allEpisodes.length})`,
                },
                {
                  key: 'blueprints',
                  label: `Blueprints (${blueprints.length})`,
                },
                {
                  key: 'about',
                  label: 'About',
                },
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
                  className={`inline-flex min-h-[44px] min-w-[44px] justify-center shrink-0 items-center border-b-2 pb-2.5 pt-1 text-xs sm:text-sm whitespace-nowrap transition-colors ${
                    active
                      ? 'border-[#191817] font-semibold text-[#191817]'
                      : 'border-transparent font-medium text-[#6E6A63] hover:text-[#191817]'
                  }`}
                >
                  <span className="tabular-nums">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setSearchOpen((prev) => !prev)}
            aria-expanded={searchOpen}
            aria-label={`Search ${creator.display_name}'s catalog`}
            className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full transition-colors ${
              searchOpen || normalizedQuery
                ? 'bg-[#ECE9E1] text-[#191817]'
                : 'text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817]'
            }`}
          >
            <Search className="h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden="true" />
          </button>
        </div>

        {/* Inline In-Channel Search Input */}
        {(searchOpen || searchQuery.length > 0) && (
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && !searchQuery) {
                  setSearchOpen(false);
                }
              }}
              placeholder={`Search ${creator.display_name}'s catalog...`}
              aria-label={`Search ${creator.display_name}'s catalog`}
              className="min-h-[44px] w-full rounded-full border border-[#DCD9D0] bg-[#ECE9E1] pl-10 pr-11 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none transition-colors"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear channel search"
                className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#57534E] hover:text-[#191817] transition-colors"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        {/* Row 2: Categorized Filter Chips & Sort Selector (shown on catalog tabs) */}
        {activeTab !== 'about' && seriesList.length > 0 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div
              role="group"
              aria-label="Filter catalog by format, genre, or aspect ratio"
              className="flex items-center gap-1.5 overflow-x-auto no-scrollbar"
            >
              {dynamicFilterChips.map((chip) => {
                const pressed = activeFilter === chip.key;
                return (
                  <button
                    key={chip.key}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => setActiveFilter(chip.key)}
                    className={`inline-flex min-h-[44px] min-w-[44px] justify-center shrink-0 items-center rounded-full px-3.5 text-xs font-medium transition-colors ${
                      pressed
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                    }`}
                  >
                    <span className="tabular-nums">{chip.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="relative shrink-0 self-end sm:self-auto">
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as CatalogSort)}
                aria-label="Sort catalog"
                className="min-h-[44px] appearance-none rounded-full border border-[#E2DFD7] bg-white pl-4 pr-9 text-base sm:text-xs font-medium text-[#191817] hover:border-[#DCD9D0] focus:border-[#191817] focus:outline-none transition-colors cursor-pointer"
              >
                <option value="featured">Featured</option>
                <option value="recent">Recently Updated</option>
                <option value="top_rated">Top Rated</option>
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6E6A63]"
                aria-hidden="true"
              />
            </div>
          </div>
        )}

        {/* Tab 1: Playlists (3-Image Collage Cards) */}
        {activeTab === 'playlists' && (
          <div>
            {seriesList.length === 0 ? (
              <div className="rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
                  <Layers className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-serif text-xl font-medium text-[#191817]">
                    No published playlists yet
                  </h2>
                  <p className="text-xs sm:text-sm text-[#6E6A63]">
                    {isOwner
                      ? 'Open Forge to launch your first serialized show or anthology playlist.'
                      : `@${creator.handle} hasn’t published a playlist yet. Check back soon.`}
                  </p>
                </div>
                {isOwner && (
                  <Link
                    href="/forge"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    <Clapperboard className="h-4 w-4" />
                    Open Forge
                  </Link>
                )}
              </div>
            ) : filteredPlaylists.length === 0 ? (
              <div className="rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
                <p className="font-serif text-lg font-medium text-[#191817]">
                  No playlists match your current filter
                </p>
                <p className="text-xs sm:text-sm text-[#6E6A63]">
                  Clear the search or switch category pills to view all {seriesList.length} playlists.
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetCatalogFilters}
                    className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredPlaylists.map(({ series, episodes, ratingSummary, updatedAt }) => {
                  const leadEp = episodes[0] ?? null;
                  const frame1 =
                    series.cover_poster_url ||
                    (leadEp ? getEpisodeThumbnailUrl(leadEp) : null) ||
                    series.hero_banner_url;
                  const frame2 = episodes[1] ? getEpisodeThumbnailUrl(episodes[1]) : null;
                  const frame3 = episodes[2] ? getEpisodeThumbnailUrl(episodes[2]) : null;
                  const ratioSummary = getSeriesRatioSummary(series, episodes);
                  const maxSeason = episodes.reduce(
                    (max, ep) => Math.max(max, ep.season_number || 1),
                    1
                  );

                  return (
                    <Link
                      key={series.id}
                      href={`/series/${series.slug}?ep=${leadEp?.episode_number ?? 1}`}
                      className="group flex flex-col gap-3 rounded-2xl border border-[#E2DFD7] bg-white p-3 shadow-[0_4px_16px_rgba(25,24,23,0.06)] hover:border-[#DCD9D0] transition-colors"
                    >
                      {/* 3-Image Collage Grid */}
                      <div className="grid grid-cols-3 gap-1.5 h-44 sm:h-48 rounded-xl overflow-hidden">
                        <div className="col-span-2 relative h-full overflow-hidden bg-[#161514]">
                          <SafeImage
                            src={frame1}
                            alt={series.title}
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                            fallback={
                              <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 bg-[#161514] px-3 text-center">
                                <Film className="h-6 w-6 text-[#FAF9F6]/60" strokeWidth={1.6} />
                                <span className="text-[11px] font-medium text-[#FAF9F6]/70 tabular-nums">
                                  {ratioSummary}
                                </span>
                              </div>
                            }
                          />
                        </div>

                        <div className="grid grid-rows-2 gap-1.5 h-full">
                          <div
                            className={`relative h-full overflow-hidden ${
                              frame2 ? 'bg-[#161514]' : 'bg-[#ECE9E1]'
                            }`}
                          >
                            {frame2 ? (
                              <SafeImage
                                src={frame2}
                                alt={`${series.title} frame 2`}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                                fallback={
                                  <div className="flex h-full w-full flex-col items-center justify-center bg-[#ECE9E1] px-2 text-center">
                                    <span className="text-[11px] font-medium text-[#191817] tabular-nums">
                                      {ratioSummary}
                                    </span>
                                    <span className="mt-0.5 text-[10px] text-[#57534E]">
                                      {series.format_type === 'anthology' ? 'Anthology' : 'Series'}
                                    </span>
                                  </div>
                                }
                              />
                            ) : (
                              <div className="flex h-full w-full flex-col items-center justify-center bg-[#ECE9E1] px-2 text-center">
                                <span className="text-[11px] font-medium text-[#191817] tabular-nums">
                                  {ratioSummary}
                                </span>
                                <span className="mt-0.5 text-[10px] text-[#57534E]">
                                  {series.format_type === 'anthology' ? 'Anthology' : 'Series'}
                                </span>
                              </div>
                            )}
                          </div>

                          <div
                            className={`relative h-full overflow-hidden ${
                              frame3 ? 'bg-[#161514]' : 'bg-[#F1EFEA]'
                            }`}
                          >
                            {frame3 ? (
                              <SafeImage
                                src={frame3}
                                alt={`${series.title} frame 3`}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                                fallback={
                                  <div className="flex h-full w-full flex-col items-center justify-center bg-[#F1EFEA] px-2 text-center">
                                    <span className="text-[11px] font-medium text-[#191817] tabular-nums">
                                      {episodes.length} {episodes.length === 1 ? 'EP' : 'EPS'}
                                    </span>
                                    <span className="mt-0.5 max-w-full truncate text-[10px] text-[#57534E]">
                                      {series.genre_tags[0] ?? 'Cinema'}
                                    </span>
                                  </div>
                                }
                              />
                            ) : (
                              <div className="flex h-full w-full flex-col items-center justify-center bg-[#F1EFEA] px-2 text-center">
                                <span className="text-[11px] font-medium text-[#191817] tabular-nums">
                                  {episodes.length} {episodes.length === 1 ? 'EP' : 'EPS'}
                                </span>
                                <span className="mt-0.5 max-w-full truncate text-[10px] text-[#57534E]">
                                  {series.genre_tags[0] ?? 'Cinema'}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Collage Card Footer */}
                      <div className="flex items-start justify-between gap-3 px-0.5 pb-0.5">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            {(maxSeason > 1 || series.format_type === 'serialized') && (
                              <Folder
                                className="h-3.5 w-3.5 shrink-0 text-[#6E6A63]"
                                strokeWidth={1.75}
                                aria-hidden="true"
                              />
                            )}
                            <h2 className="font-serif text-[18px] font-medium tracking-[-0.01em] text-[#191817] group-hover:text-[#A63A22] transition-colors truncate">
                              {series.title}
                            </h2>
                          </div>
                          <p className="text-xs text-[#6E6A63] leading-relaxed">
                            <span className="tabular-nums">
                              {episodes.length} {episodes.length === 1 ? 'episode' : 'episodes'}
                            </span>{' '}
                            · {ratioSummary} · Updated{' '}
                            <span suppressHydrationWarning>{formatRelativeRecency(updatedAt)}</span>
                          </p>
                        </div>

                        {ratingSummary.average !== null && (
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#A63A22] tabular-nums pt-0.5">
                            ★ {ratingSummary.average.toFixed(1)}
                          </span>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 2: All Episodes */}
        {activeTab === 'episodes' && (
          <div>
            {allEpisodes.length === 0 ? (
              <div className="rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center space-y-3 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
                <Film className="mx-auto h-7 w-7 text-[#6E6A63]" />
                <p className="font-serif text-lg font-medium text-[#191817]">
                  No published episodes yet
                </p>
                <p className="text-xs sm:text-sm text-[#6E6A63]">
                  Episodes added to this channel’s playlists will appear here.
                </p>
              </div>
            ) : filteredEpisodes.length === 0 ? (
              <div className="rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
                <p className="font-serif text-lg font-medium text-[#191817]">
                  No episodes match your current filter
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetCatalogFilters}
                    className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredEpisodes.map(({ episode, seriesSlug, seriesTitle }) => {
                  const thumb = getEpisodeThumbnailUrl(episode);
                  return (
                    <Link
                      key={episode.id}
                      href={`/series/${seriesSlug}?ep=${episode.episode_number}`}
                      className="group overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_4px_16px_rgba(25,24,23,0.06)] hover:border-[#DCD9D0] transition-colors"
                    >
                      <div className="relative aspect-video w-full overflow-hidden bg-[#161514]">
                        <SafeImage
                          src={thumb}
                          alt={episode.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center bg-[#161514]">
                              <Film className="h-7 w-7 text-[#FAF9F6]/60" />
                            </div>
                          }
                        />
                        <span className="absolute bottom-2 left-2 rounded bg-[#161514]/80 px-2 py-0.5 text-[11px] font-medium text-[#FAF9F6] tabular-nums">
                          {episode.aspect_ratio}
                        </span>
                        <span className="absolute bottom-2 right-2 rounded bg-[#161514]/80 px-2 py-0.5 text-[11px] font-medium text-[#FAF9F6] tabular-nums">
                          {formatDuration(episode.duration_seconds)}
                        </span>
                      </div>

                      <div className="p-4 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex max-w-full items-center rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817] truncate">
                            {seriesTitle} · Ep {episode.episode_number}
                          </span>
                        </div>
                        <h3 className="font-serif text-base font-medium text-[#191817] group-hover:text-[#A63A22] transition-colors line-clamp-1">
                          {episode.title}
                        </h3>
                        {episode.summary && (
                          <p className="text-xs text-[#6E6A63] line-clamp-2 leading-relaxed">
                            {episode.summary}
                          </p>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 3: Blueprints */}
        {activeTab === 'blueprints' && (
          <div>
            {blueprints.length === 0 ? (
              <div className="rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
                  <BookOpen className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="font-serif text-xl font-medium text-[#191817]">
                    No Show Bible blueprints published yet
                  </h2>
                  <p className="text-xs sm:text-sm text-[#6E6A63]">
                    {isOwner
                      ? 'Attach character seeds, shot prompts, and USCO human authorship hours in Forge.'
                      : 'This creator has not attached public Show Bible blueprints yet.'}
                  </p>
                </div>
                {isOwner && (
                  <Link
                    href="/forge"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    <Clapperboard className="h-4 w-4" />
                    Add Blueprint in Forge
                  </Link>
                )}
              </div>
            ) : filteredBlueprints.length === 0 ? (
              <div className="rounded-2xl border border-[#E2DFD7] bg-white p-10 text-center space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
                <p className="font-serif text-lg font-medium text-[#191817]">
                  No blueprints match your current filter
                </p>
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetCatalogFilters}
                    className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredBlueprints.map(({ series, showBible, leadEpisode }) => {
                  const thumb =
                    series.cover_poster_url ||
                    (leadEpisode ? getEpisodeThumbnailUrl(leadEpisode) : null);
                  const authorshipHours =
                    showBible.human_authorship_log.manual_inpainting_hours;

                  return (
                    <article
                      key={showBible.id}
                      className="flex flex-col justify-between gap-4 rounded-2xl border border-[#E2DFD7] bg-white p-5 shadow-[0_4px_16px_rgba(25,24,23,0.06)]"
                    >
                      <div className="space-y-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="h-12 w-20 shrink-0 overflow-hidden rounded-lg bg-[#161514]">
                              <SafeImage
                                src={thumb}
                                alt={series.title}
                                className="h-full w-full object-cover"
                                fallback={
                                  <div className="flex h-full w-full items-center justify-center bg-[#161514]">
                                    <Film className="h-4 w-4 text-[#FAF9F6]/60" />
                                  </div>
                                }
                              />
                            </div>
                            <div className="min-w-0">
                              <h3 className="font-serif text-lg font-medium text-[#191817] truncate">
                                {series.title}
                              </h3>
                              <p className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                                {series.primary_aspect_ratio} ·{' '}
                                {series.format_type === 'anthology'
                                  ? 'Anthology'
                                  : series.format_type === 'character_hub'
                                    ? 'Character Hub'
                                    : 'Serialized'}
                              </p>
                            </div>
                          </div>

                          {series.usco_human_authorship_verified && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-medium text-[#3B6E5C]">
                              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              USCO
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 text-center">
                          <div>
                            <p className="text-sm font-semibold text-[#191817] tabular-nums">
                              {showBible.character_sheets.length}
                            </p>
                            <p className="text-[11px] text-[#6E6A63]">Character Seeds</p>
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-[#191817] tabular-nums">
                              {showBible.prompt_ledger.length}
                            </p>
                            <p className="text-[11px] text-[#6E6A63]">Shot Prompts</p>
                          </div>
                          <div>
                            <p className="text-sm font-semibold text-[#191817] tabular-nums">
                              {typeof authorshipHours === 'number' ? `${authorshipHours}h` : '0h'}
                            </p>
                            <p className="text-[11px] text-[#6E6A63]">Human Craft</p>
                          </div>
                        </div>

                        {showBible.generation_stack.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {showBible.generation_stack.map((tool, index) => (
                              <span
                                key={`${tool.tool_slug}-${index}`}
                                className="inline-flex items-center rounded-full bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-medium text-[#191817]"
                              >
                                {tool.tool_name}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 border-t border-[#E2DFD7] pt-3.5">
                        <Link
                          href={`/series/${series.slug}?tab=prompts#show-bible`}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                        >
                          <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                          Inspect Prompts
                        </Link>
                        <Link
                          href={`/series/${series.slug}/certificate`}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                        >
                          <FileCheck2 className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                          USCO Dossier
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Tab 4: About */}
        {activeTab === 'about' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-1 rounded-2xl border border-[#E2DFD7] bg-white p-6 space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
              <h2 className="font-serif text-xl font-medium text-[#191817]">
                Channel Provenance
              </h2>
              <p className="text-xs sm:text-sm text-[#6E6A63] leading-relaxed">
                {creator.bio || 'No creator bio added yet.'}
              </p>

              <div className="rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA] p-4 space-y-1.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#3B6E5C]">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>USCO Human-Guided Verification</span>
                </div>
                <p className="text-xs text-[#191817]/80 leading-relaxed">
                  {uscoVerifiedCount} of {seriesList.length} published{' '}
                  {seriesList.length === 1 ? 'playlist' : 'playlists'} carry documented
                  human-authorship ledgers
                  {totalManualCraftHours > 0
                    ? ` (${totalManualCraftHours.toFixed(1).replace(/\.0$/, '')}h logged manual craft).`
                    : '.'}
                </p>
              </div>

              {(xHandleClean || safeYoutubeUrl) && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {xHandleClean && (
                    <a
                      href={`https://x.com/${encodeURIComponent(xHandleClean)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                    >
                      <span>X / @{xHandleClean}</span>
                      <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" />
                    </a>
                  )}
                  {safeYoutubeUrl && (
                    <a
                      href={safeYoutubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                    >
                      <span>YouTube</span>
                      <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" />
                    </a>
                  )}
                </div>
              )}
            </div>

            <div className="lg:col-span-2 rounded-2xl border border-[#E2DFD7] bg-white p-6 space-y-4 shadow-[0_4px_16px_rgba(25,24,23,0.06)]">
              <div className="flex items-center gap-2">
                <Cpu className="h-5 w-5 text-[#191817]" strokeWidth={1.75} aria-hidden="true" />
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  Verified AI Production Stack
                </h2>
              </div>

              {aggregatedTools.length === 0 ? (
                <p className="text-xs sm:text-sm text-[#6E6A63]">
                  No AI workflow tools logged in this creator’s Show Bibles yet.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {aggregatedTools.map((tool) => (
                    <div
                      key={tool.tool_slug}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5"
                    >
                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                          {tool.category}
                        </span>
                        <h3 className="text-sm font-semibold text-[#191817] truncate">
                          {tool.tool_name}
                        </h3>
                        <p className="text-[11px] text-[#6E6A63] truncate">
                          Used in {tool.seriesTitle}
                        </p>
                      </div>
                      <a
                        href={`/api/out?tool=${encodeURIComponent(tool.tool_slug)}&series=${encodeURIComponent(tool.seriesSlug)}&creator=${encodeURIComponent(creator.handle)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                      >
                        Try Tool
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
