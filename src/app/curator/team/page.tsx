import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { TeamRbacDeskPanel } from '@/components/ops/TeamRbacDeskPanel';
import { RetryRouteButton } from '@/components/shared/RetryRouteButton';
import { hasCapability, parseBreakGlassEmails } from '@/lib/auth/staff-capabilities';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  StaffAuditLogRecord,
  StaffRoleAssignmentRecord,
} from '@/lib/types/ops-rbac.types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Team & Audit',
  robots: { index: false, follow: false },
};

const INITIAL_AUDIT_LIMIT = 30;

function isExpiredIso(raw: string | null | undefined, nowMs: number): boolean {
  if (!raw) return false;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) && parsed <= nowMs;
}

export default async function TeamRbacDeskPage() {
  const session = await getStaffSession();
  if (!session.isAuthenticated) {
    redirect('/login?next=/curator/team');
  }
  if (!hasCapability(session, 'staff:read')) {
    redirect('/curator');
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return (
      <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-6 space-y-4">
        <h1 className="font-serif text-xl font-medium text-[#191817]">
          Team &amp; Audit desk temporarily unavailable
        </h1>
        <RetryRouteButton label="Retry" />
      </div>
    );
  }

  const breakGlassEmails = parseBreakGlassEmails(process.env.ADMIN_EMAILS);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const [rolesRes, auditRes] = await Promise.all([
    adminClient
      .from('staff_role_assignments')
      .select('*')
      .order('created_at', { ascending: false }),
    hasCapability(session, 'audit:read')
      ? adminClient
          .from('staff_audit_logs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(INITIAL_AUDIT_LIMIT + 1)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const rolesMissing = Boolean(rolesRes.error && isMissingSchemaError(rolesRes.error));
  const auditMissing = Boolean(auditRes.error && isMissingSchemaError(auditRes.error));
  const schema0011Applied = !rolesMissing && !auditMissing;

  const dbAssignments: StaffRoleAssignmentRecord[] = rolesMissing
    ? []
    : ((rolesRes.data ?? []) as StaffRoleAssignmentRecord[]).map((row) => ({
        ...row,
        isBreakGlass:
          row.role === 'super_curator' &&
          breakGlassEmails.has(row.email_normalized.toLowerCase()),
        isExpired: isExpiredIso(row.expires_at, nowMs),
      }));

  const existingSuperEmails = new Set(
    dbAssignments
      .filter((r) => r.role === 'super_curator')
      .map((r) => r.email_normalized.toLowerCase())
  );

  const virtualBreakGlass: StaffRoleAssignmentRecord[] = [];
  for (const founderEmail of breakGlassEmails) {
    if (existingSuperEmails.has(founderEmail)) continue;
    virtualBreakGlass.push({
      id: `break-glass:${founderEmail}`,
      user_id: session.email === founderEmail ? session.userId : null,
      email_normalized: founderEmail,
      role: 'super_curator',
      is_active: true,
      expires_at: null,
      note: 'Founder break-glass protection',
      granted_by: null,
      created_at: nowIso,
      updated_at: nowIso,
      isBreakGlass: true,
      isExpired: false,
    });
  }

  const initialAssignments = [...virtualBreakGlass, ...dbAssignments];

  const rawAuditRows = auditMissing
    ? []
    : ((auditRes.data ?? []) as StaffAuditLogRecord[]);
  const hasMoreAudit = rawAuditRows.length > INITIAL_AUDIT_LIMIT;
  const initialAuditLogs = hasMoreAudit
    ? rawAuditRows.slice(0, INITIAL_AUDIT_LIMIT)
    : rawAuditRows;
  const initialNextCursor =
    hasMoreAudit && initialAuditLogs.length > 0
      ? initialAuditLogs[initialAuditLogs.length - 1].created_at
      : null;

  return (
    <TeamRbacDeskPanel
      session={session}
      initialAssignments={initialAssignments}
      initialAuditLogs={initialAuditLogs}
      initialNextCursor={initialNextCursor}
      schema0011Applied={schema0011Applied}
    />
  );
}
