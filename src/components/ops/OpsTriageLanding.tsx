'use client';

import Link from 'next/link';
import type { ComponentType } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Handshake,
  KeyRound,
  Lock,
  ShieldAlert,
  Users,
} from 'lucide-react';
import {
  OPS_DESK_META,
  STAFF_ROLE_META,
  hasCapability,
} from '@/lib/auth/staff-capabilities';
import type {
  OpsDeskSlug,
  OpsTriageLandingProps,
  OpsTriageMetrics,
} from '@/lib/types/ops-rbac.types';

const DESK_ICONS: Record<OpsDeskSlug, ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  guild: Users,
  althing: Handshake,
  safety: ShieldAlert,
  system: Activity,
  team: KeyRound,
};

interface DeskStatItem {
  label: string;
  value: string;
  accent?: 'sage' | 'terracotta' | 'neutral';
}

function getDeskStats(
  desk: OpsDeskSlug,
  metrics: OpsTriageMetrics
): { stats: DeskStatItem[]; pendingNote: string | null } {
  if (desk === 'guild') {
    const guild = metrics.guild;
    return {
      stats: [
        {
          label: 'Total Creators',
          value: guild ? String(guild.totalCreators) : '—',
        },
        {
          label: 'Unclaimed',
          value: guild ? String(guild.unclaimedCreators) : '—',
          accent: guild && guild.unclaimedCreators > 0 ? 'terracotta' : 'neutral',
        },
        {
          label: 'Featured Series',
          value: guild ? String(guild.featuredSeries) : '—',
          accent: 'sage',
        },
        {
          label: 'Open Bounties',
          value: guild ? String(guild.openBounties) : '—',
        },
      ],
      pendingNote: null,
    };
  }

  if (desk === 'althing') {
    const althing = metrics.althing;
    return {
      stats: [
        {
          label: 'Pending Briefs',
          value: althing ? String(althing.pendingBriefs) : '—',
          accent: althing && althing.pendingBriefs > 0 ? 'terracotta' : 'neutral',
        },
        {
          label: 'Active Briefs',
          value: althing ? String(althing.activeBriefs) : '—',
        },
        {
          label: 'Eligible Directors',
          value: althing ? String(althing.eligibleDirectors) : '—',
          accent: 'sage',
        },
      ],
      pendingNote:
        althing && !althing.schema0009Applied
          ? 'Migration 0009 pending for persistent Oathring brief storage.'
          : null,
    };
  }

  if (desk === 'safety') {
    const safety = metrics.safety;
    return {
      stats: [
        {
          label: 'Published Series',
          value: safety ? String(safety.publishedSeries) : '—',
          accent: 'sage',
        },
        {
          label: 'Unpublished',
          value: safety ? String(safety.unpublishedSeries) : '—',
          accent: safety && safety.unpublishedSeries > 0 ? 'terracotta' : 'neutral',
        },
        {
          label: 'Recent Lore Q&A',
          value: safety ? String(safety.recentLorePosts) : '—',
        },
      ],
      pendingNote:
        safety && !safety.schema0010Applied
          ? 'Migration 0010 pending for live Lore Q&A moderation feed.'
          : null,
    };
  }

  if (desk === 'system') {
    const system = metrics.system;
    return {
      stats: [
        {
          label: 'Affiliate Clicks',
          value: system ? system.totalAffiliateClicks.toLocaleString() : '—',
        },
        {
          label: 'Pending Migrations',
          value: system ? String(system.pendingMigrationsCount) : '—',
          accent:
            system && system.pendingMigrationsCount > 0 ? 'terracotta' : 'sage',
        },
      ],
      pendingNote:
        system && !system.schema0011Applied
          ? 'Migration 0011 pending for database RBAC & audit tables.'
          : null,
    };
  }

  const team = metrics.team;
  return {
    stats: [
      {
        label: 'Active Assignments',
        value: team ? String(team.activeRoleAssignments) : '—',
        accent: 'sage',
      },
      {
        label: 'Recent Audit Events',
        value: team ? String(team.recentAuditEvents) : '—',
      },
    ],
    pendingNote:
      team && !team.schema0011Applied
        ? 'Apply Migration 0011 to enable staff provisioning & audit persistence.'
        : null,
  };
}

export function OpsTriageLanding({ session, metrics }: OpsTriageLandingProps) {
  const showMigration0011Card =
    !session.schema0011Applied && hasCapability(session, 'system:migrations');

  return (
    <div className="space-y-3 sm:space-y-6">
      <header className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-2.5 shadow-[0_1px_2px_rgba(25,24,23,0.03)] sm:p-6">
        <div className="hidden flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#57534E] sm:flex">
          <span
            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
            aria-hidden="true"
          />
          <span>Multi-Desk Pulse</span>
        </div>

        <h1 className="font-serif text-xl font-normal tracking-tight text-[#191817] sm:mt-2 sm:text-4xl">
          Operations Cockpit
        </h1>

        <p className="mt-2 hidden max-w-2xl text-sm leading-relaxed text-[#6E6A63] sm:block">
          Scoped workbench for your assigned FableForge desks. Each module enforces
          capability-level authorization and records administrative changes to the
          audit ledger.
        </p>

        <div className="mt-4 hidden flex-wrap items-center gap-2 sm:flex">
          {session.roles.map((role) => {
            const meta = STAFF_ROLE_META[role];
            return (
              <span
                key={role}
                className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${meta.toneClass}`}
              >
                {meta.label}
              </span>
            );
          })}
          {session.isBreakGlassFounder && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-xs font-semibold text-[#3B6E5C]">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Break-Glass Founder</span>
            </span>
          )}
        </div>
      </header>

      <div className="flex flex-col gap-3 sm:gap-6">
        {showMigration0011Card && (
          <section
            aria-label="Database setup notice"
            className="order-2 flex flex-col gap-4 rounded-2xl border border-[#C84B31]/25 bg-[#FBF1EE] p-5 sm:order-1 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-3">
              <AlertCircle
                className="mt-0.5 h-5 w-5 shrink-0 text-[#C84B31]"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-[#191817]">
                  Migration 0011 Pending
                </h2>
                <p className="mt-1 text-sm text-[#57534E]">
                  The additive staff role assignment and immutable audit ledger schema
                  has not been applied yet. Open Team &amp; Audit to copy the idempotent
                  SQL setup script.
                </p>
              </div>
            </div>
            <Link
              href="/curator/team"
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-sm font-medium text-[#FAF9F6] transition-colors hover:bg-[#2F2D2A]"
            >
              <span>Open Team &amp; Audit</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </section>
        )}

        {session.accessibleDesks.length === 0 ? (
          <div className="order-1 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-8 text-center sm:order-2">
            <p className="font-serif text-xl text-[#191817]">
              No Desks Assigned
            </p>
            <p className="mt-2 text-sm text-[#6E6A63]">
              Your account does not currently hold read access to any operations desks.
              Contact a Super Curator if you expect staff access.
            </p>
          </div>
        ) : (
          <section
            aria-label="Assigned operations desks"
            data-primary-work-stage="true"
            className="order-1 grid min-w-0 grid-cols-1 gap-4 sm:order-2 sm:grid-cols-2 lg:grid-cols-3"
          >
            {session.accessibleDesks.map((desk) => {
              const meta = OPS_DESK_META[desk];
              const Icon = DESK_ICONS[desk];
              const { stats, pendingNote } = getDeskStats(desk, metrics);

              return (
                <article
                  key={desk}
                  className="flex min-w-0 flex-col justify-between rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-5 shadow-[0_1px_2px_rgba(25,24,23,0.03)] transition-colors hover:border-[#DCD9D0]"
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]">
                        <Icon className="h-5 w-5" aria-hidden={true} />
                      </div>
                      <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                        {meta.shortLabel}
                      </span>
                    </div>

                    <h2 className="mt-4 font-serif text-2xl font-normal text-[#191817]">
                      {meta.label}
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-[#6E6A63]">
                      {meta.description}
                    </p>

                    <dl className="mt-4 grid min-w-0 grid-cols-2 gap-2.5 border-t border-[#E2DFD7] pt-4">
                      {stats.map((stat) => (
                        <div
                          key={stat.label}
                          className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-2"
                        >
                          <dt className="truncate text-[11px] font-medium text-[#57534E]">
                            {stat.label}
                          </dt>
                          <dd
                            className={`mt-0.5 text-lg font-semibold tabular-nums ${
                              stat.accent === 'sage'
                                ? 'text-[#3B6E5C]'
                                : stat.accent === 'terracotta'
                                  ? 'text-[#A63A22]'
                                  : 'text-[#191817]'
                            }`}
                          >
                            {stat.value}
                          </dd>
                        </div>
                      ))}
                    </dl>

                    {pendingNote && session.canViewSchemaNotices && (
                      <p className="mt-3 rounded-xl border border-[#C84B31]/20 bg-[#FBF1EE] px-3 py-2 text-xs text-[#A63A22]">
                        {pendingNote}
                      </p>
                    )}
                  </div>

                  <div className="mt-5 pt-1">
                    <Link
                      href={meta.href}
                      className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-4 text-sm font-medium text-[#FAF9F6] transition-colors hover:bg-[#2F2D2A]"
                    >
                      <span>Open Desk</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                </article>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
}
