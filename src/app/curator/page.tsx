import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { OpsTriageLanding } from '@/components/ops/OpsTriageLanding';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type { OpsTriageMetrics } from '@/lib/types/ops-rbac.types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Overview',
  robots: { index: false, follow: false },
};

export default async function CuratorOverviewPage() {
  const session = await getStaffSession();

  if (!session.isAuthenticated || !session.hasOpsAccess) {
    redirect('/curator/guild');
  }

  if (session.accessibleDesks.length === 1) {
    redirect(`/curator/${session.accessibleDesks[0]}`);
  }

  const adminClient = createAdminClient();
  const metrics: OpsTriageMetrics = {};

  if (adminClient) {
    const canGuild = hasCapability(session, 'guild:read');
    const canAlthing = hasCapability(session, 'althing:read');
    const canSafety = hasCapability(session, 'safety:read');
    const canSystem = hasCapability(session, 'system:read');
    const canTeam = hasCapability(session, 'staff:read');

    const tasks: Array<Promise<void>> = [];

    if (canGuild) {
      tasks.push(
        (async () => {
          const [creatorsRes, featuredRes, bountiesRes] = await Promise.all([
            adminClient.from('creators').select('id, is_claimed'),
            adminClient
              .from('series')
              .select('id', { count: 'exact', head: true })
              .eq('is_featured', true),
            adminClient
              .from('canon_bounties')
              .select('id', { count: 'exact', head: true })
              .eq('status', 'open'),
          ]);

          const creatorRows = (creatorsRes.data ?? []) as Array<{
            id: string;
            is_claimed: boolean;
          }>;
          metrics.guild = {
            totalCreators: creatorRows.length,
            unclaimedCreators: creatorRows.filter((c) => !c.is_claimed).length,
            featuredSeries: featuredRes.count ?? 0,
            openBounties:
              bountiesRes.error && isMissingSchemaError(bountiesRes.error)
                ? 0
                : bountiesRes.count ?? 0,
          };
        })()
      );
    }

    if (canAlthing) {
      tasks.push(
        (async () => {
          const [briefsRes, eligibleRes] = await Promise.all([
            adminClient.from('studio_project_briefs').select('id, status'),
            adminClient
              .from('creators')
              .select('id', { count: 'exact', head: true })
              .eq('studio_bridge_eligible', true),
          ]);

          const schema0009Applied = !(
            briefsRes.error && isMissingSchemaError(briefsRes.error)
          );
          const briefs = (briefsRes.data ?? []) as Array<{ id: string; status: string }>;
          metrics.althing = {
            pendingBriefs: schema0009Applied
              ? briefs.filter((b) => b.status === 'pending_curator').length
              : 0,
            activeBriefs: schema0009Applied
              ? briefs.filter(
                  (b) =>
                    b.status === 'dispatched_to_maker' ||
                    b.status === 'open_guild_board' ||
                    b.status === 'in_discussion'
                ).length
              : 0,
            eligibleDirectors:
              eligibleRes.error && isMissingSchemaError(eligibleRes.error)
                ? 0
                : eligibleRes.count ?? 0,
            schema0009Applied,
          };
        })()
      );
    }

    if (canSafety) {
      tasks.push(
        (async () => {
          const [pubRes, unpubRes, loreRes] = await Promise.all([
            adminClient
              .from('series')
              .select('id', { count: 'exact', head: true })
              .eq('is_published', true),
            adminClient
              .from('series')
              .select('id', { count: 'exact', head: true })
              .eq('is_published', false),
            adminClient
              .from('series_lore_posts')
              .select('id', { count: 'exact', head: true }),
          ]);

          const schema0010Applied = !(
            loreRes.error && isMissingSchemaError(loreRes.error)
          );
          metrics.safety = {
            publishedSeries: pubRes.count ?? 0,
            unpublishedSeries: unpubRes.count ?? 0,
            recentLorePosts: schema0010Applied ? loreRes.count ?? 0 : 0,
            schema0010Applied,
          };
        })()
      );
    }

    if (canSystem) {
      tasks.push(
        (async () => {
          const [clicksRes, p03, p04, p05, p06, p07, p08, p09, p10, p11, p12, p13] =
            await Promise.all([
              adminClient
                .from('affiliate_clicks')
                .select('id', { count: 'exact', head: true }),
              adminClient.from('creators').select('profile_class').limit(1),
              adminClient.from('canon_bounties').select('id').limit(1),
              adminClient.from('forge_world_assets').select('id').limit(1),
              adminClient.from('forge_shot_takes').select('id').limit(1),
              adminClient.from('episode_xray_cues').select('id').limit(1),
              adminClient.from('series_craft_comparisons').select('id').limit(1),
              adminClient.from('studio_roster_profiles').select('id').limit(1),
              adminClient.from('user_vault_shelves').select('id').limit(1),
              adminClient.from('staff_role_assignments').select('id').limit(1),
              adminClient
                .from('maker_provider_connections')
                .select('provider_config, last_health_status, last_latency_ms')
                .limit(1),
              adminClient.from('spark_credit_wallets').select('user_id').limit(1),
            ]);

          const probes = [p03, p04, p05, p06, p07, p08, p09, p10, p11, p12, p13];
          const pendingMigrationsCount = probes.filter(
            (p) => p.error && isMissingSchemaError(p.error)
          ).length;

          metrics.system = {
            totalAffiliateClicks: clicksRes.count ?? 0,
            pendingMigrationsCount,
            schema0011Applied: !(p11.error && isMissingSchemaError(p11.error)),
          };
        })()
      );
    }

    if (canTeam) {
      tasks.push(
        (async () => {
          const [rolesRes, auditRes] = await Promise.all([
            adminClient
              .from('staff_role_assignments')
              .select('id', { count: 'exact', head: true })
              .eq('is_active', true),
            adminClient
              .from('staff_audit_logs')
              .select('id', { count: 'exact', head: true }),
          ]);

          const schema0011Applied =
            !(rolesRes.error && isMissingSchemaError(rolesRes.error)) &&
            !(auditRes.error && isMissingSchemaError(auditRes.error));

          metrics.team = {
            activeRoleAssignments: schema0011Applied ? rolesRes.count ?? 0 : 0,
            recentAuditEvents: schema0011Applied ? auditRes.count ?? 0 : 0,
            schema0011Applied,
          };
        })()
      );
    }

    await Promise.all(tasks);
  }

  return <OpsTriageLanding session={session} metrics={metrics} />;
}
