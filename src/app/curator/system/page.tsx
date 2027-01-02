import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SystemFinOpsDeskPanel } from '@/components/ops/SystemFinOpsDeskPanel';
import { RetryRouteButton } from '@/components/shared/RetryRouteButton';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import type { OdinKnowledgeRune } from '@/lib/forge/odin-directory-guardrails';
import type { R2VaultOpsHealthSnapshot } from '@/lib/forge/r2-vault-contract';
import { isR2VaultConfigured } from '@/lib/forge/r2-vault-sigv4';
import {
  getSparkEnvReadiness,
  resolveManagedEngineKey,
} from '@/lib/forge/spark-credit-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  MigrationHealthMap,
  SystemTelemetrySeriesRow,
} from '@/lib/types/ops-rbac.types';
import type { CuratorTelemetryToolRow } from '@/lib/types/phase3-class-curator.types';
import type {
  CuratorSparkFinOpsSnapshot,
  CuratorSparkRecentHoldRow,
  CuratorSparkRecentPurchaseRow,
} from '@/lib/types/spark-credits.types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'System & FinOps',
  robots: { index: false, follow: false },
};

interface SparkWalletAggregateRow {
  available_credits: number | string | null;
  held_credits: number | string | null;
}

interface SparkHoldDbRow {
  id: string;
  user_id: string;
  engine_slug: string;
  model_variant: string;
  resolution: string;
  duration_seconds: number | string | null;
  credits_held: number | string | null;
  estimated_wholesale_usd: number | string | null;
  status: string;
  release_reason: string | null;
  created_at: string;
  resolved_at: string | null;
}

interface PaymentWebhookDbRow {
  event_id: string;
  event_name: string;
  user_id: string | null;
  pack_slug: string | null;
  credits_delta: number | string | null;
  amount_cents: number | string | null;
  is_test_mode: boolean | null;
  processed_at: string;
}

function toFiniteNumber(value: unknown, fallback = 0): number {
  const num = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeHoldStatus(raw: string): CuratorSparkRecentHoldRow['status'] {
  if (raw === 'settled' || raw === 'released') {
    return raw;
  }
  return 'held';
}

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
    p13,
    p14,
    p15,
    p16,
    p17,
    p18,
    p19Threads,
    p19Engrams,
    p20Kb,
    p20Docs,
    p20Threads,
    p21Take,
    p21Asset,
    p21Finish,
    p22Cols,
    p22Plan,
    p22Outbox,
    p22VaultedStats,
    p23ShotCards,
    p23ShotTakes,
    p23Jobs,
    sparkWalletsRes,
    sparkHoldsRes,
    sparkWebhooksRes,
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
    adminClient.from('spark_credit_wallets').select('user_id').limit(1),
    adminClient.from('forge_episode_renders').select('id').limit(1),
    adminClient
      .from('forge_shot_cards')
      .select('character_state_map, dialogue_delivery_mode, prompt_density_mode')
      .limit(1),
    adminClient.from('odin_knowledge_directory').select('id').limit(1),
    adminClient.from('odin_shot_dna_memory').select('id').limit(1),
    adminClient.from('forge_audio_assets').select('id').limit(1),
    adminClient.from('odin_chat_threads').select('id').limit(1),
    adminClient.from('odin_memory_engrams').select('id').limit(1),
    adminClient.from('odin_platform_kb_chunks').select('id').limit(1),
    adminClient.from('odin_project_knowledge_docs').select('id').limit(1),
    adminClient
      .from('odin_chat_threads')
      .select('thread_scope, last_route_pathname')
      .limit(1),
    adminClient
      .from('forge_shot_takes')
      .select('is_sequence_master_take')
      .limit(1),
    adminClient
      .from('forge_world_assets')
      .select('stylized_turnaround_url')
      .limit(1),
    adminClient
      .from('forge_finishing_profiles')
      .select('sequence_topology_mode, audio_policy')
      .limit(1),
    adminClient
      .from('forge_shot_takes')
      .select('r2_object_key, r2_size_bytes, storage_status, is_pinned')
      .limit(1),
    adminClient
      .from('forge_episode_plans')
      .select('auto_prune_takes')
      .limit(1),
    adminClient
      .from('forge_r2_delete_outbox')
      .select('id', { count: 'exact', head: true }),
    adminClient
      .from('forge_shot_takes')
      .select('r2_size_bytes')
      .eq('storage_status', 'r2_synced'),
    adminClient
      .from('forge_shot_cards')
      .select('economy_tier_override')
      .limit(1),
    adminClient
      .from('forge_shot_takes')
      .select('pass_type')
      .limit(1),
    adminClient
      .from('nidavellir_render_jobs')
      .select('id')
      .limit(1),
    adminClient.from('spark_credit_wallets').select('available_credits, held_credits'),
    adminClient
      .from('spark_credit_holds')
      .select(
        'id, user_id, engine_slug, model_variant, resolution, duration_seconds, credits_held, estimated_wholesale_usd, status, release_reason, created_at, resolved_at'
      )
      .order('created_at', { ascending: false })
      .limit(100),
    adminClient
      .from('payment_webhook_events')
      .select(
        'event_id, event_name, user_id, pack_slug, credits_delta, amount_cents, is_test_mode, processed_at'
      )
      .order('processed_at', { ascending: false })
      .limit(100),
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

  const sparkSchemaMissing = Boolean(
    (p13.error && isMissingSchemaError(p13.error)) ||
      (sparkWalletsRes.error && isMissingSchemaError(sparkWalletsRes.error)) ||
      (sparkHoldsRes.error && isMissingSchemaError(sparkHoldsRes.error)) ||
      (sparkWebhooksRes.error && isMissingSchemaError(sparkWebhooksRes.error))
  );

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
    schema0013Applied: !sparkSchemaMissing,
    schema0014Applied: !(p14.error && isMissingSchemaError(p14.error)),
    schema0015Applied: !(p15.error && isMissingSchemaError(p15.error)),
    schema0016Applied: !(p16.error && isMissingSchemaError(p16.error)),
    schema0017Applied: !(p17.error && isMissingSchemaError(p17.error)),
    schema0018Applied: !(p18.error && isMissingSchemaError(p18.error)),
    schema0019Applied:
      !(p19Threads.error && isMissingSchemaError(p19Threads.error)) &&
      !(p19Engrams.error && isMissingSchemaError(p19Engrams.error)),
    schema0020Applied:
      !(p20Kb.error && isMissingSchemaError(p20Kb.error)) &&
      !(p20Docs.error && isMissingSchemaError(p20Docs.error)) &&
      !(p20Threads.error && isMissingSchemaError(p20Threads.error)),
    schema0021Applied:
      !(p21Take.error && isMissingSchemaError(p21Take.error)) &&
      !(p21Asset.error && isMissingSchemaError(p21Asset.error)) &&
      !(p21Finish.error && isMissingSchemaError(p21Finish.error)),
    schema0022Applied: !p22Cols.error && !p22Plan.error && !p22Outbox.error,
    schema0023Applied:
      !(p23ShotCards.error && isMissingSchemaError(p23ShotCards.error)) &&
      !(p23ShotTakes.error && isMissingSchemaError(p23ShotTakes.error)) &&
      !(p23Jobs.error && isMissingSchemaError(p23Jobs.error)),
  };

  const phase26RailReadiness = {
    runwareHub: resolveManagedEngineKey('runware').configured,
    vertexVeoLite: resolveManagedEngineKey('vertex_veo').configured,
    freeLlmRail: Boolean(
      process.env.GROQ_API_KEY?.trim() || process.env.OPENROUTER_API_KEY?.trim()
    ),
    modalGpuPod: resolveManagedEngineKey('nidavellir_pass').configured,
    r2ShotVault: isR2VaultConfigured(),
  };

  let vaultedTakesCount = 0;
  let totalVaultedBytes = 0;
  if (!p22Cols.error && !p22VaultedStats.error && Array.isArray(p22VaultedStats.data)) {
    const vaultedRows = p22VaultedStats.data as Array<{
      r2_size_bytes: number | string | null;
    }>;
    vaultedTakesCount = vaultedRows.length;
    for (const row of vaultedRows) {
      totalVaultedBytes += Math.max(0, toFiniteNumber(row.r2_size_bytes, 0));
    }
  }

  const r2VaultHealth: R2VaultOpsHealthSnapshot = {
    configured: isR2VaultConfigured(),
    pendingOutboxCount: !p22Outbox.error ? (p22Outbox.count ?? 0) : 0,
    vaultedTakesCount,
    totalVaultedBytes,
  };

  let initialOdinRunes: OdinKnowledgeRune[] = [];
  if (migrationHealth.schema0016Applied) {
    const runesRes = await adminClient
      .from('odin_knowledge_directory')
      .select(
        'id, scope, status, owner_user_id, series_id, rune_type, slug, title, target_engine, medium_tags, aspect_ratios, rule_payload, source_citations, evidence_take_id, golden_eval_passed, golden_eval_report, quarantine_reason, applied_count, crowned_count, version, sha256_hash, promoted_from_series_id, created_at, updated_at'
      )
      .or('golden_eval_passed.eq.true,status.in.(active,quarantined)')
      .order('updated_at', { ascending: false })
      .limit(25);

    if (runesRes.error) {
      console.warn(
        '[SystemFinOpsDeskPage] odin_knowledge_directory query warning:',
        runesRes.error.message
      );
    } else if (Array.isArray(runesRes.data)) {
      initialOdinRunes = runesRes.data as OdinKnowledgeRune[];
    }
  }

  const readiness = getSparkEnvReadiness();

  let initialSparkFinOps: CuratorSparkFinOpsSnapshot;
  if (sparkSchemaMissing) {
    initialSparkFinOps = {
      schemaApplied: false,
      totalAvailableCredits: 0,
      totalHeldCredits: 0,
      totalCreditsInCirculation: 0,
      spentCredits7d: 0,
      wholesaleCostUsd7d: 0,
      packRevenueCents7d: 0,
      activeHoldsCount: 0,
      readiness,
      recentHolds: [],
      recentPurchases: [],
    };
  } else {
    if (sparkWalletsRes.error) {
      console.warn(
        '[SystemFinOpsDeskPage] spark_credit_wallets query warning:',
        sparkWalletsRes.error.message
      );
    }
    if (sparkHoldsRes.error) {
      console.warn(
        '[SystemFinOpsDeskPage] spark_credit_holds query warning:',
        sparkHoldsRes.error.message
      );
    }
    if (sparkWebhooksRes.error) {
      console.warn(
        '[SystemFinOpsDeskPage] payment_webhook_events query warning:',
        sparkWebhooksRes.error.message
      );
    }

    const walletRows = (sparkWalletsRes.data ?? []) as SparkWalletAggregateRow[];
    let totalAvailableCredits = 0;
    let totalHeldCredits = 0;
    for (const wallet of walletRows) {
      totalAvailableCredits += Math.max(
        0,
        Math.round(toFiniteNumber(wallet.available_credits))
      );
      totalHeldCredits += Math.max(0, Math.round(toFiniteNumber(wallet.held_credits)));
    }

    const sevenDaysAgoMs = Date.now() - 7 * 24 * 60 * 60 * 1000;

    const holdRows = (sparkHoldsRes.data ?? []) as SparkHoldDbRow[];
    let spentCredits7d = 0;
    let wholesaleCostUsd7d = 0;
    let activeHoldsCount = 0;

    for (const hold of holdRows) {
      const status = normalizeHoldStatus(hold.status);
      if (status === 'held') {
        activeHoldsCount += 1;
      } else if (status === 'settled') {
        const settledAtMs = Date.parse(hold.resolved_at ?? hold.created_at);
        if (Number.isFinite(settledAtMs) && settledAtMs >= sevenDaysAgoMs) {
          spentCredits7d += Math.max(0, Math.round(toFiniteNumber(hold.credits_held)));
          wholesaleCostUsd7d += Math.max(
            0,
            toFiniteNumber(hold.estimated_wholesale_usd)
          );
        }
      }
    }

    const recentHolds: CuratorSparkRecentHoldRow[] = holdRows
      .slice(0, 10)
      .map((hold) => ({
        id: hold.id,
        user_id: hold.user_id,
        engine_slug: hold.engine_slug,
        model_variant: hold.model_variant,
        resolution: hold.resolution,
        duration_seconds: toFiniteNumber(hold.duration_seconds),
        credits_held: Math.max(0, Math.round(toFiniteNumber(hold.credits_held))),
        estimated_wholesale_usd: Number(
          Math.max(0, toFiniteNumber(hold.estimated_wholesale_usd)).toFixed(4)
        ),
        status: normalizeHoldStatus(hold.status),
        release_reason: hold.release_reason ?? null,
        created_at: hold.created_at,
        resolved_at: hold.resolved_at ?? null,
      }));

    const webhookRows = (sparkWebhooksRes.data ?? []) as PaymentWebhookDbRow[];
    let packRevenueCents7d = 0;
    for (const ev of webhookRows) {
      const eventTimeMs = Date.parse(ev.processed_at);
      if (Number.isFinite(eventTimeMs) && eventTimeMs >= sevenDaysAgoMs) {
        const amountCents = Math.max(0, Math.round(toFiniteNumber(ev.amount_cents)));
        if (
          ev.event_name === 'order_created' ||
          ev.event_name === 'checkout.session.completed'
        ) {
          packRevenueCents7d += amountCents;
        } else if (
          ev.event_name === 'order_refunded' ||
          ev.event_name === 'charge.refunded'
        ) {
          packRevenueCents7d -= amountCents;
        }
      }
    }

    const recentPurchases: CuratorSparkRecentPurchaseRow[] = webhookRows
      .slice(0, 10)
      .map((ev) => ({
        event_id: ev.event_id,
        event_name: ev.event_name,
        user_id: ev.user_id ?? null,
        pack_slug: ev.pack_slug ?? null,
        credits_delta: Math.round(toFiniteNumber(ev.credits_delta)),
        amount_cents: Math.max(0, Math.round(toFiniteNumber(ev.amount_cents))),
        is_test_mode: Boolean(ev.is_test_mode),
        processed_at: ev.processed_at,
      }));

    initialSparkFinOps = {
      schemaApplied: true,
      totalAvailableCredits,
      totalHeldCredits,
      totalCreditsInCirculation: totalAvailableCredits + totalHeldCredits,
      spentCredits7d,
      wholesaleCostUsd7d: Number(wholesaleCostUsd7d.toFixed(4)),
      packRevenueCents7d,
      activeHoldsCount,
      readiness,
      recentHolds,
      recentPurchases,
    };
  }

  return (
    <SystemFinOpsDeskPanel
      session={session}
      telemetryTools={telemetryTools}
      telemetrySeries={telemetrySeries}
      totalClicks={clickRows.length}
      migrationHealth={migrationHealth}
      initialSparkFinOps={initialSparkFinOps}
      initialOdinRunes={initialOdinRunes}
      r2VaultHealth={r2VaultHealth}
      phase26RailReadiness={phase26RailReadiness}
    />
  );
}
