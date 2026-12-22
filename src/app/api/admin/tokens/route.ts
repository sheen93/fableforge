import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { resolveCanonicalOrigin } from '@/lib/auth/admin-guard';
import { logStaffAudit, requireStaffCapability } from '@/lib/auth/staff-rbac';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import type {
  AdminMintTokenPayload,
  AdminMintTokenResult,
  ApiErrorResponse,
} from '@/lib/types/phase1-admin-claim.types';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function errorJson(
  error: string,
  status: number,
  code?: string
): NextResponse<ApiErrorResponse> {
  return NextResponse.json(
    {
      ok: false,
      error,
      ...(code ? { code } : {}),
    },
    { status }
  );
}

export async function POST(
  request: Request
): Promise<NextResponse<AdminMintTokenResult | ApiErrorResponse>> {
  const guard = await requireStaffCapability('guild:claim_tokens_write');
  if (!guard.ok) {
    return errorJson(guard.message, guard.status, guard.code);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch (err) {
    console.warn('[api/admin/tokens POST] Invalid JSON payload:', err);
    return errorJson('Invalid JSON request body.', 400, 'invalid_json');
  }

  if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
    return errorJson('Request body must be a JSON object.', 400, 'invalid_payload');
  }

  const body = rawBody as Partial<AdminMintTokenPayload>;
  const creatorId = typeof body.creatorId === 'string' ? body.creatorId.trim() : '';

  if (!UUID_PATTERN.test(creatorId)) {
    return errorJson('Valid creatorId UUID is required.', 400, 'invalid_creator_id');
  }

  if (
    body.expiresInDays !== undefined &&
    (typeof body.expiresInDays !== 'number' || !Number.isFinite(body.expiresInDays))
  ) {
    return errorJson('expiresInDays must be a valid number.', 400, 'invalid_expires_in_days');
  }

  if (body.rotate !== undefined && typeof body.rotate !== 'boolean') {
    return errorJson('rotate must be a boolean.', 400, 'invalid_rotate');
  }

  const days =
    typeof body.expiresInDays === 'number'
      ? Math.min(90, Math.max(1, Math.round(body.expiresInDays)))
      : 30;

  const { data: creator, error: creatorError } = await guard.adminClient
    .from('creators')
    .select('id, handle, is_claimed')
    .eq('id', creatorId)
    .maybeSingle();

  if (creatorError) {
    console.error('[api/admin/tokens POST] Creator lookup failed:', creatorError);
    return errorJson(
      getReadableSupabaseError(creatorError, 'Unable to verify creator record.'),
      500,
      'creator_lookup_failed'
    );
  }

  if (!creator) {
    return errorJson('Creator not found.', 404, 'not_found');
  }

  if (creator.is_claimed === true) {
    return errorJson(
      'Channel is already claimed by its creator.',
      409,
      'already_claimed'
    );
  }

  const claimToken = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();

  const { data: upsertedToken, error: upsertError } = await guard.adminClient
    .from('creator_claim_tokens')
    .upsert(
      {
        creator_id: creator.id,
        claim_token: claimToken,
        expires_at: expiresAt,
        claimed_at: null,
      },
      { onConflict: 'creator_id' }
    )
    .select('creator_id, claim_token, expires_at, claimed_at')
    .single();

  if (upsertError || !upsertedToken) {
    console.error('[api/admin/tokens POST] Token upsert failed:', upsertError);
    return errorJson(
      getReadableSupabaseError(upsertError, 'Unable to mint claim token.'),
      500,
      'token_upsert_failed'
    );
  }

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: 'guild:claim_tokens_write',
      action: 'guild.mint_claim_token',
      targetType: 'creator',
      targetId: creator.id,
      metadata: {
        handle: creator.handle,
        expiresInDays: days,
      },
    },
    guard.adminClient
  );

  try {
    revalidatePath('/curator/guild');
    revalidatePath('/curator');
    revalidatePath('/admin');
  } catch (err) {
    console.warn('[api/admin/tokens POST] revalidatePath warning:', err);
  }

  const origin = resolveCanonicalOrigin(request.headers);
  const resolvedToken = String(upsertedToken.claim_token);
  const claimUrl = `${origin}/claim/${resolvedToken}`;

  const result: AdminMintTokenResult = {
    ok: true,
    creatorId: creator.id,
    creatorHandle: creator.handle,
    claimToken: resolvedToken,
    claimUrl,
    expiresAt: String(upsertedToken.expires_at),
    claimedAt: upsertedToken.claimed_at ? String(upsertedToken.claimed_at) : null,
  };

  return NextResponse.json(result, { status: 200 });
}
