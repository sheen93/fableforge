import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { ConciergeIngestionStudio } from '@/components/admin/ConciergeIngestionStudio';
import { RetryRouteButton } from '@/components/shared/RetryRouteButton';
import { resolveCanonicalOrigin } from '@/lib/auth/admin-guard';
import { hasAnyCapability, hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import type { CreatorTier } from '@/lib/types/database.types';
import type { ConciergeExistingCreatorOption } from '@/lib/types/phase1-admin-claim.types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Concierge Desk',
  description:
    'Concierge ingestion desk for seeding creator channels, external video embeds, Show Bibles, class ranks, and claim links.',
  robots: { index: false, follow: false },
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

export default async function CuratorConciergePage() {
  const session = await getStaffSession();
  if (!session.isAuthenticated) {
    redirect('/login?next=/curator/concierge');
  }
  if (!hasAnyCapability(session, ['guild:concierge_create', 'guild:read'])) {
    redirect('/curator');
  }

  const hdrs = await headers();
  const canonicalOrigin = resolveCanonicalOrigin(hdrs);
  const adminClient = createAdminClient();
  const readOnly = !hasCapability(session, 'guild:concierge_create');

  if (!adminClient) {
    return (
      <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
        <div className="flex items-center gap-2.5 text-[#C84B31]">
          <AlertCircle className="h-5 w-5" aria-hidden="true" />
          <h1 className="font-serif text-xl font-medium text-[#191817]">
            Concierge database service temporarily unavailable
          </h1>
        </div>
        <p className="text-sm text-[#6E6A63]">
          Administrative database services are not responding right now. Please retry shortly.
        </p>
        <div className="flex flex-wrap gap-3">
          <RetryRouteButton label="Retry Connection" />
          <Link
            href="/curator/guild"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817]"
          >
            <ArrowLeft className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
            <span>Back to Guild Desk</span>
          </Link>
        </div>
      </div>
    );
  }

  const [creatorsRes, tokensRes, seriesUscoRes] = await Promise.all([
    adminClient.from('creators').select('*').order('created_at', { ascending: false }),
    adminClient
      .from('creator_claim_tokens')
      .select('creator_id, claim_token, claimed_at'),
    adminClient
      .from('series')
      .select('creator_id, usco_human_authorship_verified'),
  ]);

  if (creatorsRes.error) {
    console.error('[curator/concierge] Failed loading creators:', creatorsRes.error);
    return (
      <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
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
          <RetryRouteButton label="Retry" />
          <Link
            href="/curator/guild"
            className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817]"
          >
            Back to Guild Desk
          </Link>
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
      curatorEmail={session.email ?? ''}
      canonicalOrigin={canonicalOrigin}
      readOnly={readOnly}
    />
  );
}
