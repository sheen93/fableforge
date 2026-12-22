import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isStaffRole, parseBreakGlassEmails } from '@/lib/auth/staff-capabilities';
import { logStaffAudit, requireStaffCapability } from '@/lib/auth/staff-rbac';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { StaffRoleAssignmentDbRow } from '@/lib/types/database.types';
import type { StaffRoleAssignmentRecord } from '@/lib/types/ops-rbac.types';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BREAK_GLASS_PREFIX = 'break-glass:';
const MIGRATION_0011_MESSAGE =
  'Apply migration 0011 in Supabase SQL Editor to manage staff roles.';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIsoExpired(expiresAt: string | null | undefined, nowMs: number): boolean {
  if (!expiresAt) return false;
  const parsed = Date.parse(expiresAt);
  return Number.isFinite(parsed) && parsed <= nowMs;
}

function parseOptionalIsoTimestamp(
  value: unknown
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === null || value === '') {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: 'expiresAt must be an ISO timestamp string or null.' };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) {
    return { ok: false, error: 'Expiration date must be a valid ISO timestamp.' };
  }
  return { ok: true, value: new Date(parsed).toISOString() };
}

function parseOptionalNote(
  value: unknown
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === null || value === '') {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string') {
    return { ok: false, error: 'note must be a string or null.' };
  }
  const trimmed = value.trim();
  if (trimmed.length > 400) {
    return { ok: false, error: 'note must be 400 characters or fewer.' };
  }
  return { ok: true, value: trimmed.length > 0 ? trimmed : null };
}

function decorateDbRow(
  row: StaffRoleAssignmentDbRow,
  breakGlassEmails: Set<string>,
  nowMs: number
): StaffRoleAssignmentRecord {
  return {
    ...row,
    isExpired: isIsoExpired(row.expires_at, nowMs),
    isBreakGlass: breakGlassEmails.has(row.email_normalized),
  };
}

function buildVirtualBreakGlassRows(
  breakGlassEmails: Set<string>,
  existingDbRows: readonly StaffRoleAssignmentDbRow[]
): StaffRoleAssignmentRecord[] {
  const storedSuperEmails = new Set<string>();
  for (const row of existingDbRows) {
    if (row.role === 'super_curator') {
      storedSuperEmails.add(row.email_normalized);
    }
  }

  const virtualRows: StaffRoleAssignmentRecord[] = [];
  const epochIso = new Date(0).toISOString();
  for (const email of breakGlassEmails) {
    if (storedSuperEmails.has(email)) continue;
    virtualRows.push({
      id: `${BREAK_GLASS_PREFIX}${email}`,
      user_id: null,
      email_normalized: email,
      role: 'super_curator',
      is_active: true,
      expires_at: null,
      note: 'Founder break-glass super curator lock.',
      granted_by: null,
      created_at: epochIso,
      updated_at: epochIso,
      isBreakGlass: true,
      isExpired: false,
    });
  }

  return virtualRows;
}

async function hasOtherActiveSuperCurator(
  adminClient: SupabaseClient,
  excludeId: string,
  nowMs: number
): Promise<{ ok: true; hasOther: boolean } | { ok: false; error: string }> {
  const { data, error } = await adminClient
    .from('staff_role_assignments')
    .select('id, expires_at')
    .eq('role', 'super_curator')
    .eq('is_active', true)
    .neq('id', excludeId);

  if (error) {
    return { ok: false, error: getReadableSupabaseError(error, 'Unable to verify active Super Curators.') };
  }

  const candidates = (data ?? []) as Array<{ id: string; expires_at: string | null }>;
  const hasOther = candidates.some((row) => !isIsoExpired(row.expires_at, nowMs));
  return { ok: true, hasOther };
}

function revalidateTeamPaths(): void {
  try {
    revalidatePath('/curator/team');
    revalidatePath('/curator');
  } catch (err) {
    console.warn('[api/curator/staff] revalidatePath warning:', err);
  }
}

export async function GET() {
  const guard = await requireStaffCapability('staff:read');
  if (!guard.ok) {
    return guard.response;
  }

  const breakGlassEmails = parseBreakGlassEmails(process.env.ADMIN_EMAILS);
  const { data, error } = await guard.adminClient
    .from('staff_role_assignments')
    .select(
      'id, user_id, email_normalized, role, is_active, expires_at, note, granted_by, created_at, updated_at'
    )
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error)) {
      return NextResponse.json({
        ok: true,
        schema0011Applied: false,
        assignments: buildVirtualBreakGlassRows(breakGlassEmails, []),
      });
    }
    console.error('[api/curator/staff GET] Query failed:', error);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(error, 'Unable to load staff role assignments.'),
        code: 'staff_query_failed',
      },
      { status: 500 }
    );
  }

  const nowMs = Date.now();
  const dbRows = (data ?? []) as StaffRoleAssignmentDbRow[];
  const decoratedRows = dbRows.map((row) =>
    decorateDbRow(row, breakGlassEmails, nowMs)
  );
  const virtualRows = buildVirtualBreakGlassRows(breakGlassEmails, dbRows);

  return NextResponse.json({
    ok: true,
    schema0011Applied: true,
    assignments: [...virtualRows, ...decoratedRows],
  });
}

export async function POST(request: Request) {
  const guard = await requireStaffCapability('staff:manage');
  if (!guard.ok) {
    return guard.response;
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainRecord(parsed)) {
      return NextResponse.json(
        { ok: false, error: 'Request payload must be a JSON object.', code: 'invalid_payload' },
        { status: 400 }
      );
    }
    body = parsed;
  } catch (err) {
    console.warn('[api/curator/staff POST] Invalid JSON body:', err);
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.', code: 'invalid_json' },
      { status: 400 }
    );
  }

  const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL_PATTERN.test(rawEmail) || rawEmail.length > 254) {
    return NextResponse.json(
      { ok: false, error: 'Enter a valid staff email address.', code: 'invalid_email' },
      { status: 400 }
    );
  }

  if (!isStaffRole(body.role)) {
    return NextResponse.json(
      { ok: false, error: 'Select a valid staff role.', code: 'invalid_role' },
      { status: 400 }
    );
  }
  const role = body.role;

  let expiresAtIso: string | null = null;
  if (body.expiresAt !== undefined) {
    const parsedExpiry = parseOptionalIsoTimestamp(body.expiresAt);
    if (!parsedExpiry.ok) {
      return NextResponse.json(
        { ok: false, error: parsedExpiry.error, code: 'invalid_expires_at' },
        { status: 400 }
      );
    }
    expiresAtIso = parsedExpiry.value;
  }

  let noteValue: string | null = null;
  if (body.note !== undefined) {
    const parsedNote = parseOptionalNote(body.note);
    if (!parsedNote.ok) {
      return NextResponse.json(
        { ok: false, error: parsedNote.error, code: 'invalid_note' },
        { status: 400 }
      );
    }
    noteValue = parsedNote.value;
  }

  const { adminClient } = guard;
  let resolvedUserId: string | null = null;

  try {
    const { data: userList, error: listErr } = await adminClient.auth.admin.listUsers({
      page: 1,
      perPage: 500,
    });
    if (listErr) {
      console.warn('[api/curator/staff POST] Auth user lookup warning:', listErr.message);
    } else if (userList?.users) {
      const matched = userList.users.find(
        (candidate) => candidate.email?.trim().toLowerCase() === rawEmail
      );
      resolvedUserId = matched?.id ?? null;
    }
  } catch (err) {
    console.warn('[api/curator/staff POST] Unexpected auth user lookup warning:', err);
  }

  const nowIso = new Date().toISOString();
  const { data: savedData, error: upsertError } = await adminClient
    .from('staff_role_assignments')
    .upsert(
      {
        user_id: resolvedUserId,
        email_normalized: rawEmail,
        role,
        is_active: true,
        expires_at: expiresAtIso,
        note: noteValue,
        granted_by: guard.session.userId,
        updated_at: nowIso,
      },
      { onConflict: 'email_normalized,role' }
    )
    .select(
      'id, user_id, email_normalized, role, is_active, expires_at, note, granted_by, created_at, updated_at'
    )
    .single();

  if (upsertError || !savedData) {
    if (isMissingSchemaError(upsertError)) {
      return NextResponse.json(
        {
          ok: false,
          error: MIGRATION_0011_MESSAGE,
          migration0011Required: true,
        },
        { status: 503 }
      );
    }
    console.error('[api/curator/staff POST] Upsert failed:', upsertError);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(upsertError, 'Unable to save staff role assignment.'),
        code: 'staff_upsert_failed',
      },
      { status: 500 }
    );
  }

  const savedRow = savedData as StaffRoleAssignmentDbRow;
  const breakGlassEmails = parseBreakGlassEmails(process.env.ADMIN_EMAILS);

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: 'staff:manage',
      action: 'staff.grant_role',
      targetType: 'staff_role_assignment',
      targetId: savedRow.id,
      metadata: {
        email: rawEmail,
        role,
        expiresAt: expiresAtIso,
        linkedExistingAccount: Boolean(resolvedUserId),
      },
    },
    adminClient
  );

  revalidateTeamPaths();

  return NextResponse.json(
    {
      ok: true,
      assignment: decorateDbRow(savedRow, breakGlassEmails, Date.now()),
    },
    { status: 201 }
  );
}

export async function PATCH(request: Request) {
  const guard = await requireStaffCapability('staff:manage');
  if (!guard.ok) {
    return guard.response;
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainRecord(parsed)) {
      return NextResponse.json(
        { ok: false, error: 'Request payload must be a JSON object.', code: 'invalid_payload' },
        { status: 400 }
      );
    }
    body = parsed;
  } catch (err) {
    console.warn('[api/curator/staff PATCH] Invalid JSON body:', err);
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.', code: 'invalid_json' },
      { status: 400 }
    );
  }

  const assignmentId = typeof body.id === 'string' ? body.id.trim() : '';
  if (assignmentId.startsWith(BREAK_GLASS_PREFIX)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Founder break-glass Super Curator access cannot be modified here.',
        code: 'break_glass_locked',
      },
      { status: 400 }
    );
  }

  if (!UUID_PATTERN.test(assignmentId)) {
    return NextResponse.json(
      { ok: false, error: 'Valid staff assignment UUID is required.', code: 'invalid_id' },
      { status: 400 }
    );
  }

  const updatePayload: Record<string, unknown> = {};

  if (body.is_active !== undefined) {
    if (typeof body.is_active !== 'boolean') {
      return NextResponse.json(
        { ok: false, error: 'is_active must be a boolean.', code: 'invalid_is_active' },
        { status: 400 }
      );
    }
    updatePayload.is_active = body.is_active;
  }

  if (body.expires_at !== undefined) {
    const parsedExpiry = parseOptionalIsoTimestamp(body.expires_at);
    if (!parsedExpiry.ok) {
      return NextResponse.json(
        { ok: false, error: parsedExpiry.error, code: 'invalid_expires_at' },
        { status: 400 }
      );
    }
    updatePayload.expires_at = parsedExpiry.value;
  }

  if (body.note !== undefined) {
    const parsedNote = parseOptionalNote(body.note);
    if (!parsedNote.ok) {
      return NextResponse.json(
        { ok: false, error: parsedNote.error, code: 'invalid_note' },
        { status: 400 }
      );
    }
    updatePayload.note = parsedNote.value;
  }

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Provide at least one field to update: is_active, expires_at, or note.',
        code: 'empty_patch',
      },
      { status: 400 }
    );
  }

  const { adminClient } = guard;
  const { data: targetData, error: targetError } = await adminClient
    .from('staff_role_assignments')
    .select(
      'id, user_id, email_normalized, role, is_active, expires_at, note, granted_by, created_at, updated_at'
    )
    .eq('id', assignmentId)
    .maybeSingle();

  if (targetError) {
    if (isMissingSchemaError(targetError)) {
      return NextResponse.json(
        {
          ok: false,
          error: MIGRATION_0011_MESSAGE,
          migration0011Required: true,
        },
        { status: 503 }
      );
    }
    console.error('[api/curator/staff PATCH] Target lookup failed:', targetError);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(targetError, 'Unable to load staff role assignment.'),
        code: 'staff_lookup_failed',
      },
      { status: 500 }
    );
  }

  if (!targetData) {
    return NextResponse.json(
      { ok: false, error: 'Staff role assignment not found.', code: 'not_found' },
      { status: 404 }
    );
  }

  const targetRow = targetData as StaffRoleAssignmentDbRow;
  const breakGlassEmails = parseBreakGlassEmails(process.env.ADMIN_EMAILS);
  const nowMs = Date.now();

  const nextIsActive =
    typeof updatePayload.is_active === 'boolean'
      ? updatePayload.is_active
      : targetRow.is_active;
  const nextExpiresAt =
    'expires_at' in updatePayload
      ? (updatePayload.expires_at as string | null)
      : targetRow.expires_at;
  const becomesDisabled = !nextIsActive || isIsoExpired(nextExpiresAt, nowMs);

  if (targetRow.role === 'super_curator' && becomesDisabled) {
    if (breakGlassEmails.has(targetRow.email_normalized)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Founder break-glass Super Curator assignments cannot be deactivated or expired.',
          code: 'anti_lockout',
        },
        { status: 400 }
      );
    }

    const otherCheck = await hasOtherActiveSuperCurator(
      adminClient,
      targetRow.id,
      nowMs
    );
    if (!otherCheck.ok) {
      return NextResponse.json(
        { ok: false, error: otherCheck.error, code: 'anti_lockout_check_failed' },
        { status: 500 }
      );
    }
    if (!otherCheck.hasOther) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Cannot deactivate or expire the last active Super Curator assignment.',
          code: 'anti_lockout',
        },
        { status: 400 }
      );
    }
  }

  updatePayload.updated_at = new Date(nowMs).toISOString();

  const { data: updatedData, error: updateError } = await adminClient
    .from('staff_role_assignments')
    .update(updatePayload)
    .eq('id', assignmentId)
    .select(
      'id, user_id, email_normalized, role, is_active, expires_at, note, granted_by, created_at, updated_at'
    )
    .single();

  if (updateError || !updatedData) {
    if (isMissingSchemaError(updateError)) {
      return NextResponse.json(
        {
          ok: false,
          error: MIGRATION_0011_MESSAGE,
          migration0011Required: true,
        },
        { status: 503 }
      );
    }
    console.error('[api/curator/staff PATCH] Update failed:', updateError);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(updateError, 'Unable to update staff role assignment.'),
        code: 'staff_update_failed',
      },
      { status: 500 }
    );
  }

  const updatedRow = updatedData as StaffRoleAssignmentDbRow;

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: 'staff:manage',
      action: 'staff.update_role',
      targetType: 'staff_role_assignment',
      targetId: updatedRow.id,
      metadata: {
        email: updatedRow.email_normalized,
        role: updatedRow.role,
        before: {
          is_active: targetRow.is_active,
          expires_at: targetRow.expires_at,
          note: targetRow.note,
        },
        after: {
          is_active: updatedRow.is_active,
          expires_at: updatedRow.expires_at,
          note: updatedRow.note,
        },
      },
    },
    adminClient
  );

  revalidateTeamPaths();

  return NextResponse.json({
    ok: true,
    assignment: decorateDbRow(updatedRow, breakGlassEmails, Date.now()),
  });
}

export async function DELETE(request: Request) {
  const guard = await requireStaffCapability('staff:manage');
  if (!guard.ok) {
    return guard.response;
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainRecord(parsed)) {
      return NextResponse.json(
        { ok: false, error: 'Request payload must be a JSON object.', code: 'invalid_payload' },
        { status: 400 }
      );
    }
    body = parsed;
  } catch (err) {
    console.warn('[api/curator/staff DELETE] Invalid JSON body:', err);
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.', code: 'invalid_json' },
      { status: 400 }
    );
  }

  const assignmentId = typeof body.id === 'string' ? body.id.trim() : '';
  if (assignmentId.startsWith(BREAK_GLASS_PREFIX)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Founder break-glass Super Curator access cannot be revoked here.',
        code: 'break_glass_locked',
      },
      { status: 400 }
    );
  }

  if (!UUID_PATTERN.test(assignmentId)) {
    return NextResponse.json(
      { ok: false, error: 'Valid staff assignment UUID is required.', code: 'invalid_id' },
      { status: 400 }
    );
  }

  const { adminClient } = guard;
  const { data: targetData, error: targetError } = await adminClient
    .from('staff_role_assignments')
    .select(
      'id, user_id, email_normalized, role, is_active, expires_at, note, granted_by, created_at, updated_at'
    )
    .eq('id', assignmentId)
    .maybeSingle();

  if (targetError) {
    if (isMissingSchemaError(targetError)) {
      return NextResponse.json(
        {
          ok: false,
          error: MIGRATION_0011_MESSAGE,
          migration0011Required: true,
        },
        { status: 503 }
      );
    }
    console.error('[api/curator/staff DELETE] Target lookup failed:', targetError);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(targetError, 'Unable to load staff role assignment.'),
        code: 'staff_lookup_failed',
      },
      { status: 500 }
    );
  }

  if (!targetData) {
    return NextResponse.json(
      { ok: false, error: 'Staff role assignment not found.', code: 'not_found' },
      { status: 404 }
    );
  }

  const targetRow = targetData as StaffRoleAssignmentDbRow;
  const breakGlassEmails = parseBreakGlassEmails(process.env.ADMIN_EMAILS);
  const nowMs = Date.now();

  if (targetRow.role === 'super_curator') {
    if (breakGlassEmails.has(targetRow.email_normalized)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Founder break-glass Super Curator assignments cannot be deleted.',
          code: 'anti_lockout',
        },
        { status: 400 }
      );
    }

    const otherCheck = await hasOtherActiveSuperCurator(
      adminClient,
      targetRow.id,
      nowMs
    );
    if (!otherCheck.ok) {
      return NextResponse.json(
        { ok: false, error: otherCheck.error, code: 'anti_lockout_check_failed' },
        { status: 500 }
      );
    }
    if (!otherCheck.hasOther) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Cannot delete the last active Super Curator assignment.',
          code: 'anti_lockout',
        },
        { status: 400 }
      );
    }
  }

  const { error: deleteError } = await adminClient
    .from('staff_role_assignments')
    .delete()
    .eq('id', assignmentId);

  if (deleteError) {
    if (isMissingSchemaError(deleteError)) {
      return NextResponse.json(
        {
          ok: false,
          error: MIGRATION_0011_MESSAGE,
          migration0011Required: true,
        },
        { status: 503 }
      );
    }
    console.error('[api/curator/staff DELETE] Delete failed:', deleteError);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(deleteError, 'Unable to delete staff role assignment.'),
        code: 'staff_delete_failed',
      },
      { status: 500 }
    );
  }

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: 'staff:manage',
      action: 'staff.revoke_role',
      targetType: 'staff_role_assignment',
      targetId: targetRow.id,
      metadata: {
        email: targetRow.email_normalized,
        role: targetRow.role,
      },
    },
    adminClient
  );

  revalidateTeamPaths();

  return NextResponse.json({
    ok: true,
    deletedId: assignmentId,
  });
}
