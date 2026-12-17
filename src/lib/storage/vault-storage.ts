'use client';

import type { AspectRatio } from '@/lib/types/database.types';

export interface SavedEpisodeItem {
  episodeId: string;
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  creatorHandle: string;
  episodeNumber: number;
  title: string;
  aspectRatio: AspectRatio;
  durationSeconds: number;
  thumbnailUrl: string | null;
  genreTags: string[];
  savedAt: string;
}

export interface SavedPromptStackItem {
  id: string;
  seriesId: string;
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
}

export interface VaultShelf {
  id: string;
  name: string;
  itemKeys: string[];
  createdAt: string;
}

export type EndorsementKind = 'consistency' | 'lore' | 'sound';

const EPISODES_KEY = 'fableforge_vault_episodes_v1';
const PROMPTS_KEY = 'fableforge_vault_prompts_v1';
const SHELVES_KEY = 'fableforge_vault_shelves_v1';
const ENDORSEMENTS_KEY = 'fableforge_series_endorsements_v1';

const DEFAULT_SHELF_ID = 'watch-after-shift';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function readSavedEpisodes(): SavedEpisodeItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(EPISODES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedEpisodeItem =>
        isRecord(item) &&
        typeof item.episodeId === 'string' &&
        typeof item.seriesSlug === 'string'
    );
  } catch (err) {
    console.warn('[vault-storage] failed reading saved episodes:', err);
    return [];
  }
}

export function isEpisodeSaved(episodeId: string): boolean {
  return readSavedEpisodes().some((item) => item.episodeId === episodeId);
}

export function toggleSavedEpisode(item: SavedEpisodeItem): {
  saved: boolean;
  items: SavedEpisodeItem[];
} {
  if (typeof window === 'undefined') return { saved: false, items: [] };
  const current = readSavedEpisodes();
  const exists = current.some((entry) => entry.episodeId === item.episodeId);
  const next = exists
    ? current.filter((entry) => entry.episodeId !== item.episodeId)
    : [item, ...current];

  try {
    window.localStorage.setItem(EPISODES_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[vault-storage] failed saving episodes:', err);
  }
  return { saved: !exists, items: next };
}

export function readSavedPromptStacks(): SavedPromptStackItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PROMPTS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedPromptStackItem =>
        isRecord(item) &&
        typeof item.id === 'string' &&
        typeof item.seriesSlug === 'string'
    );
  } catch (err) {
    console.warn('[vault-storage] failed reading saved prompt stacks:', err);
    return [];
  }
}

export function isPromptStackSaved(id: string): boolean {
  return readSavedPromptStacks().some((item) => item.id === id);
}

export function toggleSavedPromptStack(item: SavedPromptStackItem): {
  saved: boolean;
  items: SavedPromptStackItem[];
} {
  if (typeof window === 'undefined') return { saved: false, items: [] };
  const current = readSavedPromptStacks();
  const exists = current.some((entry) => entry.id === item.id);
  const next = exists
    ? current.filter((entry) => entry.id !== item.id)
    : [item, ...current];

  try {
    window.localStorage.setItem(PROMPTS_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[vault-storage] failed saving prompt stacks:', err);
  }
  return { saved: !exists, items: next };
}

function getDefaultShelves(): VaultShelf[] {
  return [
    {
      id: DEFAULT_SHELF_ID,
      name: 'Watch After Shift',
      itemKeys: [],
      createdAt: new Date(0).toISOString(),
    },
  ];
}

export function readVaultShelves(): VaultShelf[] {
  if (typeof window === 'undefined') return getDefaultShelves();
  try {
    const raw = window.localStorage.getItem(SHELVES_KEY);
    if (!raw) {
      const defaults = getDefaultShelves();
      window.localStorage.setItem(SHELVES_KEY, JSON.stringify(defaults));
      return defaults;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const defaults = getDefaultShelves();
      window.localStorage.setItem(SHELVES_KEY, JSON.stringify(defaults));
      return defaults;
    }
    return parsed.filter(
      (shelf): shelf is VaultShelf =>
        isRecord(shelf) &&
        typeof shelf.id === 'string' &&
        typeof shelf.name === 'string' &&
        Array.isArray(shelf.itemKeys)
    );
  } catch (err) {
    console.warn('[vault-storage] failed reading shelves:', err);
    return getDefaultShelves();
  }
}

export function createVaultShelf(name: string): VaultShelf[] {
  if (typeof window === 'undefined') return getDefaultShelves();
  const cleanName = name.trim().slice(0, 42);
  const current = readVaultShelves();
  if (!cleanName) return current;

  const baseId = cleanName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `shelf-${Date.now()}`;
  const uniqueId = current.some((s) => s.id === baseId) ? `${baseId}-${Date.now().toString(36)}` : baseId;

  const next: VaultShelf[] = [
    ...current,
    {
      id: uniqueId,
      name: cleanName,
      itemKeys: [],
      createdAt: new Date().toISOString(),
    },
  ];
  try {
    window.localStorage.setItem(SHELVES_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[vault-storage] failed creating shelf:', err);
  }
  return next;
}

export function toggleItemInShelf(shelfId: string, itemKey: string): VaultShelf[] {
  if (typeof window === 'undefined') return getDefaultShelves();
  const current = readVaultShelves();
  const next = current.map((shelf) => {
    if (shelf.id !== shelfId) return shelf;
    const exists = shelf.itemKeys.includes(itemKey);
    return {
      ...shelf,
      itemKeys: exists
        ? shelf.itemKeys.filter((k) => k !== itemKey)
        : [...shelf.itemKeys, itemKey],
    };
  });

  try {
    window.localStorage.setItem(SHELVES_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[vault-storage] failed updating shelf items:', err);
  }
  return next;
}

export function deleteVaultShelf(shelfId: string): VaultShelf[] {
  if (typeof window === 'undefined') return getDefaultShelves();
  const current = readVaultShelves();
  const next = current.filter((shelf) => shelf.id !== shelfId);
  try {
    window.localStorage.setItem(SHELVES_KEY, JSON.stringify(next));
  } catch (err) {
    console.warn('[vault-storage] failed deleting shelf:', err);
  }
  return next;
}

export function readEndorsements(seriesId: string): Record<EndorsementKind, boolean> {
  const empty: Record<EndorsementKind, boolean> = {
    consistency: false,
    lore: false,
    sound: false,
  };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(ENDORSEMENTS_KEY);
    if (!raw) return empty;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !isRecord(parsed[seriesId])) return empty;
    const entry = parsed[seriesId] as Record<string, unknown>;
    return {
      consistency: Boolean(entry.consistency),
      lore: Boolean(entry.lore),
      sound: Boolean(entry.sound),
    };
  } catch (err) {
    console.warn('[vault-storage] failed reading endorsements:', err);
    return empty;
  }
}

export function toggleEndorsement(
  seriesId: string,
  kind: EndorsementKind
): Record<EndorsementKind, boolean> {
  const currentForSeries = readEndorsements(seriesId);
  const nextForSeries: Record<EndorsementKind, boolean> = {
    ...currentForSeries,
    [kind]: !currentForSeries[kind],
  };

  if (typeof window === 'undefined') return nextForSeries;

  try {
    const raw = window.localStorage.getItem(ENDORSEMENTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    const store = isRecord(parsed) ? { ...parsed } : {};
    store[seriesId] = nextForSeries;
    window.localStorage.setItem(ENDORSEMENTS_KEY, JSON.stringify(store));
  } catch (err) {
    console.warn('[vault-storage] failed saving endorsements:', err);
  }

  return nextForSeries;
}
