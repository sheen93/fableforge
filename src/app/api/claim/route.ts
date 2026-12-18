import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { CreatorTier } from '@/lib/types/database.types';
import type {
  ApiErrorResponse,
  ClaimMergeStrategy,
  ClaimRedeemPayload,
  ClaimRedeemResponse,
} from '@/lib/types/phase1-admin-claim.types';
import { sanitizeHandle } from '@/lib/video/providers';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE_PATTERN = /^[a-z0-9_]{2,32}$/;
const ALLOWED_MERGE_STRATEGIES: ReadonlySet<ClaimMergeStrategy> = new Set([
  'auto',
  'replace_empty_profile',
  'transfer_series_to_existing',
]);

interface ClaimTokenDbRow {
  creator_id: string;
  claim_token: string;
  expires_at: string;
  claimed_at: string | null;
}

interface CreatorDbRow {
  id: string;
  auth_user_id: string | null;
  handle: string;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
  x_handle: string | null;
  reddit_handle: string | null;
  youtube_channel_url: string | null;
  tier: CreatorTier;
  tip_jar_url: string | null;
  is_claimed: boolean;
}

function errorResponse(
  status: number,
  error: string,
  code?: string,
  extra?: Record<string, unknown>
) {
  const payload: ApiErrorResponse & Record<string, unknown> = {
    ok: false,
    error,
    ...(code ? { code } : {}),
    ...(extra ?? {}),
  };
  return NextResponse.json(payload, { status });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickHigherTier(current: CreatorTier, incoming: CreatorTier): CreatorTier {
  if (current === 'free' && incoming !== 'free') {
    return incoming;
  }
  return current;
}

export async function POST(request: Request) {
  if (!isSupabaseConfigured()) {
    return errorResponse(503, 'Supabase is not configured in this environment.', 'not_configured');
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return errorResponse(
      401,
      'Authentication required. Sign in with Google or email to claim this channel.',
      'unauthenticated'
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch (err) {
    console.warn('[api/claim POST] invalid JSON payload:', err);
    return errorResponse(400, 'Invalid JSON request body.', 'invalid_json');
  }

  if (!isPlainObject(rawBody)) {
    return errorResponse(400, 'Request body must be a JSON object.', 'invalid_payload');
  }

  const body = rawBody as Partial<ClaimRedeemPayload>;
  const rawToken = typeof body.token === 'string' ? body.token.trim().toLowerCase() : '';
  if (!UUID_PATTERN.test(rawToken)) {
    return errorResponse(400, 'Invalid claim token format.', 'invalid_token');
  }

  const mergeStrategy: ClaimMergeStrategy =
    body.mergeStrategy === undefined ? 'auto' : body.mergeStrategy;

  if (!ALLOWED_MERGE_STRATEGIES.has(mergeStrategy)) {
    return errorResponse(400, 'Unsupported claim merge strategy.', 'invalid_merge_strategy');
  }

  let requestedHandle: string | undefined;
  if (body.updatedHandle !== undefined) {
    if (typeof body.updatedHandle !== 'string') {
      return errorResponse(400, 'Handle must be a string.', 'invalid_handle');
    }
    const trimmedHandle = body.updatedHandle.trim();
    if (trimmedHandle.length > 0) {
      const cleaned = sanitizeHandle(trimmedHandle);
      if (!HANDLE_PATTERN.test(cleaned)) {
        return errorResponse(
          400,
          'Handle must be 2–32 lowercase characters using only letters, numbers, and underscores.',
          'invalid_handle'
        );
      }
      requestedHandle = cleaned;
    }
  }

  let requestedDisplayName: string | undefined;
  if (body.updatedDisplayName !== undefined) {
    if (typeof body.updatedDisplayName !== 'string') {
      return errorResponse(400, 'Display name must be a string.', 'invalid_display_name');
    }
    const trimmedName = body.updatedDisplayName.trim();
    if (trimmedName.length > 0) {
      if (trimmedName.length < 2 || trimmedName.length > 80) {
        return errorResponse(
          400,
          'Display name must be between 2 and 80 characters.',
          'invalid_display_name'
        );
      }
      requestedDisplayName = trimmedName;
    }
  }

  let hasRequestedBio = false;
  let requestedBio: string | null = null;
  if (body.updatedBio !== undefined) {
    if (typeof body.updatedBio !== 'string') {
      return errorResponse(400, 'Bio must be a string.', 'invalid_bio');
    }
    const trimmedBio = body.updatedBio.trim();
    if (trimmedBio.length > 1000) {
      return errorResponse(400, 'Bio must be 1,000 characters or fewer.', 'invalid_bio');
    }
    hasRequestedBio = true;
    requestedBio = trimmedBio.length > 0 ? trimmedBio : null;
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return errorResponse(
      503,
      'Claim service is unavailable because SUPABASE_SERVICE_ROLE_KEY is missing.',
      'admin_client_unavailable'
    );
  }

  const { data: tokenRowRaw, error: tokenLookupError } = await adminClient
    .from('creator_claim_tokens')
    .select('creator_id, claim_token, expires_at, claimed_at')
    .eq('claim_token', rawToken)
    .maybeSingle();

  if (tokenLookupError) {
    console.error('[api/claim POST] token lookup failed:', tokenLookupError.message);
    return errorResponse(500, 'Unable to verify claim token right now.', 'token_lookup_failed');
  }

  const tokenRow = tokenRowRaw as ClaimTokenDbRow | null;
  if (!tokenRow) {
    return errorResponse(404, 'Claim invitation was not found.', 'token_not_found');
  }

  const { data: targetCreatorRaw, error: targetCreatorError } = await adminClient
    .from('creators')
    .select(
      'id, auth_user_id, handle, display_name, bio, avatar_url, x_handle, reddit_handle, youtube_channel_url, tier, tip_jar_url, is_claimed'
    )
    .eq('id', tokenRow.creator_id)
    .maybeSingle();

  if (targetCreatorError) {
    console.error('[api/claim POST] target creator lookup failed:', targetCreatorError.message);
    return errorResponse(500, 'Unable to load creator profile for this claim.', 'creator_lookup_failed');
  }

  const targetCreator = targetCreatorRaw as CreatorDbRow | null;
  if (!targetCreator) {
    return errorResponse(404, 'Creator profile associated with this token no longer exists.', 'creator_not_found');
  }

  const nowIso = new Date().toISOString();

  // Case 1: Authenticated user already owns targetCreator
  if (targetCreator.auth_user_id === user.id) {
    if (!tokenRow.claimed_at) {
      const { error: markTokenError } = await adminClient
        .from('creator_claim_tokens')
        .update({ claimed_at: nowIso })
        .eq('creator_id', targetCreator.id)
        .eq('claim_token', rawToken);

      if (markTokenError) {
        console.warn('[api/claim POST] unable to backfill claimed_at:', markTokenError.message);
      }
    }

    if (!targetCreator.is_claimed) {
      const { error: markCreatorError } = await adminClient
        .from('creators')
        .update({ is_claimed: true, updated_at: nowIso })
        .eq('id', targetCreator.id);

      if (markCreatorError) {
        console.warn('[api/claim POST] unable to backfill is_claimed:', markCreatorError.message);
      }
    }

    const response: ClaimRedeemResponse = {
      ok: true,
      strategyApplied: 'already_owned',
      creatorId: targetCreator.id,
      creatorHandle: targetCreator.handle,
      transferredSeriesCount: 0,
      redirectTo: `/creator/${targetCreator.handle}`,
    };
    return NextResponse.json(response, { status: 200 });
  }

  // Already claimed by someone else (or finalized)
  if (
    tokenRow.claimed_at !== null ||
    targetCreator.is_claimed ||
    targetCreator.auth_user_id !== null
  ) {
    return errorResponse(
      409,
      'This claim invitation has already been redeemed.',
      'already_claimed'
    );
  }

  // Expired token check
  const expiresMs = new Date(tokenRow.expires_at).getTime();
  if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
    return errorResponse(
      410,
      'This claim invitation has expired. Ask the FableForge team for a fresh link.',
      'token_expired'
    );
  }

  // Check if user already has another creator row (auth_user_id is UNIQUE)
  const { data: existingCreatorRaw, error: existingCreatorError } = await adminClient
    .from('creators')
    .select(
      'id, auth_user_id, handle, display_name, bio, avatar_url, x_handle, reddit_handle, youtube_channel_url, tier, tip_jar_url, is_claimed'
    )
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (existingCreatorError) {
    console.error('[api/claim POST] existing creator lookup failed:', existingCreatorError.message);
    return errorResponse(
      500,
      'Unable to verify your existing creator profile.',
      'existing_creator_lookup_failed'
    );
  }

  const existingCreator = existingCreatorRaw as CreatorDbRow | null;

  // Case 2: No existing creator row for user.id -> direct_claim
  if (!existingCreator) {
    const finalHandle = requestedHandle ?? targetCreator.handle;
    const finalDisplayName = requestedDisplayName ?? targetCreator.display_name;
    const finalBio = hasRequestedBio ? requestedBio : targetCreator.bio;

    if (finalHandle !== targetCreator.handle) {
      const { data: handleCollision, error: collisionError } = await adminClient
        .from('creators')
        .select('id')
        .eq('handle', finalHandle)
        .neq('id', targetCreator.id)
        .maybeSingle();

      if (collisionError) {
        console.error('[api/claim POST] handle check error:', collisionError.message);
        return errorResponse(500, 'Unable to check handle availability.', 'handle_check_failed');
      }

      if (handleCollision) {
        return errorResponse(
          409,
          `The handle @${finalHandle} is already taken. Choose another handle.`,
          'handle_taken'
        );
      }
    }

    const { data: lockedToken, error: lockError } = await adminClient
      .from('creator_claim_tokens')
      .update({ claimed_at: nowIso })
      .eq('creator_id', targetCreator.id)
      .eq('claim_token', rawToken)
      .is('claimed_at', null)
      .select('creator_id')
      .maybeSingle();

    if (lockError) {
      console.error('[api/claim POST] token lock error:', lockError.message);
      return errorResponse(500, 'Unable to lock claim invitation.', 'token_lock_failed');
    }

    if (!lockedToken) {
      return errorResponse(
        409,
        'This claim invitation was just redeemed by another request.',
        'already_claimed'
      );
    }

    const { data: updatedCreator, error: updateError } = await adminClient
      .from('creators')
      .update({
        auth_user_id: user.id,
        is_claimed: true,
        handle: finalHandle,
        display_name: finalDisplayName,
        bio: finalBio,
        updated_at: nowIso,
      })
      .eq('id', targetCreator.id)
      .is('auth_user_id', null)
      .select('id, handle')
      .maybeSingle();

    if (updateError || !updatedCreator) {
      const { error: rollbackError } = await adminClient
        .from('creator_claim_tokens')
        .update({ claimed_at: null })
        .eq('creator_id', targetCreator.id)
        .eq('claim_token', rawToken);

      if (rollbackError) {
        console.error('[api/claim POST] token rollback failed:', rollbackError.message);
      }

      if (updateError?.code === '23505') {
        return errorResponse(
          409,
          getReadableSupabaseError(updateError, 'Handle or account conflict while claiming.'),
          'handle_taken'
        );
      }

      return errorResponse(
        500,
        getReadableSupabaseError(updateError, 'Unable to assign creator ownership.'),
        'claim_update_failed'
      );
    }

    const response: ClaimRedeemResponse = {
      ok: true,
      strategyApplied: 'direct_claim',
      creatorId: updatedCreator.id,
      creatorHandle: updatedCreator.handle,
      transferredSeriesCount: 0,
      redirectTo: `/creator/${updatedCreator.handle}`,
    };
    return NextResponse.json(response, { status: 200 });
  }

  // Case 3: User already has an existing creator row
  const { count: existingSeriesCountRaw, error: countError } = await adminClient
    .from('series')
    .select('id', { count: 'exact', head: true })
    .eq('creator_id', existingCreator.id);

  if (countError) {
    console.error('[api/claim POST] existing series count error:', countError.message);
    return errorResponse(500, 'Unable to inspect your existing creator channel.', 'series_count_failed');
  }

  const existingSeriesCount = existingSeriesCountRaw ?? 0;

  // Case 3a: Empty existing profile + auto/replace_empty_profile
  if (
    existingSeriesCount === 0 &&
    (mergeStrategy === 'auto' || mergeStrategy === 'replace_empty_profile')
  ) {
    const finalHandle = requestedHandle ?? targetCreator.handle;
    const finalDisplayName = requestedDisplayName ?? targetCreator.display_name;
    const finalBio = hasRequestedBio ? requestedBio : targetCreator.bio;

    const { data: handleCollision, error: collisionError } = await adminClient
      .from('creators')
      .select('id')
      .eq('handle', finalHandle)
      .neq('id', targetCreator.id)
      .neq('id', existingCreator.id)
      .maybeSingle();

    if (collisionError) {
      console.error('[api/claim POST] replace handle check error:', collisionError.message);
      return errorResponse(500, 'Unable to verify handle availability.', 'handle_check_failed');
    }

    if (handleCollision) {
      return errorResponse(
        409,
        `The handle @${finalHandle} is already taken. Choose another handle.`,
        'handle_taken'
      );
    }

    const { data: lockedToken, error: lockError } = await adminClient
      .from('creator_claim_tokens')
      .update({ claimed_at: nowIso })
      .eq('creator_id', targetCreator.id)
      .eq('claim_token', rawToken)
      .is('claimed_at', null)
      .select('creator_id')
      .maybeSingle();

    if (lockError) {
      console.error('[api/claim POST] token lock error:', lockError.message);
      return errorResponse(500, 'Unable to lock claim invitation.', 'token_lock_failed');
    }

    if (!lockedToken) {
      return errorResponse(
        409,
        'This claim invitation was just redeemed by another request.',
        'already_claimed'
      );
    }

    // Re-check series count before deleting empty existing profile to prevent concurrent race loss
    const { count: recheckCount } = await adminClient
      .from('series')
      .select('id', { count: 'exact', head: true })
      .eq('creator_id', existingCreator.id);

    if ((recheckCount ?? 0) > 0) {
      await adminClient
        .from('creator_claim_tokens')
        .update({ claimed_at: null })
        .eq('creator_id', targetCreator.id)
        .eq('claim_token', rawToken);

      return errorResponse(
        409,
        `You already manage @${existingCreator.handle} (${recheckCount} series). Confirm importing this channel's series into your existing profile.`,
        'existing_creator_conflict',
        {
          existingCreatorId: existingCreator.id,
          existingHandle: existingCreator.handle,
          existingDisplayName: existingCreator.display_name,
          existingSeriesCount: recheckCount ?? 0,
        }
      );
    }

    const { error: deleteExistingError } = await adminClient
      .from('creators')
      .delete()
      .eq('id', existingCreator.id);

    if (deleteExistingError) {
      console.error('[api/claim POST] failed deleting empty profile:', deleteExistingError.message);
      const { error: rollbackError } = await adminClient
        .from('creator_claim_tokens')
        .update({ claimed_at: null })
        .eq('creator_id', targetCreator.id)
        .eq('claim_token', rawToken);

      if (rollbackError) {
        console.error('[api/claim POST] token rollback failed:', rollbackError.message);
      }

      return errorResponse(
        500,
        getReadableSupabaseError(deleteExistingError, 'Unable to replace your empty starter profile.'),
        'replace_empty_failed'
      );
    }

    const { data: updatedTarget, error: targetUpdateError } = await adminClient
      .from('creators')
      .update({
        auth_user_id: user.id,
        is_claimed: true,
        handle: finalHandle,
        display_name: finalDisplayName,
        bio: finalBio,
        updated_at: nowIso,
      })
      .eq('id', targetCreator.id)
      .is('auth_user_id', null)
      .select('id, handle')
      .maybeSingle();

    if (targetUpdateError || !updatedTarget) {
      console.error('[api/claim POST] target update failed after empty delete:', targetUpdateError);
      // Best-effort rollback: release claim lock and restore deleted starter profile snapshot.
      const { error: tokenRestoreError } = await adminClient
        .from('creator_claim_tokens')
        .update({ claimed_at: null })
        .eq('creator_id', targetCreator.id)
        .eq('claim_token', rawToken);
      if (tokenRestoreError) {
        console.error('[api/claim POST] token restore failed:', tokenRestoreError.message);
      }
      const { error: creatorRestoreError } = await adminClient
        .from('creators')
        .insert({
          id: existingCreator.id,
          auth_user_id: user.id,
          handle: existingCreator.handle,
          display_name: existingCreator.display_name,
          is_claimed: true,
        });
      if (creatorRestoreError) {
        console.error('[api/claim POST] starter profile restore failed:', creatorRestoreError.message);
      }
      return errorResponse(
        targetUpdateError?.code === '23505' ? 409 : 500,
        getReadableSupabaseError(targetUpdateError, 'Unable to finalize channel ownership.'),
        targetUpdateError?.code === '23505' ? 'handle_taken' : 'claim_update_failed'
      );
    }

    const response: ClaimRedeemResponse = {
      ok: true,
      strategyApplied: 'replace_empty_profile',
      creatorId: updatedTarget.id,
      creatorHandle: updatedTarget.handle,
      transferredSeriesCount: 0,
      redirectTo: `/creator/${updatedTarget.handle}`,
    };
    return NextResponse.json(response, { status: 200 });
  }

  // Case 3b: Non-empty existing profile cannot be auto-replaced -> 409 Conflict
  if (
    existingSeriesCount > 0 &&
    (mergeStrategy === 'auto' || mergeStrategy === 'replace_empty_profile')
  ) {
    return errorResponse(
      409,
      `You already have creator profile @${existingCreator.handle} with ${existingSeriesCount} ${existingSeriesCount === 1 ? 'series' : 'series'}. Confirm importing this channel's series into your existing profile.`,
      'existing_creator_conflict',
      {
        existingCreatorId: existingCreator.id,
        existingHandle: existingCreator.handle,
        existingDisplayName: existingCreator.display_name,
        existingSeriesCount,
      }
    );
  }

  // Case 3c: transfer_series_to_existing
  const desiredExistingHandle = requestedHandle ?? existingCreator.handle;
  if (desiredExistingHandle !== existingCreator.handle) {
    const { data: handleCollision, error: collisionError } = await adminClient
      .from('creators')
      .select('id')
      .eq('handle', desiredExistingHandle)
      .neq('id', existingCreator.id)
      .neq('id', targetCreator.id)
      .maybeSingle();

    if (collisionError) {
      console.error('[api/claim POST] transfer handle check error:', collisionError.message);
      return errorResponse(500, 'Unable to check handle availability.', 'handle_check_failed');
    }

    if (handleCollision) {
      return errorResponse(
        409,
        `The handle @${desiredExistingHandle} is already taken. Choose another handle.`,
        'handle_taken'
      );
    }
  }

  const { data: lockedToken, error: lockError } = await adminClient
    .from('creator_claim_tokens')
    .update({ claimed_at: nowIso })
    .eq('creator_id', targetCreator.id)
    .eq('claim_token', rawToken)
    .is('claimed_at', null)
    .select('creator_id')
    .maybeSingle();

  if (lockError) {
    console.error('[api/claim POST] transfer token lock error:', lockError.message);
    return errorResponse(500, 'Unable to lock claim invitation.', 'token_lock_failed');
  }

  if (!lockedToken) {
    return errorResponse(
      409,
      'This claim invitation was just redeemed by another request.',
      'already_claimed'
    );
  }

  const { data: movedSeriesRows, error: moveSeriesError } = await adminClient
    .from('series')
    .update({ creator_id: existingCreator.id })
    .eq('creator_id', targetCreator.id)
    .select('id');

  if (moveSeriesError) {
    console.error('[api/claim POST] failed transferring series:', moveSeriesError.message);
    const { error: rollbackError } = await adminClient
      .from('creator_claim_tokens')
      .update({ claimed_at: null })
      .eq('creator_id', targetCreator.id)
      .eq('claim_token', rawToken);

    if (rollbackError) {
      console.error('[api/claim POST] token rollback failed:', rollbackError.message);
    }

    return errorResponse(
      500,
      getReadableSupabaseError(moveSeriesError, 'Unable to transfer series to your channel.'),
      'series_transfer_failed'
    );
  }

  const transferredSeriesCount = movedSeriesRows?.length ?? 0;

  // Move any workflow_packs & affiliate_clicks attached to targetCreator
  const { error: movePacksError } = await adminClient
    .from('workflow_packs')
    .update({ creator_id: existingCreator.id })
    .eq('creator_id', targetCreator.id);
  if (movePacksError) {
    console.warn('[api/claim POST] workflow_packs transfer warning:', movePacksError.message);
  }

  const { error: moveClicksError } = await adminClient
    .from('affiliate_clicks')
    .update({ creator_id: existingCreator.id })
    .eq('creator_id', targetCreator.id);
  if (moveClicksError) {
    console.warn('[api/claim POST] affiliate_clicks transfer warning:', moveClicksError.message);
  }

  // Mark targetCreator claimed, then cleanly remove the empty concierge stub if possible
  const { error: markTargetError } = await adminClient
    .from('creators')
    .update({ is_claimed: true, updated_at: nowIso })
    .eq('id', targetCreator.id);

  if (markTargetError) {
    console.warn('[api/claim POST] unable to mark concierge stub claimed:', markTargetError.message);
  }

  let targetDeleted = false;
  const { error: deleteStubError } = await adminClient
    .from('creators')
    .delete()
    .eq('id', targetCreator.id);

  if (deleteStubError) {
    console.warn('[api/claim POST] keeping claimed empty stub (delete skipped):', deleteStubError.message);
  } else {
    targetDeleted = true;
  }

  const canApplyDesiredHandle =
    desiredExistingHandle !== targetCreator.handle || targetDeleted;

  const mergedHandle = canApplyDesiredHandle ? desiredExistingHandle : existingCreator.handle;
  const mergedDisplayName = requestedDisplayName ?? existingCreator.display_name;
  const mergedBio = hasRequestedBio
    ? requestedBio
    : existingCreator.bio || targetCreator.bio || null;

  const { data: updatedExisting, error: updateExistingError } = await adminClient
    .from('creators')
    .update({
      handle: mergedHandle,
      display_name: mergedDisplayName,
      bio: mergedBio,
      avatar_url: existingCreator.avatar_url || targetCreator.avatar_url || null,
      x_handle: existingCreator.x_handle || targetCreator.x_handle || null,
      reddit_handle: existingCreator.reddit_handle || targetCreator.reddit_handle || null,
      youtube_channel_url:
        existingCreator.youtube_channel_url || targetCreator.youtube_channel_url || null,
      tip_jar_url: existingCreator.tip_jar_url || targetCreator.tip_jar_url || null,
      tier: pickHigherTier(existingCreator.tier, targetCreator.tier),
      is_claimed: true,
      updated_at: nowIso,
    })
    .eq('id', existingCreator.id)
    .select('id, handle')
    .single();

  if (updateExistingError || !updatedExisting) {
    console.error('[api/claim POST] failed updating existing creator metadata:', updateExistingError);
    // Series are already moved safely; return success with existing handle so UI recovers cleanly
    const fallbackResponse: ClaimRedeemResponse = {
      ok: true,
      strategyApplied: 'transfer_series_to_existing',
      creatorId: existingCreator.id,
      creatorHandle: existingCreator.handle,
      transferredSeriesCount,
      redirectTo: `/creator/${existingCreator.handle}`,
    };
    return NextResponse.json(fallbackResponse, { status: 200 });
  }

  const response: ClaimRedeemResponse = {
    ok: true,
    strategyApplied: 'transfer_series_to_existing',
    creatorId: updatedExisting.id,
    creatorHandle: updatedExisting.handle,
    transferredSeriesCount,
    redirectTo: `/creator/${updatedExisting.handle}`,
  };
  return NextResponse.json(response, { status: 200 });
}
