import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AlthingDeskPanel } from '@/components/ops/AlthingDeskPanel';
import { RetryRouteButton } from '@/components/shared/RetryRouteButton';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import { normalizeCreatorClassState } from '@/lib/constants/classes';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type { Creator, CreatorTier } from '@/lib/types/database.types';
import type { CuratorManagedProfileRow } from '@/lib/types/phase3-class-curator.types';
import type { StudioProjectBrief } from '@/lib/types/phase9-studio-bridge.types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Althing Deals',
  robots: { index: false, follow: false },
};

interface RawCreatorRow extends Partial<Creator> {
  id: string;
  handle: string;
  display_name: string;
  avatar_url: string | null;
  tier: CreatorTier;
  is_claimed: boolean;
  created_at: string;
}

export default async function AlthingDeskPage() {
  const session = await getStaffSession();
  if (!session.isAuthenticated) {
    redirect('/login?next=/curator/althing');
  }
  if (!hasCapability(session, 'althing:read')) {
    redirect('/curator');
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return (
      <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-6 space-y-4">
        <h1 className="font-serif text-xl font-medium text-[#191817]">
          Althing desk temporarily unavailable
        </h1>
        <RetryRouteButton label="Retry" />
      </div>
    );
  }

  const [briefsRes, creatorsRes, seriesRes] = await Promise.all([
    adminClient
      .from('studio_project_briefs')
      .select('*')
      .order('created_at', { ascending: false }),
    adminClient.from('creators').select('*').order('created_at', { ascending: false }),
    adminClient.from('series').select('creator_id, is_published'),
  ]);

  const schema0009Applied = !(
    briefsRes.error && isMissingSchemaError(briefsRes.error)
  );
  if (briefsRes.error && schema0009Applied) {
    console.warn('[curator/althing] briefs query warning:', briefsRes.error.message);
  }

  const creatorRows = (creatorsRes.data ?? []) as RawCreatorRow[];
  const publishedCountByCreator = new Map<string, number>();
  for (const s of (seriesRes.data ?? []) as Array<{
    creator_id: string;
    is_published: boolean;
  }>) {
    if (s.is_published) {
      publishedCountByCreator.set(
        s.creator_id,
        (publishedCountByCreator.get(s.creator_id) ?? 0) + 1
      );
    }
  }

  const creatorById = new Map<string, RawCreatorRow>();
  for (const c of creatorRows) {
    creatorById.set(c.id, c);
  }

  const initialBriefs: StudioProjectBrief[] = schema0009Applied
    ? ((briefsRes.data ?? []) as StudioProjectBrief[]).map((brief) => {
        const target = brief.target_creator_id
          ? creatorById.get(brief.target_creator_id)
          : undefined;
        return {
          ...brief,
          preferred_tools: Array.isArray(brief.preferred_tools)
            ? brief.preferred_tools
            : [],
          target_creator_handle: target?.handle ?? brief.target_creator_handle ?? null,
          target_creator_name: target?.display_name ?? brief.target_creator_name ?? null,
        };
      })
    : [];

  const rosterCandidates: CuratorManagedProfileRow[] = creatorRows.map((creator) => {
    const normalized = normalizeCreatorClassState(creator);
    return {
      authUserId: creator.auth_user_id ?? null,
      creatorId: creator.id,
      email: null,
      handle: creator.handle,
      displayName: creator.display_name || creator.handle,
      avatarUrl: creator.avatar_url ?? null,
      isCurator: false,
      isClaimed: Boolean(creator.is_claimed),
      tier: creator.tier ?? 'free',
      profileClass: normalized.profile_class,
      makerLevel: normalized.maker_level,
      makerBadgeActive: normalized.maker_badge_active,
      makerCriteriaExempt: normalized.maker_criteria_exempt,
      studioBridgeEligible: normalized.studio_bridge_eligible,
      curatorNotes: creator.curator_notes ?? null,
      lastMakerActivityAt: creator.last_maker_activity_at ?? null,
      seriesCount: publishedCountByCreator.get(creator.id) ?? 0,
      createdAt: creator.created_at,
    };
  });

  return (
    <AlthingDeskPanel
      session={session}
      initialBriefs={initialBriefs}
      rosterCandidates={rosterCandidates}
      schema0009Applied={schema0009Applied}
    />
  );
}
