import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Lock,
  LogIn,
  RefreshCw,
  ServerCrash,
  ShieldAlert,
} from 'lucide-react';
import { requireAdminContext, resolveCanonicalOrigin } from '@/lib/auth/admin-guard';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import { createClient } from '@/lib/supabase/server';
import type {
  CreatorTier,
  SeriesAspectRatio,
  SeriesFormat,
} from '@/lib/types/database.types';
import type {
  AdminCreatorRow,
  AdminDashboardSnapshot,
  AdminKpiSummary,
  AdminSeriesRow,
} from '@/lib/types/phase1-admin-claim.types';
import { AdminControlRoom } from '@/components/admin/AdminControlRoom';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Founder Control Room',
  description:
    'FableForge Phase 1 moderation queue and creator claim token control room.',
  robots: {
    index: false,
    follow: false,
  },
};

interface RawCreatorRow {
  id: string;
  handle: string;
  display_name: string;
  avatar_url: string | null;
  tier: CreatorTier;
  is_claimed: boolean;
  is_concierge_seeded?: boolean | null;
  usco_verified?: boolean | null;
  x_handle: string | null;
  reddit_handle: string | null;
  youtube_channel_url: string | null;
  created_at: string;
}

interface RawSeriesRow {
  id: string;
  creator_id: string;
  title: string;
  slug: string;
  logline: string;
  format_type: SeriesFormat;
  primary_aspect_ratio: SeriesAspectRatio;
  genre_tags: string[] | null;
  cover_poster_url?: string | null;
  poster_url?: string | null;
  usco_human_authorship_verified?: boolean | null;
  is_published: boolean;
  is_featured: boolean;
  created_at: string;
  updated_at?: string | null;
}

interface RawClaimTokenRow {
  creator_id: string;
  claim_token: string;
  expires_at: string;
  claimed_at: string | null;
}

interface RawEpisodeIdRow {
  id: string;
  series_id: string;
}

async function resolveSignedInEmailSafely(): Promise<string | null> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user?.email ?? null;
  } catch (err) {
    console.warn('[admin/page] Unable to resolve signed-in email for 403 card:', err);
    return null;
  }
}

export default async function AdminPage() {
  const hdrs = await headers();
  const canonicalOrigin = resolveCanonicalOrigin(hdrs);
  const guard = await requireAdminContext();

  if (!guard.ok) {
    if (guard.status === 401) {
      return (
        <div className="px-4 sm:px-5 md:px-0 py-8 sm:py-12">
          <div className="mx-auto max-w-lg rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              <Lock className="h-3.5 w-3.5 text-[#191817]" aria-hidden="true" />
              401 · Founder Auth Required
            </span>
            <div className="space-y-2">
              <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#191817]">
                Sign in to enter the Control Room
              </h1>
              <p className="text-sm leading-relaxed text-[#6E6A63]">
                {guard.message} Access is restricted to verified founder accounts listed in{' '}
                <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-mono text-xs text-[#191817]">
                  ADMIN_EMAILS
                </code>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/login?next=/admin"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                Sign in with Google
              </Link>
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors"
              >
                <ArrowLeft className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
                Return to Showcase
              </Link>
            </div>
          </div>
        </div>
      );
    }

    if (guard.status === 403) {
      const signedInEmail = await resolveSignedInEmailSafely();
      return (
        <div className="px-4 sm:px-5 md:px-0 py-8 sm:py-12">
          <div className="mx-auto max-w-lg rounded-2xl border border-[#C84B31]/30 bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C84B31]/10 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#C84B31]">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              403 Restricted
            </span>
            <div className="space-y-2">
              <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#191817]">
                403 Restricted — Founder Access Only
              </h1>
              <p className="text-sm leading-relaxed text-[#6E6A63]">
                {guard.message}
              </p>
              {signedInEmail && (
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 text-xs text-[#6E6A63]">
                  Signed in as{' '}
                  <span className="font-mono font-medium text-[#191817]">
                    {signedInEmail}
                  </span>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                Back to Showcase
              </Link>
              <Link
                href="/login?next=/admin"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors"
              >
                Switch Account
              </Link>
            </div>
          </div>
        </div>
      );
    }

    // 503 Configuration Recovery Card
    return (
      <div className="px-4 sm:px-5 md:px-0 py-8 sm:py-12">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
            <ServerCrash className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
            503 · Configuration Required
          </span>
          <div className="space-y-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#191817]">
              Control Room Environment Not Ready
            </h1>
            <p className="text-sm leading-relaxed text-[#6E6A63]">
              {guard.message} Verify the following server environment variables in{' '}
              <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-mono text-xs text-[#191817]">
                .env.local
              </code>{' '}
              or Vercel Project Settings:
            </p>
            <ul className="space-y-1.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 font-mono text-xs text-[#191817]">
              <li>• NEXT_PUBLIC_SUPABASE_URL</li>
              <li>• NEXT_PUBLIC_SUPABASE_ANON_KEY</li>
              <li>• SUPABASE_SERVICE_ROLE_KEY</li>
              <li>• ADMIN_EMAILS</li>
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/admin"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry Check
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors"
            >
              <ArrowLeft className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
              Return to Showcase
            </Link>
          </div>
        </div>
      </div>
    );
  }

  let seriesRows: RawSeriesRow[] = [];
  let creatorRows: RawCreatorRow[] = [];
  let tokenRows: RawClaimTokenRow[] = [];
  let episodeRows: RawEpisodeIdRow[] = [];
  let dbLoadError: string | null = null;

  try {
    const [seriesRes, creatorsRes, tokensRes, episodesRes] = await Promise.all([
      guard.adminClient
        .from('series')
        .select('*')
        .order('created_at', { ascending: false }),
      guard.adminClient
        .from('creators')
        .select('*')
        .order('created_at', { ascending: false }),
      guard.adminClient.from('creator_claim_tokens').select('*'),
      guard.adminClient.from('episodes').select('id, series_id'),
    ]);

    const firstError =
      seriesRes.error ??
      creatorsRes.error ??
      tokensRes.error ??
      episodesRes.error ??
      null;

    if (firstError) {
      console.error('[admin/page] Supabase control room query failed:', firstError);
      dbLoadError = getReadableSupabaseError(
        firstError,
        'Unable to load Founder Control Room records from Supabase.'
      );
    } else {
      seriesRows = (seriesRes.data ?? []) as RawSeriesRow[];
      creatorRows = (creatorsRes.data ?? []) as RawCreatorRow[];
      tokenRows = (tokensRes.data ?? []) as RawClaimTokenRow[];
      episodeRows = (episodesRes.data ?? []) as RawEpisodeIdRow[];
    }
  } catch (err) {
    console.error('[admin/page] Unexpected error loading dashboard snapshot:', err);
    dbLoadError = 'Unexpected network error communicating with Supabase.';
  }

  if (dbLoadError) {
    return (
      <div className="px-4 sm:px-5 md:px-0 py-8 sm:py-12">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#C84B31]/30 bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#C84B31]/10 px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wider text-[#C84B31]">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
            Database Snapshot Error
          </span>
          <div className="space-y-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#191817]">
              Could not load Control Room snapshot
            </h1>
            <p className="text-sm leading-relaxed text-[#6E6A63]">{dbLoadError}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/admin"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Retry Snapshot
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors"
            >
              <ArrowLeft className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
              Return to Showcase
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const creatorById = new Map<string, RawCreatorRow>();
  for (const creator of creatorRows) {
    creatorById.set(creator.id, creator);
  }

  const tokenByCreator = new Map<string, RawClaimTokenRow>();
  for (const tokenRow of tokenRows) {
    tokenByCreator.set(tokenRow.creator_id, tokenRow);
  }

  const episodeCountBySeries = new Map<string, number>();
  for (const episode of episodeRows) {
    episodeCountBySeries.set(
      episode.series_id,
      (episodeCountBySeries.get(episode.series_id) ?? 0) + 1
    );
  }

  const seriesCountByCreator = new Map<string, number>();
  const uscoSeriesByCreator = new Map<string, boolean>();
  for (const s of seriesRows) {
    seriesCountByCreator.set(s.creator_id, (seriesCountByCreator.get(s.creator_id) ?? 0) + 1);
    if (s.usco_human_authorship_verified) {
      uscoSeriesByCreator.set(s.creator_id, true);
    }
  }

  const mappedSeries: AdminSeriesRow[] = seriesRows.map((s) => {
    const owner = creatorById.get(s.creator_id);
    const resolvedUsco =
      typeof s.usco_human_authorship_verified === 'boolean'
        ? s.usco_human_authorship_verified
        : Boolean(owner?.usco_verified);

    return {
      id: s.id,
      creator_id: s.creator_id,
      creator_handle: owner?.handle ?? 'unknown',
      creator_display_name: owner?.display_name ?? 'Unknown Creator',
      creator_is_claimed: Boolean(owner?.is_claimed),
      title: s.title,
      slug: s.slug,
      logline: s.logline,
      format_type: s.format_type,
      primary_aspect_ratio: s.primary_aspect_ratio,
      genre_tags: Array.isArray(s.genre_tags) ? s.genre_tags : [],
      poster_url: s.poster_url ?? s.cover_poster_url ?? null,
      episode_count: episodeCountBySeries.get(s.id) ?? 0,
      is_published: Boolean(s.is_published),
      is_featured: Boolean(s.is_featured),
      usco_verified: resolvedUsco,
      created_at: s.created_at,
      updated_at: s.updated_at ?? s.created_at,
    };
  });

  const mappedCreators: AdminCreatorRow[] = creatorRows.map((c) => {
    const token = tokenByCreator.get(c.id);
    const claimToken = token?.claim_token ?? null;
    const claimUrl = claimToken ? `${canonicalOrigin}/claim/${claimToken}` : null;
    const resolvedUsco =
      typeof c.usco_verified === 'boolean'
        ? c.usco_verified
        : Boolean(uscoSeriesByCreator.get(c.id));
    const isConciergeSeeded =
      typeof c.is_concierge_seeded === 'boolean'
        ? c.is_concierge_seeded
        : !c.is_claimed || Boolean(token);

    return {
      id: c.id,
      handle: c.handle,
      display_name: c.display_name,
      avatar_url: c.avatar_url ?? null,
      tier: c.tier,
      is_claimed: Boolean(c.is_claimed),
      is_concierge_seeded: isConciergeSeeded,
      usco_verified: resolvedUsco,
      x_handle: c.x_handle ?? null,
      reddit_handle: c.reddit_handle ?? null,
      youtube_channel_url: c.youtube_channel_url ?? null,
      created_at: c.created_at,
      series_count: seriesCountByCreator.get(c.id) ?? 0,
      claim_token: claimToken,
      claim_expires_at: token?.expires_at ?? null,
      claim_claimed_at: token?.claimed_at ?? null,
      claim_url: claimUrl,
    };
  });

  const nowMs = Date.now();
  const activeClaimTokens = tokenRows.filter((t) => {
    if (!t.claim_token || t.claimed_at !== null) {
      return false;
    }
    const expiresMs = new Date(t.expires_at).getTime();
    return Number.isFinite(expiresMs) && expiresMs > nowMs;
  }).length;

  const claimedCreators = mappedCreators.filter((c) => c.is_claimed).length;
  const unclaimedCreators = mappedCreators.length - claimedCreators;

  const kpis: AdminKpiSummary = {
    totalSeries: mappedSeries.length,
    publishedSeries: mappedSeries.filter((s) => s.is_published).length,
    featuredSeries: mappedSeries.filter((s) => s.is_featured).length,
    totalCreators: mappedCreators.length,
    unclaimedCreators,
    claimedCreators,
    activeClaimTokens,
    totalEpisodes: episodeRows.length,
  };

  const snapshot: AdminDashboardSnapshot = {
    kpis,
    series: mappedSeries,
    creators: mappedCreators,
    canonicalOrigin,
    generatedAt: new Date(nowMs).toISOString(),
  };

  return <AdminControlRoom initialSnapshot={snapshot} adminEmail={guard.email} />;
}
