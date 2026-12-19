import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import type { User } from '@supabase/supabase-js';
import {
  AlertCircle,
  ArrowLeft,
  Lock,
  LogIn,
  RefreshCw,
  ServerCrash,
  ShieldAlert,
} from 'lucide-react';
import {
  isUserAdmin,
  requireAdminContext,
  resolveCanonicalOrigin,
} from '@/lib/auth/admin-guard';
import {
  isMakerCriteriaEnforced,
  normalizeCreatorClassState,
} from '@/lib/constants/classes';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient } from '@/lib/supabase/server';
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
  CuratorTelemetryToolRow,
} from '@/lib/types/phase3-class-curator.types';
import type { StudioProjectBrief } from '@/lib/types/phase9-studio-bridge.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';
import { AdminControlRoom } from '@/components/admin/AdminControlRoom';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Curator Console',
  description:
    'FableForge Curator Console for Showcase moderation, Collector/Patron/Maker class governance, claim links, and tool telemetry.',
  robots: {
    index: false,
    follow: false,
  },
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

interface RawEpisodeIdRow {
  id: string;
  series_id: string;
}

interface RawAffiliateClickRow {
  tool_slug: string | null;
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

function buildCuratorProfileRow(params: {
  authUser: User | null;
  creator: RawCreatorRow | null;
  publishedSeriesCount: number;
}): CuratorManagedProfileRow {
  const { authUser, creator, publishedSeriesCount } = params;
  const email = authUser?.email ?? null;
  const meta = extractUserMetadata(authUser);
  const normalized = normalizeCreatorClassState(creator);

  const fallbackEmailPrefix = email ? email.split('@')[0] : null;
  const displayName =
    creator?.display_name?.trim() ||
    meta.fullName ||
    fallbackEmailPrefix ||
    'FableForge Member';

  const avatarUrl = creator?.avatar_url ?? meta.avatarUrl ?? null;

  return {
    authUserId: authUser?.id ?? creator?.auth_user_id ?? null,
    creatorId: creator?.id ?? null,
    email,
    handle: creator?.handle ?? null,
    displayName,
    avatarUrl,
    isCurator: isUserAdmin(email),
    isClaimed: creator ? Boolean(creator.is_claimed) : false,
    tier: creator?.tier ?? 'free',
    profileClass: normalized.profile_class,
    makerLevel: normalized.maker_level,
    makerBadgeActive: normalized.maker_badge_active,
    makerCriteriaExempt: normalized.maker_criteria_exempt,
    studioBridgeEligible: normalized.studio_bridge_eligible,
    curatorNotes: creator?.curator_notes ?? null,
    lastMakerActivityAt: creator?.last_maker_activity_at ?? null,
    seriesCount: publishedSeriesCount,
    createdAt: creator?.created_at ?? authUser?.created_at ?? new Date().toISOString(),
  };
}

async function resolveSignedInEmailSafely(): Promise<string | null> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user?.email ?? null;
  } catch (err) {
    console.warn('[curator/page] Unable to resolve signed-in email for 403 card:', err);
    return null;
  }
}

export default async function CuratorConsolePage() {
  const hdrs = await headers();
  const canonicalOrigin = resolveCanonicalOrigin(hdrs);
  const guard = await requireAdminContext();

  if (!guard.ok) {
    if (guard.status === 401) {
      return (
        <div className="px-4 sm:px-5 md:px-0 py-8 sm:py-12">
          <div className="mx-auto max-w-lg rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63] tabular-nums">
              <Lock className="h-3.5 w-3.5 text-[#191817]" aria-hidden="true" />
              401 · Curator Auth Required
            </span>
            <div className="space-y-2">
              <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#191817]">
                Sign in to enter the Curator Console
              </h1>
              <p className="text-sm leading-relaxed text-[#6E6A63]">
                {guard.message} Access is restricted to verified Curator accounts listed in{' '}
                <span className="rounded bg-[#ECE9E1] px-1.5 py-0.5 text-xs font-semibold text-[#191817]">
                  ADMIN_EMAILS
                </span>
                .
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/login?next=/curator"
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
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F9ECE8] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#C84B31] tabular-nums">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              403 Restricted
            </span>
            <div className="space-y-2">
              <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#191817]">
                403 Restricted — Curator Access Only
              </h1>
              <p className="text-sm leading-relaxed text-[#6E6A63]">{guard.message}</p>
              {signedInEmail && (
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 text-xs text-[#6E6A63]">
                  Signed in as{' '}
                  <span className="font-semibold text-[#191817]">{signedInEmail}</span>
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
                href="/login?next=/curator"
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
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63] tabular-nums">
            <ServerCrash className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
            503 · Configuration Required
          </span>
          <div className="space-y-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#191817]">
              Curator Console Environment Not Ready
            </h1>
            <p className="text-sm leading-relaxed text-[#6E6A63]">
              {guard.message} Verify the following server environment variables in{' '}
              <span className="rounded bg-[#ECE9E1] px-1.5 py-0.5 text-xs font-semibold text-[#191817]">
                .env.local
              </span>{' '}
              or Vercel Project Settings:
            </p>
            <ul className="space-y-1.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 text-xs font-medium text-[#191817]">
              <li>• NEXT_PUBLIC_SUPABASE_URL</li>
              <li>• NEXT_PUBLIC_SUPABASE_ANON_KEY</li>
              <li>• SUPABASE_SERVICE_ROLE_KEY</li>
              <li>• ADMIN_EMAILS</li>
            </ul>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/curator"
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
  let clickRows: RawAffiliateClickRow[] = [];
  let authUsers: User[] = [];
  let schema0003Applied = true;
  let schema0004Applied = true;
  let schema0005Applied = true;
  let schema0006Applied = true;
  let schema0007Applied = true;
  let schema0008Applied = true;
  let schema0009Applied = true;
  let schema0010Applied = true;
  let openBountiesCount = 0;
  let studioBriefRows: StudioProjectBrief[] = [];
  let dbLoadError: string | null = null;

  try {
    const [
      seriesRes,
      creatorsRes,
      tokensRes,
      episodesRes,
      clicksRes,
      probeRes,
      bountiesRes,
      forgeProbeRes,
      takesProbeRes,
      xrayProbeRes,
      craftProofProbeRes,
      rosterProbeRes,
      studioBriefsRes,
      vaultShelvesProbeRes,
      authListRes,
    ] = await Promise.all([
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
      guard.adminClient.from('affiliate_clicks').select('tool_slug'),
      guard.adminClient.from('creators').select('profile_class').limit(1),
      guard.adminClient.from('canon_bounties').select('id, status'),
      guard.adminClient.from('forge_world_assets').select('id').limit(1),
      guard.adminClient.from('forge_shot_takes').select('id').limit(1),
      guard.adminClient.from('episode_xray_cues').select('id').limit(1),
      guard.adminClient.from('series_craft_comparisons').select('id').limit(1),
      guard.adminClient.from('studio_roster_profiles').select('id').limit(1),
      guard.adminClient
        .from('studio_project_briefs')
        .select('*')
        .order('created_at', { ascending: false }),
      guard.adminClient.from('user_vault_shelves').select('id').limit(1),
      guard.adminClient.auth.admin.listUsers({ page: 1, perPage: 500 }),
    ]);

    const firstError =
      seriesRes.error ??
      creatorsRes.error ??
      tokensRes.error ??
      episodesRes.error ??
      null;

    if (firstError) {
      console.error('[curator/page] Supabase curator console query failed:', firstError);
      dbLoadError = getReadableSupabaseError(
        firstError,
        'Unable to load Curator Console records from Supabase.'
      );
    } else {
      seriesRows = (seriesRes.data ?? []) as RawSeriesRow[];
      creatorRows = (creatorsRes.data ?? []) as RawCreatorRow[];
      tokenRows = (tokensRes.data ?? []) as RawClaimTokenRow[];
      episodeRows = (episodesRes.data ?? []) as RawEpisodeIdRow[];

      if (clicksRes.error) {
        console.warn(
          '[curator/page] affiliate_clicks telemetry warning:',
          clicksRes.error.message
        );
      } else {
        clickRows = (clicksRes.data ?? []) as RawAffiliateClickRow[];
      }

      schema0003Applied = !(probeRes.error && isMissingSchemaError(probeRes.error));

      if (bountiesRes.error) {
        if (isMissingSchemaError(bountiesRes.error)) {
          schema0004Applied = false;
          openBountiesCount = 0;
        } else {
          console.warn(
            '[curator/page] canon_bounties query warning:',
            bountiesRes.error.message
          );
          openBountiesCount = 0;
        }
      } else {
        schema0004Applied = true;
        openBountiesCount = (
          (bountiesRes.data ?? []) as Array<{ id: string; status: string }>
        ).filter((b) => b.status === 'open').length;
      }

      if (forgeProbeRes.error) {
        if (isMissingSchemaError(forgeProbeRes.error)) {
          schema0005Applied = false;
        } else {
          console.warn(
            '[curator/page] forge_world_assets probe warning:',
            forgeProbeRes.error.message
          );
          schema0005Applied = true;
        }
      } else {
        schema0005Applied = true;
      }

      if (takesProbeRes.error) {
        if (isMissingSchemaError(takesProbeRes.error)) {
          schema0006Applied = false;
        } else {
          console.warn(
            '[curator/page] forge_shot_takes probe warning:',
            takesProbeRes.error.message
          );
          schema0006Applied = true;
        }
      } else {
        schema0006Applied = true;
      }

      if (xrayProbeRes.error) {
        if (isMissingSchemaError(xrayProbeRes.error)) {
          schema0007Applied = false;
        } else {
          console.warn(
            '[curator/page] episode_xray_cues probe warning:',
            xrayProbeRes.error.message
          );
          schema0007Applied = true;
        }
      } else {
        schema0007Applied = true;
      }

      if (craftProofProbeRes.error) {
        if (isMissingSchemaError(craftProofProbeRes.error)) {
          schema0008Applied = false;
        } else {
          console.warn(
            '[curator/page] series_craft_comparisons probe warning:',
            craftProofProbeRes.error.message
          );
          schema0008Applied = true;
        }
      } else {
        schema0008Applied = true;
      }

      if (rosterProbeRes.error) {
        if (isMissingSchemaError(rosterProbeRes.error)) {
          schema0009Applied = false;
        } else {
          console.warn(
            '[curator/page] studio_roster_profiles probe warning:',
            rosterProbeRes.error.message
          );
          schema0009Applied = true;
        }
      } else {
        schema0009Applied = true;
      }

      if (studioBriefsRes.error) {
        if (isMissingSchemaError(studioBriefsRes.error)) {
          schema0009Applied = false;
          studioBriefRows = [];
        } else {
          console.warn(
            '[curator/page] studio_project_briefs query warning:',
            studioBriefsRes.error.message
          );
          studioBriefRows = [];
        }
      } else {
        studioBriefRows = (studioBriefsRes.data ?? []) as StudioProjectBrief[];
      }

      if (vaultShelvesProbeRes.error) {
        if (isMissingSchemaError(vaultShelvesProbeRes.error)) {
          schema0010Applied = false;
        } else {
          console.warn(
            '[curator/page] user_vault_shelves probe warning:',
            vaultShelvesProbeRes.error.message
          );
          schema0010Applied = true;
        }
      } else {
        schema0010Applied = true;
      }

      if (authListRes.error) {
        console.warn(
          '[curator/page] auth.admin.listUsers warning:',
          authListRes.error.message
        );
      } else {
        authUsers = authListRes.data.users;
      }
    }
  } catch (err) {
    console.error('[curator/page] Unexpected error loading curator snapshot:', err);
    dbLoadError = 'Unexpected network error communicating with Supabase.';
  }

  if (dbLoadError) {
    return (
      <div className="px-4 sm:px-5 md:px-0 py-8 sm:py-12">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#C84B31]/30 bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F9ECE8] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#C84B31]">
            <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
            Database Snapshot Error
          </span>
          <div className="space-y-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#191817]">
              Could not load Curator Console snapshot
            </h1>
            <p className="text-sm leading-relaxed text-[#6E6A63]">{dbLoadError}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/curator"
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
  for (const episode of episodeRows) {
    episodeCountBySeries.set(
      episode.series_id,
      (episodeCountBySeries.get(episode.series_id) ?? 0) + 1
    );
  }

  const seriesCountByCreator = new Map<string, number>();
  const publishedSeriesCountByCreator = new Map<string, number>();
  const uscoSeriesByCreator = new Map<string, boolean>();
  for (const s of seriesRows) {
    seriesCountByCreator.set(
      s.creator_id,
      (seriesCountByCreator.get(s.creator_id) ?? 0) + 1
    );
    if (s.is_published) {
      publishedSeriesCountByCreator.set(
        s.creator_id,
        (publishedSeriesCountByCreator.get(s.creator_id) ?? 0) + 1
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

  // Merge authUsers + public.creators into CuratorProfilesSnapshot
  const authUserById = new Map<string, User>();
  const managedProfiles: CuratorManagedProfileRow[] = [];

  for (const authUser of authUsers) {
    authUserById.set(authUser.id, authUser);
    const matchedCreator = creatorByAuthUserId.get(authUser.id) ?? null;
    managedProfiles.push(
      buildCuratorProfileRow({
        authUser,
        creator: matchedCreator,
        publishedSeriesCount: matchedCreator
          ? publishedSeriesCountByCreator.get(matchedCreator.id) ?? 0
          : 0,
      })
    );
  }

  for (const creator of creatorRows) {
    if (creator.auth_user_id && authUserById.has(creator.auth_user_id)) {
      continue;
    }
    managedProfiles.push(
      buildCuratorProfileRow({
        authUser: null,
        creator,
        publishedSeriesCount: publishedSeriesCountByCreator.get(creator.id) ?? 0,
      })
    );
  }

  managedProfiles.sort((a, b) => {
    const timeA = Date.parse(a.createdAt);
    const timeB = Date.parse(b.createdAt);
    const safeA = Number.isFinite(timeA) ? timeA : 0;
    const safeB = Number.isFinite(timeB) ? timeB : 0;
    return safeB - safeA;
  });

  const profilesSnapshot: CuratorProfilesSnapshot = {
    schema0003Applied,
    criteriaEnforced: isMakerCriteriaEnforced(),
    totalAuthUsers: authUsers.length,
    profiles: managedProfiles,
  };

  // Aggregate affiliate_clicks per toolSlug
  const clickCountsBySlug = new Map<string, number>();
  for (const click of clickRows) {
    const slug = typeof click.tool_slug === 'string' ? click.tool_slug.trim() : '';
    if (!slug) continue;
    clickCountsBySlug.set(slug, (clickCountsBySlug.get(slug) ?? 0) + 1);
  }

  const telemetryTools: CuratorTelemetryToolRow[] = Array.from(
    clickCountsBySlug.entries()
  )
    .map(([toolSlug, clicks]) => ({ toolSlug, clicks }))
    .sort((a, b) => b.clicks - a.clicks);

  const initialStudioBriefs: StudioProjectBrief[] = studioBriefRows.map((brief) => {
    const targetCreator = brief.target_creator_id
      ? creatorById.get(brief.target_creator_id)
      : undefined;
    return {
      ...brief,
      preferred_tools: Array.isArray(brief.preferred_tools) ? brief.preferred_tools : [],
      target_creator_handle: targetCreator?.handle ?? brief.target_creator_handle ?? null,
      target_creator_name: targetCreator?.display_name ?? brief.target_creator_name ?? null,
    };
  });

  return (
    <AdminControlRoom
      initialSnapshot={snapshot}
      profilesSnapshot={profilesSnapshot}
      telemetryTools={telemetryTools}
      curatorEmail={guard.email}
      schema0004Applied={schema0004Applied}
      schema0005Applied={schema0005Applied}
      schema0006Applied={schema0006Applied}
      schema0007Applied={schema0007Applied}
      schema0008Applied={schema0008Applied}
      schema0009Applied={schema0009Applied}
      schema0010Applied={schema0010Applied}
      initialStudioBriefs={initialStudioBriefs}
      openBountiesCount={openBountiesCount}
    />
  );
}
