'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  acquireGeminiMediaPreview,
  extractPosterDataUrlFromVideoUrl,
  getCachedGeminiMediaPreview,
  getCachedShotPoster,
  getShotPosterSnapshotVersion,
  isDirectPlayableTakeVideoUrl,
  persistTakePosterToServer,
  releaseGeminiMediaPreview,
  resolveTakeProxyRequest,
  setCachedShotPoster,
  subscribeShotPosters,
} from '@/lib/forge/gemini-media-preview-cache';
import { isValidPosterDataUrl } from '@/lib/forge/gemini-omni-protocol';
import type { ForgeShotTake } from '@/lib/types/phase6-odin-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

export function useShotPosterUrl(
  shotKey: string | null | undefined,
  fallbackUrl?: string | null,
  secondaryKey?: string | null,
  persistedDataUrl?: string | null
): string | null {
  const version = useSyncExternalStore(
    subscribeShotPosters,
    getShotPosterSnapshotVersion,
    () => 0
  );

  return useMemo(() => {
    void version;
    const primaryPoster = getCachedShotPoster(shotKey);
    if (primaryPoster) return primaryPoster;
    const secondaryPoster = getCachedShotPoster(secondaryKey);
    if (secondaryPoster) return secondaryPoster;
    if (isValidPosterDataUrl(persistedDataUrl)) return persistedDataUrl;
    return isSafeExternalHttpUrl(fallbackUrl) ? fallbackUrl!.trim() : null;
  }, [fallbackUrl, persistedDataUrl, secondaryKey, shotKey, version]);
}

export interface UseForgeTakeMediaParams {
  shotKey: string | null | undefined;
  take: ForgeShotTake | null;
  seriesId?: string | null;
  autoLoad?: boolean;
}

export interface UseForgeTakeMediaResult {
  playableUrl: string | null;
  posterUrl: string | null;
  isLoading: boolean;
  errorMessage: string | null;
  isProtectedGemini: boolean;
  retryLoad: () => void;
}

export function useForgeTakeMedia({
  shotKey,
  take,
  seriesId,
  autoLoad = true,
}: UseForgeTakeMediaParams): UseForgeTakeMediaResult {
  const r2PlaybackUrl = take?.r2PlaybackUrl ?? null;
  const previewVideoUrl = take?.preview_video_url ?? null;
  const requiresMediaProxy = take?.dialect_payload?.requiresMediaProxy ?? null;
  const previewMediaKind = take?.dialect_payload?.previewMediaKind ?? null;

  const directUrl = useMemo(
    () =>
      isDirectPlayableTakeVideoUrl(
        take
          ? {
              r2PlaybackUrl,
              preview_video_url: previewVideoUrl,
              dialect_payload: {
                ...(requiresMediaProxy ? { requiresMediaProxy } : {}),
                ...(previewMediaKind ? { previewMediaKind } : {}),
              },
            }
          : null
      ),
    [previewMediaKind, previewVideoUrl, r2PlaybackUrl, requiresMediaProxy, take]
  );
  const proxyReq = useMemo(
    () =>
      take
        ? resolveTakeProxyRequest({
            ...take,
            r2PlaybackUrl,
          })
        : null,
    [r2PlaybackUrl, take]
  );
  const isProtectedGemini = Boolean(proxyReq);
  const takeId = take?.id ?? null;
  const effectiveSeriesId = seriesId ?? take?.series_id ?? null;
  const persistedPoster = take?.dialect_payload?.posterDataUrl ?? null;
  const cacheKey = proxyReq?.cacheKey ?? null;
  const mediaUri = proxyReq?.mediaUri ?? null;
  const interactionId = proxyReq?.interactionId ?? null;

  const posterUrl = useShotPosterUrl(shotKey, null, takeId, persistedPoster);

  const [retryNonce, setRetryNonce] = useState(0);
  const [proxyState, setProxyState] = useState<{
    cacheKey: string;
    objectUrl: string | null;
    isLoading: boolean;
    errorMessage: string | null;
  }>(() => {
    if (!cacheKey) {
      return {
        cacheKey: '',
        objectUrl: null,
        isLoading: false,
        errorMessage: null,
      };
    }
    const hot = getCachedGeminiMediaPreview(cacheKey);
    return {
      cacheKey,
      objectUrl: hot?.objectUrl ?? null,
      isLoading: false,
      errorMessage: null,
    };
  });

  useEffect(() => {
    if (!cacheKey || !autoLoad) {
      return;
    }

    let cancelled = false;
    let acquiredKey: string | null = null;
    const forceRefresh = retryNonce > 0;

    const hot = !forceRefresh ? getCachedGeminiMediaPreview(cacheKey) : null;
    if (hot) {
      setProxyState({
        cacheKey,
        objectUrl: hot.objectUrl,
        isLoading: false,
        errorMessage: null,
      });
    } else {
      setProxyState({
        cacheKey,
        objectUrl: null,
        isLoading: true,
        errorMessage: null,
      });
    }

    void acquireGeminiMediaPreview({
      cacheKey,
      mediaUri,
      interactionId,
      takeId,
      seriesId: effectiveSeriesId,
      forceRefresh,
    })
      .then((entry) => {
        acquiredKey = cacheKey;
        if (cancelled) {
          releaseGeminiMediaPreview(cacheKey);
          acquiredKey = null;
          return;
        }
        setProxyState({
          cacheKey,
          objectUrl: entry.objectUrl,
          isLoading: false,
          errorMessage: null,
        });

        const hasPoster =
          Boolean(getCachedShotPoster(shotKey)) ||
          Boolean(getCachedShotPoster(takeId)) ||
          isValidPosterDataUrl(persistedPoster);
        if (!hasPoster) {
          void extractPosterDataUrlFromVideoUrl(entry.objectUrl).then((dataUrl) => {
            if (!dataUrl) return;
            if (shotKey) setCachedShotPoster(shotKey, dataUrl);
            if (takeId) {
              setCachedShotPoster(takeId, dataUrl);
              void persistTakePosterToServer({
                seriesId: effectiveSeriesId,
                takeId,
                dataUrl,
              });
            }
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setProxyState({
          cacheKey,
          objectUrl: null,
          isLoading: false,
          errorMessage:
            err instanceof Error
              ? err.message
              : 'Unable to stream authenticated Gemini Omni preview.',
        });
      });

    return () => {
      cancelled = true;
      if (acquiredKey) {
        releaseGeminiMediaPreview(acquiredKey);
        acquiredKey = null;
      }
    };
  }, [autoLoad, cacheKey, effectiveSeriesId, interactionId, mediaUri, persistedPoster, retryNonce, shotKey, takeId]);

  useEffect(() => {
    if (!directUrl || !autoLoad) return;
    if (
      getCachedShotPoster(shotKey) ||
      getCachedShotPoster(takeId) ||
      isValidPosterDataUrl(persistedPoster)
    ) {
      return;
    }

    let cancelled = false;
    void extractPosterDataUrlFromVideoUrl(directUrl).then((dataUrl) => {
      if (cancelled || !dataUrl) return;
      if (shotKey) setCachedShotPoster(shotKey, dataUrl);
      if (takeId) {
        setCachedShotPoster(takeId, dataUrl);
        void persistTakePosterToServer({
          seriesId: effectiveSeriesId,
          takeId,
          dataUrl,
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [autoLoad, directUrl, effectiveSeriesId, persistedPoster, shotKey, takeId]);

  const retryLoad = useCallback(() => {
    setRetryNonce((prev) => prev + 1);
  }, []);

  const hotSyncEntry =
    cacheKey && !isProtectedGemini
      ? null
      : cacheKey
        ? getCachedGeminiMediaPreview(cacheKey)
        : null;
  const activeProxyMatch = cacheKey !== null && proxyState.cacheKey === cacheKey;

  const playableUrl = isProtectedGemini
    ? (activeProxyMatch ? proxyState.objectUrl : null) ??
      hotSyncEntry?.objectUrl ??
      null
    : directUrl;

  return {
    playableUrl,
    posterUrl,
    isLoading: isProtectedGemini && activeProxyMatch ? proxyState.isLoading : false,
    errorMessage:
      isProtectedGemini && activeProxyMatch ? proxyState.errorMessage : null,
    isProtectedGemini,
    retryLoad,
  };
}
