'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Database,
  ExternalLink,
  Loader2,
  Lock,
  Mail,
  Server,
} from 'lucide-react';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { MIGRATION_0010_SQL } from '@/lib/community/reels-and-digest-engine';
import { MIGRATION_0003_SQL } from '@/lib/constants/classes';
import { MIGRATION_0005_SQL } from '@/lib/forge/bible-compiler';
import { MIGRATION_0008_SQL } from '@/lib/forge/finishing-look-engine';
import { MIGRATION_0006_SQL } from '@/lib/forge/odin-continuity-auditor';
import { MIGRATION_0004_SQL } from '@/lib/progression/guild-progression';
import { MIGRATION_0009_SQL } from '@/lib/studio-bridge/roster-compiler';
import {
  MIGRATION_0011_SQL,
  MIGRATION_0012_SQL,
  type MigrationHealthMap,
  type SystemFinOpsDeskPanelProps,
} from '@/lib/types/ops-rbac.types';
import type { HookedDigestRunReport } from '@/lib/types/phase10-community-pilots-hooks.types';
import { MIGRATION_0007_SQL } from '@/lib/xray/timeline-cue-engine';

interface MigrationEntry {
  number: string;
  title: string;
  description: string;
  healthKey: keyof MigrationHealthMap;
  sql: string;
}

interface ActionBanner {
  tone: 'success' | 'error';
  message: string;
}

const MIGRATION_CATALOG: readonly MigrationEntry[] = [
  {
    number: '0003',
    title: 'Class & Governance',
    description: 'Collector, Patron, and Maker ranks plus governance flags.',
    healthKey: 'schema0003Applied',
    sql: MIGRATION_0003_SQL,
  },
  {
    number: '0004',
    title: 'Armory & Bounties',
    description: 'Maker progression, canon bounties, and Armory records.',
    healthKey: 'schema0004Applied',
    sql: MIGRATION_0004_SQL,
  },
  {
    number: '0005',
    title: 'Forge Desk & World Vault',
    description: 'Episodic Show Bibles, world vault lore, and Forge drafts.',
    healthKey: 'schema0005Applied',
    sql: MIGRATION_0005_SQL,
  },
  {
    number: '0006',
    title: 'Eye of Odin & Take Bin',
    description: 'Continuity audits, visual checks, and take bin versioning.',
    healthKey: 'schema0006Applied',
    sql: MIGRATION_0006_SQL,
  },
  {
    number: '0007',
    title: 'ComfyUI Bridge & X-Ray',
    description: 'Timeline cue sync, Bifrost workflows, and X-Ray metadata.',
    healthKey: 'schema0007Applied',
    sql: MIGRATION_0007_SQL,
  },
  {
    number: '0008',
    title: 'Finishing & Craft Proof',
    description: 'Finishing look presets and raw-to-craft authorship logs.',
    healthKey: 'schema0008Applied',
    sql: MIGRATION_0008_SQL,
  },
  {
    number: '0009',
    title: 'Althing & Oathrings',
    description: 'Commercial roster profiles and inbound Oathring project briefs.',
    healthKey: 'schema0009Applied',
    sql: MIGRATION_0009_SQL,
  },
  {
    number: '0010',
    title: 'Vault Reels & Lore',
    description: 'Public reels, Lore Q&A threads, pilots, and digest preferences.',
    healthKey: 'schema0010Applied',
    sql: MIGRATION_0010_SQL,
  },
  {
    number: '0011',
    title: 'Staff RBAC & Audit',
    description: 'Scoped staff role assignments and append-only audit ledger.',
    healthKey: 'schema0011Applied',
    sql: MIGRATION_0011_SQL,
  },
  {
    number: '0012',
    title: 'Bifrost Multi-Engine Mesh',
    description:
      'Expands provider checks for Seedance/Kling/Luma/Hailuo plus config & key health columns.',
    healthKey: 'schema0012Applied',
    sql: MIGRATION_0012_SQL,
  },
];

function formatToolSlugLabel(slug: string): string {
  return slug
    .replace(/[-_]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((word) => word.length > 0)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function parseJsonRecord(text: string): Record<string, unknown> | null {
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch (err) {
    console.warn('[SystemFinOpsDeskPanel] Non-JSON API response received:', err);
    return null;
  }
}

export function SystemFinOpsDeskPanel({
  session,
  telemetryTools,
  telemetrySeries,
  totalClicks,
  migrationHealth,
  initialDigestReport = null,
}: SystemFinOpsDeskPanelProps) {
  const canPreviewDigest = hasCapability(session, 'system:digest_preview');
  const canViewMigrations = hasCapability(session, 'system:migrations');

  const [digestReport, setDigestReport] = useState<HookedDigestRunReport | null>(
    initialDigestReport
  );
  const [isDigestRunning, setIsDigestRunning] = useState(false);
  const [digestBanner, setDigestBanner] = useState<ActionBanner | null>(null);

  const [copiedMigration, setCopiedMigration] = useState<string | null>(null);
  const [migrationBanner, setMigrationBanner] = useState<ActionBanner | null>(null);

  const sortedTools = useMemo(
    () => telemetryTools.slice().sort((a, b) => b.clicks - a.clicks),
    [telemetryTools]
  );

  const sortedSeries = useMemo(
    () => telemetrySeries.slice().sort((a, b) => b.clicks - a.clicks),
    [telemetrySeries]
  );

  const maxToolClicks = useMemo(
    () => sortedTools.reduce((max, row) => Math.max(max, row.clicks), 0),
    [sortedTools]
  );

  const maxSeriesClicks = useMemo(
    () => sortedSeries.reduce((max, row) => Math.max(max, row.clicks), 0),
    [sortedSeries]
  );

  const appliedMigrationsCount = useMemo(
    () =>
      MIGRATION_CATALOG.filter((entry) => Boolean(migrationHealth[entry.healthKey]))
        .length,
    [migrationHealth]
  );

  const pendingMigrationsCount = MIGRATION_CATALOG.length - appliedMigrationsCount;

  async function handlePreviewDigest() {
    if (!canPreviewDigest || isDigestRunning) return;
    setIsDigestRunning(true);
    setDigestBanner(null);

    try {
      const res = await fetch('/api/cron/hooked-digest?dryRun=true', {
        method: 'GET',
        cache: 'no-store',
      });
      const rawText = await res.text();
      const parsed = parseJsonRecord(rawText);

      if (!res.ok || parsed?.ok !== true) {
        const message =
          typeof parsed?.error === 'string' && parsed.error.trim().length > 0
            ? parsed.error
            : 'Unable to run Weekly Creator Digest dry-run preview.';
        setDigestBanner({ tone: 'error', message });
        return;
      }

      const report = parsed as unknown as HookedDigestRunReport;
      setDigestReport(report);
      setDigestBanner({
        tone: 'success',
        message: `Dry-run completed across ${report.evaluatedCreators} creator${report.evaluatedCreators === 1 ? '' : 's'}. No emails were dispatched.`,
      });
    } catch (err) {
      console.error('[SystemFinOpsDeskPanel] Digest preview failed:', err);
      setDigestBanner({
        tone: 'error',
        message: 'Network error while generating Weekly Creator Digest preview.',
      });
    } finally {
      setIsDigestRunning(false);
    }
  }

  async function handleCopyMigrationSql(entry: MigrationEntry) {
    if (!canViewMigrations) return;
    try {
      await navigator.clipboard.writeText(entry.sql);
      setCopiedMigration(entry.number);
      setMigrationBanner({
        tone: 'success',
        message: `Copied migration ${entry.number} (${entry.title}) SQL to clipboard.`,
      });
      window.setTimeout(() => {
        setCopiedMigration((current) => (current === entry.number ? null : current));
      }, 2400);
    } catch (err) {
      console.warn('[SystemFinOpsDeskPanel] Clipboard copy failed:', err);
      setMigrationBanner({
        tone: 'error',
        message: `Clipboard access was denied while copying migration ${entry.number}.`,
      });
    }
  }

  return (
    <div className="space-y-6 min-w-0">
      <section aria-label="System and FinOps Summary" className="grid grid-cols-1 gap-3 sm:grid-cols-3 min-w-0">
        <div className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.08em] text-[#6E6A63]">
              Total Outbound Clicks
            </p>
            <Activity className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-3xl font-semibold text-[#191817] tabular-nums">
            {totalClicks.toLocaleString('en-US')}
          </p>
          <p className="mt-1 text-xs text-[#6E6A63]">
            Tracked via /api/out affiliate redirects
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.08em] text-[#6E6A63]">
              Schema Health
            </p>
            <span
              className={`h-2 w-2 rounded-full ${
                pendingMigrationsCount > 0 ? 'bg-[#C84B31]' : 'bg-[#3B6E5C]'
              }`}
              aria-hidden="true"
            />
          </div>
          <p className="mt-2 text-3xl font-semibold text-[#191817] tabular-nums">
            {appliedMigrationsCount}/{MIGRATION_CATALOG.length}
          </p>
          <p className="mt-1 text-xs text-[#6E6A63]">
            {pendingMigrationsCount === 0
              ? 'All tracked migrations applied'
              : `${pendingMigrationsCount} migration${pendingMigrationsCount === 1 ? '' : 's'} pending`}
          </p>
        </div>

        <div className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium uppercase tracking-[0.08em] text-[#6E6A63]">
              Digest Delivery Status
            </p>
            <Mail className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
          </div>
          <p className="mt-2 text-xl font-semibold text-[#191817]">
            {digestReport
              ? digestReport.resendConfigured
                ? 'Provider Ready'
                : 'Dry-Run Standby'
              : 'Not Previewed'}
          </p>
          <p className="mt-1 text-xs text-[#6E6A63]">
            Weekly Creator Digest previewer
          </p>
        </div>
      </section>

      <section
        aria-label="Affiliate Redirect Telemetry"
        className="space-y-4 rounded-2xl border border-[#E2DFD7] bg-white p-5 min-w-0"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2DFD7] pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#191817]">
                /api/out Affiliate Telemetry
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6E6A63]">
              Aggregate outbound tool and series referral clicks with proportional share bars.
            </p>
          </div>
          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-1 text-xs font-semibold text-[#191817] tabular-nums">
            {totalClicks.toLocaleString('en-US')} total clicks
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 min-w-0">
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              Top Clicked Tools
            </h3>
            {sortedTools.length === 0 ? (
              <p className="mt-4 text-xs text-[#6E6A63]">
                No affiliate tool clicks have been recorded yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {sortedTools.map((row) => {
                  const pct =
                    maxToolClicks > 0
                      ? Math.max(4, Math.round((row.clicks / maxToolClicks) * 100))
                      : 0;
                  return (
                    <li key={row.toolSlug} className="min-w-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="truncate font-medium text-[#191817]">
                          {formatToolSlugLabel(row.toolSlug)}
                        </span>
                        <span className="shrink-0 font-semibold text-[#191817] tabular-nums">
                          {row.clicks.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div
                        className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full bg-[#C84B31] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4">
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              Top Clicked Series
            </h3>
            {sortedSeries.length === 0 ? (
              <p className="mt-4 text-xs text-[#6E6A63]">
                No series-attributed referral clicks have been recorded yet.
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {sortedSeries.map((row) => {
                  const pct =
                    maxSeriesClicks > 0
                      ? Math.max(4, Math.round((row.clicks / maxSeriesClicks) * 100))
                      : 0;
                  return (
                    <li key={row.seriesId} className="min-w-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <Link
                          href={`/series/${row.seriesSlug}`}
                          className="inline-flex min-w-0 items-center gap-1.5 truncate font-medium text-[#191817] underline decoration-[#E2DFD7] underline-offset-2 hover:text-[#3B6E5C]"
                        >
                          <span className="truncate">{row.seriesTitle}</span>
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </Link>
                        <span className="shrink-0 font-semibold text-[#191817] tabular-nums">
                          {row.clicks.toLocaleString('en-US')}
                        </span>
                      </div>
                      <div
                        className="h-1.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full rounded-full bg-[#C84B31] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </section>

      <section
        aria-label="Weekly Creator Digest Dry-Run Previewer"
        className="space-y-4 rounded-2xl border border-[#E2DFD7] bg-white p-5 min-w-0"
      >
        <div className="flex flex-col gap-3 border-b border-[#E2DFD7] pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-[#191817]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#191817]">
                Weekly Creator Digest Dry-Run Previewer
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6E6A63]">
              Evaluate opted-in creators and inspect their 7-day metric summaries without sending live emails.
            </p>
          </div>

          <button
            type="button"
            onClick={handlePreviewDigest}
            disabled={!canPreviewDigest || isDigestRunning}
            className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 py-2 text-xs font-semibold text-[#FAF9F6] transition hover:bg-[#2E2C29] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isDigestRunning ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Mail className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {isDigestRunning
                ? 'Running Preview...'
                : 'Preview Weekly Creator Digest (Dry Run)'}
            </span>
          </button>
        </div>

        {!canPreviewDigest && (
          <div className="flex items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#ECE9E1]/60 px-4 py-3 text-xs text-[#6E6A63]">
            <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Read-only view. Your staff role cannot trigger Weekly Creator Digest dry runs.
            </span>
          </div>
        )}

        {digestBanner && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
              digestBanner.tone === 'success'
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
            }`}
          >
            {digestBanner.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 break-words">{digestBanner.message}</span>
          </div>
        )}

        {digestReport ? (
          <div className="space-y-4 min-w-0">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 min-w-0">
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#6E6A63]">
                  Evaluated Creators
                </p>
                <p className="mt-1 text-xl font-semibold text-[#191817] tabular-nums">
                  {digestReport.evaluatedCreators}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#6E6A63]">
                  Queued / Previewed
                </p>
                <p className="mt-1 text-xl font-semibold text-[#191817] tabular-nums">
                  {digestReport.queuedOrSentCount}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#6E6A63]">
                  Skipped
                </p>
                <p className="mt-1 text-xl font-semibold text-[#191817] tabular-nums">
                  {digestReport.skippedCount}
                </p>
              </div>
              <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5">
                <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#6E6A63]">
                  Email Provider
                </p>
                <p className="mt-1 text-sm font-semibold text-[#191817]">
                  {digestReport.resendConfigured
                    ? 'Resend Configured'
                    : 'Not Configured (Dry Run)'}
                </p>
              </div>
            </div>

            {!digestReport.schema0010Applied && (
              <div className="rounded-xl border border-[#C84B31]/25 bg-[#FBF1EE] px-4 py-3 text-xs text-[#191817]">
                Migration 0010 is pending, so digest opt-out logs and community tables are summarized in degraded mode.
              </div>
            )}

            {digestReport.previews.length === 0 ? (
              <p className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 py-6 text-center text-xs text-[#6E6A63]">
                No opted-in creators were queued in this dry-run snapshot.
              </p>
            ) : (
              <div className="space-y-3">
                {digestReport.previews.map((preview) => (
                  <article
                    key={`${preview.creatorHandle}-${preview.subject}`}
                    className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-semibold text-[#191817] break-words">
                          {preview.creatorDisplayName}{' '}
                          <span className="font-normal text-[#6E6A63]">
                            @{preview.creatorHandle}
                          </span>
                        </p>
                        <p className="text-xs font-medium text-[#191817] break-words">
                          Subject: {preview.subject}
                        </p>
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          preview.deliveryMode === 'resend_live'
                            ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#6E6A63]'
                        }`}
                      >
                        {preview.deliveryMode === 'resend_live' ? 'Live Send' : 'Dry Run'}
                      </span>
                    </div>

                    <div className="rounded-lg border border-[#E2DFD7] bg-white p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                        7-Day Digest HTML Summary
                      </p>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#191817] tabular-nums">
                        This week @{preview.creatorHandle} logged{' '}
                        <span className="font-semibold">{preview.metrics.affiliateClicks7d}</span>{' '}
                        tool clicks,{' '}
                        <span className="font-semibold">{preview.metrics.endorsements7d}</span>{' '}
                        craft endorsements,{' '}
                        <span className="font-semibold">{preview.metrics.newSubscribers7d}</span>{' '}
                        new followers,{' '}
                        <span className="font-semibold">{preview.metrics.lorePosts7d}</span>{' '}
                        Lore Q&amp;A notes, and{' '}
                        <span className="font-semibold">{preview.metrics.pilotGreenlights7d}</span>{' '}
                        pilot greenlights.
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-4 py-8 text-center">
            <p className="text-xs text-[#6E6A63]">
              Run a dry-run preview to inspect recipient counts, email subjects, and 7-day metric summaries before scheduling live delivery.
            </p>
          </div>
        )}
      </section>

      <section
        aria-label="Unified Postgres Migration Health Ledger"
        className="space-y-4 rounded-2xl border border-[#E2DFD7] bg-white p-5 min-w-0"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2DFD7] pb-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Database className="h-4 w-4 text-[#191817]" aria-hidden="true" />
              <h2 className="text-base font-semibold text-[#191817]">
                Unified Postgres Migration Health Ledger (0003–0012)
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#6E6A63]">
              Live additive migration verification across FableForge schemas.
            </p>
          </div>
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold tabular-nums ${
              pendingMigrationsCount === 0
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
            }`}
          >
            {appliedMigrationsCount} Applied · {pendingMigrationsCount} Pending
          </span>
        </div>

        {migrationBanner && (
          <div
            role="status"
            className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
              migrationBanner.tone === 'success'
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
            }`}
          >
            {migrationBanner.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span className="min-w-0 break-words">{migrationBanner.message}</span>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3 min-w-0">
          {MIGRATION_CATALOG.map((entry) => {
            const isApplied = Boolean(migrationHealth[entry.healthKey]);
            const isCopied = copiedMigration === entry.number;

            return (
              <article
                key={entry.number}
                className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#6E6A63] tabular-nums">
                      Migration {entry.number}
                    </span>
                    <span
                      className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        isApplied
                          ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                          : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
                      }`}
                    >
                      {isApplied ? 'Applied' : 'Pending'}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-[#191817]">
                    {entry.title}
                  </h3>
                  <p className="text-xs leading-relaxed text-[#6E6A63]">
                    {entry.description}
                  </p>
                </div>

                {canViewMigrations ? (
                  <button
                    type="button"
                    onClick={() => handleCopyMigrationSql(entry)}
                    className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border px-3 py-2 text-xs font-semibold transition ${
                      isCopied
                        ? 'border-[#3B6E5C]/40 bg-[#E6EFEA] text-[#3B6E5C]'
                        : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    {isCopied ? (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {isCopied
                        ? `Copied ${entry.number} SQL`
                        : `Copy ${entry.number} SQL`}
                    </span>
                  </button>
                ) : (
                  <div className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/60 px-3 py-2 text-xs text-[#6E6A63]">
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>SQL copy restricted</span>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>

      <section
        data-slot="NidavellirFleetSlot"
        aria-label="Sovereign Storage and GPU Render Queue Adapter"
        className="rounded-2xl border border-dashed border-[#D8D3C8] bg-[#FAF9F6] p-5"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#C84B31]" aria-hidden="true" />
              <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-[#6E6A63]">
                Ready Plug-In · Adapter Slot
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Server className="h-4 w-4 shrink-0 text-[#191817]" aria-hidden="true" />
              <h3 className="text-base font-semibold text-[#191817]">
                Ready Plug-In · Sovereign R2 Storage &amp; Nidavellir GPU Render Queue
              </h3>
            </div>
            <p className="max-w-3xl text-sm leading-relaxed text-[#6E6A63]">
              Reserved infrastructure console for worker pool telemetry, object storage egress tracking, burst capacity budgets, and Bifrost render job queue controls.
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center self-start rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold text-[#6E6A63]">
            Standby Slot
          </span>
        </div>
      </section>
    </div>
  );
}
