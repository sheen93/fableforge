import type { AspectRatio, VideoProvider } from '@/lib/types/database.types';

export interface ParsedVideoSource {
  provider: VideoProvider;
  externalId: string;
  suggestedAspectRatio?: AspectRatio;
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{6,20}$/;
const VIMEO_ID_REGEX = /^\d{5,15}$/;

export function parseVideoUrl(rawUrl: string): ParsedVideoSource | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Allow direct YouTube ID entry when clean and unambiguous
  if (!trimmed.includes('/') && !trimmed.includes('.') && YOUTUBE_ID_REGEX.test(trimmed)) {
    return { provider: 'youtube', externalId: trimmed };
  }

  let parsedUrl: URL;
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    parsedUrl = new URL(candidate);
  } catch {
    return null;
  }

  const host = parsedUrl.hostname.replace(/^www\./i, '').toLowerCase();
  const pathSegments = parsedUrl.pathname.split('/').filter(Boolean);

  // YouTube formats: watch?v=, youtu.be/<id>, /shorts/<id>, /embed/<id>, /live/<id>
  if (host === 'youtu.be') {
    const id = pathSegments[0];
    if (id && YOUTUBE_ID_REGEX.test(id)) {
      return { provider: 'youtube', externalId: id };
    }
    return null;
  }

  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    if (pathSegments[0] === 'watch' || parsedUrl.searchParams.has('v')) {
      const vParam = parsedUrl.searchParams.get('v');
      if (vParam && YOUTUBE_ID_REGEX.test(vParam)) {
        return { provider: 'youtube', externalId: vParam };
      }
    }

    if (pathSegments[0] === 'shorts' && pathSegments[1] && YOUTUBE_ID_REGEX.test(pathSegments[1])) {
      return {
        provider: 'youtube',
        externalId: pathSegments[1],
        suggestedAspectRatio: '9:16',
      };
    }

    if (
      (pathSegments[0] === 'embed' || pathSegments[0] === 'live' || pathSegments[0] === 'v') &&
      pathSegments[1] &&
      YOUTUBE_ID_REGEX.test(pathSegments[1])
    ) {
      return { provider: 'youtube', externalId: pathSegments[1] };
    }

    return null;
  }

  // Vimeo formats: vimeo.com/<id>, player.vimeo.com/video/<id>, vimeo.com/channels/<name>/<id>
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    for (let i = pathSegments.length - 1; i >= 0; i -= 1) {
      const segment = pathSegments[i];
      if (VIMEO_ID_REGEX.test(segment)) {
        return { provider: 'vimeo', externalId: segment };
      }
    }
    return null;
  }

  return null;
}

export function getEpisodeThumbnailUrl(episode: {
  thumbnail_url?: string | null;
  video_provider: VideoProvider;
  video_external_id: string;
}): string | null {
  if (episode.thumbnail_url && isSafeExternalHttpUrl(episode.thumbnail_url)) {
    return episode.thumbnail_url;
  }

  if (episode.video_provider === 'youtube' && episode.video_external_id) {
    return `https://i.ytimg.com/vi/${encodeURIComponent(episode.video_external_id)}/hqdefault.jpg`;
  }

  return null;
}

export function getPreviewEmbedUrl(
  provider: VideoProvider,
  externalId: string,
  muted: boolean
): string {
  const safeId = encodeURIComponent(externalId);

  if (provider === 'youtube') {
    const muteVal = muted ? '1' : '0';
    return `https://www.youtube.com/embed/${safeId}?autoplay=1&mute=${muteVal}&playsinline=1&controls=1&rel=0&modestbranding=1&loop=1&playlist=${safeId}`;
  }

  if (provider === 'vimeo') {
    const mutedVal = muted ? '1' : '0';
    return `https://player.vimeo.com/video/${safeId}?autoplay=1&muted=${mutedVal}&loop=1&playsinline=1`;
  }

  return `https://iframe.mediadelivery.net/embed/${safeId}?autoplay=true&muted=${muted ? 'true' : 'false'}&preload=true`;
}

export function slugifyTitle(title: string): string {
  const base = title
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);

  if (base.length >= 3) {
    return base;
  }

  return `series-${Math.random().toString(36).slice(2, 7)}`;
}

export function sanitizeHandle(input: string): string {
  const cleaned = input
    .toLowerCase()
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);

  return cleaned;
}

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function isSafeExternalHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url.trim());
    if (parsed.username || parsed.password) return false;
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
