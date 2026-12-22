import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { OpsShellNav } from '@/components/ops/OpsShellNav';
import { RetryRouteButton } from '@/components/shared/RetryRouteButton';
import { getStaffSession } from '@/lib/auth/staff-rbac';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: {
    default: 'Operations Cockpit',
    template: '%s · Ops Cockpit · FableForge',
  },
  description:
    'Capability-gated FableForge Operations Cockpit for Guild, Althing, Trust & Safety, System FinOps, and Staff RBAC.',
  robots: {
    index: false,
    follow: false,
  },
};

export default async function CuratorLayout({
  children,
}: {
  children: ReactNode;
}) {
  const session = await getStaffSession();

  if (!session.isConfigured) {
    return (
      <div className="px-4 py-10 sm:px-6 md:px-0">
        <div className="mx-auto max-w-lg rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
            503 · Operations Unavailable
          </span>
          <div className="space-y-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#191817]">
              Operations service temporarily unavailable
            </h1>
            <p className="text-sm leading-relaxed text-[#6E6A63]">
              Authentication services are currently unavailable. Retry shortly or return to FableForge.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <RetryRouteButton label="Retry Check" />
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors"
            >
              <ArrowLeft className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
              <span>Return to Feed</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!session.isAuthenticated) {
    redirect('/login?next=/curator');
  }

  if (!session.hasOpsAccess) {
    return (
      <div className="px-4 py-10 sm:px-6 md:px-0">
        <div className="mx-auto max-w-lg rounded-2xl border border-[#C84B31]/30 bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F9ECE8] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#C84B31] tabular-nums">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            403 Restricted Workspace
          </span>
          <div className="space-y-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-[#191817]">
              Restricted Operations Workspace
            </h1>
            <p className="text-sm leading-relaxed text-[#6E6A63]">
              Your account does not currently hold an active staff desk assignment. Contact a Super Curator if you believe this is unexpected.
            </p>
            {session.email && (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 text-xs text-[#6E6A63]">
                Signed in as{' '}
                <span className="font-semibold text-[#191817]">{session.email}</span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <RetryRouteButton label="Refresh Access" />
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:border-[#191817] transition-colors"
            >
              <ArrowLeft className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
              <span>Return to Feed</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <OpsShellNav session={session}>{children}</OpsShellNav>;
}
