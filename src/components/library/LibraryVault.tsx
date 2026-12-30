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
  Globe,
  Lock,
  Copy,
  ExternalLink,
  Layers,
  Info,
  ArrowRight,
  Save,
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
import type {
  SavedStackCloudItem,
  VaultShelf as CloudVaultShelf,
  VaultShelfItem as CloudVaultShelfItem,
} from '@/lib/types/phase10-community-pilots-hooks.types';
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
import { slugifyTastemakerReel } from '@/lib/community/reels-and-digest-engine';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';
import { matchesGenreFilter } from '@/lib/constants/genres';
import { SafeImage } from '@/components/ui/SafeImage';
import { BookmarkButton } from '@/components/social/BookmarkButton';

const CLOUD_MIGRATION_FLAG_KEY = 'fableforge_vault_cloud_migrated_v1';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface LibraryVaultProps {
  data: LibraryVaultData;
  userEmail: string;
  initialCloudShelves?: CloudVaultShelf[];
  initialSavedStacks?: SavedStackCloudItem[];
  schema0010Applied?: boolean;
  isAuthenticated?: boolean;
  isCurator?: boolean;
}

type ContentTypeTab = 'all' | 'series' | 'episodes' | 'prompts' | 'stacks' | 'artists';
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

export function LibraryVault({
  data,
  initialCloudShelves = [],
  initialSavedStacks = [],
  schema0010Applied = false,
  isAuthenticated = false,
  isCurator = false,
}: LibraryVaultProps) {
  const [localProgress, setLocalProgress] = useState<LocalWatchProgressEntry[]>([]);
  const [localEpisodes, setLocalEpisodes] = useState<SavedEpisodeItem[]>([]);
  const [localPrompts, setLocalPrompts] = useState<SavedPromptStackItem[]>([]);
  const [shelves, setShelves] = useState<VaultShelf[]>([]);

  // Phase 10 Cloud Vault & Tastemaker Reels state
  const [cloudShelves, setCloudShelves] = useState<CloudVaultShelf[]>(initialCloudShelves);
  const [savedStacks, setSavedStacks] = useState<SavedStackCloudItem[]>(initialSavedStacks);
  const [migration0010Required, setMigration0010Required] = useState(!schema0010Applied);
  const [hydrationNotice, setHydrationNotice] = useState<string | null>(null);
  const [editingReelShelfId, setEditingReelShelfId] = useState<string | null>(null);
  const [taglineDrafts, setTaglineDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [savingShelfId, setSavingShelfId] = useState<string | null>(null);
  const [savingNoteKey, setSavingNoteKey] = useState<string | null>(null);
  const [deletingCloudShelfId, setDeletingCloudShelfId] = useState<string | null>(null);
  const [removingStackId, setRemovingStackId] = useState<string | null>(null);
  const [copiedReelSlug, setCopiedReelSlug] = useState<string | null>(null);
  const [reelFeedback, setReelFeedback] = useState<Record<string, string>>({});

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

  useEffect(() => {
    if (!openShelfTrayKey) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenShelfTrayKey(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openShelfTrayKey]);

  // One-time localStorage -> Cloud Vault hydration when authenticated & Migration 0010 is applied
  useEffect(() => {
    if (!isAuthenticated || !schema0010Applied || typeof window === 'undefined') {
      return;
    }

    let alreadyMigrated = false;
    try {
      alreadyMigrated = window.localStorage.getItem(CLOUD_MIGRATION_FLAG_KEY) === '1';
    } catch (err) {
      console.warn('[LibraryVault] unable to read migration flag:', err);
      return;
    }
    if (alreadyMigrated) return;

    const localShelves = readVaultShelves();
    const shelvesToHydrate = localShelves.slice(0, 15).map((shelf) => {
      const items = shelf.itemKeys
        .filter((key) => key.startsWith('series:'))
        .map((key) => key.slice('series:'.length).trim())
        .filter((seriesId) => UUID_PATTERN.test(seriesId))
        .map((seriesId) => ({
          seriesId,
          episodeId: null,
          curatorNote: '',
        }));

      return {
        name: shelf.name,
        tagline: '',
        items,
      };
    });

    if (shelvesToHydrate.length === 0) {
      try {
        window.localStorage.setItem(CLOUD_MIGRATION_FLAG_KEY, '1');
      } catch (err) {
        console.warn('[LibraryVault] unable to write migration flag:', err);
      }
      return;
    }

    let cancelled = false;

    const hydrate = async () => {
      try {
        const res = await fetch('/api/vault/shelves', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'hydrate_local_vault',
            shelves: shelvesToHydrate,
          }),
        });

        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          persistedToServer?: boolean;
          migration0010Required?: boolean;
          createdShelvesCount?: number;
          syncedItemsCount?: number;
        };

        if (cancelled) return;

        if (payload.migration0010Required) {
          setMigration0010Required(true);
          return;
        }

        if (res.ok && payload.persistedToServer) {
          try {
            window.localStorage.setItem(CLOUD_MIGRATION_FLAG_KEY, '1');
          } catch (err) {
            console.warn('[LibraryVault] unable to save migration flag:', err);
          }

          if ((payload.createdShelvesCount ?? 0) > 0 || (payload.syncedItemsCount ?? 0) > 0) {
            setHydrationNotice(
              `Synced ${payload.createdShelvesCount ?? 0} local shelf(s) and ${payload.syncedItemsCount ?? 0} item(s) to your Cloud Vault.`
            );
          }

          const refreshedRes = await fetch('/api/vault/shelves');
          if (!cancelled && refreshedRes.ok) {
            const refreshed = (await refreshedRes.json().catch(() => ({}))) as {
              shelves?: CloudVaultShelf[];
            };
            if (Array.isArray(refreshed.shelves)) {
              setCloudShelves(refreshed.shelves);
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          console.warn('[LibraryVault] cloud vault hydration skipped:', err);
        }
      }
    };

    void hydrate();

    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, schema0010Applied]);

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

  const handleCreateShelf = async (e: FormEvent<HTMLFormElement>) => {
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

    if (isAuthenticated && !migration0010Required) {
      try {
        const res = await fetch('/api/vault/shelves', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'create_shelf',
            name: trimmed,
          }),
        });
        const payload = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          migration0010Required?: boolean;
          shelf?: CloudVaultShelf;
        };
        if (payload.migration0010Required) {
          setMigration0010Required(true);
        } else if (res.ok && payload.shelf) {
          setCloudShelves((prev) => [...prev, payload.shelf!]);
        }
      } catch (err) {
        console.warn('[LibraryVault] cloud create_shelf skipped:', err);
      }
    }
  };

  const handleDeleteShelf = (shelfId: string) => {
    const updated = deleteVaultShelf(shelfId);
    setShelves(updated);
    if (activeShelfId === shelfId) {
      setActiveShelfId(null);
    }
  };

  const handleToggleItemShelf = async (shelfId: string, itemKey: string) => {
    const localShelf = shelves.find((shelf) => shelf.id === shelfId) ?? null;
    const wasAssigned = Boolean(localShelf?.itemKeys.includes(itemKey));
    const updated = toggleItemInShelf(shelfId, itemKey);
    setShelves(updated);

    if (!isAuthenticated || migration0010Required) {
      return;
    }

    const matchedItem = allItems.find((entry) => entry.itemKey === itemKey);
    let seriesId = '';
    let episodeId: string | null = null;
    let displayTitle: string | undefined;
    let displaySlug: string | undefined;

    if (matchedItem?.kind === 'series') {
      seriesId = matchedItem.series.id;
      displayTitle = matchedItem.series.title;
      displaySlug = matchedItem.series.slug;
    } else if (matchedItem?.kind === 'episode') {
      seriesId = matchedItem.episodeItem.seriesId;
      episodeId = UUID_PATTERN.test(matchedItem.episodeItem.episodeId)
        ? matchedItem.episodeItem.episodeId
        : null;
      displayTitle = matchedItem.episodeItem.seriesTitle;
      displaySlug = matchedItem.episodeItem.seriesSlug;
    } else if (matchedItem?.kind === 'prompt' && matchedItem.source === 'bible') {
      seriesId = itemKey.slice('bible:'.length).trim();
      displayTitle = matchedItem.seriesTitle;
      displaySlug = matchedItem.seriesSlug;
    } else if (matchedItem?.kind === 'prompt' && matchedItem.source === 'local') {
      const matchedSeries = data.savedSeries.find(
        (entry) => entry.series.slug === matchedItem.seriesSlug
      );
      if (matchedSeries) {
        seriesId = matchedSeries.series.id;
        displayTitle = matchedSeries.series.title;
        displaySlug = matchedSeries.series.slug;
      }
    }

    if (!UUID_PATTERN.test(seriesId)) {
      return;
    }

    let targetCloudShelf =
      cloudShelves.find((shelf) => shelf.id === shelfId) ??
      (localShelf
        ? cloudShelves.find(
            (shelf) =>
              shelf.name.trim().toLowerCase() === localShelf.name.trim().toLowerCase()
          )
        : undefined);

    try {
      if (!wasAssigned) {
        if (!targetCloudShelf) {
          if (!localShelf) return;
          const createRes = await fetch('/api/vault/shelves', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'create_shelf',
              name: localShelf.name,
            }),
          });
          const createPayload = (await createRes.json().catch(() => ({}))) as {
            ok?: boolean;
            error?: string;
            migration0010Required?: boolean;
            shelf?: CloudVaultShelf;
          };
          if (createPayload.migration0010Required) {
            setMigration0010Required(true);
            return;
          }
          if (!createRes.ok || !createPayload.shelf) {
            setVaultError(
              createPayload.error ?? 'Unable to create cloud shelf for item.'
            );
            return;
          }
          targetCloudShelf = createPayload.shelf;
          setCloudShelves((prev) =>
            prev.some((shelf) => shelf.id === createPayload.shelf!.id)
              ? prev
              : [...prev, createPayload.shelf!]
          );
        }

        const addRes = await fetch('/api/vault/shelves', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'add_item',
            shelfId: targetCloudShelf.id,
            seriesId,
            episodeId,
          }),
        });
        const addPayload = (await addRes.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          migration0010Required?: boolean;
          item?: CloudVaultShelfItem;
        };
        if (addPayload.migration0010Required) {
          setMigration0010Required(true);
          return;
        }
        if (!addRes.ok) {
          setVaultError(addPayload.error ?? 'Unable to sync item to cloud shelf.');
          return;
        }
        if (addPayload.item) {
          const savedItem: CloudVaultShelfItem = {
            ...addPayload.item,
            series_title: addPayload.item.series_title ?? displayTitle,
            series_slug: addPayload.item.series_slug ?? displaySlug,
          };
          const syncedShelfId = targetCloudShelf.id;
          setCloudShelves((prev) =>
            prev.map((shelf) => {
              if (shelf.id !== syncedShelfId) return shelf;
              const alreadyPresent = shelf.items.some(
                (item) =>
                  item.id === savedItem.id || item.series_id === savedItem.series_id
              );
              if (alreadyPresent) {
                return {
                  ...shelf,
                  items: shelf.items.map((item) =>
                    item.id === savedItem.id || item.series_id === savedItem.series_id
                      ? { ...item, ...savedItem }
                      : item
                  ),
                };
              }
              return { ...shelf, items: [...shelf.items, savedItem] };
            })
          );
        }
      } else {
        if (!targetCloudShelf) return;
        const existingItem =
          targetCloudShelf.items.find((entry) =>
            episodeId
              ? entry.episode_id === episodeId
              : entry.series_id === seriesId
          ) ??
          targetCloudShelf.items.find((entry) => entry.series_id === seriesId);
        if (!existingItem) return;

        const rmRes = await fetch('/api/vault/shelves', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'remove_item',
            itemId: existingItem.id,
          }),
        });
        const rmPayload = (await rmRes.json().catch(() => ({}))) as {
          ok?: boolean;
          error?: string;
          migration0010Required?: boolean;
        };
        if (rmPayload.migration0010Required) {
          setMigration0010Required(true);
          return;
        }
        if (!rmRes.ok) {
          setVaultError(
            rmPayload.error ?? 'Unable to remove item from cloud shelf.'
          );
          return;
        }

        const syncedShelfId = targetCloudShelf.id;
        setCloudShelves((prev) =>
          prev.map((shelf) =>
            shelf.id === syncedShelfId
              ? {
                  ...shelf,
                  items: shelf.items.filter((item) => item.id !== existingItem.id),
                }
              : shelf
          )
        );
      }
    } catch (err) {
      console.warn('[LibraryVault] cloud shelf item sync failed:', err);
      setVaultError('Unable to sync shelf change to cloud right now.');
    }
  };

  const setShelfFeedbackMessage = (shelfId: string, message: string) => {
    setReelFeedback((prev) => ({ ...prev, [shelfId]: message }));
  };

  const handleUpdateCloudShelf = async (
    shelf: CloudVaultShelf,
    updates: { is_public?: boolean; tagline?: string }
  ) => {
    if (savingShelfId) return;
    setVaultError(null);
    setSavingShelfId(shelf.id);
    try {
      const res = await fetch('/api/vault/shelves', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: shelf.id,
          is_public: updates.is_public,
          tagline: updates.tagline,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        migration0010Required?: boolean;
        shelf?: CloudVaultShelf;
      };

      if (payload.migration0010Required) {
        setMigration0010Required(true);
        setShelfFeedbackMessage(
          shelf.id,
          isCurator
            ? 'Local mode active — apply Migration 0010 to publish live Tastemaker Reels.'
            : 'Public reel publishing is temporarily unavailable. Your local shelves remain saved on this device.'
        );
        return;
      }

      if (!res.ok || !payload.shelf) {
        setVaultError(payload.error ?? 'Unable to update Tastemaker Reel settings.');
        return;
      }

      setCloudShelves((prev) =>
        prev.map((entry) =>
          entry.id === shelf.id ? { ...payload.shelf!, items: entry.items } : entry
        )
      );
      setShelfFeedbackMessage(
        shelf.id,
        payload.shelf.is_public
          ? 'Published as a public Tastemaker Reel.'
          : 'Saved changes (private shelf).'
      );
    } catch (err) {
      console.error('[LibraryVault] update cloud shelf failed:', err);
      setVaultError('Network error updating shelf settings.');
    } finally {
      setSavingShelfId(null);
    }
  };

  const handleSaveItemCuratorNote = async (
    shelf: CloudVaultShelf,
    item: CloudVaultShelfItem
  ) => {
    const key = `${shelf.id}:${item.series_id}`;
    if (savingNoteKey) return;
    setVaultError(null);
    setSavingNoteKey(key);
    const noteText = (noteDrafts[key] ?? item.curator_note ?? '').trim();

    try {
      const res = await fetch('/api/vault/shelves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add_item',
          shelfId: shelf.id,
          seriesId: item.series_id,
          episodeId: item.episode_id,
          curatorNote: noteText,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        migration0010Required?: boolean;
      };

      if (payload.migration0010Required) {
        setMigration0010Required(true);
        return;
      }

      if (!res.ok) {
        setVaultError(payload.error ?? 'Unable to save reel note.');
        return;
      }

      setCloudShelves((prev) =>
        prev.map((entry) =>
          entry.id === shelf.id
            ? {
                ...entry,
                items: entry.items.map((existing) =>
                  existing.series_id === item.series_id
                    ? { ...existing, curator_note: noteText }
                    : existing
                ),
              }
            : entry
        )
      );
      setShelfFeedbackMessage(shelf.id, 'Reel note updated.');
    } catch (err) {
      console.error('[LibraryVault] save reel note failed:', err);
      setVaultError('Network error saving reel note.');
    } finally {
      setSavingNoteKey(null);
    }
  };

  const handleDeleteCloudShelf = async (shelfId: string) => {
    if (deletingCloudShelfId) return;
    setVaultError(null);
    setDeletingCloudShelfId(shelfId);
    try {
      const res = await fetch(`/api/vault/shelves?id=${encodeURIComponent(shelfId)}`, {
        method: 'DELETE',
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        migration0010Required?: boolean;
      };
      if (payload.migration0010Required) {
        setMigration0010Required(true);
        return;
      }
      if (!res.ok) {
        setVaultError(payload.error ?? 'Unable to delete cloud shelf.');
        return;
      }
      setCloudShelves((prev) => prev.filter((s) => s.id !== shelfId));
      if (editingReelShelfId === shelfId) {
        setEditingReelShelfId(null);
      }
    } catch (err) {
      console.error('[LibraryVault] delete cloud shelf failed:', err);
      setVaultError('Network error deleting cloud shelf.');
    } finally {
      setDeletingCloudShelfId(null);
    }
  };

  const handleCopyReelLink = async (slug: string, shelfId: string) => {
    const sharePath = `/reels/${encodeURIComponent(slug)}`;
    const shareUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${sharePath}` : sharePath;

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        setCopiedReelSlug(slug);
        window.setTimeout(() => setCopiedReelSlug(null), 2200);
      } else {
        setShelfFeedbackMessage(shelfId, `Share link: ${shareUrl}`);
      }
    } catch (err) {
      console.warn('[LibraryVault] copy reel link failed:', err);
      setShelfFeedbackMessage(shelfId, `Share link: ${shareUrl}`);
    }
  };

  const handleRemoveSavedStack = async (stackId: string) => {
    if (removingStackId) return;
    setVaultError(null);
    setRemovingStackId(stackId);
    try {
      const res = await fetch(`/api/vault/stacks?id=${encodeURIComponent(stackId)}`, {
        method: 'DELETE',
      });
      const payload = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        migration0010Required?: boolean;
      };
      if (payload.migration0010Required) {
        setMigration0010Required(true);
        return;
      }
      if (!res.ok) {
        setVaultError(payload.error ?? 'Unable to remove saved Show Bible stack.');
        return;
      }
      setSavedStacks((prev) => prev.filter((stack) => stack.id !== stackId));
    } catch (err) {
      console.error('[LibraryVault] remove saved stack failed:', err);
      setVaultError('Network error removing saved stack.');
    } finally {
      setRemovingStackId(null);
    }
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

  const hasNonEmptyCustomShelf = shelves.some(
    (shelf) => shelf.id !== 'watch-after-shift' && shelf.itemKeys.length > 0
  );
  const hasAnyVaultData =
    continueWatching.length > 0 ||
    allItems.length > 0 ||
    data.ratedShows.length > 0 ||
    savedStacks.length > 0 ||
    cloudShelves.length > 0 ||
    hasNonEmptyCustomShelf;
  const allShelvesActive = activeShelfId === null && activeGenre === null && !unwatchedOnly;
  const activeShelfTrayItem = openShelfTrayKey
    ? allItems.find((entry) => entry.itemKey === openShelfTrayKey) ?? null
    : null;

  const shelfCount = migration0010Required ? shelves.length : cloudShelves.length;

  return (
    <div className="space-y-4 md:space-y-7 px-3 sm:px-5 md:px-0 pt-2.5 md:pt-0">
      {/* 2-Row Compact Vault Header */}
      <header data-guide-anchor="vault-header" className="space-y-1.5 md:space-y-3">
        {/* Row 1: Title + Tastemaker Reels Link */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 md:space-y-0.5">
            <h1 className="font-serif text-[22px] md:text-[30px] font-semibold md:font-medium tracking-[-0.02em] text-[#191817] leading-tight">
              Vault
            </h1>
            <p className="hidden md:block text-sm text-[#6E6A63]">
              Your saved series, custom playlists, and prompt stacks.
            </p>
          </div>

          <Link
            href="/reels"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 text-[13px] font-medium text-[#A63A22] hover:opacity-80 whitespace-nowrap transition-opacity"
          >
            <span>Tastemaker Reels</span>
            <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
        </div>

        {/* Row 2: Search + Shelf */}
        <div className="flex items-center gap-2">
          <label className="flex h-11 min-h-[44px] flex-1 min-w-0 md:max-w-xs items-center gap-2 rounded-full bg-[#ECE9E1] px-3.5 text-[#191817] focus-within:ring-1 focus-within:ring-[#191817]">
            <Search className="h-4 w-4 shrink-0 text-[#57534E]" strokeWidth={1.75} aria-hidden="true" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search saved..."
              aria-label="Search saved items"
              className="h-11 min-h-[44px] w-full min-w-0 bg-transparent text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:outline-none"
            />
          </label>

          <button
            type="button"
            onClick={() => setCreatingShelf((prev) => !prev)}
            aria-expanded={creatingShelf}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Shelf</span>
          </button>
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
              className="min-h-[44px] flex-1 min-w-[200px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/60 px-3.5 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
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

      {isCurator && data.migration0002Missing && (
        <div className="flex items-start gap-3 rounded-2xl border border-[#DCD9D0] bg-[#ECE9E1] p-4 text-xs text-[#191817]">
          <AlertTriangle className="h-5 w-5 shrink-0 text-[#C84B31] mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[#191817]">
              Cloud Library Sync Pending Migration 0002
            </p>
            <p className="text-[#57534E]">
              Run{' '}
              <code className="rounded bg-white/80 px-1.5 py-0.5 font-medium text-[11px] text-[#191817]">
                supabase/migrations/0002_mvp_feed_library_pwa.sql
              </code>{' '}
              in your Supabase SQL Editor to persist bookmarks, followed creators, watch history,
              and 1–10 ratings across devices. Local shelves, episodes, prompt stacks, and
              Continue Watching remain active below.
            </p>
          </div>
        </div>
      )}

      {hydrationNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 py-3 text-xs text-[#3B6E5C]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0">{hydrationNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setHydrationNotice(null)}
            aria-label="Dismiss sync notice"
            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full hover:bg-[#3B6E5C]/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {vaultError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-2xl border border-[#C84B31]/30 bg-[#C84B31]/8 px-4 py-3 text-xs text-[#A63A22]"
        >
          <span>{vaultError}</span>
          <button
            type="button"
            onClick={() => setVaultError(null)}
            aria-label="Dismiss error"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full hover:bg-[#C84B31]/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {!hasAnyVaultData ? (
        <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 sm:p-10 text-center shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
            <Bookmark className="h-5 w-5" />
          </span>
          <div className="space-y-1.5">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              Your Vault is ready for its first save
            </h2>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-[#6E6A63]">
              Explore series to resume episodes, build custom playlists, bookmark prompts, or save
              tool stacks from creators you follow.
            </p>
          </div>
          <Link
            href="/explore"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Explore Series
          </Link>
        </div>
      ) : (
        <>
      {/* Top Shelf: Continue Watching */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-serif text-lg sm:text-xl font-medium tracking-[-0.01em] text-[#191817]">
            Continue Watching
          </h2>
          <span className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
            {continueWatching.length} in queue
          </span>
        </div>

        {continueWatching.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 text-xs text-[#6E6A63]">
            Episodes you watch will appear here with instant resume progress.
          </div>
        ) : (
          <div className="-mx-3 px-3 sm:-mx-5 sm:px-5 md:mx-0 md:px-0 flex items-stretch gap-3.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1">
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
                    <h3 className="font-serif text-[15px] font-medium text-[#191817] leading-snug truncate group-hover:text-[#A63A22] transition-colors">
                      {entry.seriesTitle}
                    </h3>
                    <p className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                      {timeMeta}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Phase 10: Cloud Shelves & Tastemaker Reel Publishing */}
      {isAuthenticated && (
        <section
          data-guide-anchor="vault-shelves"
          className="space-y-2.5 md:space-y-3 rounded-2xl border border-[#E2DFD7] bg-white p-3.5 md:p-5 shadow-[0_4px_18px_rgba(25,24,23,0.04)]"
        >
          <div className="space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
                <h2 className="font-serif text-base sm:text-xl font-medium tracking-[-0.01em] text-[#191817] leading-snug">
                  Shelves &amp; Tastemaker Reels
                </h2>
                <span className="inline-flex shrink-0 items-center rounded-full bg-[#F1EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E] tabular-nums whitespace-nowrap">
                  {shelfCount} {shelfCount === 1 ? 'shelf' : 'shelves'}
                </span>
              </div>

              <Link
                href="/reels"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full whitespace-nowrap"
              >
                <span className="inline-flex h-8 md:h-11 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#F6F4EF] px-3 md:px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors">
                  <Globe className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                  <span>Browse Reels</span>
                </span>
              </Link>
            </div>
            <p className={hasAnyVaultData ? 'hidden md:block text-xs text-[#6E6A63]' : 'text-xs text-[#6E6A63]'}>
              Publish any Vault shelf as a public screening reel with reel notes and a shareable link.
            </p>
          </div>

          {migration0010Required ? (
            isCurator ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3.5 text-xs text-[#191817]">
                <Info className="h-4 w-4 shrink-0 text-[#C84B31] mt-0.5" aria-hidden="true" />
                <div className="min-w-0 space-y-1">
                  <p className="font-semibold text-[#191817]">Local Shelf Mode Active</p>
                  <p className="text-[#6E6A63] leading-relaxed">
                    Your local shelves ({shelves.map((s) => s.name).join(', ') || 'Watch Later'}) remain active on this device. Cross-device Cloud Vault sync and public Tastemaker Reel publishing unlock once Migration 0010 is applied.
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 text-xs text-[#6E6A63] leading-relaxed">
                Your shelves ({shelves.map((s) => s.name).join(', ') || 'Watch Later'}) are currently saved on this device. Public reel publishing is temporarily unavailable.
              </div>
            )
          ) : cloudShelves.length === 0 ? (
            <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 text-xs text-[#6E6A63]">
              Create a shelf with the <span className="font-semibold text-[#191817]">+ Shelf</span> button above to start curating a public Tastemaker Reel.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 min-w-0">
              {cloudShelves.map((shelf) => {
                const isExpanded = editingReelShelfId === shelf.id;
                const draftTagline = taglineDrafts[shelf.id] ?? shelf.tagline;
                const previewSlug =
                  shelf.slug ||
                  slugifyTastemakerReel(shelf.name, shelf.owner_handle ?? 'reel');
                const feedback = reelFeedback[shelf.id];
                const isBusy = savingShelfId === shelf.id;

                return (
                  <div
                    key={shelf.id}
                    className="flex flex-col gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 min-w-0"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                      <div className="min-w-0 space-y-0.5 flex-1">
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <h3 className="font-serif text-base font-medium text-[#191817] truncate">
                            {shelf.name}
                          </h3>
                          {shelf.is_public ? (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                              <Globe className="h-3 w-3" aria-hidden="true" />
                              Public Reel
                            </span>
                          ) : (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#DCD9D0] bg-white px-2.5 py-0.5 text-[10px] font-medium text-[#6E6A63]">
                              <Lock className="h-3 w-3" aria-hidden="true" />
                              Private
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#6E6A63] truncate tabular-nums">
                          {shelf.items.length} {shelf.items.length === 1 ? 'item' : 'items'} · {shelf.clone_count} {shelf.clone_count === 1 ? 'clone' : 'clones'}
                        </p>
                      </div>

                      <button
                        type="button"
                        disabled={isBusy}
                        aria-pressed={shelf.is_public}
                        onClick={() =>
                          void handleUpdateCloudShelf(shelf, {
                            is_public: !shelf.is_public,
                          })
                        }
                        className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
                          shelf.is_public
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C] hover:opacity-90'
                            : 'border-[#191817] bg-[#191817] text-[#FAF9F6] hover:opacity-90'
                        }`}
                      >
                        <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>
                          {shelf.is_public ? 'Public Tastemaker Reel' : 'Publish as Reel'}
                        </span>
                      </button>
                    </div>

                    {/* Slug preview & Share/View actions */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px] min-w-0">
                      <span className="truncate rounded-full border border-[#E2DFD7] bg-white px-3 py-1.5 font-medium text-[#6E6A63]">
                        /reels/{previewSlug}
                      </span>

                      {shelf.is_public && shelf.slug && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleCopyReelLink(shelf.slug!, shelf.id)}
                            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                          >
                            {copiedReelSlug === shelf.slug ? (
                              <>
                                <Check className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                                <span className="text-[#3B6E5C]">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Copy Reel Link</span>
                              </>
                            )}
                          </button>

                          <Link
                            href={`/reels/${encodeURIComponent(shelf.slug)}`}
                            className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-[#E2DFD7] bg-white px-3 text-xs font-medium text-[#A63A22] hover:bg-[#F9ECE8] transition-colors"
                          >
                            <span>View Reel</span>
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          </Link>
                        </>
                      )}

                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setEditingReelShelfId((prev) => (prev === shelf.id ? null : shelf.id))
                        }
                        className="inline-flex min-h-[44px] shrink-0 items-center rounded-full border border-[#E2DFD7] bg-white px-3 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors sm:ml-auto"
                      >
                        {isExpanded ? 'Hide Details' : 'Edit Tagline & Notes'}
                      </button>
                    </div>

                    {isExpanded && (
                      <div className="space-y-3 border-t border-[#E2DFD7] pt-3">
                        <div className="space-y-1.5">
                          <label
                            htmlFor={`reel-tagline-${shelf.id}`}
                            className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]"
                          >
                            Reel Tagline
                          </label>
                          <div className="flex flex-col gap-2 sm:flex-row">
                            <input
                              id={`reel-tagline-${shelf.id}`}
                              type="text"
                              value={draftTagline}
                              maxLength={280}
                              onChange={(e) =>
                                setTaglineDrafts((prev) => ({
                                  ...prev,
                                  [shelf.id]: e.target.value,
                                }))
                              }
                              placeholder="Describe the mood, craft focus, or screening order..."
                              className="min-h-[44px] flex-1 min-w-0 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                void handleUpdateCloudShelf(shelf, {
                                  tagline: draftTagline,
                                })
                              }
                              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
                            >
                              <Save className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>{isBusy ? 'Saving...' : 'Save Tagline'}</span>
                            </button>
                          </div>
                        </div>

                        {shelf.items.length > 0 && (
                          <div className="space-y-2">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                              Reel Notes
                            </p>
                            <div className="space-y-2">
                              {shelf.items.map((item) => {
                                const noteKey = `${shelf.id}:${item.series_id}`;
                                const draftNote = noteDrafts[noteKey] ?? item.curator_note;
                                const isSavingNote = savingNoteKey === noteKey;
                                return (
                                  <div
                                    key={item.id}
                                    className="space-y-1.5 rounded-xl border border-[#E2DFD7] bg-white p-3 min-w-0"
                                  >
                                    <p className="text-xs font-semibold text-[#191817] truncate">
                                      {item.series_title || 'Saved Series'}
                                    </p>
                                    <div className="flex flex-col gap-2 sm:flex-row">
                                      <input
                                        type="text"
                                        value={draftNote}
                                        maxLength={500}
                                        onChange={(e) =>
                                          setNoteDrafts((prev) => ({
                                            ...prev,
                                            [noteKey]: e.target.value,
                                          }))
                                        }
                                        placeholder="Add a reel note on pacing, seeds, or sound..."
                                        aria-label={`Reel note for ${item.series_title || 'series'}`}
                                        className="min-h-[44px] flex-1 min-w-0 rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                                      />
                                      <button
                                        type="button"
                                        disabled={isSavingNote}
                                        onClick={() => void handleSaveItemCuratorNote(shelf, item)}
                                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] disabled:opacity-50"
                                      >
                                        {isSavingNote ? 'Saving...' : 'Save Note'}
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] text-[#3B6E5C]">
                            {feedback ?? ''}
                          </span>
                          <button
                            type="button"
                            disabled={deletingCloudShelfId === shelf.id}
                            onClick={() => void handleDeleteCloudShelf(shelf.id)}
                            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-white px-3.5 text-xs font-medium text-[#A63A22] hover:bg-[#F9ECE8] disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {deletingCloudShelfId === shelf.id
                                ? 'Deleting...'
                                : 'Delete Cloud Shelf'}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    {!isExpanded && feedback && (
                      <p className="text-[11px] font-medium text-[#3B6E5C]">{feedback}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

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
                { key: 'prompts', label: `Prompt Bookmarks (${counts.prompts})` },
                { key: 'stacks', label: `Saved Tool Stacks (${savedStacks.length})` },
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
                  className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center border-b-2 text-xs transition-colors ${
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

          {/* Tier 2: Custom Shelves & Genre Chips (hidden on Saved Tool Stacks tab) */}
          {activeTypeTab !== 'stacks' && (
          <>
          <div className="-mx-3 px-3 sm:-mx-5 sm:px-5 md:mx-0 md:px-0 flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              aria-pressed={allShelvesActive}
              onClick={() => {
                setActiveShelfId(null);
                setActiveGenre(null);
                setUnwatchedOnly(false);
              }}
              className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full px-3.5 text-xs font-medium transition-colors ${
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
                    className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full px-3.5 text-xs font-medium transition-colors ${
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
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#A63A22] hover:bg-[#C84B31]/8"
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
                  className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full px-3.5 text-xs font-medium transition-colors ${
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
              className={`inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full px-3.5 text-xs font-medium transition-colors ${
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
                className="min-h-[44px] rounded-full bg-transparent px-2.5 text-base sm:text-xs font-medium text-[#6E6A63] hover:text-[#191817] focus:outline-none cursor-pointer"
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
          </>
          )}
        </div>

        {/* Saved Tool Stacks Tab Panel */}
        {activeTypeTab === 'stacks' ? (
          <div className="space-y-4">
            {isCurator && migration0010Required && (
              <div className="flex items-start gap-2.5 rounded-2xl border border-[#DCD9D0] bg-[#ECE9E1] p-4 text-xs text-[#191817]">
                <Info className="h-4 w-4 shrink-0 text-[#C84B31] mt-0.5" aria-hidden="true" />
                <p className="text-[#57534E]">
                  Cross-device Saved Tool Stacks activate once Migration 0010 is applied. Your local Prompt Bookmarks remain available in the Prompt Bookmarks tab.
                </p>
              </div>
            )}

            {savedStacks.length === 0 ? (
              <div className="rounded-2xl border border-[#E2DFD7] bg-white p-8 text-center space-y-3">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
                  <Layers className="h-5 w-5" aria-hidden="true" />
                </span>
                <div className="space-y-1">
                  <p className="font-serif text-lg font-medium text-[#191817]">
                    No saved tool stacks yet
                  </p>
                  <p className="mx-auto max-w-md text-xs text-[#6E6A63]">
                    When watching any series, save its Show Bible tool stack to revisit the creator&apos;s production blueprint here.
                  </p>
                </div>
                <Link
                  href="/explore"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  Explore Series
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 min-w-0">
                {savedStacks.map((stack) => (
                  <article
                    key={stack.id}
                    className="flex flex-col justify-between gap-3.5 rounded-2xl border border-[#E2DFD7] bg-white p-4 shadow-[0_4px_16px_rgba(25,24,23,0.05)] min-w-0"
                  >
                    <div className="space-y-2.5 min-w-0">
                      <div className="flex items-start justify-between gap-2 min-w-0">
                        <Link
                          href={`/series/${encodeURIComponent(stack.series_slug)}#show-bible`}
                          className="min-w-0 flex-1 group"
                        >
                          <h3 className="font-serif text-lg font-medium leading-snug text-[#191817] group-hover:text-[#A63A22] transition-colors line-clamp-2">
                            {stack.series_title}
                          </h3>
                        </Link>
                        <Sparkles
                          className="h-4 w-4 shrink-0 text-[#C84B31] mt-1"
                          aria-hidden="true"
                        />
                      </div>

                      <p className="text-xs font-medium text-[#6E6A63] truncate">
                        @{stack.creator_handle}
                      </p>

                      {stack.tool_names.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {stack.tool_names.map((tool) => (
                            <span
                              key={tool}
                              className="rounded-full bg-[#ECE9E1] px-2.5 py-1 text-[11px] font-medium text-[#191817]"
                            >
                              {tool}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#6E6A63]">
                          Show Bible Blueprint saved to your Vault.
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#E2DFD7] pt-3">
                      <Link
                        href={`/series/${encodeURIComponent(stack.series_slug)}#show-bible`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                      >
                        <span>Open Stack</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>

                      <button
                        type="button"
                        disabled={removingStackId === stack.id}
                        onClick={() => void handleRemoveSavedStack(stack.id)}
                        aria-label={`Remove saved tool stack for ${stack.series_title}`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs font-medium text-[#A63A22] hover:bg-[#F9ECE8] transition-colors disabled:opacity-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{removingStackId === stack.id ? 'Removing...' : 'Remove'}</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : (
        /* Empty filtered state */
        filteredAndSortedItems.length === 0 ? (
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
                href="/explore"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Explore Series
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
                        <h3 className="font-serif text-[16px] font-medium leading-snug text-[#191817] group-hover:text-[#A63A22] transition-colors">
                          {item.title}
                        </h3>
                        <p className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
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
                        <h3 className="font-serif text-[16px] font-medium leading-snug text-[#191817] group-hover:text-[#A63A22] transition-colors">
                          {item.title}
                        </h3>
                        <p className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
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
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#57534E]">
                          <Sparkles className="h-3 w-3 text-[#C84B31]" />
                          <span className="tabular-nums">{item.shotTimestamp}</span>
                        </div>
                        <h3 className="text-xs font-semibold text-[#191817] group-hover:text-[#A63A22] transition-colors">
                          {item.title}
                        </h3>
                        <p className="text-[11px] text-[#57534E] line-clamp-2">
                          {item.positivePrompt}
                        </p>
                        <p className="text-[11px] font-medium text-[#191817] tabular-nums">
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
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#57534E] hover:bg-white hover:text-[#191817] transition-colors"
                      >
                        <FolderPlus className="h-4 w-4" />
                      </button>

                      {item.source === 'local' && item.localStack ? (
                        <button
                          type="button"
                          onClick={() => handleRemoveLocalPrompt(item.localStack!)}
                          aria-label={`Remove prompt stack ${item.title}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#57534E] hover:bg-white hover:text-[#A63A22] transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : (
                        <Link
                          href={item.href}
                          className="inline-flex min-h-[44px] items-center px-2.5 text-[11px] font-medium text-[#191817] hover:text-[#A63A22]"
                        >
                          Blueprint →
                        </Link>
                      )}
                    </div>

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
                      <h3 className="font-serif text-base font-medium text-[#191817] truncate group-hover:text-[#A63A22] transition-colors">
                        {item.creator.display_name}
                      </h3>
                      <p className="text-[11px] font-medium text-[#6E6A63] truncate tabular-nums">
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
                      className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:bg-[#C84B31]/8 hover:text-[#A63A22] transition-colors disabled:opacity-50"
                    >
                      <UserMinus className="h-4 w-4" />
                    </button>
                  </div>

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
                        <h3 className="font-serif text-[15px] font-medium text-[#191817] truncate group-hover:text-[#A63A22] transition-colors">
                          {item.title}
                        </h3>
                        <p className={`text-[11px] font-medium truncate tabular-nums ${isPrompt ? 'text-[#57534E]' : 'text-[#6E6A63]'}`}>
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
                        className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full hover:bg-[#ECE9E1] hover:text-[#191817] ${isPrompt ? 'text-[#57534E]' : 'text-[#6E6A63]'}`}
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
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#57534E] hover:text-[#A63A22]"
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
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full text-[#6E6A63] hover:text-[#A63A22] disabled:opacity-50"
                        >
                          <UserMinus className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        ))}
      </section>

      {/* Secondary Strip: User's 1-10 Star Ratings (preserved cleanly in Warm Gallery) */}
      {data.ratedShows.length > 0 && (
        <section className="space-y-3 pt-2 border-t border-[#E2DFD7]">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-serif text-base sm:text-lg font-medium text-[#191817]">
              Rated by You
            </h2>
            <span className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
              {data.ratedShows.length} rated
            </span>
          </div>

          <div className="-mx-3 px-3 sm:-mx-5 sm:px-5 md:mx-0 md:px-0 flex gap-3.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1">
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
                    <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-[#191817]/90 px-2.5 py-0.5 text-[11px] font-medium text-[#FAF9F6] tabular-nums">
                      <Star className="h-3 w-3 text-[#C84B31] fill-[#C84B31]" />
                      {userRating}/10
                    </span>
                  </div>
                  <div className="p-2.5 space-y-0.5">
                    <h3 className="font-serif text-sm font-medium text-[#191817] truncate group-hover:text-[#A63A22]">
                      {series.title}
                    </h3>
                    <p className="text-[11px] text-[#6E6A63] truncate">
                      @{creator.handle}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}
        </>
      )}

      {/* Shelf Assignment Dialog: Mobile bottom sheet / sm+ floating popover dialog */}
      {openShelfTrayKey && (
        <div
          onClick={() => setOpenShelfTrayKey(null)}
          className="fixed inset-0 z-[60] flex items-end justify-center bg-[#191817]/40 backdrop-blur-[1px] sm:items-center sm:p-4"
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="vault-shelf-picker-title"
            onClick={(e) => e.stopPropagation()}
            className="fixed inset-x-0 bottom-0 z-[60] w-full rounded-t-2xl border-t border-[#E2DFD7] bg-[#F6F4EF] p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgba(25,24,23,0.18)] space-y-4 sm:static sm:max-w-sm sm:rounded-2xl sm:border sm:p-5 sm:pb-5 sm:shadow-[0_18px_50px_rgba(25,24,23,0.22)]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <h2
                  id="vault-shelf-picker-title"
                  className="font-serif text-lg font-medium text-[#191817]"
                >
                  Save to Shelf
                </h2>
                {activeShelfTrayItem && (
                  <p className="text-xs text-[#6E6A63] truncate">
                    {activeShelfTrayItem.title}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setOpenShelfTrayKey(null)}
                aria-label="Close shelf picker"
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#6E6A63] hover:text-[#191817] transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2 max-h-[50vh] overflow-y-auto">
              {shelves.map((shelf) => {
                const assigned = shelf.itemKeys.includes(openShelfTrayKey);
                return (
                  <button
                    key={shelf.id}
                    type="button"
                    aria-pressed={assigned}
                    onClick={() => void handleToggleItemShelf(shelf.id, openShelfTrayKey)}
                    className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-4 text-xs font-medium transition-colors ${
                      assigned
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                        : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    {assigned && <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                    <span>{shelf.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex justify-end border-t border-[#E2DFD7] pt-3">
              <button
                type="button"
                onClick={() => setOpenShelfTrayKey(null)}
                className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
