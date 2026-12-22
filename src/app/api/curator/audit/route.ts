import { NextRequest, NextResponse } from 'next/server';
import { requireStaffCapability } from '@/lib/auth/staff-rbac';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { StaffAuditLogRecord } from '@/lib/types/ops-rbac.types';

export async function GET(request: NextRequest) {
  const guard = await requireStaffCapability('audit:read');
  if (!guard.ok) {
    return guard.response;
  }

  const params = request.nextUrl.searchParams;
  const rawLimit = params.get('limit');
  const parsedLimit = rawLimit !== null ? Number(rawLimit) : 30;
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(100, Math.max(1, Math.round(parsedLimit)))
    : 30;

  const rawCursor = params.get('cursor')?.trim() ?? '';
  let normalizedCursor: string | null = null;
  if (rawCursor) {
    const parsedCursor = Date.parse(rawCursor);
    if (!Number.isFinite(parsedCursor)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'cursor must be a valid ISO timestamp.',
          code: 'invalid_cursor',
        },
        { status: 400 }
      );
    }
    normalizedCursor = new Date(parsedCursor).toISOString();
  }

  const rawTargetType = params.get('targetType')?.trim() ?? '';
  const targetType =
    rawTargetType.length > 0 && rawTargetType.length <= 60 ? rawTargetType : null;

  let query = guard.adminClient
    .from('staff_audit_logs')
    .select(
      'id, actor_user_id, actor_email, actor_roles, capability_used, action, target_type, target_id, metadata_json, created_at'
    )
    .order('created_at', { ascending: false })
    .limit(limit + 1);

  if (normalizedCursor) {
    query = query.lt('created_at', normalizedCursor);
  }
  if (targetType) {
    query = query.eq('target_type', targetType);
  }

  const { data, error } = await query;

  if (error) {
    if (isMissingSchemaError(error)) {
      return NextResponse.json({
        ok: true,
        schema0011Applied: false,
        logs: [] as StaffAuditLogRecord[],
        nextCursor: null,
      });
    }
    console.error('[api/curator/audit GET] Audit query failed:', error);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(error, 'Unable to load staff audit logs.'),
        code: 'audit_query_failed',
      },
      { status: 500 }
    );
  }

  const rows = (data ?? []) as StaffAuditLogRecord[];
  const hasMore = rows.length > limit;
  const logs = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? logs[logs.length - 1]?.created_at ?? null : null;

  return NextResponse.json({
    ok: true,
    schema0011Applied: true,
    logs,
    nextCursor,
  });
}
