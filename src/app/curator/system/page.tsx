import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SystemFinOpsDeskPanel } from '@/components/ops/SystemFinOpsDeskPanel';
import { RetryRouteButton } from '@/components/shared/RetryRouteButton';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  MigrationHealthMap,
  SystemTelemetrySeriesRow,
} from '@/lib/types/ops-rbac.types';
import type { CuratorTelemetryToolRow } from '@/lib/types/phase3-class-curator.types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'System & FinOps',
  robots: { index: false, follow: false },
};

export default async function SystemFinOpsDeskPage() {
  const session = await getStaffSession();
  if (!session.isAuthenticated) {
    redirect('/login?next=/curator/system');
  }
  if (!hasCapability(session, 'system:read')) {
    redirect('/curator');
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return (
      <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-6 space-y-4">
        <h1 className="font-serif text-xl font-medium text-[#191817]">
          System desk temporarily unavailable
        </h1>
        <RetryRouteButton label="Retry" />
      </div>
    );
  }

  const [
    clicksRes,
    seriesRes,
    p03,
    p04,
    p05,
    p06,
    p07,
    p08,
    p09,
    p10,
    p11,
    p12,
  ] = await Promise.all([
    adminClient.from('affiliate_clicks').select('tool_slug, series_id'),
    adminClient.from('series').select('id, slug, title'),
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
  ]);

  const seriesMap = new Map<string, { slug: string; title: string }>();
  for (const s of (seriesRes.data ?? []) as Array<{
    id: string;
    slug: string;
    title: string;
  }>) {
    seriesMap.set(s.id, { slug: s.slug, title: s.title });
  }

  const toolCounts = new Map<string, number>();
  const seriesCounts = new Map<string, number>();
  const clickRows = (clicksRes.data ?? []) as Array<{
    tool_slug: string | null;
    series_id: string | null;
  }>;

  for (const click of clickRows) {
    const slug = typeof click.tool_slug === 'string' ? click.tool_slug.trim() : '';
    if (slug) {
      toolCounts.set(slug, (toolCounts.get(slug) ?? 0) + 1);
    }
    if (click.series_id) {
      seriesCounts.set(click.series_id, (seriesCounts.get(click.series_id) ?? 0) + 1);
    }
  }

  const telemetryTools: CuratorTelemetryToolRow[] = Array.from(toolCounts.entries())
    .map(([toolSlug, clicks]) => ({ toolSlug, clicks }))
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 12);

  const telemetrySeries: SystemTelemetrySeriesRow[] = Array.from(seriesCounts.entries())
    .map(([seriesId, clicks]) => {
      const meta = seriesMap.get(seriesId);
      return {
        seriesId,
        seriesSlug: meta?.slug ?? '',
        seriesTitle: meta?.title ?? 'Deleted Series',
        clicks,
      };
    })
    .sort((a, b) => b.clicks - a.clicks)
    .slice(0, 10);

  const migrationHealth: MigrationHealthMap = {
    schema0003Applied: !(p03.error && isMissingSchemaError(p03.error)),
    schema0004Applied: !(p04.error && isMissingSchemaError(p04.error)),
    schema0005Applied: !(p05.error && isMissingSchemaError(p05.error)),
    schema0006Applied: !(p06.error && isMissingSchemaError(p06.error)),
    schema0007Applied: !(p07.error && isMissingSchemaError(p07.error)),
    schema0008Applied: !(p08.error && isMissingSchemaError(p08.error)),
    schema0009Applied: !(p09.error && isMissingSchemaError(p09.error)),
    schema0010Applied: !(p10.error && isMissingSchemaError(p10.error)),
    schema0011Applied: !(p11.error && isMissingSchemaError(p11.error)),
    schema0012Applied: !(p12.error && isMissingSchemaError(p12.error)),
  };

  return (
    <SystemFinOpsDeskPanel
      session={session}
      telemetryTools={telemetryTools}
      telemetrySeries={telemetrySeries}
      totalClicks={clickRows.length}
      migrationHealth={migrationHealth}
    />
  );
}
