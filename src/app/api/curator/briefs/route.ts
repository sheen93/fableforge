import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { logStaffAudit, requireStaffCapability } from '@/lib/auth/staff-rbac';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import type {
  StudioBriefStatus,
  StudioProjectBrief,
} from '@/lib/types/phase9-studio-bridge.types';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_BRIEF_STATUSES = new Set<StudioBriefStatus>([
  'pending_curator',
  'dispatched_to_maker',
  'open_guild_board',
  'in_discussion',
  'awarded',
  'declined',
  'spam_archived',
]);

interface CreatorSummaryRow {
  id: string;
  handle: string;
  display_name: string;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function GET() {
  const guard = await requireStaffCapability('althing:read');
  if (!guard.ok) {
    return NextResponse.json(
      { ok: false, error: guard.message, code: guard.code },
      { status: guard.status }
    );
  }

  const { adminClient } = guard;

  const [briefsRes, creatorsRes] = await Promise.all([
    adminClient
      .from('studio_project_briefs')
      .select('*')
      .order('created_at', { ascending: false }),
    adminClient.from('creators').select('id, handle, display_name'),
  ]);

  if (briefsRes.error) {
    if (isMissingSchemaError(briefsRes.error)) {
      return NextResponse.json({
        ok: true,
        schema0009Applied: false,
        briefs: [] as StudioProjectBrief[],
      });
    }
    console.error('[api/curator/briefs GET] briefs query failed:', briefsRes.error);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(
          briefsRes.error,
          'Unable to load studio project briefs.'
        ),
      },
      { status: 500 }
    );
  }

  if (creatorsRes.error) {
    console.warn(
      '[api/curator/briefs GET] creators enrichment warning:',
      creatorsRes.error.message
    );
  }

  const creatorMap = new Map<string, CreatorSummaryRow>();
  for (const row of (creatorsRes.data ?? []) as CreatorSummaryRow[]) {
    creatorMap.set(row.id, row);
  }

  const briefs: StudioProjectBrief[] = (
    (briefsRes.data ?? []) as StudioProjectBrief[]
  ).map((brief) => {
    const targetCreator = brief.target_creator_id
      ? creatorMap.get(brief.target_creator_id)
      : undefined;
    return {
      ...brief,
      target_creator_handle: targetCreator?.handle ?? null,
      target_creator_name: targetCreator?.display_name ?? null,
    };
  });

  return NextResponse.json({
    ok: true,
    schema0009Applied: true,
    briefs,
  });
}

export async function PATCH(request: Request) {
  const guard = await requireStaffCapability('althing:triage_briefs');
  if (!guard.ok) {
    return NextResponse.json(
      { ok: false, error: guard.message, code: guard.code },
      { status: guard.status }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainRecord(parsed)) {
      return NextResponse.json(
        { ok: false, error: 'JSON request body must be an object.' },
        { status: 400 }
      );
    }
    body = parsed;
  } catch (err) {
    console.warn('[api/curator/briefs PATCH] invalid JSON:', err);
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  if (typeof body.id !== 'string' || !UUID_PATTERN.test(body.id.trim())) {
    return NextResponse.json(
      { ok: false, error: 'id must be a valid UUID.' },
      { status: 400 }
    );
  }
  const briefId = body.id.trim();

  if (
    typeof body.status !== 'string' ||
    !VALID_BRIEF_STATUSES.has(body.status as StudioBriefStatus)
  ) {
    return NextResponse.json(
      { ok: false, error: 'Invalid brief status.' },
      { status: 400 }
    );
  }
  const status = body.status as StudioBriefStatus;

  let nextTargetCreatorId: string | null | undefined;
  if (body.target_creator_id !== undefined) {
    if (body.target_creator_id === null || body.target_creator_id === '') {
      nextTargetCreatorId = null;
    } else if (
      typeof body.target_creator_id === 'string' &&
      UUID_PATTERN.test(body.target_creator_id.trim())
    ) {
      nextTargetCreatorId = body.target_creator_id.trim();
    } else {
      return NextResponse.json(
        { ok: false, error: 'target_creator_id must be a valid UUID or null.' },
        { status: 400 }
      );
    }
  }

  let nextCuratorNotes: string | null | undefined;
  if (body.curator_triage_notes !== undefined) {
    if (body.curator_triage_notes === null) {
      nextCuratorNotes = null;
    } else if (typeof body.curator_triage_notes === 'string') {
      const trimmedNotes = body.curator_triage_notes.trim();
      if (trimmedNotes.length > 2000) {
        return NextResponse.json(
          {
            ok: false,
            error: 'curator_triage_notes must be 2,000 characters or fewer.',
          },
          { status: 400 }
        );
      }
      nextCuratorNotes = trimmedNotes.length > 0 ? trimmedNotes : null;
    } else {
      return NextResponse.json(
        {
          ok: false,
          error: 'curator_triage_notes must be a string or null.',
        },
        { status: 400 }
      );
    }
  }

  const { adminClient } = guard;

  const { data: existingBrief, error: existingErr } = await adminClient
    .from('studio_project_briefs')
    .select('status, target_creator_id')
    .eq('id', briefId)
    .maybeSingle();

  if (existingErr) {
    if (isMissingSchemaError(existingErr)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Migration 0009 pending in Supabase SQL Editor.',
          migration0009Required: true,
        },
        { status: 503 }
      );
    }
    console.error('[api/curator/briefs PATCH] target lookup failed:', existingErr);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(existingErr, 'Unable to verify brief assignment.'),
      },
      { status: 500 }
    );
  }

  if (!existingBrief) {
    return NextResponse.json({ ok: false, error: 'Studio brief not found.' }, { status: 404 });
  }

  const previousBrief = existingBrief as {
    status: StudioBriefStatus;
    target_creator_id: string | null;
  };

  if (status === 'dispatched_to_maker') {
    if (nextTargetCreatorId === null) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Assign a director (target_creator_id) before dispatching this brief.',
        },
        { status: 400 }
      );
    }

    if (nextTargetCreatorId === undefined && !previousBrief.target_creator_id) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Assign a director (target_creator_id) before dispatching this brief.',
        },
        { status: 400 }
      );
    }
  }

  const updatePayload: Record<string, unknown> = {
    status,
    updated_at: new Date().toISOString(),
  };

  if (nextTargetCreatorId !== undefined) {
    updatePayload.target_creator_id = nextTargetCreatorId;
  }
  if (nextCuratorNotes !== undefined) {
    updatePayload.curator_triage_notes = nextCuratorNotes;
  }

  const { data: updatedData, error: updateError } = await adminClient
    .from('studio_project_briefs')
    .update(updatePayload)
    .eq('id', briefId)
    .select('*')
    .maybeSingle();

  if (updateError) {
    if (isMissingSchemaError(updateError)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Migration 0009 pending in Supabase SQL Editor.',
          migration0009Required: true,
        },
        { status: 503 }
      );
    }
    if (updateError.code === '23503') {
      return NextResponse.json(
        {
          ok: false,
          error: 'Assigned target_creator_id could not be found.',
        },
        { status: 400 }
      );
    }
    console.error('[api/curator/briefs PATCH] update failed:', updateError);
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(
          updateError,
          'Unable to update studio brief.'
        ),
      },
      { status: 500 }
    );
  }

  if (!updatedData) {
    return NextResponse.json(
      { ok: false, error: 'Studio brief not found.' },
      { status: 404 }
    );
  }

  const updatedBrief = updatedData as StudioProjectBrief;
  let targetCreatorHandle: string | null = null;
  let targetCreatorName: string | null = null;

  if (updatedBrief.target_creator_id) {
    const { data: creatorRow, error: creatorErr } = await adminClient
      .from('creators')
      .select('id, handle, display_name')
      .eq('id', updatedBrief.target_creator_id)
      .maybeSingle();

    if (creatorErr) {
      console.warn(
        '[api/curator/briefs PATCH] creator enrichment warning:',
        creatorErr.message
      );
    } else if (creatorRow) {
      const typed = creatorRow as CreatorSummaryRow;
      targetCreatorHandle = typed.handle;
      targetCreatorName = typed.display_name;
    }
  }

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: 'althing:triage_briefs',
      action: 'althing.triage_brief',
      targetType: 'studio_project_brief',
      targetId: updatedBrief.id,
      metadata: {
        before: {
          status: previousBrief.status,
          target_creator_id: previousBrief.target_creator_id,
        },
        after: {
          status: updatedBrief.status,
          target_creator_id: updatedBrief.target_creator_id,
          target_creator_handle: targetCreatorHandle,
        },
      },
    },
    adminClient
  );

  try {
    revalidatePath('/curator');
    revalidatePath('/curator/althing');
    revalidatePath('/maker');
  } catch (err) {
    console.warn('[api/curator/briefs PATCH] revalidate warning:', err);
  }

  return NextResponse.json({
    ok: true,
    brief: {
      ...updatedBrief,
      target_creator_handle: targetCreatorHandle,
      target_creator_name: targetCreatorName,
    },
  });
}
