import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { AlertCircle } from 'lucide-react';
import { GuildDeskPanel } from '@/components/ops/GuildDeskPanel';
import { RetryRouteButton } from '@/components/shared/RetryRouteButton';
import { resolveCanonicalOrigin } from '@/lib/auth/admin-guard';
import { hasCapability, parseBreakGlassEmails } from '@/lib/auth/staff-capabilities';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import {
  isMakerCriteriaEnforced,
  normalizeCreatorClassState,
} from '@/lib/constants/classes';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  Creator,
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
import type {
  CuratorManagedProfileRow,
  CuratorProfilesSnapshot,
} from '@/lib/types/phase3-class-curator.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Guild & Concierge',
  robots: { index: false, follow: false },
};

interface RawCreatorRow extends Partial<Creator> {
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

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractUserMetadata(user: User | null | undefined): {
  fullName: string | null;
  avatarUrl: string | null;
} {
  if (!user || !isPlainRecord(user.user_metadata)) {
    return { fullName: null, avatarUrl: null };
  }
  const meta = user.user_metadata;
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (typeof meta.display_name === 'string' && meta.display_name.trim()) ||
    null;
  const rawAvatar =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null;
  return {
    fullName: rawName ? rawName.slice(0, 80) : null,
    avatarUrl: rawAvatar && isSafeExternalHttpUrl(rawAvatar) ? rawAvatar : null,
  };
}

export default async function GuildDeskPage() {
  const session = await getStaffSession();
  if (!session.isAuthenticated) {
    redirect('/login?next=/curator/guild');
  }
  if (!hasCapability(session, 'guild:read')) {
    redirect('/curator');
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return (
      <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-6 space-y-4">
        <h1 className="font-serif text-xl font-medium text-[#191817]">
          Guild desk temporarily unavailable
        </h1>
        <RetryRouteButton label="Retry" />
      </div>
    );
  }

  const hdrs = await headers();
  const canonicalOrigin = resolveCanonicalOrigin(hdrs);
  const breakGlassEmails = parseBreakGlassEmails(process.env.ADMIN_EMAILS);

  const [
    seriesRes,
    creatorsRes,
    tokensRes,
    episodesRes,
    probeRes,
    bountiesRes,
    authListRes,
  ] = await Promise.all([
    adminClient.from('series').select('*').order('created_at', { ascending: false }),
    adminClient.from('creators').select('*').order('created_at', { ascending: false }),
    adminClient.from('creator_claim_tokens').select('*'),
    adminClient.from('episodes').select('id, series_id'),
    adminClient.from('creators').select('profile_class').limit(1),
    adminClient
      .from('canon_bounties')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'open'),
    adminClient.auth.admin.listUsers({ page: 1, perPage: 500 }),
  ]);

  const firstError =
    seriesRes.error ?? creatorsRes.error ?? tokensRes.error ?? episodesRes.error ?? null;

  if (firstError) {
    console.error('[curator/guild] Supabase query failed:', firstError);
    return (
      <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-6 sm:p-8 space-y-4">
        <div className="flex items-center gap-2 text-[#C84B31]">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
          <h1 className="font-serif text-xl font-medium text-[#191817]">
            Could not load Guild desk records
          </h1>
        </div>
        <p className="text-sm text-[#6E6A63]">
          {getReadableSupabaseError(firstError, 'Unable to load creator and series records.')}
        </p>
        <RetryRouteButton label="Retry Guild Desk" />
      </div>
    );
  }

  const seriesRows = (seriesRes.data ?? []) as RawSeriesRow[];
  const creatorRows = (creatorsRes.data ?? []) as RawCreatorRow[];
  const tokenRows = (tokensRes.data ?? []) as RawClaimTokenRow[];
  const episodeRows = (episodesRes.data ?? []) as Array<{ id: string; series_id: string }>;
  const authUsers: User[] = authListRes.error ? [] : authListRes.data.users;
  const schema0003Applied = !(probeRes.error && isMissingSchemaError(probeRes.error));
  const openBountiesCount =
    bountiesRes.error && isMissingSchemaError(bountiesRes.error)
      ? 0
      : bountiesRes.count ?? 0;

  if (authListRes.error) {
    console.warn('[curator/guild] auth.admin.listUsers warning:', authListRes.error.message);
  }

  const creatorById = new Map<string, RawCreatorRow>();
  const creatorByAuthUserId = new Map<string, RawCreatorRow>();
  for (const creator of creatorRows) {
    creatorById.set(creator.id, creator);
    if (creator.auth_user_id) {
      creatorByAuthUserId.set(creator.auth_user_id, creator);
    }
  }

  const tokenByCreator = new Map<string, RawClaimTokenRow>();
  for (const tokenRow of tokenRows) {
    tokenByCreator.set(tokenRow.creator_id, tokenRow);
  }

  const episodeCountBySeries = new Map<string, number>();
  for (const ep of episodeRows) {
    episodeCountBySeries.set(ep.series_id, (episodeCountBySeries.get(ep.series_id) ?? 0) + 1);
  }

  const seriesCountByCreator = new Map<string, number>();
  const publishedCountByCreator = new Map<string, number>();
  const uscoSeriesByCreator = new Map<string, boolean>();
  for (const s of seriesRows) {
    seriesCountByCreator.set(s.creator_id, (seriesCountByCreator.get(s.creator_id) ?? 0) + 1);
    if (s.is_published) {
      publishedCountByCreator.set(
        s.creator_id,
        (publishedCountByCreator.get(s.creator_id) ?? 0) + 1
      );
    }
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
    if (!t.claim_token || t.claimed_at !== null) return false;
    const expiresMs = new Date(t.expires_at).getTime();
    return Number.isFinite(expiresMs) && expiresMs > nowMs;
  }).length;
  const claimedCreators = mappedCreators.filter((c) => c.is_claimed).length;

  const kpis: AdminKpiSummary = {
    totalSeries: mappedSeries.length,
    publishedSeries: mappedSeries.filter((s) => s.is_published).length,
    featuredSeries: mappedSeries.filter((s) => s.is_featured).length,
    totalCreators: mappedCreators.length,
    unclaimedCreators: mappedCreators.length - claimedCreators,
    claimedCreators,
    activeClaimTokens,
    totalEpisodes: episodeRows.length,
  };

  const dashboardSnapshot: AdminDashboardSnapshot = {
    kpis,
    series: mappedSeries,
    creators: mappedCreators,
    canonicalOrigin,
    generatedAt: new Date(nowMs).toISOString(),
  };

  const authUserById = new Map<string, User>();
  const profiles: CuratorManagedProfileRow[] = [];

  const toRow = (authUser: User | null, creator: RawCreatorRow | null): CuratorManagedProfileRow => {
    const email = authUser?.email ?? null;
    const meta = extractUserMetadata(authUser);
    const normalized = normalizeCreatorClassState(creator);
    const displayName =
      creator?.display_name?.trim() ||
      meta.fullName ||
      (email ? email.split('@')[0] : null) ||
      'FableForge Member';
    return {
      authUserId: authUser?.id ?? creator?.auth_user_id ?? null,
      creatorId: creator?.id ?? null,
      email,
      handle: creator?.handle ?? null,
      displayName,
      avatarUrl: creator?.avatar_url ?? meta.avatarUrl ?? null,
      isCurator: Boolean(email && breakGlassEmails.has(email.trim().toLowerCase())),
      isClaimed: creator ? Boolean(creator.is_claimed) : false,
      tier: creator?.tier ?? 'free',
      profileClass: normalized.profile_class,
      makerLevel: normalized.maker_level,
      makerBadgeActive: normalized.maker_badge_active,
      makerCriteriaExempt: normalized.maker_criteria_exempt,
      studioBridgeEligible: normalized.studio_bridge_eligible,
      curatorNotes: creator?.curator_notes ?? null,
      lastMakerActivityAt: creator?.last_maker_activity_at ?? null,
      seriesCount: creator ? publishedCountByCreator.get(creator.id) ?? 0 : 0,
      createdAt: creator?.created_at ?? authUser?.created_at ?? new Date(nowMs).toISOString(),
    };
  };

  for (const authUser of authUsers) {
    authUserById.set(authUser.id, authUser);
    profiles.push(toRow(authUser, creatorByAuthUserId.get(authUser.id) ?? null));
  }
  for (const creator of creatorRows) {
    if (creator.auth_user_id && authUserById.has(creator.auth_user_id)) continue;
    profiles.push(toRow(null, creator));
  }
  profiles.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0));

  const profilesSnapshot: CuratorProfilesSnapshot = {
    schema0003Applied,
    criteriaEnforced: isMakerCriteriaEnforced(),
    totalAuthUsers: authUsers.length,
    profiles,
  };

  return (
    <GuildDeskPanel
      session={session}
      dashboardSnapshot={dashboardSnapshot}
      profilesSnapshot={profilesSnapshot}
      openBountiesCount={openBountiesCount}
      schema0003Applied={schema0003Applied}
    />
  );
}
