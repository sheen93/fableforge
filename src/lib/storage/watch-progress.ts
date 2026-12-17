'use client';

import type { LocalWatchProgressEntry } from '@/lib/types/database.types';

const STORAGE_KEY = 'fableforge_watch_progress_v1';
const MAX_LOCAL_ITEMS = 30;

export function readLocalWatchProgress(): LocalWatchProgressEntry[] {
  if (typeof window === 'undefined') return [];

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LocalWatchProgressEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as LocalWatchProgressEntry).seriesId === 'string' &&
        typeof (item as LocalWatchProgressEntry).seriesSlug === 'string' &&
        typeof (item as LocalWatchProgressEntry).episodeId === 'string'
    );
  } catch (err) {
    console.warn('[watch-progress] unable to parse localStorage:', err);
    return [];
  }
}

export function saveLocalWatchProgress(entry: LocalWatchProgressEntry): void {
  if (typeof window === 'undefined') return;

  try {
    const existing = readLocalWatchProgress().filter((item) => item.seriesId !== entry.seriesId);
    const updated = [entry, ...existing].slice(0, MAX_LOCAL_ITEMS);
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.warn('[watch-progress] unable to persist to localStorage:', err);
  }
}

export async function recordWatchProgress(
  entry: LocalWatchProgressEntry,
  isAuthenticated: boolean
): Promise<void> {
  saveLocalWatchProgress(entry);

  if (!isAuthenticated) return;

  try {
    const response = await fetch('/api/progress', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seriesId: entry.seriesId,
        episodeId: entry.episodeId,
        lastPositionSeconds: Math.max(0, Math.floor(entry.lastPositionSeconds)),
      }),
    });

    if (!response.ok) {
      const payload = (await response.json().catch(() => ({}))) as { error?: string };
      console.warn('[watch-progress] server sync skipped:', payload.error ?? response.statusText);
    }
  } catch (err) {
    console.warn('[watch-progress] non-fatal server sync failure:', err);
  }
}
