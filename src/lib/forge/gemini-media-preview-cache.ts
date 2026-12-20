import {
  buildGeminiInteractionUri,
  isGeminiMediaProxyUri,
  tryValidateGeminiInteractionUri,
  tryValidateGeminiMediaDownloadUri,
} from '@/lib/forge/gemini-omni-protocol';
import { getByokHeaderForProvider } from '@/lib/storage/byok-vault';
import type { ForgeShotTake } from '@/lib/types/phase6-odin-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const MAX_MEDIA_CACHE_ENTRIES = 12;
const MAX_POSTER_CACHE_ENTRIES = 24;
const MAX_POSTER_DATA_URL_CHARS = 35_000;
const POSTER_STORAGE_KEY = 'fableforge:take-posters:v1';
const POSTER_TIMEOUT_MS = 4_000;
const MEDIA_FETCH_TIMEOUT_MS = 45_000;

export type TakeMediaSelectorInput = Pick<
  ForgeShotTake,
  'id' | 'status' | 'is_winning_take' | 'take_number' | 'created_at' | 'updated_at'
>;

export type TakeProxyKeyInput = Partial<
  Pick<
    ForgeShotTake,
    | 'id'
    | 'preview_video_url'
    | 'provider_job_id'
    | 'provider_status_url'
    | 'platform_slug'
    | 'execution_mode'
    | 'dialect_payload'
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
  apiKey?: string | null;
  forceRefresh?: boolean;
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
    (take.platform_slug === 'veo' && take.execution_mode === 'byok_api');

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
  take: Pick<ForgeShotTake, 'preview_video_url' | 'dialect_payload'> | null | undefined
): string | null {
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
  const { cacheKey, mediaUri, interactionId, apiKey, forceRefresh = false } = params;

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
// Canvas Poster Extractor & Reactive SessionStorage Store (max 24 posters)
// ---------------------------------------------------------------------------

const posterCache = new Map<string, string>();
const posterListeners = new Set<() => void>();
let posterStoreHydrated = false;
let posterSnapshotVersion = 0;

function hydratePosterStore(): void {
  if (posterStoreHydrated) return;
  posterStoreHydrated = true;
  if (typeof window === 'undefined') return;

  try {
    const raw = window.sessionStorage.getItem(POSTER_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;

    for (const entry of parsed) {
      if (
        Array.isArray(entry) &&
        entry.length === 2 &&
        typeof entry[0] === 'string' &&
        typeof entry[1] === 'string' &&
        entry[1].startsWith('data:image/jpeg;base64,') &&
        entry[1].length <= MAX_POSTER_DATA_URL_CHARS
      ) {
        posterCache.set(entry[0], entry[1]);
      }
      if (posterCache.size >= MAX_POSTER_CACHE_ENTRIES) break;
    }
  } catch (err) {
    console.warn('[gemini-media-preview-cache] Unable to hydrate poster store:', err);
  }
}

function persistPosterStore(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(posterCache.entries()).slice(-MAX_POSTER_CACHE_ENTRIES);
    window.sessionStorage.setItem(POSTER_STORAGE_KEY, JSON.stringify(entries));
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
  if (!shotKey || !dataUrl) return;
  if (
    !dataUrl.startsWith('data:image/jpeg;base64,') ||
    dataUrl.length > MAX_POSTER_DATA_URL_CHARS
  ) {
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

export function extractPosterDataUrlFromVideoUrl(
  videoUrl: string,
  maxWidth = 320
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
    video.playsInline = true;
    video.preload = 'auto';
    video.crossOrigin = 'anonymous';

    let settled = false;
    let seekAttempted = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch (err) {
        console.warn('[gemini-media-preview-cache] Video teardown warning:', err);
      }
    };

    const finish = (result: string | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const attemptSeek = () => {
      if (settled || seekAttempted) return;
      seekAttempted = true;
      const duration = Number.isFinite(video.duration) && video.duration > 0
        ? video.duration
        : 0;
      const targetTime = Math.min(0.35, duration > 0 ? duration * 0.15 : 0.1);
      try {
        video.currentTime = Math.max(0.01, targetTime);
      } catch (err) {
        console.warn('[gemini-media-preview-cache] Poster seek failed:', err);
        finish(null);
      }
    };

    const captureFrame = () => {
      if (settled) return;
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (!vw || !vh) {
        finish(null);
        return;
      }

      const scale = Math.min(1, maxWidth / vw);
      const targetWidth = Math.max(1, Math.round(vw * scale));
      const targetHeight = Math.max(1, Math.round(vh * scale));

      const canvas = document.createElement('canvas');
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        finish(null);
        return;
      }

      try {
        ctx.drawImage(video, 0, 0, targetWidth, targetHeight);
        if (isFrameVisuallyDark(ctx, targetWidth, targetHeight)) {
          finish(null);
          return;
        }
        const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
        if (
          dataUrl.startsWith('data:image/jpeg;base64,') &&
          dataUrl.length <= MAX_POSTER_DATA_URL_CHARS
        ) {
          finish(dataUrl);
          return;
        }
        finish(null);
      } catch (err) {
        console.warn('[gemini-media-preview-cache] Poster canvas export failed:', err);
        finish(null);
      }
    };

    timeoutId = setTimeout(() => {
      finish(null);
    }, POSTER_TIMEOUT_MS);

    video.onloadedmetadata = attemptSeek;
    video.onloadeddata = attemptSeek;
    video.onseeked = captureFrame;
    video.onerror = () => finish(null);

    video.src = videoUrl;
  });
}
