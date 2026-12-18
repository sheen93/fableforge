import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { AlertCircle, KeyRound, LogIn, RefreshCw, ShieldAlert } from 'lucide-react';
import { requireAdminContext, resolveCanonicalOrigin } from '@/lib/auth/admin-guard';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import { createClient } from '@/lib/supabase/server';
import type { CreatorTier } from '@/lib/types/database.types';
import type { ConciergeExistingCreatorOption } from '@/lib/types/phase1-admin-claim.types';
import { ConciergeIngestionStudio } from '@/components/admin/ConciergeIngestionStudio';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '3-Minute Concierge Ingestion Studio',
  description:
    'Curator concierge ingestion workflow for seeding creator channels, external video embeds, Show Bibles, class ranks, and 1-click claim tokens.',
  robots: {
    index: false,
    follow: false,
  },
};

interface RawCreatorRecord {
  id: string;
  handle: string;
  display_name: string;
  tier: CreatorTier;
  is_claimed: boolean;
  x_handle: string | null;
  reddit_handle: string | null;
  youtube_channel_url: string | null;
  usco_verified?: boolean | null;
}

interface RawClaimTokenRecord {
  creator_id: string;
  claim_token: string;
  claimed_at: string | null;
}

interface RawSeriesUscoRecord {
  creator_id: string;
  usco_human_authorship_verified: boolean;
}

async function resolveSignedInEmailSafely(): Promise<string | null> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user?.email ?? null;
  } catch (err) {
    console.warn('[curator/concierge] Unable to resolve signed-in email for 403 card:', err);
    return null;
  }
}

export default async function CuratorConciergePage() {
  const hdrs = await headers();
  const canonicalOrigin = resolveCanonicalOrigin(hdrs);
  const guard = await requireAdminContext();

  if (!guard.ok) {
    if (guard.status === 401) {
      return (
        <div className="px-4 sm:px-5 md:px-0 pt-6 md:pt-2">
          <div className="mx-auto max-w-xl rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_8px_28px_rgba(25,24,23,0.06)] space-y-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
                <LogIn className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63] tabular-nums">
                  401 · Authentication Required
                </p>
                <h1 className="font-serif text-2xl font-medium text-[#191817]">
                  Curator Sign-In Required
                </h1>
              </div>
            </div>

            <p className="text-sm text-[#6E6A63] leading-relaxed">{guard.message}</p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/login?next=/curator/concierge"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>Sign In to Concierge Studio</span>
              </Link>
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                Return to FableForge
              </Link>
            </div>
          </div>
        </div>
      );
    }

    if (guard.status === 403) {
      const signedInEmail = await resolveSignedInEmailSafely();
      return (
        <div className="px-4 sm:px-5 md:px-0 pt-6 md:pt-2">
          <div className="mx-auto max-w-xl rounded-2xl border border-[#C84B31]/30 bg-white p-6 sm:p-8 shadow-[0_8px_28px_rgba(25,24,23,0.06)] space-y-5">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F9ECE8] text-[#C84B31]">
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              </span>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C84B31] tabular-nums">
                  403 · Curator Access Only
                </p>
                <h1 className="font-serif text-2xl font-medium text-[#191817]">
                  Access Restricted to Curators
                </h1>
              </div>
            </div>

            <p className="text-sm text-[#6E6A63] leading-relaxed">
              {guard.message} Only accounts listed in{' '}
              <span className="rounded bg-[#ECE9E1] px-1.5 py-0.5 text-xs font-semibold text-[#191817]">
                ADMIN_EMAILS
              </span>{' '}
              may access the Concierge Ingestion Studio.
            </p>

            {signedInEmail && (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 text-xs text-[#6E6A63]">
                Signed in as{' '}
                <span className="font-semibold text-[#191817]">{signedInEmail}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href="/"
                className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
              >
                Return to Discovery Feed
              </Link>
              <Link
                href="/login?next=/curator/concierge"
                className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                Switch Account
              </Link>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="px-4 sm:px-5 md:px-0 pt-6 md:pt-2">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#C84B31]/30 bg-white p-6 sm:p-8 shadow-[0_8px_28px_rgba(25,24,23,0.06)] space-y-5">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#F9ECE8] text-[#C84B31]">
              <KeyRound className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C84B31] tabular-nums">
                503 · Environment Recovery
              </p>
              <h1 className="font-serif text-2xl font-medium text-[#191817]">
                Concierge Service Role Unavailable
              </h1>
            </div>
          </div>

          <p className="text-sm text-[#6E6A63] leading-relaxed">{guard.message}</p>

          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 text-xs text-[#191817] space-y-1">
            <p className="font-semibold">Required server environment variables:</p>
            <p>· NEXT_PUBLIC_SUPABASE_URL</p>
            <p>· NEXT_PUBLIC_SUPABASE_ANON_KEY</p>
            <p>· SUPABASE_SERVICE_ROLE_KEY</p>
            <p>· ADMIN_EMAILS</p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/curator/concierge"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Retry Connection</span>
            </Link>
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              Return to Feed
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const [creatorsRes, tokensRes, seriesUscoRes] = await Promise.all([
    guard.adminClient
      .from('creators')
      .select('*')
      .order('created_at', { ascending: false }),
    guard.adminClient
      .from('creator_claim_tokens')
      .select('creator_id, claim_token, claimed_at'),
    guard.adminClient
      .from('series')
      .select('creator_id, usco_human_authorship_verified'),
  ]);

  if (creatorsRes.error) {
    console.error('[curator/concierge] Failed loading creators:', creatorsRes.error);
    return (
      <div className="px-4 sm:px-5 md:px-0 pt-6 md:pt-2">
        <div className="mx-auto max-w-xl rounded-2xl border border-[#C84B31]/30 bg-white p-6 sm:p-8 shadow-[0_8px_28px_rgba(25,24,23,0.06)] space-y-4">
          <div className="flex items-center gap-2.5 text-[#C84B31]">
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
            <h1 className="font-serif text-xl font-medium text-[#191817]">
              Unable to Load Concierge Directory
            </h1>
          </div>
          <p className="text-sm text-[#6E6A63]">
            {getReadableSupabaseError(
              creatorsRes.error,
              'Could not load existing creators from Supabase.'
            )}
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/curator/concierge"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Retry</span>
            </Link>
            <Link
              href="/curator"
              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817]"
            >
              Back to Curator Console
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (tokensRes.error) {
    console.warn('[curator/concierge] creator_claim_tokens lookup warning:', tokensRes.error.message);
  }
  if (seriesUscoRes.error) {
    console.warn('[curator/concierge] series USCO lookup warning:', seriesUscoRes.error.message);
  }

  const activeTokenByCreator = new Map<string, string>();
  for (const row of (tokensRes.data ?? []) as RawClaimTokenRecord[]) {
    if (!row.claimed_at && row.claim_token) {
      activeTokenByCreator.set(row.creator_id, row.claim_token);
    }
  }

  const uscoCreators = new Set<string>();
  for (const row of (seriesUscoRes.data ?? []) as RawSeriesUscoRecord[]) {
    if (row.usco_human_authorship_verified) {
      uscoCreators.add(row.creator_id);
    }
  }

  const existingCreators: ConciergeExistingCreatorOption[] = (
    (creatorsRes.data ?? []) as RawCreatorRecord[]
  ).map((creator) => ({
    id: creator.id,
    handle: creator.handle,
    display_name: creator.display_name,
    tier: creator.tier,
    is_claimed: Boolean(creator.is_claimed),
    usco_verified: Boolean(creator.usco_verified) || uscoCreators.has(creator.id),
    x_handle: creator.x_handle ?? null,
    reddit_handle: creator.reddit_handle ?? null,
    youtube_channel_url: creator.youtube_channel_url ?? null,
    claim_token: activeTokenByCreator.get(creator.id) ?? null,
  }));

  return (
    <ConciergeIngestionStudio
      existingCreators={existingCreators}
      curatorEmail={guard.email}
      canonicalOrigin={canonicalOrigin}
    />
  );
}
