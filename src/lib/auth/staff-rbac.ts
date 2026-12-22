import { cache } from 'react';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ALL_STAFF_ROLES,
  hasAnyCapability,
  hasCapability,
  isStaffRole,
  parseBreakGlassEmails,
  resolveAccessibleDesks,
  resolveCapabilitiesFromRoles,
  sanitizeAuditMetadata,
} from '@/lib/auth/staff-capabilities';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { StaffRoleAssignmentDbRow } from '@/lib/types/database.types';
import type {
  StaffCapability,
  StaffRole,
  StaffSessionContext,
} from '@/lib/types/ops-rbac.types';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/auth/staff-rbac.ts is server-only and must never be imported into client components.'
  );
}

function buildEmptySession(isConfigured: boolean): StaffSessionContext {
  return {
    isConfigured,
    isAuthenticated: false,
    userId: null,
    email: null,
    roles: [],
    capabilities: [],
    accessibleDesks: [],
    hasOpsAccess: false,
    isSuperCurator: false,
    isBreakGlassFounder: false,
    canViewSchemaNotices: false,
    schema0011Applied: true,
  };
}

function sortRolesCanonically(roleSet: Set<StaffRole>): StaffRole[] {
  return ALL_STAFF_ROLES.filter((role) => roleSet.has(role));
}

function isRowExpired(expiresAt: string | null | undefined, nowMs: number): boolean {
  if (!expiresAt) return false;
  const parsed = Date.parse(expiresAt);
  return Number.isFinite(parsed) && parsed <= nowMs;
}

export const getStaffSession = cache(async (): Promise<StaffSessionContext> => {
  if (!isSupabaseConfigured()) {
    return buildEmptySession(false);
  }

  try {
    const cookieStore = await cookies();
    const hasSupabaseCookie = cookieStore
      .getAll()
      .some((cookie) => cookie.name.startsWith('sb-'));

    if (!hasSupabaseCookie) {
      return buildEmptySession(true);
    }

    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user || !user.email) {
      return buildEmptySession(true);
    }

    const emailNormalized = user.email.trim().toLowerCase();
    const breakGlassEmails = parseBreakGlassEmails(process.env.ADMIN_EMAILS);
    const isBreakGlassFounder = breakGlassEmails.has(emailNormalized);

    const roleSet = new Set<StaffRole>();
    if (isBreakGlassFounder) {
      roleSet.add('super_curator');
    }

    let schema0011Applied = true;
    const adminClient = createAdminClient();

    if (adminClient) {
      const [byUidRes, byEmailRes] = await Promise.all([
        adminClient
          .from('staff_role_assignments')
          .select('id, user_id, email_normalized, role, is_active, expires_at')
          .eq('user_id', user.id)
          .eq('is_active', true),
        adminClient
          .from('staff_role_assignments')
          .select('id, user_id, email_normalized, role, is_active, expires_at')
          .eq('email_normalized', emailNormalized)
          .eq('is_active', true),
      ]);

      const queryError = byUidRes.error ?? byEmailRes.error;
      if (queryError) {
        if (isMissingSchemaError(queryError)) {
          schema0011Applied = false;
        } else {
          console.warn(
            '[staff-rbac] staff_role_assignments lookup warning:',
            queryError.message
          );
        }
      } else {
        const nowMs = Date.now();
        const deduped = new Map<string, Partial<StaffRoleAssignmentDbRow>>();
        const combinedRows = [
          ...((byUidRes.data ?? []) as Array<Partial<StaffRoleAssignmentDbRow>>),
          ...((byEmailRes.data ?? []) as Array<Partial<StaffRoleAssignmentDbRow>>),
        ];

        for (const row of combinedRows) {
          if (typeof row.id === 'string' && !deduped.has(row.id)) {
            deduped.set(row.id, row);
          }
        }

        const idsToBind: string[] = [];
        for (const row of deduped.values()) {
          if (row.is_active === false) continue;
          if (isRowExpired(row.expires_at, nowMs)) continue;
          if (isStaffRole(row.role)) {
            roleSet.add(row.role);
          }
          if (!row.user_id && typeof row.id === 'string') {
            idsToBind.push(row.id);
          }
        }

        // First-login auto-bind for pre-provisioned staff rows
        if (idsToBind.length > 0) {
          const { error: bindErr } = await adminClient
            .from('staff_role_assignments')
            .update({
              user_id: user.id,
              updated_at: new Date().toISOString(),
            })
            .in('id', idsToBind)
            .is('user_id', null);

          if (bindErr && !isMissingSchemaError(bindErr)) {
            console.warn(
              '[staff-rbac] first-login staff role bind warning:',
              bindErr.message
            );
          }
        }
      }
    }

    const roles = sortRolesCanonically(roleSet);
    const capabilities = resolveCapabilitiesFromRoles(roles);
    const accessibleDesks = resolveAccessibleDesks(capabilities);
    const isSuperCurator = roles.includes('super_curator') || isBreakGlassFounder;

    return {
      isConfigured: true,
      isAuthenticated: true,
      userId: user.id,
      email: emailNormalized,
      roles,
      capabilities,
      accessibleDesks,
      hasOpsAccess: accessibleDesks.length > 0,
      isSuperCurator,
      isBreakGlassFounder,
      canViewSchemaNotices: hasCapability(capabilities, 'system:migrations'),
      schema0011Applied,
    };
  } catch (err) {
    if (
      typeof err === 'object' &&
      err !== null &&
      'digest' in err &&
      (err as { digest?: unknown }).digest === 'DYNAMIC_SERVER_USAGE'
    ) {
      throw err;
    }
    console.error('[staff-rbac] unexpected getStaffSession error:', err);
    return buildEmptySession(true);
  }
});

export type StaffGuardFailureCode =
  | 'not_configured'
  | 'unauthenticated'
  | 'forbidden'
  | 'admin_client_unavailable';

export type StaffGuardResult =
  | {
      ok: true;
      session: StaffSessionContext;
      adminClient: SupabaseClient;
    }
  | {
      ok: false;
      status: 401 | 403 | 503;
      code: StaffGuardFailureCode;
      message: string;
      response: NextResponse;
    };

function failGuard(
  status: 401 | 403 | 503,
  code: StaffGuardFailureCode,
  message: string
): StaffGuardResult {
  return {
    ok: false,
    status,
    code,
    message,
    response: NextResponse.json(
      { ok: false, error: message, code },
      { status }
    ),
  };
}

export async function requireStaffCapability(
  required: StaffCapability | readonly StaffCapability[],
  options?: { mode?: 'any' | 'all' }
): Promise<StaffGuardResult> {
  const session = await getStaffSession();

  if (!session.isConfigured) {
    return failGuard(
      503,
      'not_configured',
      'Authentication service is temporarily unavailable.'
    );
  }

  if (!session.isAuthenticated || !session.userId || !session.email) {
    return failGuard(
      401,
      'unauthenticated',
      'Sign in with an authorized staff account to continue.'
    );
  }

  const requiredList: readonly StaffCapability[] = Array.isArray(required)
    ? required
    : [required];
  const mode = options?.mode ?? 'any';

  const allowed =
    mode === 'all'
      ? requiredList.every((cap) => hasCapability(session, cap))
      : hasAnyCapability(session, requiredList);

  if (!allowed) {
    return failGuard(
      403,
      'forbidden',
      'Your staff role does not include permission for this action.'
    );
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return failGuard(
      503,
      'admin_client_unavailable',
      'Administrative database service is temporarily unavailable.'
    );
  }

  return {
    ok: true,
    session,
    adminClient,
  };
}

export interface LogStaffAuditEntry {
  capabilityUsed: StaffCapability;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: unknown;
}

export async function logStaffAudit(
  session: StaffSessionContext,
  entry: LogStaffAuditEntry,
  existingClient?: SupabaseClient | null
): Promise<void> {
  const client = existingClient ?? createAdminClient();
  if (!client || !session.email) return;

  try {
    const { error } = await client.from('staff_audit_logs').insert({
      actor_user_id: session.userId,
      actor_email: session.email,
      actor_roles: session.roles,
      capability_used: entry.capabilityUsed,
      action: entry.action.slice(0, 120),
      target_type: entry.targetType.slice(0, 80),
      target_id: entry.targetId ? String(entry.targetId).slice(0, 120) : null,
      metadata_json: sanitizeAuditMetadata(entry.metadata),
    });

    if (error && !isMissingSchemaError(error)) {
      console.warn('[staff-rbac] staff_audit_logs insert warning:', error.message);
    }
  } catch (err) {
    console.warn('[staff-rbac] unexpected logStaffAudit error:', err);
  }
}
