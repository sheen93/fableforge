'use client';

import { useMemo, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Database,
  Lock,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  ALL_STAFF_ROLES,
  STAFF_ROLE_META,
  hasCapability,
  isStaffRole,
} from '@/lib/auth/staff-capabilities';
import {
  MIGRATION_0011_SQL,
  type StaffAuditLogRecord,
  type StaffRole,
  type StaffRoleAssignmentRecord,
  type TeamRbacDeskPanelProps,
} from '@/lib/types/ops-rbac.types';

type AuditTargetFilter =
  | 'all'
  | 'series'
  | 'creator'
  | 'studio_project_brief'
  | 'series_lore_post'
  | 'staff_role_assignment'
  | 'canon_bounty'
  | 'notification_digest';

const AUDIT_TARGET_OPTIONS: readonly { value: AuditTargetFilter; label: string }[] = [
  { value: 'all', label: 'All Targets' },
  { value: 'series', label: 'Series' },
  { value: 'creator', label: 'Creator' },
  { value: 'studio_project_brief', label: 'Althing Brief' },
  { value: 'series_lore_post', label: 'Lore Q&A' },
  { value: 'staff_role_assignment', label: 'Staff Role' },
  { value: 'canon_bounty', label: 'Bounty' },
  { value: 'notification_digest', label: 'Digest Run' },
];

interface ConfirmState {
  id: string;
  kind: 'revoke' | 'restore' | 'delete';
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '—';
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatTimestamp(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return iso;
  return new Date(parsed).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function isAssignmentExpired(row: StaffRoleAssignmentRecord): boolean {
  if (typeof row.isExpired === 'boolean') return row.isExpired;
  if (!row.expires_at) return false;
  const parsed = Date.parse(row.expires_at);
  return Number.isFinite(parsed) && parsed <= Date.now();
}

function readApiError(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null && 'error' in payload) {
    const maybeErr = (payload as { error?: unknown }).error;
    if (typeof maybeErr === 'string' && maybeErr.trim().length > 0) {
      return maybeErr;
    }
  }
  return fallback;
}

function isAssignmentRecord(value: unknown): value is StaffRoleAssignmentRecord {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.email_normalized === 'string' &&
    typeof candidate.role === 'string' &&
    isStaffRole(candidate.role) &&
    typeof candidate.is_active === 'boolean'
  );
}

function extractAssignmentFromResponse(
  payload: unknown
): StaffRoleAssignmentRecord | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const record = payload as Record<string, unknown>;
  if (isAssignmentRecord(record.assignment)) return record.assignment;
  if (isAssignmentRecord(record.record)) return record.record;
  if (isAssignmentRecord(record.staff)) return record.staff;
  return null;
}

function isAuditLogRecord(value: unknown): value is StaffAuditLogRecord {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.id === 'string' &&
    typeof candidate.actor_email === 'string' &&
    typeof candidate.action === 'string' &&
    typeof candidate.target_type === 'string'
  );
}

function extractAuditPayload(payload: unknown): {
  logs: StaffAuditLogRecord[];
  nextCursor: string | null;
} {
  if (typeof payload !== 'object' || payload === null) {
    return { logs: [], nextCursor: null };
  }
  const record = payload as Record<string, unknown>;
  const rawList = Array.isArray(record.logs)
    ? record.logs
    : Array.isArray(record.events)
      ? record.events
      : Array.isArray(record.items)
        ? record.items
        : [];
  const logs = rawList.filter(isAuditLogRecord);
  const nextCursor =
    typeof record.nextCursor === 'string' && record.nextCursor.trim().length > 0
      ? record.nextCursor
      : null;
  return { logs, nextCursor };
}

export function TeamRbacDeskPanel({
  session,
  initialAssignments,
  initialAuditLogs,
  initialNextCursor,
  schema0011Applied,
}: TeamRbacDeskPanelProps) {
  const canManageStaff = hasCapability(session, 'staff:manage');
  const canReadAudit = hasCapability(session, 'audit:read');

  const [assignments, setAssignments] =
    useState<StaffRoleAssignmentRecord[]>(initialAssignments);
  const [auditLogs, setAuditLogs] =
    useState<StaffAuditLogRecord[]>(initialAuditLogs);
  const [nextCursor, setNextCursor] = useState<string | null>(initialNextCursor);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<StaffRole>('guild_curator');
  const [inviteExpiryDate, setInviteExpiryDate] = useState('');
  const [inviteNote, setInviteNote] = useState('');
  const [showRoleDetailsMobile, setShowRoleDetailsMobile] = useState(false);
  const [isGranting, setIsGranting] = useState(false);

  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [busyAssignmentId, setBusyAssignmentId] = useState<string | null>(null);

  const [targetFilter, setTargetFilter] = useState<AuditTargetFilter>('all');
  const [isLoadingAudit, setIsLoadingAudit] = useState(false);
  const [isLoadingMoreAudit, setIsLoadingMoreAudit] = useState(false);
  const [expandedAuditIds, setExpandedAuditIds] = useState<Set<string>>(
    () => new Set()
  );

  const [copiedSql, setCopiedSql] = useState(false);
  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const activeCount = useMemo(
    () =>
      assignments.filter((row) => row.is_active && !isAssignmentExpired(row))
        .length,
    [assignments]
  );

  const breakGlassCount = useMemo(
    () => assignments.filter((row) => row.isBreakGlass).length,
    [assignments]
  );

  const handleCopySql = async () => {
    setNoticeBanner(null);
    setErrorBanner(null);
    try {
      await navigator.clipboard.writeText(MIGRATION_0011_SQL);
      setCopiedSql(true);
      setNoticeBanner('Migration 0011 SQL copied to clipboard.');
      window.setTimeout(() => setCopiedSql(false), 2400);
    } catch (err) {
      console.error('[TeamRbacDeskPanel] copy 0011 SQL failed:', err);
      setErrorBanner(
        'Clipboard access was blocked. Please select and copy the SQL manually.'
      );
    }
  };

  const handleGrantRole = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canManageStaff || !schema0011Applied) return;

    const normalizedEmail = inviteEmail.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setErrorBanner('Enter a valid staff email address.');
      return;
    }

    setNoticeBanner(null);
    setErrorBanner(null);
    setIsGranting(true);

    try {
      const expiresAtIso = inviteExpiryDate.trim()
        ? `${inviteExpiryDate.trim()}T23:59:59.999Z`
        : null;

      const res = await fetch('/api/curator/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: normalizedEmail,
          role: inviteRole,
          expiresAt: expiresAtIso,
          note: inviteNote.trim() || null,
        }),
      });

      const data: unknown = await res.json();
      if (!res.ok) {
        setErrorBanner(readApiError(data, 'Unable to grant staff role access.'));
        return;
      }

      const saved = extractAssignmentFromResponse(data);
      if (saved) {
        setAssignments((prev) => {
          const exists = prev.some((item) => item.id === saved.id);
          if (exists) {
            return prev.map((item) => (item.id === saved.id ? saved : item));
          }
          return [saved, ...prev];
        });
      }

      setInviteEmail('');
      setInviteExpiryDate('');
      setInviteNote('');
      setNoticeBanner(
        `Granted ${STAFF_ROLE_META[inviteRole].label} access to ${normalizedEmail}.`
      );
    } catch (err) {
      console.error('[TeamRbacDeskPanel] grant role failed:', err);
      setErrorBanner('Network error while provisioning staff role.');
    } finally {
      setIsGranting(false);
    }
  };

  const handleToggleAssignment = async (
    row: StaffRoleAssignmentRecord,
    nextActive: boolean
  ) => {
    if (!canManageStaff || !schema0011Applied || row.isBreakGlass) return;
    setNoticeBanner(null);
    setErrorBanner(null);
    setBusyAssignmentId(row.id);

    try {
      const res = await fetch('/api/curator/staff', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, is_active: nextActive }),
      });

      const data: unknown = await res.json();
      if (!res.ok) {
        setErrorBanner(
          readApiError(data, 'Unable to update staff assignment status.')
        );
        return;
      }

      const updated = extractAssignmentFromResponse(data);
      setAssignments((prev) =>
        prev.map((item) =>
          item.id === row.id
            ? updated ?? { ...item, is_active: nextActive }
            : item
        )
      );
      setConfirmState(null);
      setNoticeBanner(
        nextActive
          ? `Restored ${STAFF_ROLE_META[row.role].label} for ${row.email_normalized}.`
          : `Revoked ${STAFF_ROLE_META[row.role].label} for ${row.email_normalized}.`
      );
    } catch (err) {
      console.error('[TeamRbacDeskPanel] toggle assignment failed:', err);
      setErrorBanner('Network error while updating staff assignment.');
    } finally {
      setBusyAssignmentId(null);
    }
  };

  const handleDeleteAssignment = async (row: StaffRoleAssignmentRecord) => {
    if (!canManageStaff || !schema0011Applied || row.isBreakGlass) return;
    setNoticeBanner(null);
    setErrorBanner(null);
    setBusyAssignmentId(row.id);

    try {
      const res = await fetch('/api/curator/staff', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id }),
      });

      const data: unknown = await res.json();
      if (!res.ok) {
        setErrorBanner(
          readApiError(data, 'Unable to remove staff role assignment.')
        );
        return;
      }

      setAssignments((prev) => prev.filter((item) => item.id !== row.id));
      setConfirmState(null);
      setNoticeBanner(
        `Removed ${STAFF_ROLE_META[row.role].label} assignment for ${row.email_normalized}.`
      );
    } catch (err) {
      console.error('[TeamRbacDeskPanel] delete assignment failed:', err);
      setErrorBanner('Network error while removing staff assignment.');
    } finally {
      setBusyAssignmentId(null);
    }
  };

  const fetchAuditLogs = async (options: {
    targetType: AuditTargetFilter;
    cursor: string | null;
    append: boolean;
  }) => {
    if (!canReadAudit) return;
    setErrorBanner(null);
    if (options.append) {
      setIsLoadingMoreAudit(true);
    } else {
      setIsLoadingAudit(true);
    }

    try {
      const params = new URLSearchParams();
      if (options.targetType !== 'all') {
        params.set('targetType', options.targetType);
      }
      if (options.cursor) {
        params.set('cursor', options.cursor);
      }
      const queryString = params.toString();
      const url = queryString
        ? `/api/curator/audit?${queryString}`
        : '/api/curator/audit';

      const res = await fetch(url, { method: 'GET' });
      const data: unknown = await res.json();
      if (!res.ok) {
        setErrorBanner(readApiError(data, 'Unable to load audit trail entries.'));
        return;
      }

      const parsed = extractAuditPayload(data);
      setAuditLogs((prev) =>
        options.append ? [...prev, ...parsed.logs] : parsed.logs
      );
      setNextCursor(parsed.nextCursor);
    } catch (err) {
      console.error('[TeamRbacDeskPanel] audit fetch failed:', err);
      setErrorBanner('Network error while loading audit trail.');
    } finally {
      setIsLoadingAudit(false);
      setIsLoadingMoreAudit(false);
    }
  };

  const handleSelectTargetFilter = (nextTarget: AuditTargetFilter) => {
    setTargetFilter(nextTarget);
    void fetchAuditLogs({ targetType: nextTarget, cursor: null, append: false });
  };

  const toggleExpandedAudit = (id: string) => {
    setExpandedAuditIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <div className="space-y-2 sm:space-y-6">
      <header className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-2.5 shadow-[0_1px_2px_rgba(25,24,23,0.03)] sm:p-6">
        <div className="hidden items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#57534E] sm:flex sm:gap-2 sm:text-[11px]">
          <span
            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
            aria-hidden="true"
          />
          <span>Team &amp; Audit</span>
        </div>
        <h1 className="mt-0 font-serif text-lg font-normal leading-tight tracking-tight text-[#191817] sm:mt-2 sm:text-3xl">
          Staff RBAC &amp; Audit Ledger
        </h1>
        <p className="mt-1.5 hidden max-w-2xl text-sm text-[#57534E] sm:block">
          Pre-provision scoped staff roles before first sign-in, enforce
          contractor expiry dates, protect founder break-glass locks, and inspect
          the immutable audit trail.
        </p>

        <dl className="mt-1.5 grid min-w-0 grid-cols-3 gap-1.5 border-t border-[#E2DFD7] pt-1.5 sm:mt-5 sm:gap-3 sm:pt-4">
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-1 sm:px-3.5 sm:py-2.5">
            <dt className="truncate text-[10px] font-medium text-[#57534E] sm:text-[11px]">
              <span className="sm:hidden">Active</span>
              <span className="hidden sm:inline">Active Assignments</span>
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-[#3B6E5C] tabular-nums sm:text-xl">
              {activeCount}
            </dd>
          </div>
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-1 sm:px-3.5 sm:py-2.5">
            <dt className="truncate text-[10px] font-medium text-[#57534E] sm:text-[11px]">
              <span className="sm:hidden">Break-Glass</span>
              <span className="hidden sm:inline">Break-Glass Locks</span>
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-[#191817] tabular-nums sm:text-xl">
              {breakGlassCount}
            </dd>
          </div>
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-1 sm:px-3.5 sm:py-2.5">
            <dt className="truncate text-[10px] font-medium text-[#57534E] sm:text-[11px]">
              <span className="sm:hidden">Audit Events</span>
              <span className="hidden sm:inline">Loaded Audit Events</span>
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-[#191817] tabular-nums sm:text-xl">
              {auditLogs.length}
            </dd>
          </div>
        </dl>
      </header>

      <div className="flex flex-col gap-2 sm:gap-6">
        {!schema0011Applied && (
          <section
            aria-label="Migration 0011 setup required"
            className="order-2 rounded-2xl border border-[#C84B31]/25 bg-[#FBF1EE] p-3 sm:order-1 sm:p-6"
          >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
            <div className="flex items-start gap-2.5 sm:gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#C84B31]/25 bg-[#FFFFFF] text-[#C84B31] sm:h-10 sm:w-10">
                <Database className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="font-serif text-base font-normal text-[#191817] sm:text-xl">
                  Migration 0011 Required for Staff RBAC &amp; Audit Persistence
                </h2>
                <p className="mt-1 hidden max-w-2xl text-sm text-[#57534E] sm:block">
                  Apply the additive, idempotent SQL migration in your database
                  SQL Editor to activate multi-staff role provisioning, expiry
                  controls, and the append-only audit ledger. Existing data is
                  untouched.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void handleCopySql()}
              className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-4 text-xs font-medium text-[#FAF9F6] transition-colors hover:bg-[#2F2D2A] sm:px-5 sm:text-sm"
            >
              {copiedSql ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Copy className="h-4 w-4" aria-hidden="true" />
              )}
              <span>
                {copiedSql ? (
                  'Copied 0011 SQL'
                ) : (
                  <>
                    <span className="sm:hidden">Copy 0011 SQL</span>
                    <span className="hidden sm:inline">
                      Copy 0011 SQL (Staff RBAC &amp; Audit)
                    </span>
                  </>
                )}
              </span>
            </button>
          </div>
        </section>
      )}

      {noticeBanner && (
        <div
          role="status"
          className="order-0 flex items-center gap-2.5 rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-2.5 text-sm text-[#3B6E5C] sm:order-2 sm:px-4 sm:py-3"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{noticeBanner}</span>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="order-0 flex items-center gap-2.5 rounded-2xl border border-[#C84B31]/25 bg-[#FBF1EE] px-3 py-2.5 text-sm text-[#A63A22] sm:order-3 sm:px-4 sm:py-3"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{errorBanner}</span>
        </div>
      )}

      {/* Invite / Pre-Provision Staff Form */}
      {canManageStaff && (
        <section
          data-primary-work-stage="true"
          aria-label="Invite or pre-provision staff member"
          className="order-1 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 shadow-[0_1px_2px_rgba(25,24,23,0.03)] sm:order-4 sm:p-6"
        >
          <div className="mb-3 sm:mb-4">
            <h2 className="font-serif text-lg font-normal text-[#191817] sm:text-2xl">
              Invite or Pre-Provision Staff
            </h2>
            <p className="mt-1 hidden text-sm text-[#57534E] sm:block">
              Grant scoped access by email. Assignments bind automatically on the
              staff member&apos;s first authenticated sign-in.
            </p>
          </div>

          <form onSubmit={(e) => void handleGrantRole(e)} className="space-y-3 sm:space-y-5">
            <div className="grid min-w-0 grid-cols-1 gap-3 sm:gap-4 md:grid-cols-3">
              <label className="min-w-0 space-y-1.5 md:col-span-2">
                <span className="block text-xs font-semibold text-[#191817]">
                  Staff Email Address
                </span>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  disabled={!schema0011Applied || isGranting}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                  placeholder="teammate@fableforge.app"
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-base text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                />
              </label>

              <label className="min-w-0 space-y-1.5">
                <span className="block text-xs font-semibold text-[#191817]">
                  Optional Expiry Date (UTC)
                </span>
                <input
                  type="date"
                  value={inviteExpiryDate}
                  disabled={!schema0011Applied || isGranting}
                  onChange={(e) => setInviteExpiryDate(e.target.value)}
                  onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-base text-[#191817] focus:border-[#191817] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                />
              </label>
            </div>

            <fieldset className="space-y-2 sm:space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <legend className="text-xs font-semibold text-[#191817]">
                  Select Staff Role
                </legend>
                <button
                  type="button"
                  aria-expanded={showRoleDetailsMobile}
                  aria-controls="staff-role-picker-grid"
                  onClick={() => setShowRoleDetailsMobile((prev) => !prev)}
                  className="inline-flex min-h-[44px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] sm:hidden"
                >
                  <span>
                    {showRoleDetailsMobile
                      ? 'Hide capability details'
                      : 'Role capability details'}
                  </span>
                  {showRoleDetailsMobile ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>
              <div
                id="staff-role-picker-grid"
                className={`grid min-w-0 gap-2 sm:grid-cols-2 sm:gap-2.5 lg:grid-cols-3 ${
                  showRoleDetailsMobile ? 'grid-cols-1' : 'grid-cols-2'
                }`}
              >
                {ALL_STAFF_ROLES.map((role) => {
                  const meta = STAFF_ROLE_META[role];
                  const selected = inviteRole === role;
                  return (
                    <button
                      key={role}
                      type="button"
                      disabled={!schema0011Applied || isGranting}
                      aria-pressed={selected}
                      onClick={() => setInviteRole(role)}
                      className={`flex min-h-[44px] min-w-0 flex-col items-start justify-center rounded-2xl border p-2.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 sm:justify-start sm:p-3.5 ${
                        selected
                          ? 'border-[#191817] bg-[#FFFFFF] ring-1 ring-[#191817]'
                          : 'border-[#E2DFD7] bg-[#F6F4EF] hover:border-[#DCD9D0] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      <span
                        className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold sm:px-2.5 ${meta.toneClass}`}
                      >
                        {meta.label}
                      </span>
                      <p
                        className={`mt-2 text-xs leading-relaxed text-[#191817] ${
                          showRoleDetailsMobile ? 'block' : 'hidden sm:block'
                        }`}
                      >
                        <span className="font-semibold">Unlocks: </span>
                        {meta.unlocks}
                      </p>
                      <p
                        className={`mt-1 text-xs leading-relaxed text-[#57534E] ${
                          showRoleDetailsMobile ? 'block' : 'hidden sm:block'
                        }`}
                      >
                        <span className="font-semibold text-[#191817]">
                          Blocks:{' '}
                        </span>
                        {meta.blocks}
                      </p>
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <label className="min-w-0 flex-1 space-y-1.5">
                <span className="block text-xs font-semibold text-[#191817]">
                  Scope Note (Optional)
                </span>
                <input
                  type="text"
                  value={inviteNote}
                  disabled={!schema0011Applied || isGranting}
                  onChange={(e) => setInviteNote(e.target.value)}
                  onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                  placeholder="e.g., Q1 festival screening contractor"
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-base text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
                />
              </label>

              <button
                type="submit"
                disabled={
                  !schema0011Applied || isGranting || !inviteEmail.trim()
                }
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-6 text-sm font-medium text-[#FAF9F6] transition-colors hover:bg-[#2F2D2A] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>{isGranting ? 'Granting...' : 'Grant Role Access'}</span>
              </button>
            </div>
          </form>
        </section>
      )}
      </div>

      {/* Staff Directory */}
      <section aria-label="Staff role directory" className="space-y-4">
        <div>
          <h2 className="font-serif text-2xl font-normal text-[#191817]">
            Staff Directory
          </h2>
          <p className="mt-0.5 text-sm text-[#57534E]">
            Review active role assignments, connection bindings, and scheduled
            expirations.
          </p>
        </div>

        {assignments.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-8 text-center text-sm text-[#6E6A63]">
            {schema0011Applied
              ? 'No staff role assignments found yet.'
              : 'Apply Migration 0011 above to manage persistent staff role assignments.'}
          </div>
        ) : (
          <div className="grid min-w-0 grid-cols-1 gap-3">
            {assignments.map((row) => {
              const roleMeta = STAFF_ROLE_META[row.role];
              const expired = isAssignmentExpired(row);
              const isConnected = row.user_id !== null;
              const isLocked = Boolean(row.isBreakGlass);
              const canMutateRow =
                canManageStaff && schema0011Applied && !isLocked;
              const isBusy = busyAssignmentId === row.id;
              const rowConfirm =
                confirmState && confirmState.id === row.id ? confirmState : null;

              return (
                <article
                  key={row.id}
                  className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_1px_2px_rgba(25,24,23,0.03)]"
                >
                  <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-sm font-semibold text-[#191817]">
                          {row.email_normalized}
                        </h3>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${roleMeta.toneClass}`}
                        >
                          {roleMeta.label}
                        </span>
                        {isLocked && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                            <Lock className="h-3 w-3" aria-hidden="true" />
                            <span>Founder Break-Glass</span>
                          </span>
                        )}
                        {!row.is_active && (
                          <span className="inline-flex items-center rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22]">
                            Revoked
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6A63]">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium ${
                            isConnected
                              ? 'border-[#3B6E5C]/25 bg-[#E6EFEA] text-[#3B6E5C]'
                              : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#57534E]'
                          }`}
                        >
                          {isConnected ? (
                            <UserCheck className="h-3 w-3" aria-hidden="true" />
                          ) : (
                            <Clock className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>
                            {isConnected
                              ? 'Connected'
                              : 'Pre-Provisioned · Binds on First Sign-In'}
                          </span>
                        </span>

                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-medium tabular-nums ${
                            expired
                              ? 'border-[#C84B31]/25 bg-[#F9ECE8] text-[#A63A22]'
                              : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E]'
                          }`}
                        >
                          {expired
                            ? 'Expired'
                            : row.expires_at
                              ? `Expires ${formatDate(row.expires_at)}`
                              : 'Permanent'}
                        </span>
                      </div>

                      {row.note && (
                        <p className="text-xs text-[#6E6A63]">
                          Note: {row.note}
                        </p>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {rowConfirm ? (
                        <>
                          <button
                            type="button"
                            disabled={!canMutateRow || isBusy}
                            onClick={() => {
                              if (rowConfirm.kind === 'delete') {
                                void handleDeleteAssignment(row);
                              } else {
                                void handleToggleAssignment(
                                  row,
                                  rowConfirm.kind === 'restore'
                                );
                              }
                            }}
                            className={`inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                              rowConfirm.kind === 'restore'
                                ? 'border-[#191817] bg-[#191817] text-[#FAF9F6] hover:bg-[#2F2D2A]'
                                : 'border-[#C84B31]/40 bg-[#F9ECE8] text-[#A63A22] hover:bg-[#F3DDD6]'
                            }`}
                          >
                            <span>
                              {isBusy
                                ? 'Saving...'
                                : rowConfirm.kind === 'delete'
                                  ? 'Confirm Remove'
                                  : rowConfirm.kind === 'revoke'
                                    ? 'Confirm Revoke'
                                    : 'Confirm Restore'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmState(null)}
                            className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7]"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={!canMutateRow || isBusy}
                            onClick={() =>
                              setConfirmState({
                                id: row.id,
                                kind: row.is_active ? 'revoke' : 'restore',
                              })
                            }
                            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] transition-colors hover:bg-[#E2DFD7] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {row.is_active ? (
                              <UserX className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <RotateCcw
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            )}
                            <span>{row.is_active ? 'Revoke' : 'Restore'}</span>
                          </button>

                          <button
                            type="button"
                            disabled={!canMutateRow || isBusy}
                            onClick={() =>
                              setConfirmState({ id: row.id, kind: 'delete' })
                            }
                            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#C84B31]/30 bg-[#FBF1EE] px-4 text-xs font-semibold text-[#A63A22] transition-colors hover:bg-[#F9ECE8] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Remove</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Immutable Audit Trail */}
      {canReadAudit && (
        <section aria-label="Immutable audit trail" className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-serif text-2xl font-normal text-[#191817]">
                Immutable Audit Trail
              </h2>
              <p className="mt-0.5 text-sm text-[#57534E]">
                Append-only operational ledger recording actor identity, roles,
                capability checks, and sanitized action metadata.
              </p>
            </div>

            <label className="min-w-0 shrink-0 space-y-1">
              <span className="sr-only">Filter audit trail by target type</span>
              <select
                value={targetFilter}
                onChange={(e) =>
                  handleSelectTargetFilter(e.target.value as AuditTargetFilter)
                }
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#FFFFFF] px-3.5 text-base text-[#191817] sm:w-52 sm:text-sm"
              >
                {AUDIT_TARGET_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
            {AUDIT_TARGET_OPTIONS.map((opt) => {
              const active = targetFilter === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => handleSelectTargetFilter(opt.value)}
                  className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold leading-none transition-colors ${
                    active
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {isLoadingAudit ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-8 text-center text-sm text-[#6E6A63]">
              Loading audit trail entries...
            </div>
          ) : auditLogs.length === 0 ? (
            <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-8 text-center text-sm text-[#6E6A63]">
              {schema0011Applied
                ? 'No audit events match the selected target filter.'
                : 'Audit logging begins once Migration 0011 is applied.'}
            </div>
          ) : (
            <div className="grid min-w-0 grid-cols-1 gap-3">
              {auditLogs.map((log) => {
                const metadataKeys = Object.keys(log.metadata_json ?? {});
                const hasMetadata = metadataKeys.length > 0;
                const isExpanded = expandedAuditIds.has(log.id);

                return (
                  <article
                    key={log.id}
                    className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_1px_2px_rgba(25,24,23,0.03)]"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#191817] bg-[#191817] px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF9F6]">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            <span>{log.action}</span>
                          </span>
                          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]">
                            {log.capability_used}
                          </span>
                          <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E] tabular-nums">
                            {log.target_type}
                            {log.target_id
                              ? ` · ${log.target_id.slice(0, 12)}`
                              : ''}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6A63]">
                          <span className="font-semibold text-[#191817]">
                            {log.actor_email}
                          </span>
                          {log.actor_roles.map((roleStr) => {
                            if (isStaffRole(roleStr)) {
                              const meta = STAFF_ROLE_META[roleStr];
                              return (
                                <span
                                  key={roleStr}
                                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.toneClass}`}
                                >
                                  {meta.shortLabel}
                                </span>
                              );
                            }
                            return (
                              <span
                                key={roleStr}
                                className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-2 py-0.5 text-[10px] font-medium text-[#57534E]"
                              >
                                {roleStr}
                              </span>
                            );
                          })}
                          <span className="tabular-nums">
                            {formatTimestamp(log.created_at)}
                          </span>
                        </div>
                      </div>

                      {hasMetadata && (
                        <button
                          type="button"
                          onClick={() => toggleExpandedAudit(log.id)}
                          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7]"
                        >
                          <span>{isExpanded ? 'Hide Metadata' : 'Metadata'}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                      )}
                    </div>

                    {hasMetadata && isExpanded && (
                      <div className="mt-3 rounded-xl border border-[#E2DFD7] bg-[#F1EFEA] p-3 text-xs leading-relaxed text-[#191817] tabular-nums whitespace-pre-wrap break-words">
                        {JSON.stringify(log.metadata_json, null, 2)}
                      </div>
                    )}
                  </article>
                );
              })}

              {nextCursor && (
                <div className="flex justify-center pt-2">
                  <button
                    type="button"
                    disabled={isLoadingMoreAudit}
                    onClick={() =>
                      void fetchAuditLogs({
                        targetType: targetFilter,
                        cursor: nextCursor,
                        append: true,
                      })
                    }
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full bg-[#191817] px-6 text-sm font-medium text-[#FAF9F6] transition-colors hover:bg-[#2F2D2A] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isLoadingMoreAudit ? 'Loading...' : 'Load More'}
                  </button>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
