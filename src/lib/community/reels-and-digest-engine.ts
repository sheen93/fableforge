import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import type { AspectRatio } from '@/lib/types/database.types';
import type { ForgeShotCard } from '@/lib/types/phase5-episodic-forge.types';
import type {
  CreatorWeeklyDigestSummary,
  PublicTastemakerReelCard,
  PublicTastemakerReelDetail,
  StoryboardPilotFrame,
} from '@/lib/types/phase10-community-pilots-hooks.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

export const ALLOWED_AFFILIATE_OVERRIDE_SLUGS = [
  'kling',
  'higgsfield',
  'veo',
  'runway',
  'luma',
  'elevenlabs',
  'fal',
] as const;

export type AffiliateOverrideSlug = (typeof ALLOWED_AFFILIATE_OVERRIDE_SLUGS)[number];

const REFERRAL_CODE_RE = /^[A-Za-z0-9_-]{2,64}$/;

export function sanitizeAffiliateReferralCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed.includes('://') ||
    trimmed.includes('/') ||
    trimmed.includes('?') ||
    trimmed.includes('#') ||
    trimmed.includes(':') ||
    trimmed.includes('@') ||
    trimmed.includes('.')
  ) {
    return null;
  }
  return REFERRAL_CODE_RE.test(trimmed) ? trimmed : null;
}

export function buildAffiliateRedirectWithOverride(
  baseToolSlug: string,
  creatorOverrideCode: string | null | undefined,
  canUseOverride: boolean
): { url: string | null; attributionSource: 'platform_default' | 'creator_override' } {
  const cleanSlug = baseToolSlug.toLowerCase().trim();
  if (!Object.prototype.hasOwnProperty.call(AFFILIATE_TOOLS, cleanSlug)) {
    return { url: null, attributionSource: 'platform_default' };
  }
  const tool = AFFILIATE_TOOLS[cleanSlug];
  if (!tool) {
    return { url: null, attributionSource: 'platform_default' };
  }

  const sanitizedOverride = canUseOverride
    ? sanitizeAffiliateReferralCode(creatorOverrideCode)
    : null;

  const destination = new URL(tool.baseUrl);
  const referralCode = sanitizedOverride ?? tool.platformCode;
  destination.searchParams.set(tool.referralParam, referralCode);
  destination.searchParams.set('utm_medium', 'show_bible');

  return {
    url: destination.toString(),
    attributionSource: sanitizedOverride ? 'creator_override' : 'platform_default',
  };
}

export function slugifyTastemakerReel(name: string, handleOrSuffix: string): string {
  const baseName = name
    .toLowerCase()
    .trim()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  const cleanSuffix = handleOrSuffix
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  const combined = [baseName || 'reel', cleanSuffix].filter(Boolean).join('-');
  const trimmed = combined.replace(/-+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
  if (trimmed.length >= 3) return trimmed;
  return `reel-${Math.floor(1000 + Math.random() * 8999)}`;
}

function modelToToolSlug(targetModel: string): string {
  const lower = targetModel.toLowerCase();
  if (lower.includes('higgsfield')) return 'higgsfield';
  if (lower.includes('veo') || lower.includes('flow')) return 'veo';
  if (lower.includes('runway')) return 'runway';
  if (lower.includes('luma')) return 'luma';
  if (lower.includes('comfy') || lower.includes('flux')) return 'comfyui';
  if (lower.includes('eleven')) return 'elevenlabs';
  if (lower.includes('fal')) return 'fal';
  return 'kling';
}

const VALID_ASPECT_RATIOS = new Set<AspectRatio>([
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
]);

export function compileShotCardsToStoryboardPilotFrames(
  shots: ForgeShotCard[]
): { frames: StoryboardPilotFrame[]; totalDurationSeconds: number } {
  const ordered = [...shots].sort((a, b) => a.shot_number - b.shot_number);
  let total = 0;

  const frames: StoryboardPilotFrame[] = ordered.map((shot, idx) => {
    const rawDuration =
      typeof shot.duration_seconds === 'number' && Number.isFinite(shot.duration_seconds)
        ? shot.duration_seconds
        : 5;
    const durationSeconds = Number(Math.min(60, Math.max(1.5, rawDuration)).toFixed(1));
    total += durationSeconds;

    const imageUrl = isSafeExternalHttpUrl(shot.first_frame_url)
      ? shot.first_frame_url!.trim()
      : isSafeExternalHttpUrl(shot.last_frame_url)
        ? shot.last_frame_url!.trim()
        : null;

    const aspectRatio: AspectRatio = VALID_ASPECT_RATIOS.has(shot.aspect_ratio)
      ? shot.aspect_ratio
      : '16:9';

    return {
      shotNumber: idx + 1,
      durationSeconds,
      aspectRatio,
      imageUrl,
      sceneSlugline: (shot.scene_slugline || `SHOT ${String(idx + 1).padStart(2, '0')}`).trim().slice(0, 160),
      cameraMotion: (shot.camera_motion || 'static').trim().slice(0, 40),
      speakerName: (shot.speaker_name || '').trim().slice(0, 80),
      dialogueLine: (shot.dialogue_line || '').trim().slice(0, 400),
      sfxNote: (shot.sfx_ambient_note || '').trim().slice(0, 200),
      toolSlug: modelToToolSlug(shot.target_model || ''),
    };
  });

  return {
    frames,
    totalDurationSeconds: Math.max(5, Math.round(total)),
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderWeeklyCreatorDigestEmail(
  summary: CreatorWeeklyDigestSummary,
  siteOrigin = 'https://fableforge-gamma.vercel.app'
): { subject: string; html: string; text: string } {
  const cleanOrigin = siteOrigin.replace(/\/+$/, '');
  const safeName = escapeHtml(summary.creatorDisplayName);
  const safeSeries = escapeHtml(summary.seriesTitle ?? 'your FableForge studio');
  const safePeriod = escapeHtml(summary.periodLabel);
  const unsubUrl = `${cleanOrigin}/api/unsubscribe?token=${encodeURIComponent(summary.unsubscribeToken)}`;
  const ctaUrl = summary.seriesSlug
    ? `${cleanOrigin}/series/${encodeURIComponent(summary.seriesSlug)}`
    : `${cleanOrigin}/maker`;

  const subject = `FableForge Weekly Pulse: ${summary.affiliateClicks7d} tool clicks & ${summary.endorsements7d} craft endorsements`;

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#F6F4EF;color:#191817;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2DFD7;border-radius:16px;padding:28px;">
      <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#6E6A63;">FableForge Weekly Studio Pulse &middot; ${safePeriod}</p>
      <h1 style="margin:0 0 12px;font-family:Georgia,serif;font-size:26px;font-weight:500;color:#191817;">Hello ${safeName},</h1>
      <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#6E6A63;">Here is your last 7 days of audience craft signal across <strong>${safeSeries}</strong>.</p>
      <table role="presentation" style="width:100%;border-collapse:collapse;margin-bottom:22px;">
        <tr>
          <td style="padding:12px;background:#F1EFEA;border:1px solid #E2DFD7;border-radius:10px;text-align:center;">
            <div style="font-size:20px;font-weight:700;color:#191817;">${summary.affiliateClicks7d}</div>
            <div style="font-size:11px;color:#6E6A63;">Tool Clicks</div>
          </td>
          <td style="width:8px;"></td>
          <td style="padding:12px;background:#F1EFEA;border:1px solid #E2DFD7;border-radius:10px;text-align:center;">
            <div style="font-size:20px;font-weight:700;color:#3B6E5C;">${summary.endorsements7d}</div>
            <div style="font-size:11px;color:#6E6A63;">Endorsements</div>
          </td>
          <td style="width:8px;"></td>
          <td style="padding:12px;background:#F1EFEA;border:1px solid #E2DFD7;border-radius:10px;text-align:center;">
            <div style="font-size:20px;font-weight:700;color:#C84B31;">${summary.newSubscribers7d}</div>
            <div style="font-size:11px;color:#6E6A63;">New Alerts</div>
          </td>
        </tr>
      </table>
      <p style="margin:0 0 20px;font-size:13px;color:#6E6A63;">Lore Q&amp;A notes: <strong>${summary.lorePosts7d}</strong> &middot; Pilot greenlight votes: <strong>${summary.pilotGreenlights7d}</strong></p>
      <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#C84B31;color:#FAF9F6;text-decoration:none;font-size:13px;font-weight:600;">Open Studio &amp; Respond</a>
      <hr style="margin:24px 0 14px;border:none;border-top:1px solid #E2DFD7;" />
      <p style="margin:0;font-size:11px;color:#6E6A63;">FableForge &mdash; Warm Gallery Synthetic Cinema. <a href="${escapeHtml(unsubUrl)}" style="color:#191817;text-decoration:underline;">Unsubscribe in 1 click</a>.</p>
    </div>
  </body>
</html>`;

  const text = [
    `FableForge Weekly Studio Pulse (${summary.periodLabel})`,
    `Hello ${summary.creatorDisplayName},`,
    `Stats for ${summary.seriesTitle ?? 'your FableForge studio'}:`,
    `- Tool clicks: ${summary.affiliateClicks7d}`,
    `- Craft endorsements: ${summary.endorsements7d}`,
    `- New subscribers: ${summary.newSubscribers7d}`,
    `- Lore Q&A posts: ${summary.lorePosts7d}`,
    `- Pilot greenlight votes: ${summary.pilotGreenlights7d}`,
    `Open: ${ctaUrl}`,
    `Unsubscribe: ${unsubUrl}`,
  ].join('\n');

  return { subject, html, text };
}

export function renderEpisodeDropEmail(params: {
  seriesTitle: string;
  seriesSlug: string;
  episodeTitle: string;
  episodeNumber: number;
  creatorDisplayName: string;
  unsubscribeToken: string;
  siteOrigin?: string;
}): { subject: string; html: string; text: string } {
  const cleanOrigin = (params.siteOrigin ?? 'https://fableforge-gamma.vercel.app').replace(/\/+$/, '');
  const watchUrl = `${cleanOrigin}/series/${encodeURIComponent(params.seriesSlug)}?ep=${params.episodeNumber}`;
  const unsubUrl = `${cleanOrigin}/api/unsubscribe?token=${encodeURIComponent(params.unsubscribeToken)}`;
  const subject = `New Drop: ${params.seriesTitle} — Ep ${params.episodeNumber}: ${params.episodeTitle}`;

  const html = `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:24px;background:#F6F4EF;color:#191817;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <div style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2DFD7;border-radius:16px;padding:28px;">
      <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#C84B31;">New Episode Drop</p>
      <h1 style="margin:0 0 10px;font-family:Georgia,serif;font-size:24px;font-weight:500;color:#191817;">${escapeHtml(params.seriesTitle)}</h1>
      <p style="margin:0 0 18px;font-size:14px;color:#6E6A63;">Episode ${params.episodeNumber}: <strong>${escapeHtml(params.episodeTitle)}</strong> by ${escapeHtml(params.creatorDisplayName)} is now screening with its Show Bible.</p>
      <a href="${escapeHtml(watchUrl)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#191817;color:#FAF9F6;text-decoration:none;font-size:13px;font-weight:600;">Watch Episode ${params.episodeNumber}</a>
      <hr style="margin:24px 0 14px;border:none;border-top:1px solid #E2DFD7;" />
      <p style="margin:0;font-size:11px;color:#6E6A63;"><a href="${escapeHtml(unsubUrl)}" style="color:#191817;text-decoration:underline;">Unsubscribe from series alerts</a>.</p>
    </div>
  </body>
</html>`;

  const text = `${subject}\nWatch now: ${watchUrl}\nUnsubscribe: ${unsubUrl}`;
  return { subject, html, text };
}

export const FALLBACK_TASTEMAKER_REELS: PublicTastemakerReelCard[] = [
  {
    id: 'fallback-reel-anamorphic',
    slug: 'anamorphic-sci-fi-pilots',
    name: 'Anamorphic Sci-Fi & Neo-Noir Pilots',
    tagline:
      'Wide-frame synthetic cinema pilots with locked character continuity, moody halation grades, and transparent USCO Show Bibles.',
    ownerHandle: 'neon_auteur',
    ownerDisplayName: 'Kaelen Voss',
    ownerClass: 'maker',
    ownerMakerLevel: 4,
    itemCount: 1,
    cloneCount: 14,
    posterUrls: [],
    genreTags: ['Cyberpunk', 'Sci-Fi', 'Neo-Noir'],
    updatedAt: '2026-12-18T12:00:00.000Z',
    source: 'fallback',
  },
  {
    id: 'fallback-reel-microdocs',
    slug: 'zero-slop-micro-documentaries',
    name: 'Zero-Slop Micro-Documentaries & Spec Craft',
    tagline:
      'Archival essays, design monographs, and director-led spec commercials showcasing human editing discipline.',
    ownerHandle: 'guild_curator',
    ownerDisplayName: 'FableForge Editorial Desk',
    ownerClass: 'patron',
    itemCount: 1,
    cloneCount: 9,
    posterUrls: [],
    genreTags: ['Documentary', 'Architecture & Design', 'Spec Ad & Commercial'],
    updatedAt: '2026-12-18T12:00:00.000Z',
    source: 'fallback',
  },
];

export const FALLBACK_TASTEMAKER_REEL_DETAILS: Record<string, PublicTastemakerReelDetail> = {
  'anamorphic-sci-fi-pilots': {
    id: 'fallback-reel-anamorphic',
    slug: 'anamorphic-sci-fi-pilots',
    name: 'Anamorphic Sci-Fi & Neo-Noir Pilots',
    tagline:
      'Wide-frame synthetic cinema pilots with locked character continuity, moody halation grades, and transparent USCO Show Bibles.',
    ownerHandle: 'neon_auteur',
    ownerDisplayName: 'Kaelen Voss',
    ownerClass: 'maker',
    ownerMakerLevel: 4,
    cloneCount: 14,
    updatedAt: '2026-12-18T12:00:00.000Z',
    items: [
      {
        seriesId: '22222222-2222-2222-2222-222222222222',
        slug: 'chronicles-of-synthetica',
        title: 'Chronicles of Synthetica',
        logline:
          'In a rain-drenched orbital sprawl, an archivist reconstructs erased memories frame by frame.',
        posterUrl: null,
        primaryAspectRatio: '2.35:1',
        genreTags: ['Cyberpunk', 'Sci-Fi', 'Neo-Noir'],
        creatorHandle: 'neon_auteur',
        creatorDisplayName: 'Kaelen Voss',
        curatorNote:
          'Essential benchmark for 2.35:1 pacing, atmospheric room-tone continuity, and clean Show Bible provenance.',
        episodeId: null,
      },
    ],
    source: 'fallback',
  },
  'zero-slop-micro-documentaries': {
    id: 'fallback-reel-microdocs',
    slug: 'zero-slop-micro-documentaries',
    name: 'Zero-Slop Micro-Documentaries & Spec Craft',
    tagline:
      'Archival essays, design monographs, and director-led spec commercials showcasing human editing discipline.',
    ownerHandle: 'guild_curator',
    ownerDisplayName: 'FableForge Editorial Desk',
    ownerClass: 'patron',
    cloneCount: 9,
    updatedAt: '2026-12-18T12:00:00.000Z',
    items: [
      {
        seriesId: '22222222-2222-2222-2222-222222222222',
        slug: 'chronicles-of-synthetica',
        title: 'Chronicles of Synthetica',
        logline:
          'In a rain-drenched orbital sprawl, an archivist reconstructs erased memories frame by frame.',
        posterUrl: null,
        primaryAspectRatio: '2.35:1',
        genreTags: ['Documentary', 'Architecture & Design', 'Spec Ad & Commercial'],
        creatorHandle: 'neon_auteur',
        creatorDisplayName: 'Kaelen Voss',
        curatorNote:
          'Study how human-authored prompt ledgers and shot-by-shot craft notes elevate generated footage into cinema.',
        episodeId: null,
      },
    ],
    source: 'fallback',
  },
};

export const MIGRATION_0010_SQL = `-- 0010_vault_reels_lore_pilots_and_digests.sql
-- Additive, idempotent migration for Phase 10:
-- Cross-Device Cloud Vault Sync, Public Collector Tastemaker Reels (/reels),
-- Structured Lore Q&A & Audience Plot Polls, Playable Storyboard Pilots,
-- Creator-First Affiliate Attribution, and Weekly Hooked Digest Subscriptions.
-- Safe: preserves migrations 0001 through 0009 untouched; ZERO foreign-key dependency on 0009.

ALTER TABLE public.creators
  ADD COLUMN IF NOT EXISTS affiliate_overrides JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS digest_opt_in BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.episodes
  ADD COLUMN IF NOT EXISTS is_storyboard_pilot BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS storyboard_pilot_frames JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS pilot_room_tone TEXT NOT NULL DEFAULT 'cinema_room_air',
  ADD COLUMN IF NOT EXISTS pilot_greenlight_count INT NOT NULL DEFAULT 0;

ALTER TABLE public.viewer_saved_stacks
  ADD COLUMN IF NOT EXISTS viewer_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_viewer_saved_stacks_user_bible
  ON public.viewer_saved_stacks (viewer_user_id, show_bible_id)
  WHERE viewer_user_id IS NOT NULL;

DROP POLICY IF EXISTS "Users select own saved stacks" ON public.viewer_saved_stacks;
CREATE POLICY "Users select own saved stacks"
  ON public.viewer_saved_stacks FOR SELECT TO authenticated USING (auth.uid() = viewer_user_id);

DROP POLICY IF EXISTS "Users insert own saved stacks" ON public.viewer_saved_stacks;
CREATE POLICY "Users insert own saved stacks"
  ON public.viewer_saved_stacks FOR INSERT TO authenticated WITH CHECK (auth.uid() = viewer_user_id);

DROP POLICY IF EXISTS "Users delete own saved stacks" ON public.viewer_saved_stacks;
CREATE POLICY "Users delete own saved stacks"
  ON public.viewer_saved_stacks FOR DELETE TO authenticated USING (auth.uid() = viewer_user_id);

ALTER TABLE public.affiliate_clicks
  ADD COLUMN IF NOT EXISTS attribution_source TEXT NOT NULL DEFAULT 'platform_default';

CREATE TABLE IF NOT EXISTS public.user_vault_shelves (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  owner_handle TEXT,
  owner_display_name TEXT NOT NULL DEFAULT 'Collector',
  owner_class TEXT NOT NULL DEFAULT 'collector',
  name TEXT NOT NULL,
  slug TEXT UNIQUE CHECK (slug IS NULL OR slug ~ '^[a-z0-9-]{3,90}$'),
  tagline TEXT NOT NULL DEFAULT '',
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  clone_count INT NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS public.user_vault_shelf_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shelf_id UUID NOT NULL REFERENCES public.user_vault_shelves(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_id UUID REFERENCES public.episodes(id) ON DELETE SET NULL,
  curator_note TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shelf_id, series_id)
);

CREATE TABLE IF NOT EXISTS public.series_endorsements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('consistency', 'lore', 'sound')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, series_id, category)
);

CREATE TABLE IF NOT EXISTS public.episode_pilot_greenlights (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  episode_id UUID NOT NULL REFERENCES public.episodes(id) ON DELETE CASCADE,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, episode_id)
);

CREATE TABLE IF NOT EXISTS public.series_lore_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_number INT CHECK (episode_number IS NULL OR episode_number > 0),
  author_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_display_name TEXT NOT NULL,
  author_handle TEXT,
  author_class TEXT NOT NULL DEFAULT 'collector',
  entry_kind TEXT NOT NULL CHECK (entry_kind IN ('technical_qa', 'lore_theory', 'continuity_spot')),
  shot_timestamp_seconds INT CHECK (shot_timestamp_seconds IS NULL OR shot_timestamp_seconds >= 0),
  headline TEXT NOT NULL,
  body TEXT NOT NULL,
  director_reply TEXT,
  director_replied_at TIMESTAMPTZ,
  is_canonized BOOLEAN NOT NULL DEFAULT FALSE,
  helpful_count INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.series_plot_polls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  episode_number INT NOT NULL DEFAULT 1,
  question TEXT NOT NULL,
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  closes_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.series_plot_poll_votes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  poll_id UUID NOT NULL REFERENCES public.series_plot_polls(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  option_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (poll_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.series_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  series_id UUID NOT NULL REFERENCES public.series(id) ON DELETE CASCADE,
  unsubscribe_token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, series_id)
);

CREATE TABLE IF NOT EXISTS public.notification_digest_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  digest_kind TEXT NOT NULL CHECK (digest_kind IN ('weekly_creator_stats', 'episode_drop_alert')),
  recipient_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  series_id UUID REFERENCES public.series(id) ON DELETE SET NULL,
  delivery_mode TEXT NOT NULL CHECK (delivery_mode IN ('resend_live', 'dry_run_logged')),
  subject TEXT NOT NULL,
  metrics_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`;
