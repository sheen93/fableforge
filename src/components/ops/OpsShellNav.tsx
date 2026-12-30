'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ComponentType } from 'react';
import {
  Activity,
  ArrowLeft,
  Brain,
  Handshake,
  KeyRound,
  LayoutGrid,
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
  OpsShellNavProps,
} from '@/lib/types/ops-rbac.types';

const DESK_ICONS: Record<OpsDeskSlug, ComponentType<{ className?: string; 'aria-hidden'?: boolean }>> = {
  guild: Users,
  althing: Handshake,
  safety: ShieldAlert,
  system: Activity,
  team: KeyRound,
};

function isDeskLinkActive(pathname: string, desk: OpsDeskSlug): boolean {
  const href = OPS_DESK_META[desk].href;
  if (pathname === href || pathname.startsWith(`${href}/`)) {
    return true;
  }
  if (
    desk === 'guild' &&
    (pathname === '/curator/concierge' || pathname.startsWith('/curator/concierge/'))
  ) {
    return true;
  }
  return false;
}

export function OpsShellNav({ session, children }: OpsShellNavProps) {
  const pathname = usePathname() ?? '/curator';
  const showOverview = session.accessibleDesks.length >= 2;
  const isOverviewActive = pathname === '/curator';
  const canAccessOdinFoundry =
    session.isSuperCurator ||
    hasCapability(session, 'system:gpu_finops') ||
    hasCapability(session, 'system:migrations');
  const isOdinFoundryActive =
    pathname === '/curator/odin-foundry' ||
    pathname.startsWith('/curator/odin-foundry/');

  return (
    <div className="min-h-[calc(100vh-4rem)] w-full bg-[#F6F4EF] text-[#191817]">
      <div className="mx-auto w-full max-w-[1400px] px-3 py-2 sm:px-6 sm:py-4 lg:px-8 lg:py-8">
        {/* Mobile Role Strip & Horizontal Desk Bar */}
        <div className="mb-2 space-y-1 sm:mb-5 sm:space-y-3 lg:hidden">
          <div className="rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-2.5 py-0.5 shadow-[0_1px_2px_rgba(25,24,23,0.03)] sm:rounded-2xl sm:p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#57534E]">
                    <span
                      className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                      aria-hidden="true"
                    />
                    <span className="sm:hidden">Ops</span>
                    <span className="hidden sm:inline">Operations Cockpit</span>
                  </div>
                  {session.roles[0] && (
                    <span
                      className={`inline-flex min-w-0 items-center truncate rounded-full border px-2 py-0.5 text-[11px] font-semibold sm:hidden ${STAFF_ROLE_META[session.roles[0]].toneClass}`}
                    >
                      {STAFF_ROLE_META[session.roles[0]].shortLabel}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 hidden truncate text-xs font-medium text-[#191817] sm:block">
                  {session.email ?? 'Authenticated Staff'}
                </p>
              </div>
              <Link
                href="/"
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs font-medium text-[#191817] transition-colors hover:bg-[#ECE9E1] sm:px-3.5"
              >
                <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">Feed</span>
                <span className="hidden sm:inline">FableForge</span>
              </Link>
            </div>
            <div className="mt-2.5 hidden flex-wrap items-center gap-1.5 sm:flex">
              {session.roles.map((role) => {
                const meta = STAFF_ROLE_META[role];
                return (
                  <span
                    key={role}
                    className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.toneClass}`}
                  >
                    {meta.label}
                  </span>
                );
              })}
              {session.isBreakGlassFounder && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                  <Lock className="h-3 w-3" aria-hidden="true" />
                  <span>Break-Glass Founder</span>
                </span>
              )}
            </div>
          </div>

          <nav
            aria-label="Operations desk navigation"
            className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0 sm:gap-2 sm:pb-1"
          >
            {showOverview && (
              <Link
                href="/curator"
                aria-current={isOverviewActive ? 'page' : undefined}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors sm:gap-2 sm:px-4 sm:text-sm ${
                  isOverviewActive
                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                    : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Overview</span>
              </Link>
            )}
            {session.accessibleDesks.map((desk) => {
              const meta = OPS_DESK_META[desk];
              const Icon = DESK_ICONS[desk];
              const active = isDeskLinkActive(pathname, desk);
              return (
                <Link
                  key={desk}
                  href={meta.href}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors sm:gap-2 sm:px-4 sm:text-sm ${
                    active
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                  <span>{meta.shortLabel}</span>
                </Link>
              );
            })}
            {canAccessOdinFoundry && (
              <Link
                href="/curator/odin-foundry"
                aria-current={isOdinFoundryActive ? 'page' : undefined}
                className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-medium transition-colors sm:gap-2 sm:px-4 sm:text-sm ${
                  isOdinFoundryActive
                    ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                    : 'border-[#E2DFD7] bg-[#FFFFFF] text-[#191817] hover:bg-[#ECE9E1]'
                }`}
              >
                <Brain className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Odin Foundry</span>
              </Link>
            )}
          </nav>
        </div>

        {/* Desktop Rail + Main Pane */}
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-8">
          <aside
            aria-label="Operations navigation sidebar"
            className="hidden w-60 shrink-0 lg:block"
          >
            <div className="sticky top-24 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_1px_2px_rgba(25,24,23,0.03)]">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#57534E]">
                <span
                  className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                  aria-hidden="true"
                />
                <span>Operations</span>
              </div>

              <p className="mt-2 truncate text-xs font-medium text-[#191817]" title={session.email ?? undefined}>
                {session.email ?? 'Authenticated Staff'}
              </p>

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {session.roles.map((role) => {
                  const meta = STAFF_ROLE_META[role];
                  return (
                    <span
                      key={role}
                      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${meta.toneClass}`}
                    >
                      {meta.label}
                    </span>
                  );
                })}
                {session.isBreakGlassFounder && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    <span>Break-Glass Founder</span>
                  </span>
                )}
              </div>

              <div className="my-4 border-t border-[#E2DFD7]" />

              <nav aria-label="Operations desks" className="flex flex-col gap-1">
                {showOverview && (
                  <Link
                    href="/curator"
                    aria-current={isOverviewActive ? 'page' : undefined}
                    className={`flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors ${
                      isOverviewActive
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    <LayoutGrid className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Overview</span>
                  </Link>
                )}

                {session.accessibleDesks.map((desk) => {
                  const meta = OPS_DESK_META[desk];
                  const Icon = DESK_ICONS[desk];
                  const active = isDeskLinkActive(pathname, desk);
                  return (
                    <Link
                      key={desk}
                      href={meta.href}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors ${
                        active
                          ? 'bg-[#191817] text-[#FAF9F6]'
                          : 'text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden={true} />
                      <span className="truncate">{meta.label}</span>
                    </Link>
                  );
                })}

                {canAccessOdinFoundry && (
                  <Link
                    href="/curator/odin-foundry"
                    aria-current={isOdinFoundryActive ? 'page' : undefined}
                    className={`flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors ${
                      isOdinFoundryActive
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    <Brain className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="truncate">Odin Foundry</span>
                  </Link>
                )}
              </nav>

              <div className="my-4 border-t border-[#E2DFD7]" />

              <Link
                href="/"
                className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 text-sm font-medium text-[#57534E] transition-colors hover:bg-[#ECE9E1] hover:text-[#191817]"
              >
                <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Back to FableForge</span>
              </Link>
            </div>
          </aside>

          <div className="min-w-0 flex-1">{children}</div>
        </div>
      </div>
    </div>
  );
}
