'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Play,
  Bookmark,
  Star,
  Film,
  AlertTriangle,
  Search,
  Plus,
  LayoutGrid,
  List,
  FolderPlus,
  Check,
  Trash2,
  X,
  Sparkles,
  UserMinus,
} from 'lucide-react';
import type {
  AspectRatio,
  CreatorSummary,
  Episode,
  LibraryVaultData,
  LocalWatchProgressEntry,
  Series,
  SeriesRatingSummary,
  ShowBible,
} from '@/lib/types/database.types';
import { readLocalWatchProgress } from '@/lib/storage/watch-progress';
import {
  createVaultShelf,
  deleteVaultShelf,
  readSavedEpisodes,
  readSavedPromptStacks,
  readVaultShelves,
  toggleItemInShelf,
  toggleSavedEpisode,
  toggleSavedPromptStack,
  type SavedEpisodeItem,
  type SavedPromptStackItem,
  type VaultShelf,
} from '@/lib/storage/vault-storage';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';
import { matchesGenreFilter } from '@/lib/constants/genres';
import { SafeImage } from '@/components/ui/SafeImage';
import { BookmarkButton } from '@/components/social/BookmarkButton';

interface LibraryVaultProps {
  data: LibraryVaultData;
  userEmail: string;
}

type ContentTypeTab = 'all' | 'series' | 'episodes' | 'prompts' | 'artists';
type SortMode = 'recent' | 'top_rated' | 'title';
type ViewDensity = 'grid' | 'list';

type VaultUnifiedItem =
  | {
      kind: 'series';
      itemKey: string;
      series: Series;
      creator: CreatorSummary;
      episodesCount: number;
      leadEpisode: Episode | null;
      ratingSummary: SeriesRatingSummary;
      userRating: number | null;
      aspectRatio: AspectRatio;
      thumbnailUrl: string | null;
      genreTags: string[];
      title: string;
      savedAt: string;
      isWatched: boolean;
      href: string;
    }
  | {
      kind: 'episode';
      itemKey: string;
      episodeItem: SavedEpisodeItem;
      aspectRatio: AspectRatio;
      thumbnailUrl: string | null;
      genreTags: string[];
      title: string;
      savedAt: string;
      isWatched: boolean;
      href: string;
    }
  | {
      kind: 'prompt';
      itemKey: string;
      source: 'local' | 'bible';
      localStack?: SavedPromptStackItem;
      seriesSlug: string;
      seriesTitle: string;
      creatorHandle: string;
      title: string;
      shotTimestamp: string;
      positivePrompt: string;
      srefCode?: string;
      toolSummary: string;
      thumbnailUrl: string | null;
      genreTags: string[];
      savedAt: string;
      href: string;
    }
  | {
      kind: 'artist';
      itemKey: string;
      creator: CreatorSummary;
      seriesCount: number;
      title: string;
      genreTags: string[];
      savedAt: string;
      href: string;
    };

function formatTimePadded(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

function getAspectClass(ratio: AspectRatio): string {
  switch (ratio) {
    case '9:16':
      return 'aspect-[9/16]';
    case '4:3':
      return 'aspect-[4/3]';
    case '2.35:1':
      return 'aspect-[235/100]';
    case '1:1':
      return 'aspect-square';
    case '16:9':
    default:
      return 'aspect-[16/9]';
  }
}

function buildBiblePromptSummary(showBible: ShowBible): {
  title: string;
  shotTimestamp: string;
  positivePrompt: string;
  srefCode?: string;
  toolSummary: string;
} {
  const firstPrompt = showBible.prompt_ledger[0];
  const firstChar = showBible.character_sheets[0];
  const tools = showBible.generation_stack
    .map((t) => t.tool_name)
    .filter(Boolean)
    .slice(0, 3)
    .join(' · ');

  const srefOrSeed =
    firstChar?.sref_code?.trim() ||
    (firstChar?.seed?.trim() ? `Seed ${firstChar.seed.trim()}` : undefined);

  return {
    title: firstChar?.name
      ? `${firstChar.name} Prompt Stack`
      : 'Show Bible Blueprint',
    shotTimestamp: firstPrompt?.shot_timestamp ?? 'Bible',
    positivePrompt:
      firstPrompt?.positive_prompt ||
      showBible.world_lore_markdown ||
      'AI production stack & character consistency blueprint.',
    srefCode: srefOrSeed,
    toolSummary: tools || 'Show Bible Stack',
  };
}

export function LibraryVault({ data, userEmail }: LibraryVaultProps) {
  const [localProgress, setLocalProgress] = useState<LocalWatchProgressEntry[]>([]);
  const [localEpisodes, setLocalEpisodes] = useState<SavedEpisodeItem[]>([]);
  const [localPrompts, setLocalPrompts] = useState<SavedPromptStackItem[]>([]);
  const [shelves, setShelves] = useState<VaultShelf[]>([]);

  const [removedSeriesIds, setRemovedSeriesIds] = useState<Set<string>>(new Set());
  const [unfollowedCreatorIds, setUnfollowedCreatorIds] = useState<Set<string>>(new Set());
  const [unfollowingId, setUnfollowingId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeTypeTab, setActiveTypeTab] = useState<ContentTypeTab>('all');
  const [activeShelfId, setActiveShelfId] = useState<string | null>(null);
  const [activeGenre, setActiveGenre] = useState<string | null>(null);
  const [unwatchedOnly, setUnwatchedOnly] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('recent');
  const [density, setDensity] = useState<ViewDensity>('grid');

  // Inline + Shelf creator
  const [creatingShelf, setCreatingShelf] = useState(false);
  const [newShelfName, setNewShelfName] = useState('');

  // Which card currently has its inline shelf-assign tray expanded
  const [openShelfTrayKey, setOpenShelfTrayKey] = useState<string | null>(null);
  const [vaultError, setVaultError] = useState<string | null>(null);

  useEffect(() => {
    setLocalProgress(readLocalWatchProgress());
    setLocalEpisodes(readSavedEpisodes());
    setLocalPrompts(readSavedPromptStacks());
    setShelves(readVaultShelves());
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
        bySeries.set(localItem.seriesId, {
          ...localItem,
          durationSeconds: localItem.durationSeconds ?? existing?.durationSeconds,
        });
      }
    }

    return Array.from(bySeries.values()).sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }, [data.continueWatching, localProgress]);

  const watchedSeriesIds = useMemo(
    () => new Set(continueWatching.map((entry) => entry.seriesId)),
    [continueWatching]
  );

  const watchedEpisodeIds = useMemo(
    () => new Set(continueWatching.map((entry) => entry.episodeId)),
    [continueWatching]
  );

  const userRatingsBySeries = useMemo(() => {
    const map = new Map<string, number>();
    for (const rated of data.ratedShows) {
      map.set(rated.series.id, rated.userRating);
    }
    return map;
  }, [data.ratedShows]);

  const activeSavedSeries = useMemo(
    () => data.savedSeries.filter((entry) => !removedSeriesIds.has(entry.series.id)),
    [data.savedSeries, removedSeriesIds]
  );

  const activeFollowedCreators = useMemo(
    () => data.followedCreators.filter((entry) => !unfollowedCreatorIds.has(entry.creator.id)),
    [data.followedCreators, unfollowedCreatorIds]
  );

  const allItems = useMemo<VaultUnifiedItem[]>(() => {
    const items: VaultUnifiedItem[] = [];

    for (const entry of activeSavedSeries) {
      const { series, creator, episodesCount, leadEpisode, showBible, ratingSummary, savedAt } =
        entry;
      const ratio: AspectRatio =
        series.primary_aspect_ratio !== 'mixed'
          ? series.primary_aspect_ratio
          : (leadEpisode?.aspect_ratio ?? '16:9');
      const thumb =
        series.cover_poster_url || (leadEpisode ? getEpisodeThumbnailUrl(leadEpisode) : null);

      items.push({
        kind: 'series',
        itemKey: `series:${series.id}`,
        series,
        creator,
        episodesCount,
        leadEpisode,
        ratingSummary,
        userRating: userRatingsBySeries.get(series.id) ?? null,
        aspectRatio: ratio,
        thumbnailUrl: thumb,
        genreTags: series.genre_tags ?? [],
        title: series.title,
        savedAt,
        isWatched: watchedSeriesIds.has(series.id),
        href: `/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`,
      });

      if (
        showBible &&
        (showBible.prompt_ledger.length > 0 ||
          showBible.character_sheets.length > 0 ||
          showBible.generation_stack.length > 0)
      ) {
        const summary = buildBiblePromptSummary(showBible);
        items.push({
          kind: 'prompt',
          itemKey: `bible:${series.id}`,
          source: 'bible',
          seriesSlug: series.slug,
          seriesTitle: series.title,
          creatorHandle: creator.handle,
          title: `${series.title} · ${summary.title}`,
          shotTimestamp: summary.shotTimestamp,
          positivePrompt: summary.positivePrompt,
          srefCode: summary.srefCode,
          toolSummary: summary.toolSummary,
          thumbnailUrl: thumb,
          genreTags: series.genre_tags ?? [],
          savedAt: showBible.updated_at || savedAt,
          href: `/series/${series.slug}#show-bible`,
        });
      }
    }

    for (const ep of localEpisodes) {
      items.push({
        kind: 'episode',
        itemKey: `episode:${ep.episodeId}`,
        episodeItem: ep,
        aspectRatio: ep.aspectRatio,
        thumbnailUrl: ep.thumbnailUrl,
        genreTags: ep.genreTags ?? [],
        title: ep.title,
        savedAt: ep.savedAt,
        isWatched: watchedEpisodeIds.has(ep.episodeId) || watchedSeriesIds.has(ep.seriesId),
        href: `/series/${ep.seriesSlug}?ep=${ep.episodeNumber}`,
      });
    }

    for (const stack of localPrompts) {
      items.push({
        kind: 'prompt',
        itemKey: `prompt:${stack.id}`,
        source: 'local',
        localStack: stack,
        seriesSlug: stack.seriesSlug,
        seriesTitle: stack.seriesTitle,
        creatorHandle: stack.creatorHandle,
        title: stack.title,
        shotTimestamp: stack.shotTimestamp,
        positivePrompt: stack.positivePrompt,
        srefCode: stack.srefCode,
        toolSummary: stack.toolSummary,
        thumbnailUrl: stack.thumbnailUrl,
        genreTags: stack.genreTags ?? [],
        savedAt: stack.savedAt,
        href: `/series/${stack.seriesSlug}#show-bible`,
      });
    }

    for (const followed of activeFollowedCreators) {
      items.push({
        kind: 'artist',
        itemKey: `artist:${followed.creator.id}`,
        creator: followed.creator,
        seriesCount: followed.seriesCount,
        title: followed.creator.display_name,
        genreTags: [],
        savedAt: followed.followedAt,
        href: `/creator/${followed.creator.handle}`,
      });
    }

    return items;
  }, [
    activeSavedSeries,
    activeFollowedCreators,
    localEpisodes,
    localPrompts,
    userRatingsBySeries,
    watchedSeriesIds,
    watchedEpisodeIds,
  ]);

  const counts = useMemo(() => {
    let series = 0;
    let episodes = 0;
    let prompts = 0;
    let artists = 0;

    for (const item of allItems) {
      if (item.kind === 'series') series += 1;
      else if (item.kind === 'episode') episodes += 1;
      else if (item.kind === 'prompt') prompts += 1;
      else if (item.kind === 'artist') artists += 1;
    }

    return {
      all: allItems.length,
      series,
      episodes,
      prompts,
      artists,
    };
  }, [allItems]);

  const dynamicGenres = useMemo(() => {
    const genreSet = new Set<string>();
    for (const item of allItems) {
      for (const tag of item.genreTags) {
        if (tag.trim()) genreSet.add(tag.trim());
      }
    }
    return Array.from(genreSet).sort((a, b) => a.localeCompare(b));
  }, [allItems]);

  const activeShelf = useMemo(
    () => shelves.find((shelf) => shelf.id === activeShelfId) ?? null,
    [shelves, activeShelfId]
  );

  const filteredAndSortedItems = useMemo(() => {
    const normalizedSearch = searchQuery.trim().toLowerCase();

    const filtered = allItems.filter((item) => {
      if (activeTypeTab === 'series' && item.kind !== 'series') return false;
      if (activeTypeTab === 'episodes' && item.kind !== 'episode') return false;
      if (activeTypeTab === 'prompts' && item.kind !== 'prompt') return false;
      if (activeTypeTab === 'artists' && item.kind !== 'artist') return false;

      if (activeShelf && !activeShelf.itemKeys.includes(item.itemKey)) {
        return false;
      }

      if (activeGenre && !matchesGenreFilter(item.genreTags, activeGenre)) {
        return false;
      }

      if (unwatchedOnly) {
        if (item.kind === 'series' && item.isWatched) return false;
        if (item.kind === 'episode' && item.isWatched) return false;
      }

      if (normalizedSearch) {
        const haystackParts: string[] = [item.title, ...item.genreTags];
        if (item.kind === 'series') {
          haystackParts.push(item.creator.handle, item.creator.display_name, item.series.logline);
        } else if (item.kind === 'episode') {
          haystackParts.push(item.episodeItem.seriesTitle, item.episodeItem.creatorHandle);
        } else if (item.kind === 'prompt') {
          haystackParts.push(
            item.seriesTitle,
            item.creatorHandle,
            item.positivePrompt,
            item.srefCode ?? '',
            item.toolSummary
          );
        } else if (item.kind === 'artist') {
          haystackParts.push(item.creator.handle, item.creator.bio ?? '');
        }
        if (!haystackParts.join(' ').toLowerCase().includes(normalizedSearch)) {
          return false;
        }
      }

      return true;
    });

    const getRatingScore = (item: VaultUnifiedItem): number => {
      if (item.kind === 'series') {
        return item.userRating ?? item.ratingSummary.average ?? 0;
      }
      return 0;
    };

    return [...filtered].sort((a, b) => {
      if (sortMode === 'title') {
        return a.title.localeCompare(b.title);
      }
      if (sortMode === 'top_rated') {
        const diff = getRatingScore(b) - getRatingScore(a);
        if (diff !== 0) return diff;
      }
      return new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime();
    });
  }, [allItems, activeTypeTab, activeShelf, activeGenre, unwatchedOnly, searchQuery, sortMode]);

  const handleCreateShelf = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = newShelfName.trim();
    if (!trimmed) return;
    const updated = createVaultShelf(trimmed);
    setShelves(updated);
    const created = updated[updated.length - 1];
    if (created) {
      setActiveShelfId(created.id);
      setActiveGenre(null);
    }
    setNewShelfName('');
    setCreatingShelf(false);
  };

  const handleDeleteShelf = (shelfId: string) => {
    const updated = deleteVaultShelf(shelfId);
    setShelves(updated);
    if (activeShelfId === shelfId) {
      setActiveShelfId(null);
    }
  };

  const handleToggleItemShelf = (shelfId: string, itemKey: string) => {
    const updated = toggleItemInShelf(shelfId, itemKey);
    setShelves(updated);
  };

  const handleRemoveLocalEpisode = (item: SavedEpisodeItem) => {
    const { items } = toggleSavedEpisode(item);
    setLocalEpisodes(items);
  };

  const handleRemoveLocalPrompt = (item: SavedPromptStackItem) => {
    const { items } = toggleSavedPromptStack(item);
    setLocalPrompts(items);
  };

  const handleUnfollowCreator = async (creatorId: string) => {
    if (unfollowingId) return;
    setVaultError(null);
    setUnfollowingId(creatorId);
    try {
      const response = await fetch('/api/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ followedCreatorId: creatorId }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        setVaultError(payload.error ?? 'Unable to unfollow artist.');
        return;
      }
      setUnfollowedCreatorIds((prev) => new Set(prev).add(creatorId));
    } catch (err) {
      console.error('[LibraryVault] unfollow failed:', err);
      setVaultError('Network error updating followed artist.');
    } finally {
      setUnfollowingId(null);
    }
  };

  const resetAllFilters = () => {
    setSearchQuery('');
    setActiveTypeTab('all');
    setActiveShelfId(null);
    setActiveGenre(null);
    setUnwatchedOnly(false);
  };

  const hasAnyVaultData = continueWatching.length > 0 || allItems.length > 0 || data.ratedShows.length > 0;
  const allShelvesActive = activeShelfId === null && activeGenre === null && !unwatchedOnly;

  const renderShelfTray = (itemKey: string) => {
    if (openShelfTrayKey !== itemKey) return null;
    return (
      <div className="border-t border-[#E2DFD7] bg-[#F6F4EF] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[#191817]">Save to Shelf</span>
          <button
            type="button"
            onClick={() => setOpenShelfTrayKey(null)}
            aria-label="Close shelf picker"
            className="inline-flex min-h-[32px] min-w-[32px] items-center justify-center rounded-full text-[#6E6A63] hover:text-[#191817]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {shelves.map((shelf) => {
            const assigned = shelf.itemKeys.includes(itemKey);
            return (
              <button
                key={shelf.id}
                type="button"
                onClick={() => handleToggleItemShelf(shelf.id, itemKey)}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                  assigned
                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                    : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                {assigned && <Check className="h-3 w-3" />}
                <span>{shelf.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-7 px-4 sm:px-5 md:px-0 pt-5 md:pt-0">
      {/* Compact Vault Header */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-serif text-[28px] sm:text-4xl font-medium tracking-[-0.02em] text-[#191817]">
              Vault
            </h1>
            <p className="text-xs text-[#6E6A63]">
              Signed in as <span className="font-medium text-[#191817]">{userEmail}</span>
            </p>
          </div>

          <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end min-w-0">
            <label className="flex min-h-[44px] flex-1 sm:w-56 max-w-[240px] items-center gap-2 rounded-full bg-[#ECE9E1] px-3.5 text-[#191817] focus-within:ring-1 focus-within:ring-[#191817]">
              <Search className="h-4 w-4 shrink-0 text-[#6E6A63]" strokeWidth={1.75} aria-hidden="true" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search saved..."
                aria-label="Search saved items"
                className="w-full min-w-0 bg-transparent text-xs text-[#191817] placeholder:text-[#6E6A63] focus:outline-none"
              />
            </label>

            <button
              type="button"
              onClick={() => setCreatingShelf((prev) => !prev)}
              aria-expanded={creatingShelf}
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Shelf</span>
            </button>
          </div>
        </div>

        {creatingShelf && (
          <form
            onSubmit={handleCreateShelf}
            className="flex flex-wrap items-center gap-2 rounded-2xl border border-[#E2DFD7] bg-white p-3 shadow-[0_4px_16px_rgba(25,24,23,0.06)]"
          >
            <input
              type="text"
              value={newShelfName}
              onChange={(e) => setNewShelfName(e.target.value)}
              placeholder="New shelf name (e.g. Character Seeds, Rain Lighting)..."
              maxLength={42}
              autoFocus
              className="min-h-[44px] flex-1 min-w-[200px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/60 px-3.5 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <button
                type="submit"
                disabled={!newShelfName.trim()}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-45"
              >
                Create Shelf
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatingShelf(false);
                  setNewShelfName('');
                }}
                className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#6E6A63] hover:text-[#191817]"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </header>

      {data.migration0002Missing && (
        <div className="flex items-start gap-3 rounded-2xl border border-[#DCD9D0] bg-[#ECE9E1] p-4 text-xs text-[#191817]">
          <AlertTriangle className="h-5 w-5 shrink-0 text-[#C84B31] mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[#191817]">
              Cloud Library Sync Pending Migration 0002
            </p>
            <p className="text-[#6E6A63]">
              Run{' '}
              <code className="rounded bg-white/80 px-1.5 py-0.5 font-mono text-[11px] text-[#191817]">
                supabase/migrations/0002_mvp_feed_library_pwa.sql
              </code>{' '}
              in your Supabase SQL Editor to persist bookmarks, followed creators, watch history,
              and 1–10 ratings across devices. Local shelves, episodes, prompt stacks, and
              Continue Watching remain active below.
            </p>
          </div>
        </div>
      )}

      {vaultError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-2xl border border-[#C84B31]/30 bg-[#C84B31]/8 px-4 py-3 text-xs text-[#C84B31]"
        >
          <span>{vaultError}</span>
          <button
            type="button"
            onClick={() => setVaultError(null)}
            aria-label="Dismiss error"
            className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-full hover:bg-[#C84B31]/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {!hasAnyVaultData && (
        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 sm:p-10 text-center shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
            <Bookmark className="h-5 w-5" />
          </span>
          <div className="space-y-1.5">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              Your personal vault is empty
            </h2>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-[#6E6A63]">
              Watch any series, bookmark worlds, save individual episodes or Show Bible prompt
              stacks, or follow your favorite AI auteurs.
            </p>
          </div>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Browse Discovery Stream
          </Link>
        </div>
      )}

      {/* Top Shelf: Continue Watching */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-serif text-lg sm:text-xl font-medium tracking-[-0.01em] text-[#191817]">
            Continue Watching
          </h2>
          <span className="font-mono text-[11px] text-[#6E6A63] tabular-nums">
            {continueWatching.length} in queue
          </span>
        </div>

        {continueWatching.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 text-xs text-[#6E6A63]">
            Episodes you watch will appear here with instant resume progress.
          </div>
        ) : (
          <div className="-mx-4 px-4 sm:-mx-5 sm:px-5 md:mx-0 md:px-0 flex items-stretch gap-3.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1">
            {continueWatching.map((entry) => {
              const thumb =
                entry.seriesPosterUrl ||
                entry.thumbnailUrl ||
                getEpisodeThumbnailUrl({
                  thumbnail_url: entry.thumbnailUrl,
                  video_provider: entry.videoProvider,
                  video_external_id: entry.videoExternalId,
                });

              const duration =
                entry.durationSeconds && entry.durationSeconds > 0 ? entry.durationSeconds : 0;
              const position = Math.max(0, entry.lastPositionSeconds);
              const progressPct =
                duration > 0
                  ? Math.min(100, Math.max(6, Math.round((position / duration) * 100)))
                  : 35;
              const timeMeta =
                duration > 0
                  ? `Ep ${entry.episodeNumber} · ${formatTimePadded(Math.max(0, duration - position))} left`
                  : `Ep ${entry.episodeNumber} · ${formatTimePadded(position)}`;

              return (
                <Link
                  key={entry.seriesId}
                  href={`/series/${entry.seriesSlug}?ep=${entry.episodeNumber}`}
                  className="group snap-start shrink-0 w-60 sm:w-64 flex flex-col gap-2"
                >
                  <div className="relative w-full aspect-[16/9] rounded-lg overflow-hidden bg-[#161514] shadow-[0_6px_20px_rgba(25,24,23,0.10)]">
                    <SafeImage
                      src={thumb}
                      alt={`${entry.seriesTitle} Ep ${entry.episodeNumber}`}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-[#161514]">
                          <Film className="h-6 w-6 text-[#FAF9F6]/60" />
                        </div>
                      }
                    />
                    <div className="absolute inset-x-0 bottom-0 h-0.5 bg-[#ECE9E1]">
                      <div
                        className="h-full bg-[#C84B31]"
                        style={{ width: `${progressPct}%` }}
                      />
                    </div>
                  </div>

                  <div className="space-y-0.5">
                    <h3 className="font-serif text-[15px] font-medium text-[#191817] leading-snug truncate group-hover:text-[#C84B31] transition-colors">
                      {entry.seriesTitle}
                    </h3>
                    <p className="font-mono text-[11px] text-[#6E6A63] tabular-nums">
                      {timeMeta}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Main Section: My Saved Worlds & Stacks */}
      <section className="space-y-4">
        <div className="space-y-3">
          <h2 className="font-serif text-lg sm:text-xl font-medium tracking-[-0.01em] text-[#191817]">
            My Saved Worlds &amp; Stacks
          </h2>

          {/* Tier 1: Underlined Content-Type Tabs with live counts */}
          <div
            role="tablist"
            aria-label="Saved content types"
            className="flex items-center gap-5 overflow-x-auto no-scrollbar border-b border-[#E2DFD7]"
          >
            {(
              [
                { key: 'all', label: `All (${counts.all})` },
                { key: 'series', label: `Series (${counts.series})` },
                { key: 'episodes', label: `Episodes (${counts.episodes})` },
                { key: 'prompts', label: `Prompt Stacks (${counts.prompts})` },
                { key: 'artists', label: `Artists (${counts.artists})` },
              ] as const
            ).map((tab) => {
              const selected = activeTypeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setActiveTypeTab(tab.key)}
                  className={`inline-flex min-h-[44px] shrink-0 items-center border-b-2 text-xs transition-colors ${
                    selected
                      ? 'border-[#191817] font-semibold text-[#191817]'
                      : 'border-transparent font-medium text-[#6E6A63] hover:text-[#191817]'
                  }`}
                >
                  <span className="tabular-nums">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tier 2: Custom Shelves & Genre Chips */}
          <div className="-mx-4 px-4 sm:-mx-5 sm:px-5 md:mx-0 md:px-0 flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              aria-pressed={allShelvesActive}
              onClick={() => {
                setActiveShelfId(null);
                setActiveGenre(null);
                setUnwatchedOnly(false);
              }}
              className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3.5 text-xs font-medium transition-colors ${
                allShelvesActive
                  ? 'bg-[#191817] text-[#FAF9F6]'
                  : 'bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
              }`}
            >
              All Shelves
            </button>

            {shelves.map((shelf) => {
              const active = activeShelfId === shelf.id;
              const isCustomUserShelf = shelf.id !== 'watch-after-shift';
              return (
                <div key={shelf.id} className="inline-flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setActiveShelfId(active ? null : shelf.id);
                      setActiveGenre(null);
                    }}
                    className={`inline-flex min-h-[44px] items-center rounded-full px-3.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                    }`}
                  >
                    <span className="tabular-nums">
                      {shelf.name} · {shelf.itemKeys.length}
                    </span>
                  </button>
                  {active && isCustomUserShelf && (
                    <button
                      type="button"
                      onClick={() => handleDeleteShelf(shelf.id)}
                      aria-label={`Delete shelf ${shelf.name}`}
                      title={`Delete shelf ${shelf.name}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#C84B31] hover:bg-[#C84B31]/8"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              );
            })}

            {dynamicGenres.map((genre) => {
              const active = activeGenre === genre;
              return (
                <button
                  key={genre}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setActiveGenre(active ? null : genre);
                    setActiveShelfId(null);
                  }}
                  className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3.5 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-[#191817] text-[#FAF9F6]'
                      : 'bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                  }`}
                >
                  {genre}
                </button>
              );
            })}

            <button
              type="button"
              aria-pressed={unwatchedOnly}
              onClick={() => setUnwatchedOnly((prev) => !prev)}
              className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full px-3.5 text-xs font-medium transition-colors ${
                unwatchedOnly
                  ? 'bg-[#191817] text-[#FAF9F6]'
                  : 'bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
              }`}
            >
              Unwatched
            </button>
          </div>

          {/* Micro Sort & View Density Row */}
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <span className="text-xs text-[#6E6A63] tabular-nums">
              {filteredAndSortedItems.length}{' '}
              {filteredAndSortedItems.length === 1 ? 'saved item' : 'saved items'}
            </span>

            <div className="flex items-center gap-1.5">
              <select
                aria-label="Sort saved items"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as SortMode)}
                className="min-h-[44px] rounded-full bg-transparent px-2.5 text-xs font-medium text-[#6E6A63] hover:text-[#191817] focus:outline-none cursor-pointer"
              >
                <option value="recent">Recently Saved</option>
                <option value="top_rated">Top Rated</option>
                <option value="title">Title A–Z</option>
              </select>

              <button
                type="button"
                onClick={() => setDensity((prev) => (prev === 'grid' ? 'list' : 'grid'))}
                aria-label={
                  density === 'grid' ? 'Switch to compact list view' : 'Switch to grid view'
                }
                title={density === 'grid' ? 'Compact List View' : 'Masonry Grid View'}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors"
              >
                {density === 'grid' ? (
                  <LayoutGrid className="h-4 w-4" strokeWidth={1.75} />
                ) : (
                  <List className="h-4 w-4" strokeWidth={1.75} />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Empty filtered state */}
        {filteredAndSortedItems.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center space-y-3">
            <p className="font-serif text-lg font-medium text-[#191817]">
              No matching items in this view
            </p>
            <p className="mx-auto max-w-md text-xs text-[#6E6A63]">
              {allItems.length === 0
                ? 'Bookmark series, save episodes or Show Bible prompt stacks, or follow creators to populate your Vault.'
                : 'Try clearing your search query or switching back to All Shelves.'}
            </p>
            {allItems.length > 0 ? (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
              >
                Reset Filters
              </button>
            ) : (
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Browse Discovery Stream
              </Link>
            )}
          </div>
        ) : density === 'grid' ? (
          /* Asymmetric Multi-Ratio Saved Grid */
          <div className="columns-2 md:columns-3 gap-3.5 space-y-3.5">
            {filteredAndSortedItems.map((item) => {
              if (item.kind === 'series') {
                const displayScore = item.userRating ?? item.ratingSummary.average;
                const primaryGenre = item.genreTags[0] ?? 'Series';

                return (
                  <article
                    key={item.itemKey}
                    className="break-inside-avoid rounded-xl border border-[#E2DFD7] bg-white overflow-hidden shadow-[0_4px_16px_rgba(25,24,23,0.06)]"
                  >
                    <Link href={item.href} className="block group">
                      <div className={`w-full ${getAspectClass(item.aspectRatio)} bg-[#161514] overflow-hidden`}>
                        <SafeImage
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center bg-[#161514]">
                              <Film className="h-6 w-6 text-[#FAF9F6]/50" />
                            </div>
                          }
                        />
                      </div>
                      <div className="p-3 space-y-1">
                        <h3 className="font-serif text-[16px] font-medium leading-snug text-[#191817] group-hover:text-[#C84B31] transition-colors">
                          {item.title}
                        </h3>
                        <p className="font-mono text-[11px] text-[#6E6A63] tabular-nums">
                          {displayScore !== null
                            ? `★ ${displayScore.toFixed(1)} · ${item.aspectRatio}`
                            : `${item.aspectRatio} · ${primaryGenre}`}
                        </p>
                      </div>
                    </Link>

                    <div className="flex items-center justify-between gap-1 border-t border-[#E2DFD7]/80 px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenShelfTrayKey((prev) =>
                            prev === item.itemKey ? null : item.itemKey
                          )
                        }
                        aria-label={`Assign ${item.title} to shelf`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors"
                      >
                        <FolderPlus className="h-4 w-4" />
                      </button>

                      <BookmarkButton
                        seriesId={item.series.id}
                        initialBookmarked={true}
                        isAuthenticated={true}
                        variant="icon"
                        onToggle={(saved) => {
                          if (!saved) {
                            setRemovedSeriesIds((prev) => new Set(prev).add(item.series.id));
                          }
                        }}
                      />
                    </div>

                    {renderShelfTray(item.itemKey)}
                  </article>
                );
              }

              if (item.kind === 'episode') {
                return (
                  <article
                    key={item.itemKey}
                    className="break-inside-avoid rounded-xl border border-[#E2DFD7] bg-white overflow-hidden shadow-[0_4px_16px_rgba(25,24,23,0.06)]"
                  >
                    <Link href={item.href} className="block group">
                      <div className={`w-full ${getAspectClass(item.aspectRatio)} bg-[#161514] overflow-hidden`}>
                        <SafeImage
                          src={item.thumbnailUrl}
                          alt={item.title}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center bg-[#161514]">
                              <Film className="h-6 w-6 text-[#FAF9F6]/50" />
                            </div>
                          }
                        />
                      </div>
                      <div className="p-3 space-y-1">
                        <h3 className="font-serif text-[16px] font-medium leading-snug text-[#191817] group-hover:text-[#C84B31] transition-colors">
                          {item.title}
                        </h3>
                        <p className="font-mono text-[11px] text-[#6E6A63] tabular-nums">
                          Ep {item.episodeItem.episodeNumber} · {item.aspectRatio} · @
                          {item.episodeItem.creatorHandle}
                        </p>
                      </div>
                    </Link>

                    <div className="flex items-center justify-between gap-1 border-t border-[#E2DFD7]/80 px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenShelfTrayKey((prev) =>
                            prev === item.itemKey ? null : item.itemKey
                          )
                        }
                        aria-label={`Assign ${item.title} to shelf`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors"
                      >
                        <FolderPlus className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveLocalEpisode(item.episodeItem)}
                        aria-label={`Remove saved episode ${item.title}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                      >
                        <Bookmark className="h-4 w-4 fill-current" />
                      </button>
                    </div>

                    {renderShelfTray(item.itemKey)}
                  </article>
                );
              }

              if (item.kind === 'prompt') {
                return (
                  <article
                    key={item.itemKey}
                    className="break-inside-avoid rounded-xl border border-[#DCD9D0] bg-[#ECE9E1] overflow-hidden shadow-[0_4px_16px_rgba(25,24,23,0.05)]"
                  >
                    <Link href={item.href} className="block p-3 space-y-2 group">
                      {item.thumbnailUrl && (
                        <div className="w-full aspect-[16/9] rounded-md overflow-hidden bg-[#161514]">
                          <SafeImage
                            src={item.thumbnailUrl}
                            alt={item.title}
                            className="h-full w-full object-cover"
                            fallback={<div className="h-full w-full bg-[#161514]" />}
                          />
                        </div>
                      )}
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E6A63]">
                          <Sparkles className="h-3 w-3 text-[#C84B31]" />
                          <span className="font-mono tabular-nums">{item.shotTimestamp}</span>
                        </div>
                        <h3 className="text-xs font-semibold text-[#191817] group-hover:text-[#C84B31] transition-colors">
                          {item.title}
                        </h3>
                        <p className="text-[11px] text-[#6E6A63] line-clamp-2">
                          {item.positivePrompt}
                        </p>
                        <p className="font-mono text-[11px] text-[#191817] tabular-nums">
                          {item.srefCode || item.toolSummary}
                        </p>
                      </div>
                    </Link>

                    <div className="flex items-center justify-between gap-1 border-t border-[#DCD9D0] px-2.5 py-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenShelfTrayKey((prev) =>
                            prev === item.itemKey ? null : item.itemKey
                          )
                        }
                        aria-label={`Assign ${item.title} to shelf`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-white hover:text-[#191817] transition-colors"
                      >
                        <FolderPlus className="h-4 w-4" />
                      </button>

                      {item.source === 'local' && item.localStack ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveLocalPrompt(item.localStack!)}
                          aria-label={`Remove prompt stack ${item.title}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-white hover:text-[#C84B31] transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : (
                        <Link
                          href={item.href}
                          className="inline-flex min-h-[44px] items-center px-2.5 font-mono text-[11px] font-medium text-[#191817] hover:text-[#C84B31]"
                        >
                          Blueprint →
                        </Link>
                      )}
                    </div>

                    {renderShelfTray(item.itemKey)}
                  </article>
                );
              }

              // Artist portrait card
              const initials = item.creator.display_name.slice(0, 2).toUpperCase();
              return (
                <article
                  key={item.itemKey}
                  className="break-inside-avoid rounded-xl border border-[#E2DFD7] bg-white overflow-hidden shadow-[0_4px_16px_rgba(25,24,23,0.06)]"
                >
                  <Link
                    href={item.href}
                    className="flex flex-col items-center p-4 text-center gap-2 group"
                  >
                    <span className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] font-serif text-lg font-medium text-[#191817]">
                      <SafeImage
                        src={item.creator.avatar_url}
                        alt={item.creator.display_name}
                        className="h-full w-full object-cover"
                        fallback={<span>{initials}</span>}
                      />
                    </span>
                    <div className="w-full space-y-0.5">
                      <h3 className="font-serif text-base font-medium text-[#191817] truncate group-hover:text-[#C84B31] transition-colors">
                        {item.creator.display_name}
                      </h3>
                      <p className="font-mono text-[11px] text-[#6E6A63] truncate">
                        @{item.creator.handle} · {item.seriesCount} series
                      </p>
                    </div>
                  </Link>

                  <div className="flex items-center justify-between gap-1 border-t border-[#E2DFD7]/80 px-2.5 py-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenShelfTrayKey((prev) =>
                          prev === item.itemKey ? null : item.itemKey
                        )
                      }
                      aria-label={`Assign ${item.title} to shelf`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817] transition-colors"
                    >
                      <FolderPlus className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      disabled={unfollowingId === item.creator.id}
                      onClick={() => handleUnfollowCreator(item.creator.id)}
                      aria-label={`Unfollow ${item.creator.display_name}`}
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#C84B31]/8 hover:text-[#C84B31] transition-colors disabled:opacity-50"
                    >
                      <UserMinus className="h-4 w-4" />
                    </button>
                  </div>

                  {renderShelfTray(item.itemKey)}
                </article>
              );
            })}
          </div>
        ) : (
          /* Compact List Mode */
          <div className="flex flex-col gap-2.5">
            {filteredAndSortedItems.map((item) => {
              const isPrompt = item.kind === 'prompt';
              const isArtist = item.kind === 'artist';

              return (
                <article
                  key={item.itemKey}
                  className={`rounded-xl border overflow-hidden shadow-[0_2px_10px_rgba(25,24,23,0.04)] ${
                    isPrompt
                      ? 'border-[#DCD9D0] bg-[#ECE9E1]'
                      : 'border-[#E2DFD7] bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3 p-2.5">
                    <Link href={item.href} className="flex items-center gap-3 min-w-0 flex-1 group">
                      {isArtist ? (
                        <span className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] font-serif text-sm font-medium text-[#191817]">
                          <SafeImage
                            src={item.creator.avatar_url}
                            alt={item.title}
                            className="h-full w-full object-cover"
                            fallback={<span>{item.title.slice(0, 2).toUpperCase()}</span>}
                          />
                        </span>
                      ) : (
                        <div className="h-12 w-20 shrink-0 rounded-md overflow-hidden bg-[#161514]">
                          <SafeImage
                            src={item.thumbnailUrl}
                            alt={item.title}
                            className="h-full w-full object-cover"
                            fallback={
                              <div className="flex h-full w-full items-center justify-center bg-[#161514]">
                                {isPrompt ? (
                                  <Sparkles className="h-4 w-4 text-[#FAF9F6]/70" />
                                ) : (
                                  <Film className="h-4 w-4 text-[#FAF9F6]/60" />
                                )}
                              </div>
                            }
                          />
                        </div>
                      )}

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <h3 className="font-serif text-[15px] font-medium text-[#191817] truncate group-hover:text-[#C84B31] transition-colors">
                          {item.title}
                        </h3>
                        <p className="font-mono text-[11px] text-[#6E6A63] truncate tabular-nums">
                          {item.kind === 'series' &&
                            `Series · ${item.aspectRatio} · @${item.creator.handle}`}
                          {item.kind === 'episode' &&
                            `Ep ${item.episodeItem.episodeNumber} · ${item.aspectRatio} · @${item.episodeItem.creatorHandle}`}
                          {item.kind === 'prompt' &&
                            (item.srefCode || item.toolSummary)}
                          {item.kind === 'artist' &&
                            `Artist · @${item.creator.handle} · ${item.seriesCount} series`}
                        </p>
                      </div>
                    </Link>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenShelfTrayKey((prev) =>
                            prev === item.itemKey ? null : item.itemKey
                          )
                        }
                        aria-label={`Assign ${item.title} to shelf`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#ECE9E1] hover:text-[#191817]"
                      >
                        <FolderPlus className="h-4 w-4" />
                      </button>

                      {item.kind === 'series' && (
                        <BookmarkButton
                          seriesId={item.series.id}
                          initialBookmarked={true}
                          isAuthenticated={true}
                          variant="icon"
                          onToggle={(saved) => {
                            if (!saved) {
                              setRemovedSeriesIds((prev) => new Set(prev).add(item.series.id));
                            }
                          }}
                        />
                      )}

                      {item.kind === 'episode' && (
                        <button
                          type="button"
                          onClick={() => handleRemoveLocalEpisode(item.episodeItem)}
                          aria-label={`Remove saved episode ${item.title}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]"
                        >
                          <Bookmark className="h-4 w-4 fill-current" />
                        </button>
                      )}

                      {item.kind === 'prompt' && item.source === 'local' && item.localStack && (
                        <button
                          type="button"
                          onClick={() => handleRemoveLocalPrompt(item.localStack!)}
                          aria-label={`Remove prompt stack ${item.title}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:text-[#C84B31]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}

                      {item.kind === 'artist' && (
                        <button
                          type="button"
                          disabled={unfollowingId === item.creator.id}
                          onClick={() => handleUnfollowCreator(item.creator.id)}
                          aria-label={`Unfollow ${item.creator.display_name}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:text-[#C84B31] disabled:opacity-50"
                        >
                          <UserMinus className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  {renderShelfTray(item.itemKey)}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Secondary Strip: User's 1-10 Star Ratings (preserved cleanly in Warm Gallery) */}
      {data.ratedShows.length > 0 && (
        <section className="space-y-3 pt-2 border-t border-[#E2DFD7]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-base sm:text-lg font-medium text-[#191817]">
              Rated by You
            </h2>
            <span className="font-mono text-[11px] text-[#6E6A63] tabular-nums">
              {data.ratedShows.length} rated
            </span>
          </div>

          <div className="-mx-4 px-4 sm:-mx-5 sm:px-5 md:mx-0 md:px-0 flex gap-3.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1">
            {data.ratedShows.map(({ series, creator, leadEpisode, userRating }) => {
              const thumb =
                series.cover_poster_url ||
                (leadEpisode ? getEpisodeThumbnailUrl(leadEpisode) : null);

              return (
                <Link
                  key={series.id}
                  href={`/series/${series.slug}?ep=${leadEpisode?.episode_number ?? 1}`}
                  className="group snap-start shrink-0 w-56 rounded-xl border border-[#E2DFD7] bg-white overflow-hidden shadow-[0_4px_16px_rgba(25,24,23,0.05)]"
                >
                  <div className="relative aspect-[16/9] w-full bg-[#161514]">
                    <SafeImage
                      src={thumb}
                      alt={series.title}
                      className="h-full w-full object-cover"
                      fallback={
                        <div className="flex h-full w-full items-center justify-center bg-[#161514]">
                          <Film className="h-5 w-5 text-[#FAF9F6]/50" />
                        </div>
                      }
                    />
                    <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-[#191817]/90 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#FAF9F6] tabular-nums">
                      <Star className="h-3 w-3 text-[#C84B31] fill-[#C84B31]" />
                      {userRating}/10
                    </span>
                  </div>
                  <div className="p-2.5 space-y-0.5">
                    <h3 className="font-serif text-sm font-medium text-[#191817] truncate group-hover:text-[#C84B31]">
                      {series.title}
                    </h3>
                    <p className="font-mono text-[11px] text-[#6E6A63] truncate">
                      @{creator.handle}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
