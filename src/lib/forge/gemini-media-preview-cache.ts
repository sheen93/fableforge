import {
  buildGeminiInteractionUri,
  isGeminiMediaProxyUri,
  isValidPosterDataUrl,
  MAX_PERSISTED_POSTER_CHARS,
  tryValidateGeminiInteractionUri,
  tryValidateGeminiMediaDownloadUri,
} from '@/lib/forge/gemini-omni-protocol';
import { isUnexpiredR2PresignedUrl } from '@/lib/forge/r2-vault-contract';
import { getByokHeaderForProvider } from '@/lib/storage/byok-vault';
import type {
  ForgeShotTake,
  OdinTakeStatus,
} from '@/lib/types/phase6-odin-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const MAX_MEDIA_CACHE_ENTRIES = 12;
const MAX_POSTER_CACHE_ENTRIES = 24;
const MAX_POSTER_DATA_URL_CHARS = MAX_PERSISTED_POSTER_CHARS;
const POSTER_STORAGE_KEY = 'fableforge:take-posters:v2';
const LEGACY_POSTER_SESSION_KEY = 'fableforge:take-posters:v1';
const POSTER_TIMEOUT_MS = 6_000;
const MEDIA_FETCH_TIMEOUT_MS = 45_000;
const TAKE_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TakeMediaSelectorInput = Pick<
  ForgeShotTake,
  'id' | 'status' | 'is_winning_take' | 'take_number' | 'created_at' | 'updated_at'
>;

export type TakeProxyKeyInput = Partial<
  Pick<
    ForgeShotTake,
    | 'id'
    | 'series_id'
    | 'preview_video_url'
    | 'provider_job_id'
    | 'provider_status_url'
    | 'platform_slug'
    | 'execution_mode'
    | 'billing_mode'
    | 'dialect_payload'
    | 'r2PlaybackUrl'
    | 'storage_status'
  >
>;

export interface ResolvedTakeProxyRequest {
  cacheKey: string;
  mediaUri: string | null;
  interactionId: string | null;
}

export interface CachedGeminiMediaEntry {
  cacheKey: string;
  objectUrl: string;
  blob: Blob;
  mimeType: string;
  posterDataUrl: string | null;
  refCount: number;
  lastUsedAt: number;
}

export interface AcquireGeminiMediaParams {
  cacheKey: string;
  mediaUri?: string | null;
  interactionId?: string | null;
  takeId?: string | null;
  seriesId?: string | null;
  apiKey?: string | null;
  forceRefresh?: boolean;
}

export function getTakeLifecyclePriority(
  status: OdinTakeStatus,
  isWinning = false
): number {
  if (isWinning) return 100;
  switch (status) {
    case 'succeeded':
      return 80;
    case 'rendering':
      return 60;
    case 'queued':
      return 50;
    case 'awaiting_external':
      return 30;
    case 'failed':
    default:
      return 10;
  }
}

export function mergeShotTakesWithPriority(
  serverTakes: ReadonlyArray<ForgeShotTake>,
  localTakes: ReadonlyArray<ForgeShotTake>
): ForgeShotTake[] {
  const byLogicalKey = new Map<string, ForgeShotTake>();
  const serverByLogicalKey = new Map<string, ForgeShotTake>();
  const keyByTakeId = new Map<string, string>();

  const sanitizePresignedR2Url = (
    rawUrl: string | null | undefined
  ): string | null => {
    const trimmed = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!trimmed) return null;
    return isUnexpiredR2PresignedUrl(trimmed) ? trimmed : null;
  };

  const buildLogicalKey = (take: ForgeShotTake): string => {
    const jobId = take.provider_job_id?.trim() ?? '';
    if (jobId) {
      return `job:${take.shot_card_id ?? 'unassigned'}::${jobId}`;
    }
    return `id:${take.id}`;
  };

  const mergeOne = (incoming: ForgeShotTake, isServer: boolean) => {
    const logicalKey = keyByTakeId.get(incoming.id) ?? buildLogicalKey(incoming);
    if (isServer) {
      serverByLogicalKey.set(logicalKey, incoming);
    }

    const sanitizedIncoming: ForgeShotTake = {
      ...incoming,
      ...(incoming.r2PlaybackUrl !== undefined
        ? { r2PlaybackUrl: sanitizePresignedR2Url(incoming.r2PlaybackUrl) }
        : {}),
      ...(incoming.r2DownloadUrl !== undefined
        ? { r2DownloadUrl: sanitizePresignedR2Url(incoming.r2DownloadUrl) }
        : {}),
    };

    const existing = byLogicalKey.get(logicalKey);
    if (!existing) {
      byLogicalKey.set(logicalKey, sanitizedIncoming);
      keyByTakeId.set(sanitizedIncoming.id, logicalKey);
      return;
    }

    const existingPriority = getTakeLifecyclePriority(
      existing.status,
      existing.is_winning_take
    );
    const incomingPriority = getTakeLifecyclePriority(
      sanitizedIncoming.status,
      sanitizedIncoming.is_winning_take
    );

    const existingIsServerUuid = TAKE_UUID_RE.test(existing.id);
    const incomingIsServerUuid = TAKE_UUID_RE.test(sanitizedIncoming.id);

    let winner: ForgeShotTake;
    let loser: ForgeShotTake;

    if (incomingPriority > existingPriority) {
      winner = sanitizedIncoming;
      loser = existing;
    } else if (existingPriority > incomingPriority) {
      winner = existing;
      loser = sanitizedIncoming;
    } else if (incomingIsServerUuid && !existingIsServerUuid) {
      winner = sanitizedIncoming;
      loser = existing;
    } else if (existingIsServerUuid && !incomingIsServerUuid) {
      winner = existing;
      loser = sanitizedIncoming;
    } else if (sanitizedIncoming.updated_at > existing.updated_at) {
      winner = sanitizedIncoming;
      loser = existing;
    } else {
      winner = existing;
      loser = sanitizedIncoming;
    }

    const canonicalId =
      TAKE_UUID_RE.test(winner.id)
        ? winner.id
        : TAKE_UUID_RE.test(loser.id)
          ? loser.id
          : winner.id;

    const winnerPoster = winner.dialect_payload?.posterDataUrl;
    const loserPoster = loser.dialect_payload?.posterDataUrl;
    const mergedDialect =
      !isValidPosterDataUrl(winnerPoster) && isValidPosterDataUrl(loserPoster)
        ? { ...winner.dialect_payload, posterDataUrl: loserPoster }
        : winner.dialect_payload;

    const serverRef = serverByLogicalKey.get(logicalKey);
    const mergedStorageStatus =
      winner.storage_status && winner.storage_status !== 'provider_ephemeral'
        ? winner.storage_status
        : loser.storage_status ?? winner.storage_status;
    const mergedR2ObjectKey =
      mergedStorageStatus === 'r2_deleted'
        ? null
        : winner.r2_object_key ?? loser.r2_object_key ?? null;
    const mergedR2SizeBytes =
      mergedStorageStatus === 'r2_deleted'
        ? null
        : winner.r2_size_bytes ?? loser.r2_size_bytes ?? null;
    const mergedR2Sha256 =
      mergedStorageStatus === 'r2_deleted'
        ? null
        : winner.r2_sha256 ?? loser.r2_sha256 ?? null;
    const mergedR2SyncedAt =
      mergedStorageStatus === 'r2_deleted'
        ? null
        : winner.r2_synced_at ?? loser.r2_synced_at ?? null;
    const mergedIsPinned =
      typeof winner.is_pinned === 'boolean'
        ? winner.is_pinned
        : typeof loser.is_pinned === 'boolean'
          ? loser.is_pinned
          : false;

    const winnerKey = (winner.r2_object_key ?? '').trim();
    const loserKey = (loser.r2_object_key ?? '').trim();
    const serverKey = (serverRef?.r2_object_key ?? '').trim();
    const serverUrlApplies =
      serverRef !== undefined &&
      !(
        Boolean(winnerKey) &&
        winnerKey !== serverKey &&
        winner.updated_at > serverRef.updated_at
      );
    const loserUrlApplies = !(Boolean(winnerKey) && Boolean(loserKey) && winnerKey !== loserKey);

    const mergedR2PlaybackUrl =
      mergedStorageStatus === 'r2_deleted'
        ? null
        : (serverUrlApplies ? sanitizePresignedR2Url(serverRef?.r2PlaybackUrl) : null) ??
          sanitizePresignedR2Url(winner.r2PlaybackUrl) ??
          (loserUrlApplies ? sanitizePresignedR2Url(loser.r2PlaybackUrl) : null);
    const mergedR2DownloadUrl =
      mergedStorageStatus === 'r2_deleted'
        ? null
        : (serverUrlApplies ? sanitizePresignedR2Url(serverRef?.r2DownloadUrl) : null) ??
          sanitizePresignedR2Url(winner.r2DownloadUrl) ??
          (loserUrlApplies ? sanitizePresignedR2Url(loser.r2DownloadUrl) : null);

    const merged: ForgeShotTake = {
      ...winner,
      id: canonicalId,
      preview_video_url: winner.preview_video_url ?? loser.preview_video_url,
      preview_expires_at: winner.preview_expires_at ?? loser.preview_expires_at,
      provider_status_url: winner.provider_status_url ?? loser.provider_status_url,
      dialect_payload: mergedDialect,
      is_winning_take: winner.is_winning_take || loser.is_winning_take,
      r2_object_key: mergedR2ObjectKey,
      r2_size_bytes: mergedR2SizeBytes,
      r2_sha256: mergedR2Sha256,
      r2_synced_at: mergedR2SyncedAt,
      is_pinned: mergedIsPinned,
      ...(mergedStorageStatus !== undefined ? { storage_status: mergedStorageStatus } : {}),
      r2PlaybackUrl: mergedR2PlaybackUrl,
      r2DownloadUrl: mergedR2DownloadUrl,
    };

    byLogicalKey.set(logicalKey, merged);
    keyByTakeId.set(existing.id, logicalKey);
    keyByTakeId.set(sanitizedIncoming.id, logicalKey);
    keyByTakeId.set(canonicalId, logicalKey);
  };

  for (const take of serverTakes) {
    mergeOne(take, true);
  }
  for (const take of localTakes) {
    mergeOne(take, false);
  }

  return Array.from(byLogicalKey.values()).sort(
    (a, b) =>
      b.take_number - a.take_number ||
      b.updated_at.localeCompare(a.updated_at) ||
      b.created_at.localeCompare(a.created_at)
  );
}

export function findRecoverableGeminiTake(
  takes: ReadonlyArray<ForgeShotTake>
): ForgeShotTake | null {
  const succeeded = selectPrimaryTakeForShot(takes);
  if (succeeded) return succeeded;

  const candidates = takes.filter((take) => Boolean(resolveTakeProxyRequest(take)));
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const prioDiff =
      getTakeLifecyclePriority(b.status, b.is_winning_take) -
      getTakeLifecyclePriority(a.status, a.is_winning_take);
    if (prioDiff !== 0) return prioDiff;
    return (
      b.take_number - a.take_number ||
      b.updated_at.localeCompare(a.updated_at) ||
      b.created_at.localeCompare(a.created_at)
    );
  });

  return candidates[0] ?? null;
}

export function selectPrimaryTakeForShot<T extends TakeMediaSelectorInput>(
  takes: ReadonlyArray<T>
): T | null {
  const succeeded = takes.filter((take) => take.status === 'succeeded');
  if (succeeded.length === 0) return null;

  const sorted = [...succeeded].sort(
    (a, b) =>
      b.take_number - a.take_number ||
      b.updated_at.localeCompare(a.updated_at) ||
      b.created_at.localeCompare(a.created_at)
  );

  return sorted.find((take) => take.is_winning_take) ?? sorted[0] ?? null;
}

export function resolveTakeProxyRequest(
  take: TakeProxyKeyInput | null | undefined
): ResolvedTakeProxyRequest | null {
  if (!take) return null;

  const r2Url = take.r2PlaybackUrl?.trim() ?? '';
  if (r2Url && isUnexpiredR2PresignedUrl(r2Url)) {
    return null;
  }

  const dialect = take.dialect_payload;
  const interactionId =
    (dialect?.interactionId ?? take.provider_job_id ?? '').trim() || null;

  const previewUrl = take.preview_video_url?.trim() ?? '';
  if (previewUrl) {
    const validFile = tryValidateGeminiMediaDownloadUri(previewUrl);
    if (validFile) {
      return {
        cacheKey: validFile,
        mediaUri: validFile,
        interactionId,
      };
    }
    const validInteraction = tryValidateGeminiInteractionUri(previewUrl);
    if (validInteraction) {
      return {
        cacheKey: validInteraction,
        mediaUri: validInteraction,
        interactionId,
      };
    }
    if (isSafeExternalHttpUrl(previewUrl) && dialect?.requiresMediaProxy !== 'true') {
      return null;
    }
  }

  const statusUrl = take.provider_status_url?.trim() ?? '';
  if (statusUrl) {
    const validInteraction = tryValidateGeminiInteractionUri(statusUrl);
    if (validInteraction) {
      return {
        cacheKey: validInteraction,
        mediaUri: validInteraction,
        interactionId,
      };
    }
    const validFile = tryValidateGeminiMediaDownloadUri(statusUrl);
    if (validFile) {
      return {
        cacheKey: validFile,
        mediaUri: validFile,
        interactionId,
      };
    }
  }

  const isGeminiIdentity =
    dialect?.byokProvider === 'gemini_veo' ||
    dialect?.byok_provider === 'gemini_veo' ||
    dialect?.requiresMediaProxy === 'true' ||
    (take.platform_slug === 'veo' && take.execution_mode === 'byok_api') ||
    (take.billing_mode === 'spark_credits' && take.platform_slug === 'veo') ||
    Boolean(interactionId && interactionId.startsWith('v1_'));

  if (isGeminiIdentity && interactionId) {
    const builtUri = buildGeminiInteractionUri(interactionId);
    if (builtUri) {
      return {
        cacheKey: builtUri,
        mediaUri: builtUri,
        interactionId,
      };
    }
  }

  return null;
}

export function resolveTakeProxyCacheKey(
  take: TakeProxyKeyInput | null | undefined
): string | null {
  return resolveTakeProxyRequest(take)?.cacheKey ?? null;
}

export function isDirectPlayableTakeVideoUrl(
  take:
    | (Partial<Pick<ForgeShotTake, 'preview_video_url' | 'dialect_payload'>> & {
        r2PlaybackUrl?: string | null;
      })
    | null
    | undefined
): string | null {
  const r2Url = take?.r2PlaybackUrl?.trim() ?? '';
  if (r2Url && isUnexpiredR2PresignedUrl(r2Url)) {
    return r2Url;
  }
  const url = take?.preview_video_url?.trim() ?? '';
  if (!url) return null;
  if (isGeminiMediaProxyUri(url)) return null;
  if (take?.dialect_payload?.requiresMediaProxy === 'true') return null;
  if (take?.dialect_payload?.previewMediaKind === 'image') return null;
  if (/\.(png|jpe?g|webp|gif)(\?|$)/i.test(url)) return null;
  return isSafeExternalHttpUrl(url) ? url : null;
}

// ---------------------------------------------------------------------------
// Deduplicated In-Memory Blob & Object URL Cache (LRU max 12 entries)
// ---------------------------------------------------------------------------

const mediaCache = new Map<string, CachedGeminiMediaEntry>();
const inFlightFetches = new Map<string, Promise<CachedGeminiMediaEntry>>();

function evictExcessEntries(): void {
  if (mediaCache.size <= MAX_MEDIA_CACHE_ENTRIES) return;

  const evictable = Array.from(mediaCache.values())
    .filter((entry) => entry.refCount <= 0)
    .sort((a, b) => a.lastUsedAt - b.lastUsedAt);

  for (const candidate of evictable) {
    if (mediaCache.size <= MAX_MEDIA_CACHE_ENTRIES) break;
    URL.revokeObjectURL(candidate.objectUrl);
    mediaCache.delete(candidate.cacheKey);
  }
}

export function getCachedGeminiMediaPreview(
  cacheKey: string
): CachedGeminiMediaEntry | null {
  const entry = mediaCache.get(cacheKey);
  if (!entry) return null;
  entry.lastUsedAt = Date.now();
  return entry;
}

export function registerCachedGeminiMediaBlob(params: {
  cacheKey: string;
  blob: Blob;
  mimeType?: string;
}): CachedGeminiMediaEntry {
  const existing = mediaCache.get(params.cacheKey);
  if (existing) {
    existing.lastUsedAt = Date.now();
    existing.refCount += 1;
    return existing;
  }

  const normalizedMime =
    params.mimeType?.trim() || params.blob.type?.trim() || 'video/mp4';
  const safeMime = normalizedMime.startsWith('video/')
    ? normalizedMime
    : 'video/mp4';
  const typedBlob =
    params.blob.type === safeMime
      ? params.blob
      : new Blob([params.blob], { type: safeMime });
  const objectUrl = URL.createObjectURL(typedBlob);

  const entry: CachedGeminiMediaEntry = {
    cacheKey: params.cacheKey,
    objectUrl,
    blob: typedBlob,
    mimeType: safeMime,
    posterDataUrl: null,
    refCount: 1,
    lastUsedAt: Date.now(),
  };

  mediaCache.set(params.cacheKey, entry);
  evictExcessEntries();
  return entry;
}

export function releaseGeminiMediaPreview(cacheKey: string): void {
  const entry = mediaCache.get(cacheKey);
  if (!entry) return;
  entry.refCount = Math.max(0, entry.refCount - 1);
  evictExcessEntries();
}

export function clearGeminiMediaPreviewCache(): void {
  mediaCache.forEach((entry) => {
    URL.revokeObjectURL(entry.objectUrl);
  });
  mediaCache.clear();
  inFlightFetches.clear();
}

async function readProxyErrorMessage(response: Response): Promise<string> {
  try {
    const json = (await response.json()) as { error?: unknown } | null;
    if (json && typeof json.error === 'string' && json.error.trim()) {
      return json.error.trim();
    }
  } catch (err) {
    console.warn('[gemini-media-preview-cache] Unable to parse proxy error JSON:', err);
  }

  if (response.status === 401 || response.status === 403) {
    return 'Gemini API key was rejected or missing. Check your Google key in BYOK Vault.';
  }
  if (response.status === 404 || response.status === 410) {
    return 'Preview expired (Google retains Gemini Omni clips for 48h). Re-render or attach an archive link.';
  }
  return `Unable to fetch authenticated preview (${response.status}).`;
}

export async function acquireGeminiMediaPreview(
  params: AcquireGeminiMediaParams
): Promise<CachedGeminiMediaEntry> {
  const {
    cacheKey,
    mediaUri,
    interactionId,
    takeId,
    seriesId,
    apiKey,
    forceRefresh = false,
  } = params;

  if (!forceRefresh) {
    const cached = mediaCache.get(cacheKey);
    if (cached) {
      cached.refCount += 1;
      cached.lastUsedAt = Date.now();
      return cached;
    }

    const pending = inFlightFetches.get(cacheKey);
    if (pending) {
      const entry = await pending;
      entry.refCount += 1;
      entry.lastUsedAt = Date.now();
      return entry;
    }
  } else {
    const stale = mediaCache.get(cacheKey);
    if (stale && stale.refCount <= 0) {
      URL.revokeObjectURL(stale.objectUrl);
      mediaCache.delete(cacheKey);
    }
    inFlightFetches.delete(cacheKey);
  }

  const fetchPromise = (async (): Promise<CachedGeminiMediaEntry> => {
    const byokHeaders = apiKey?.trim()
      ? {
          'x-ff-byok-provider': 'gemini_veo',
          'x-ff-byok-key': apiKey.trim(),
        }
      : getByokHeaderForProvider('gemini_veo');

    const response = await fetch('/api/forge/render/media', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...byokHeaders,
      },
      body: JSON.stringify({
        ...(mediaUri ? { mediaUri } : {}),
        ...(interactionId ? { interactionId } : {}),
        ...(takeId ? { takeId } : {}),
        ...(seriesId ? { seriesId } : {}),
        provider: 'gemini_veo',
      }),
      signal: AbortSignal.timeout(MEDIA_FETCH_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(await readProxyErrorMessage(response));
    }

    const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
    if (contentType.includes('application/json')) {
      let message =
        'Gemini media proxy returned JSON instead of video bytes. Retry or re-check status.';
      try {
        const json = (await response.json()) as { error?: unknown } | null;
        if (json && typeof json.error === 'string' && json.error.trim()) {
          message = json.error.trim();
        }
      } catch (err) {
        console.warn('[gemini-media-preview-cache] Unexpected JSON proxy payload:', err);
      }
      throw new Error(message);
    }

    const rawBlob = await response.blob();
    if (rawBlob.size === 0) {
      throw new Error(
        'Gemini media proxy returned an empty video payload. Verify billing/safety status or retry.'
      );
    }

    const safeMime =
      rawBlob.type && rawBlob.type.startsWith('video/')
        ? rawBlob.type
        : 'video/mp4';
    const typedBlob =
      rawBlob.type === safeMime
        ? rawBlob
        : new Blob([rawBlob], { type: safeMime });

    if (forceRefresh) {
      const prior = mediaCache.get(cacheKey);
      if (prior && prior.objectUrl) {
        URL.revokeObjectURL(prior.objectUrl);
        mediaCache.delete(cacheKey);
      }
    }

    const existing = mediaCache.get(cacheKey);
    if (existing) {
      existing.lastUsedAt = Date.now();
      return existing;
    }

    const objectUrl = URL.createObjectURL(typedBlob);
    const created: CachedGeminiMediaEntry = {
      cacheKey,
      objectUrl,
      blob: typedBlob,
      mimeType: safeMime,
      posterDataUrl: null,
      refCount: 0,
      lastUsedAt: Date.now(),
    };
    mediaCache.set(cacheKey, created);
    return created;
  })();

  inFlightFetches.set(cacheKey, fetchPromise);

  try {
    const entry = await fetchPromise;
    entry.refCount += 1;
    entry.lastUsedAt = Date.now();
    evictExcessEntries();
    return entry;
  } finally {
    if (inFlightFetches.get(cacheKey) === fetchPromise) {
      inFlightFetches.delete(cacheKey);
    }
  }
}

// ---------------------------------------------------------------------------
// Canvas Poster Extractor & Reactive LocalStorage Store (max 24 posters)
// ---------------------------------------------------------------------------

const posterCache = new Map<string, string>();
const posterListeners = new Set<() => void>();
const persistedPosterTakeIds = new Set<string>();
const persistingPosterTakeIds = new Set<string>();
let posterStoreHydrated = false;
let posterSnapshotVersion = 0;

function readPosterEntriesFromStorage(storage: Storage, key: string): void {
  const raw = storage.getItem(key);
  if (!raw) return;
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) return;

  for (const entry of parsed) {
    if (
      Array.isArray(entry) &&
      entry.length === 2 &&
      typeof entry[0] === 'string' &&
      isValidPosterDataUrl(entry[1])
    ) {
      if (!posterCache.has(entry[0])) {
        posterCache.set(entry[0], entry[1]);
      }
    }
    if (posterCache.size >= MAX_POSTER_CACHE_ENTRIES) break;
  }
}

function hydratePosterStore(): void {
  if (posterStoreHydrated) return;
  posterStoreHydrated = true;
  if (typeof window === 'undefined') return;

  try {
    readPosterEntriesFromStorage(window.localStorage, POSTER_STORAGE_KEY);
    // One-time migration from legacy Phase 11.5.2 sessionStorage poster cache
    if (posterCache.size === 0) {
      readPosterEntriesFromStorage(
        window.sessionStorage,
        LEGACY_POSTER_SESSION_KEY
      );
      if (posterCache.size > 0) {
        persistPosterStore();
      }
    }
  } catch (err) {
    console.warn('[gemini-media-preview-cache] Unable to hydrate poster store:', err);
  }
}

function persistPosterStore(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(posterCache.entries()).slice(-MAX_POSTER_CACHE_ENTRIES);
    window.localStorage.setItem(POSTER_STORAGE_KEY, JSON.stringify(entries));
  } catch (err) {
    console.warn('[gemini-media-preview-cache] Unable to persist poster store:', err);
  }
}

function notifyPosterListeners(): void {
  posterSnapshotVersion += 1;
  posterListeners.forEach((listener) => {
    try {
      listener();
    } catch (err) {
      console.warn('[gemini-media-preview-cache] Poster listener error:', err);
    }
  });
}

export function getShotPosterSnapshotVersion(): number {
  hydratePosterStore();
  return posterSnapshotVersion;
}

export function getCachedShotPoster(shotKey: string | null | undefined): string | null {
  if (!shotKey) return null;
  hydratePosterStore();
  const value = posterCache.get(shotKey);
  if (!value) return null;
  // Refresh LRU position on read
  posterCache.delete(shotKey);
  posterCache.set(shotKey, value);
  return value;
}

export function setCachedShotPoster(shotKey: string, dataUrl: string): void {
  if (!shotKey || !isValidPosterDataUrl(dataUrl)) {
    return;
  }

  hydratePosterStore();
  const existing = posterCache.get(shotKey);
  if (existing === dataUrl) return;

  if (existing) {
    posterCache.delete(shotKey);
  }
  posterCache.set(shotKey, dataUrl);

  while (posterCache.size > MAX_POSTER_CACHE_ENTRIES) {
    const oldestKey = posterCache.keys().next().value;
    if (oldestKey === undefined) break;
    posterCache.delete(oldestKey);
  }

  persistPosterStore();
  notifyPosterListeners();
}

export function seedPersistedTakePosters(
  takes: ReadonlyArray<ForgeShotTake>
): void {
  if (takes.length === 0) return;
  hydratePosterStore();
  let changed = false;

  // Prefer winning and succeeded takes so shot-level thumbnails reflect the active cut
  const ordered = [...takes].sort(
    (a, b) =>
      getTakeLifecyclePriority(b.status, b.is_winning_take) -
        getTakeLifecyclePriority(a.status, a.is_winning_take) ||
      b.take_number - a.take_number
  );

  for (const take of ordered) {
    const poster = take.dialect_payload?.posterDataUrl;
    if (!isValidPosterDataUrl(poster)) continue;
    persistedPosterTakeIds.add(take.id);

    if (!posterCache.has(take.id)) {
      posterCache.set(take.id, poster);
      changed = true;
    }
    if (take.shot_card_id && !posterCache.has(take.shot_card_id)) {
      posterCache.set(take.shot_card_id, poster);
      changed = true;
    }
  }

  if (changed) {
    while (posterCache.size > MAX_POSTER_CACHE_ENTRIES) {
      const oldestKey = posterCache.keys().next().value;
      if (oldestKey === undefined) break;
      posterCache.delete(oldestKey);
    }
    persistPosterStore();
    notifyPosterListeners();
  }
}

export async function persistTakePosterToServer(params: {
  seriesId?: string | null;
  takeId?: string | null;
  dataUrl: string;
}): Promise<boolean> {
  const seriesId = params.seriesId?.trim() ?? '';
  const takeId = params.takeId?.trim() ?? '';
  if (!seriesId || !takeId || !TAKE_UUID_RE.test(takeId)) {
    return false;
  }
  if (!isValidPosterDataUrl(params.dataUrl)) {
    return false;
  }
  if (persistedPosterTakeIds.has(takeId) || persistingPosterTakeIds.has(takeId)) {
    return false;
  }

  persistingPosterTakeIds.add(takeId);
  try {
    const response = await fetch('/api/forge/takes', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seriesId,
        takeId,
        posterDataUrl: params.dataUrl,
      }),
    });
    if (response.ok) {
      persistedPosterTakeIds.add(takeId);
      return true;
    }
    console.warn(
      '[gemini-media-preview-cache] Poster persist HTTP warning:',
      response.status
    );
    return false;
  } catch (err) {
    console.warn('[gemini-media-preview-cache] Poster persist failed:', err);
    return false;
  } finally {
    persistingPosterTakeIds.delete(takeId);
  }
}

export function invalidateTakePosterCache(
  takeId?: string | null,
  shotCardId?: string | null
): void {
  hydratePosterStore();
  let changed = false;
  const cleanTakeId = takeId?.trim() ?? '';
  const cleanShotId = shotCardId?.trim() ?? '';

  if (cleanTakeId) {
    if (posterCache.delete(cleanTakeId)) {
      changed = true;
    }
    if (persistedPosterTakeIds.delete(cleanTakeId)) {
      changed = true;
    }
    persistingPosterTakeIds.delete(cleanTakeId);
  }

  if (cleanShotId) {
    if (posterCache.delete(cleanShotId)) {
      changed = true;
    }
  }

  if (changed) {
    persistPosterStore();
    notifyPosterListeners();
  }
}

export function subscribeShotPosters(listener: () => void): () => void {
  posterListeners.add(listener);
  return () => {
    posterListeners.delete(listener);
  };
}

function isFrameVisuallyDark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): boolean {
  try {
    const coords = [
      [Math.floor(width * 0.25), Math.floor(height * 0.25)],
      [Math.floor(width * 0.75), Math.floor(height * 0.25)],
      [Math.floor(width * 0.5), Math.floor(height * 0.5)],
      [Math.floor(width * 0.5), Math.floor(height * 0.75)],
    ];
    let brightnessTotal = 0;
    for (const [x, y] of coords) {
      const pixel = ctx.getImageData(
        Math.min(width - 1, Math.max(0, x)),
        Math.min(height - 1, Math.max(0, y)),
        1,
        1
      ).data;
      brightnessTotal += pixel[0] + pixel[1] + pixel[2];
    }
    return brightnessTotal / (coords.length * 3) < 6;
  } catch (err) {
    console.warn('[gemini-media-preview-cache] Unable to inspect frame luminance:', err);
    return false;
  }
}

export function capturePosterFromVideoElement(
  video: HTMLVideoElement,
  maxWidth = 280
): string | null {
  if (typeof document === 'undefined') return null;
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;

  const attempts: Array<{ width: number; quality: number; mime: 'image/jpeg' | 'image/webp' }> = [
    { width: maxWidth, quality: 0.72, mime: 'image/jpeg' },
    { width: Math.min(maxWidth, 220), quality: 0.62, mime: 'image/jpeg' },
    { width: Math.min(maxWidth, 220), quality: 0.65, mime: 'image/webp' },
  ];

  for (const attempt of attempts) {
    const scale = Math.min(1, attempt.width / vw);
    const targetWidth = Math.max(1, Math.round(vw * scale));
    const targetHeight = Math.max(1, Math.round(vh * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    try {
      ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
      if (isFrameVisuallyDark(ctx, targetWidth, targetHeight)) {
        return null;
      }
      const dataUrl = canvas.toDataURL(attempt.mime, attempt.quality);
      if (isValidPosterDataUrl(dataUrl) && dataUrl.length <= MAX_POSTER_DATA_URL_CHARS) {
        return dataUrl;
      }
    } catch (err) {
      console.warn('[gemini-media-preview-cache] Poster canvas export failed:', err);
      return null;
    }
  }

  return null;
}

export function extractPosterDataUrlFromVideoUrl(
  videoUrl: string,
  maxWidth = 280
): Promise<string | null> {
  if (
    typeof window === 'undefined' ||
    typeof document === 'undefined' ||
    !videoUrl
  ) {
    return Promise.resolve(null);
  }

  return new Promise<string | null>((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    video.preload = 'auto';

    // Never set crossOrigin='anonymous' on blob: or data: URLs (breaks Mobile Safari decode)
    if (/^https?:\/\//i.test(videoUrl)) {
      video.crossOrigin = 'anonymous';
    }

    // Attach off-screen to document.body so iOS/Mobile Safari activates its hardware decoder
    video.style.position = 'fixed';
    video.style.left = '-9999px';
    video.style.top = '0';
    video.style.width = '1px';
    video.style.height = '1px';
    video.style.opacity = '0';
    video.style.pointerEvents = 'none';
    document.body.appendChild(video);

    let settled = false;
    let seekAttempted = false;
    let wakeAttempted = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.oncanplay = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch (err) {
        console.warn('[gemini-media-preview-cache] Video teardown warning:', err);
      }
      if (video.parentNode) {
        video.parentNode.removeChild(video);
      }
    };

    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const captureFrame = () => {
      if (settled) return;
      const dataUrl = capturePosterFromVideoElement(video, maxWidth);
      if (dataUrl) {
        finish(dataUrl);
      }
    };

    const wakeDecoderAndSeek = () => {
      if (settled) return;
      if (!wakeAttempted) {
        wakeAttempted = true;
        const playPromise = video.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err) => {
            console.debug('[gemini-media-preview-cache] Silent play wake skipped:', err);
          });
        }
      }
      if (seekAttempted) {
        captureFrame();
        return;
      }
      seekAttempted = true;
      const duration =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const targetTime = Math.min(0.35, duration > 0 ? duration * 0.15 : 0.1);
      try {
        video.currentTime = Math.max(0.01, targetTime);
      } catch (err) {
        console.warn('[gemini-media-preview-cache] Poster seek failed:', err);
        captureFrame();
      }
    };

    timeoutId = setTimeout(() => {
      const fallbackUrl = capturePosterFromVideoElement(video, maxWidth);
      finish(fallbackUrl);
    }, POSTER_TIMEOUT_MS);

    video.onloadedmetadata = wakeDecoderAndSeek;
    video.onloadeddata = wakeDecoderAndSeek;
    video.oncanplay = captureFrame;
    video.onseeked = () => {
      const dataUrl = capturePosterFromVideoElement(video, maxWidth);
      finish(dataUrl);
    };
    video.onerror = () => finish(null);

    video.src = videoUrl;
  });
}
