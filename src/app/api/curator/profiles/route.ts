import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { hasCapability, parseBreakGlassEmails } from '@/lib/auth/staff-capabilities';
import { logStaffAudit, requireStaffCapability } from '@/lib/auth/staff-rbac';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import {
  isMakerCriteriaEnforced,
  normalizeCreatorClassState,
  type MakerLevel,
  type ProfileClass,
} from '@/lib/constants/classes';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { Creator, CreatorTier } from '@/lib/types/database.types';
import type {
  CuratorManagedProfileRow,
  CuratorProfilesSnapshot,
  CuratorProfileUpdatePayload,
  CuratorProfileUpdateResponse,
} from '@/lib/types/phase3-class-curator.types';
import { isSafeExternalHttpUrl, sanitizeHandle } from '@/lib/video/providers';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDLE_PATTERN = /^[a-z0-9_]{2,32}$/;
const VALID_CLASSES = new Set<ProfileClass>(['collector', 'patron', 'maker']);
const VALID_TIERS = new Set<CreatorTier>(['free', 'founding_15', 'pro_auteur', 'studio']);

const MIGRATION_REQUIRED_MESSAGE =
  'Apply migration 0003_class_system_and_curator_controls.sql in Supabase SQL Editor to persist profile class changes.';

interface RawCreatorRecord extends Partial<Creator> {
  id: string;
  handle: string;
  display_name: string;
  tier: CreatorTier;
  is_claimed: boolean;
  created_at: string;
}

interface RawSeriesCountRow {
  id: string;
  creator_id: string;
  is_published: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractUserMetadata(user: User | null | undefined): {
  fullName: string | null;
  avatarUrl: string | null;
} {
  if (!user || !isPlainRecord(user.user_metadata)) {
    return { fullName: null, avatarUrl: null };
  }
  const meta = user.user_metadata;
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    (typeof meta.display_name === 'string' && meta.display_name.trim()) ||
    null;

  const rawAvatar =
    (typeof meta.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta.picture === 'string' && meta.picture.trim()) ||
    null;

  return {
    fullName: rawName ? rawName.slice(0, 80) : null,
    avatarUrl: rawAvatar && isSafeExternalHttpUrl(rawAvatar) ? rawAvatar : null,
  };
}

function isBreakGlassCurator(email: string | null | undefined): boolean {
  if (!email) return false;
  return parseBreakGlassEmails(process.env.ADMIN_EMAILS).has(email.trim().toLowerCase());
}

function toCuratorManagedProfileRow(params: {
  authUser: User | null;
  creator: RawCreatorRecord | null;
  seriesCount: number;
}): CuratorManagedProfileRow {
  const { authUser, creator, seriesCount } = params;
  const email = authUser?.email ?? null;
  const meta = extractUserMetadata(authUser);
  const normalized = normalizeCreatorClassState(creator);

  const fallbackNameFromEmail = email ? email.split('@')[0] : null;
  const displayName =
    creator?.display_name?.trim() ||
    meta.fullName ||
    fallbackNameFromEmail ||
    'FableForge Member';

  const avatarUrl = creator?.avatar_url ?? meta.avatarUrl ?? null;

  return {
    authUserId: authUser?.id ?? creator?.auth_user_id ?? null,
    creatorId: creator?.id ?? null,
    email,
    handle: creator?.handle ?? null,
    displayName,
    avatarUrl,
    isCurator: isBreakGlassCurator(email),
    isClaimed: creator ? Boolean(creator.is_claimed) : false,
    tier: creator?.tier ?? 'free',
    profileClass: normalized.profile_class,
    makerLevel: normalized.maker_level,
    makerBadgeActive: normalized.maker_badge_active,
    makerCriteriaExempt: normalized.maker_criteria_exempt,
    studioBridgeEligible: normalized.studio_bridge_eligible,
    curatorNotes: creator?.curator_notes ?? null,
    lastMakerActivityAt: creator?.last_maker_activity_at ?? null,
    seriesCount,
    createdAt: creator?.created_at ?? authUser?.created_at ?? new Date().toISOString(),
  };
}

function buildRandomFourCharSuffix(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < 4; i += 1) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

async function resolveUniqueHandle(
  adminClient: SupabaseClient,
  baseInput: string,
  authUserId: string
): Promise<string> {
  let base = sanitizeHandle(baseInput);
  if (base.length < 2) {
    const compactUid = authUserId.replace(/-/g, '').slice(0, 6).toLowerCase();
    base = `maker_${compactUid}`;
  }

  const trimmedBase = base.slice(0, 32);
  const { data: existingMatches } = await adminClient
    .from('creators')
    .select('handle')
    .ilike('handle', `${trimmedBase.slice(0, 24)}%`);

  const taken = new Set(
    ((existingMatches ?? []) as Array<{ handle: string }>).map((row) =>
      row.handle.toLowerCase()
    )
  );

  if (HANDLE_PATTERN.test(trimmedBase) && !taken.has(trimmedBase)) {
    return trimmedBase;
  }

  for (let idx = 2; idx <= 20; idx += 1) {
    const suffix = `_${idx}`;
    const candidate = `${trimmedBase.slice(0, 32 - suffix.length)}${suffix}`;
    if (HANDLE_PATTERN.test(candidate) && !taken.has(candidate)) {
      return candidate;
    }
  }

  const randomSuffix = `_${buildRandomFourCharSuffix()}`;
  return `${trimmedBase.slice(0, 32 - randomSuffix.length)}${randomSuffix}`;
}

export async function GET() {
  const guard = await requireStaffCapability(['guild:read', 'althing:read'], {
    mode: 'any',
  });
  if (!guard.ok) {
    return NextResponse.json(
      { ok: false, error: guard.message, code: guard.code },
      { status: guard.status }
    );
  }

  const { adminClient } = guard;

  try {
    const [probeRes, authListRes, creatorsRes, seriesRes] = await Promise.all([
      adminClient.from('creators').select('profile_class').limit(1),
      adminClient.auth.admin.listUsers({ page: 1, perPage: 500 }),
      adminClient.from('creators').select('*').order('created_at', { ascending: false }),
      adminClient.from('series').select('id, creator_id, is_published'),
    ]);

    if (creatorsRes.error) {
      console.error('[api/curator/profiles GET] Creators query failed:', creatorsRes.error);
      return NextResponse.json(
        {
          ok: false,
          error: getReadableSupabaseError(creatorsRes.error, 'Unable to load creator profiles.'),
          code: 'creators_query_failed',
        },
        { status: 500 }
      );
    }

    if (seriesRes.error) {
      console.error('[api/curator/profiles GET] Series query failed:', seriesRes.error);
      return NextResponse.json(
        {
          ok: false,
          error: getReadableSupabaseError(seriesRes.error, 'Unable to load series counts.'),
          code: 'series_query_failed',
        },
        { status: 500 }
      );
    }

    if (authListRes.error) {
      console.warn('[api/curator/profiles GET] Auth listUsers warning:', authListRes.error.message);
    }

    const schema0003Applied = !(probeRes.error && isMissingSchemaError(probeRes.error));
    const authUsers: User[] = authListRes.error ? [] : authListRes.data.users;
    const creators = (creatorsRes.data ?? []) as RawCreatorRecord[];
    const seriesRows = (seriesRes.data ?? []) as RawSeriesCountRow[];

    const publishedSeriesCountByCreator = new Map<string, number>();
    for (const row of seriesRows) {
      if (row.is_published) {
        publishedSeriesCountByCreator.set(
          row.creator_id,
          (publishedSeriesCountByCreator.get(row.creator_id) ?? 0) + 1
        );
      }
    }

    const creatorByAuthUserId = new Map<string, RawCreatorRecord>();
    for (const creator of creators) {
      if (creator.auth_user_id) {
        creatorByAuthUserId.set(creator.auth_user_id, creator);
      }
    }

    const authUserById = new Map<string, User>();
    const profiles: CuratorManagedProfileRow[] = [];

    for (const authUser of authUsers) {
      authUserById.set(authUser.id, authUser);
      const matchedCreator = creatorByAuthUserId.get(authUser.id) ?? null;
      const seriesCount = matchedCreator
        ? publishedSeriesCountByCreator.get(matchedCreator.id) ?? 0
        : 0;

      profiles.push(
        toCuratorManagedProfileRow({
          authUser,
          creator: matchedCreator,
          seriesCount,
        })
      );
    }

    for (const creator of creators) {
      if (creator.auth_user_id && authUserById.has(creator.auth_user_id)) {
        continue;
      }
      profiles.push(
        toCuratorManagedProfileRow({
          authUser: null,
          creator,
          seriesCount: publishedSeriesCountByCreator.get(creator.id) ?? 0,
        })
      );
    }

    profiles.sort((a, b) => {
      const timeA = Date.parse(a.createdAt);
      const timeB = Date.parse(b.createdAt);
      const safeA = Number.isFinite(timeA) ? timeA : 0;
      const safeB = Number.isFinite(timeB) ? timeB : 0;
      return safeB - safeA;
    });

    const snapshot: CuratorProfilesSnapshot & { ok: true } = {
      ok: true,
      schema0003Applied,
      criteriaEnforced: isMakerCriteriaEnforced(),
      totalAuthUsers: authUsers.length,
      profiles,
    };

    return NextResponse.json(snapshot, { status: 200 });
  } catch (err) {
    console.error('[api/curator/profiles GET] Unexpected error:', err);
    return NextResponse.json(
      { ok: false, error: 'Unexpected server error loading Curator profiles.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const guard = await requireStaffCapability(
    ['guild:promote_maker', 'althing:toggle_eligibility'],
    { mode: 'any' }
  );
  if (!guard.ok) {
    return NextResponse.json(
      { ok: false, error: guard.message, code: guard.code },
      { status: guard.status }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch (err) {
    console.warn('[api/curator/profiles PATCH] Invalid JSON:', err);
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.', code: 'invalid_json' },
      { status: 400 }
    );
  }

  if (!isPlainRecord(rawBody)) {
    return NextResponse.json(
      { ok: false, error: 'Request payload must be a JSON object.', code: 'invalid_payload' },
      { status: 400 }
    );
  }

  const body = rawBody as Partial<CuratorProfileUpdatePayload>;

  const creatorId =
    typeof body.creatorId === 'string' && body.creatorId.trim().length > 0
      ? body.creatorId.trim()
      : null;
  const authUserId =
    typeof body.authUserId === 'string' && body.authUserId.trim().length > 0
      ? body.authUserId.trim()
      : null;

  if (creatorId && !UUID_PATTERN.test(creatorId)) {
    return NextResponse.json(
      { ok: false, error: 'creatorId must be a valid UUID.', code: 'invalid_creator_id' },
      { status: 400 }
    );
  }

  if (authUserId && !UUID_PATTERN.test(authUserId)) {
    return NextResponse.json(
      { ok: false, error: 'authUserId must be a valid UUID.', code: 'invalid_auth_user_id' },
      { status: 400 }
    );
  }

  if (!creatorId && !authUserId) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Provide either creatorId or authUserId to update a profile.',
        code: 'missing_identifier',
      },
      { status: 400 }
    );
  }

  let validatedNotes: string | null | undefined;
  if (body.curator_notes !== undefined) {
    if (body.curator_notes !== null && typeof body.curator_notes !== 'string') {
      return NextResponse.json(
        { ok: false, error: 'curator_notes must be a string or null.', code: 'invalid_notes' },
        { status: 400 }
      );
    }
    if (body.curator_notes === null) {
      validatedNotes = null;
    } else {
      const trimmed = body.curator_notes.trim().slice(0, 2000);
      validatedNotes = trimmed.length > 0 ? trimmed : null;
    }
  }

  const hasGuildFields =
    body.profile_class !== undefined ||
    body.maker_level !== undefined ||
    body.maker_badge_active !== undefined ||
    body.maker_criteria_exempt !== undefined ||
    body.tier !== undefined;

  const { adminClient } = guard;

  // Althing eligibility-only patch branch (no guild fields present)
  if (!hasGuildFields) {
    if (typeof body.studio_bridge_eligible !== 'boolean') {
      return NextResponse.json(
        {
          ok: false,
          error: 'studio_bridge_eligible must be a boolean.',
          code: 'invalid_studio_bridge_flag',
        },
        { status: 400 }
      );
    }

    const eligibilityProbe = await adminClient
      .from('creators')
      .select('studio_bridge_eligible, curator_notes')
      .limit(1);

    if (eligibilityProbe.error && isMissingSchemaError(eligibilityProbe.error)) {
      return NextResponse.json(
        { ok: false, error: MIGRATION_REQUIRED_MESSAGE, migrationRequired: true },
        { status: 503 }
      );
    }

    let existingCreator: RawCreatorRecord | null = null;
    if (creatorId) {
      const { data, error } = await adminClient
        .from('creators')
        .select('*')
        .eq('id', creatorId)
        .maybeSingle();

      if (error) {
        if (isMissingSchemaError(error)) {
          return NextResponse.json(
            { ok: false, error: MIGRATION_REQUIRED_MESSAGE, migrationRequired: true },
            { status: 503 }
          );
        }
        console.error('[api/curator/profiles PATCH] Creator lookup by id failed:', error);
        return NextResponse.json(
          { ok: false, error: getReadableSupabaseError(error, 'Failed to load creator record.') },
          { status: 500 }
        );
      }
      existingCreator = (data as RawCreatorRecord | null) ?? null;
    }

    if (!existingCreator && authUserId) {
      const { data, error } = await adminClient
        .from('creators')
        .select('*')
        .eq('auth_user_id', authUserId)
        .maybeSingle();

      if (error) {
        if (isMissingSchemaError(error)) {
          return NextResponse.json(
            { ok: false, error: MIGRATION_REQUIRED_MESSAGE, migrationRequired: true },
            { status: 503 }
          );
        }
        console.error('[api/curator/profiles PATCH] Creator lookup by auth_user_id failed:', error);
        return NextResponse.json(
          { ok: false, error: getReadableSupabaseError(error, 'Failed to load creator record.') },
          { status: 500 }
        );
      }
      existingCreator = (data as RawCreatorRecord | null) ?? null;
    }

    if (!existingCreator) {
      return NextResponse.json(
        { ok: false, error: 'Creator profile not found.', code: 'creator_not_found' },
        { status: 404 }
      );
    }

    const beforeDelta: Record<string, unknown> = {
      studio_bridge_eligible: Boolean(existingCreator.studio_bridge_eligible),
    };
    const updatePayload: Record<string, unknown> = {
      studio_bridge_eligible: body.studio_bridge_eligible,
      updated_at: new Date().toISOString(),
    };
    const afterDelta: Record<string, unknown> = {
      studio_bridge_eligible: body.studio_bridge_eligible,
    };

    if (validatedNotes !== undefined) {
      beforeDelta.curator_notes = existingCreator.curator_notes ?? null;
      updatePayload.curator_notes = validatedNotes;
      afterDelta.curator_notes = validatedNotes;
    }

    const { data: updatedData, error: updateErr } = await adminClient
      .from('creators')
      .update(updatePayload)
      .eq('id', existingCreator.id)
      .select('*')
      .single();

    if (updateErr || !updatedData) {
      if (isMissingSchemaError(updateErr)) {
        return NextResponse.json(
          { ok: false, error: MIGRATION_REQUIRED_MESSAGE, migrationRequired: true },
          { status: 503 }
        );
      }
      console.error('[api/curator/profiles PATCH] Althing eligibility update failed:', updateErr);
      return NextResponse.json(
        {
          ok: false,
          error: getReadableSupabaseError(
            updateErr,
            'Unable to update Althing eligibility.'
          ),
        },
        { status: 500 }
      );
    }

    const savedCreator = updatedData as RawCreatorRecord;
    let resolvedAuthUser: User | null = null;
    if (savedCreator.auth_user_id) {
      const { data: userLookup, error: userLookupErr } =
        await adminClient.auth.admin.getUserById(savedCreator.auth_user_id);
      if (userLookupErr) {
        console.warn(
          '[api/curator/profiles PATCH] Auth user lookup warning:',
          userLookupErr.message
        );
      } else if (userLookup?.user) {
        resolvedAuthUser = userLookup.user;
      }
    }

    const { count: publishedCount, error: countErr } = await adminClient
      .from('series')
      .select('id', { count: 'exact', head: true })
      .eq('creator_id', savedCreator.id)
      .eq('is_published', true);

    if (countErr) {
      console.warn('[api/curator/profiles PATCH] Series count warning:', countErr.message);
    }

    await logStaffAudit(
      guard.session,
      {
        capabilityUsed: hasCapability(guard.session, 'althing:toggle_eligibility')
          ? 'althing:toggle_eligibility'
          : 'guild:promote_maker',
        action: 'althing.toggle_eligibility',
        targetType: 'creator',
        targetId: savedCreator.id,
        metadata: {
          handle: savedCreator.handle,
          before: beforeDelta,
          after: afterDelta,
        },
      },
      adminClient
    );

    try {
      revalidatePath('/curator');
      revalidatePath('/curator/guild');
      revalidatePath('/curator/althing');
      revalidatePath('/roster');
      revalidatePath('/maker');
      revalidatePath('/');
      revalidatePath(`/creator/${savedCreator.handle}`);
      revalidateCatalogTags([CACHE_TAGS.CREATORS, CACHE_TAGS.ROSTER, CACHE_TAGS.FEED]);
    } catch (err) {
      console.warn('[api/curator/profiles PATCH] revalidatePath warning:', err);
    }

    const updatedProfile = toCuratorManagedProfileRow({
      authUser: resolvedAuthUser,
      creator: savedCreator,
      seriesCount: publishedCount ?? 0,
    });

    return NextResponse.json<CuratorProfileUpdateResponse>(
      { ok: true, profile: updatedProfile },
      { status: 200 }
    );
  }

  // Guild governance fields require guild:promote_maker explicitly
  if (!hasCapability(guard.session, 'guild:promote_maker')) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Your staff role does not include permission to modify guild class or Maker level fields.',
        code: 'forbidden',
      },
      { status: 403 }
    );
  }

  if (typeof body.profile_class !== 'string' || !VALID_CLASSES.has(body.profile_class as ProfileClass)) {
    return NextResponse.json(
      {
        ok: false,
        error: 'profile_class must be collector, patron, or maker.',
        code: 'invalid_profile_class',
      },
      { status: 400 }
    );
  }
  const profileClass = body.profile_class as ProfileClass;

  if (
    typeof body.maker_level !== 'number' ||
    !Number.isInteger(body.maker_level) ||
    body.maker_level < 1 ||
    body.maker_level > 5
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: 'maker_level must be an integer between 1 and 5.',
        code: 'invalid_maker_level',
      },
      { status: 400 }
    );
  }
  const makerLevel = body.maker_level as MakerLevel;

  if (typeof body.maker_badge_active !== 'boolean') {
    return NextResponse.json(
      { ok: false, error: 'maker_badge_active must be a boolean.', code: 'invalid_badge_flag' },
      { status: 400 }
    );
  }
  if (typeof body.maker_criteria_exempt !== 'boolean') {
    return NextResponse.json(
      {
        ok: false,
        error: 'maker_criteria_exempt must be a boolean.',
        code: 'invalid_exempt_flag',
      },
      { status: 400 }
    );
  }
  if (typeof body.studio_bridge_eligible !== 'boolean') {
    return NextResponse.json(
      {
        ok: false,
        error: 'studio_bridge_eligible must be a boolean.',
        code: 'invalid_studio_bridge_flag',
      },
      { status: 400 }
    );
  }

  let validatedTier: CreatorTier | undefined;
  if (body.tier !== undefined) {
    if (typeof body.tier !== 'string' || !VALID_TIERS.has(body.tier as CreatorTier)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'tier must be free, founding_15, pro_auteur, or studio.',
          code: 'invalid_tier',
        },
        { status: 400 }
      );
    }
    validatedTier = body.tier as CreatorTier;
  }

  const trimmedDisplayName =
    typeof body.displayName === 'string' && body.displayName.trim().length > 0
      ? body.displayName.trim().slice(0, 80)
      : null;

  // Probe 0003 schema columns before mutating
  const schemaProbe = await adminClient
    .from('creators')
    .select(
      'profile_class, maker_level, maker_badge_active, maker_criteria_exempt, studio_bridge_eligible, curator_notes'
    )
    .limit(1);

  if (schemaProbe.error && isMissingSchemaError(schemaProbe.error)) {
    return NextResponse.json(
      {
        ok: false,
        error: MIGRATION_REQUIRED_MESSAGE,
        migrationRequired: true,
      },
      { status: 503 }
    );
  }

  let existingCreator: RawCreatorRecord | null = null;

  if (creatorId) {
    const { data, error } = await adminClient
      .from('creators')
      .select('*')
      .eq('id', creatorId)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) {
        return NextResponse.json(
          { ok: false, error: MIGRATION_REQUIRED_MESSAGE, migrationRequired: true },
          { status: 503 }
        );
      }
      console.error('[api/curator/profiles PATCH] Creator lookup by id failed:', error);
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(error, 'Failed to load creator record.') },
        { status: 500 }
      );
    }

    existingCreator = (data as RawCreatorRecord | null) ?? null;
  }

  if (!existingCreator && authUserId) {
    const { data, error } = await adminClient
      .from('creators')
      .select('*')
      .eq('auth_user_id', authUserId)
      .maybeSingle();

    if (error) {
      if (isMissingSchemaError(error)) {
        return NextResponse.json(
          { ok: false, error: MIGRATION_REQUIRED_MESSAGE, migrationRequired: true },
          { status: 503 }
        );
      }
      console.error('[api/curator/profiles PATCH] Creator lookup by auth_user_id failed:', error);
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(error, 'Failed to load creator record.') },
        { status: 500 }
      );
    }

    existingCreator = (data as RawCreatorRecord | null) ?? null;
  }

  if (!existingCreator && !authUserId) {
    return NextResponse.json(
      { ok: false, error: 'Creator profile not found.', code: 'creator_not_found' },
      { status: 404 }
    );
  }

  const effectiveAuthUserId = existingCreator?.auth_user_id ?? authUserId;
  let resolvedAuthUser: User | null = null;

  if (effectiveAuthUserId) {
    const { data: userLookup, error: userLookupErr } =
      await adminClient.auth.admin.getUserById(effectiveAuthUserId);

    if (userLookupErr || !userLookup?.user) {
      if (!existingCreator) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Auth user not found for the specified authUserId.',
            code: 'auth_user_not_found',
          },
          { status: 404 }
        );
      }
      console.warn(
        '[api/curator/profiles PATCH] Auth user lookup warning:',
        userLookupErr?.message ?? 'missing user'
      );
    } else {
      resolvedAuthUser = userLookup.user;
    }
  }

  const nowIso = new Date().toISOString();
  const effectiveBadgeActive = profileClass === 'maker' ? body.maker_badge_active : false;
  let savedCreator: RawCreatorRecord | null = null;

  if (!existingCreator && effectiveAuthUserId) {
    const meta = extractUserMetadata(resolvedAuthUser);
    const emailPrefix = resolvedAuthUser?.email ? resolvedAuthUser.email.split('@')[0] : null;
    const resolvedDisplayName =
      trimmedDisplayName || meta.fullName || emailPrefix || 'FableForge Member';
    const handleSource = trimmedDisplayName || meta.fullName || emailPrefix || 'maker';
    let candidateHandle = await resolveUniqueHandle(
      adminClient,
      handleSource,
      effectiveAuthUserId
    );

    const insertPayload: Record<string, unknown> = {
      auth_user_id: effectiveAuthUserId,
      handle: candidateHandle,
      display_name: resolvedDisplayName,
      avatar_url: meta.avatarUrl,
      tier: validatedTier ?? 'free',
      is_claimed: true,
      profile_class: profileClass,
      maker_level: makerLevel,
      maker_badge_active: effectiveBadgeActive,
      maker_criteria_exempt: body.maker_criteria_exempt,
      studio_bridge_eligible: body.studio_bridge_eligible,
      curator_notes: validatedNotes ?? null,
      updated_at: nowIso,
    };

    let insertRes = await adminClient
      .from('creators')
      .insert(insertPayload)
      .select('*')
      .single();

    // Handle race condition on handle uniqueness once cleanly
    if (insertRes.error?.code === '23505') {
      const retrySuffix = `_${buildRandomFourCharSuffix()}`;
      candidateHandle = `${candidateHandle.slice(0, 32 - retrySuffix.length)}${retrySuffix}`;
      insertRes = await adminClient
        .from('creators')
        .insert({ ...insertPayload, handle: candidateHandle })
        .select('*')
        .single();
    }

    if (insertRes.error || !insertRes.data) {
      if (isMissingSchemaError(insertRes.error)) {
        return NextResponse.json(
          { ok: false, error: MIGRATION_REQUIRED_MESSAGE, migrationRequired: true },
          { status: 503 }
        );
      }
      console.error('[api/curator/profiles PATCH] Creator insert failed:', insertRes.error);
      return NextResponse.json(
        {
          ok: false,
          error: getReadableSupabaseError(
            insertRes.error,
            'Unable to create creator profile for this user.'
          ),
        },
        { status: 500 }
      );
    }

    savedCreator = insertRes.data as RawCreatorRecord;
  } else if (existingCreator) {
    const updatePayload: Record<string, unknown> = {
      profile_class: profileClass,
      maker_level: makerLevel,
      maker_badge_active: effectiveBadgeActive,
      maker_criteria_exempt: body.maker_criteria_exempt,
      studio_bridge_eligible: body.studio_bridge_eligible,
      updated_at: nowIso,
    };

    if (validatedTier !== undefined) {
      updatePayload.tier = validatedTier;
    }
    if (validatedNotes !== undefined) {
      updatePayload.curator_notes = validatedNotes;
    }
    if (trimmedDisplayName) {
      updatePayload.display_name = trimmedDisplayName;
    }

    const { data: updatedData, error: updateErr } = await adminClient
      .from('creators')
      .update(updatePayload)
      .eq('id', existingCreator.id)
      .select('*')
      .single();

    if (updateErr || !updatedData) {
      if (isMissingSchemaError(updateErr)) {
        return NextResponse.json(
          { ok: false, error: MIGRATION_REQUIRED_MESSAGE, migrationRequired: true },
          { status: 503 }
        );
      }
      console.error('[api/curator/profiles PATCH] Creator update failed:', updateErr);
      return NextResponse.json(
        {
          ok: false,
          error: getReadableSupabaseError(
            updateErr,
            'Unable to update profile governance settings.'
          ),
        },
        { status: 500 }
      );
    }

    savedCreator = updatedData as RawCreatorRecord;
  }

  if (!savedCreator) {
    return NextResponse.json(
      { ok: false, error: 'Profile could not be persisted.' },
      { status: 500 }
    );
  }

  const { count: publishedCount, error: countErr } = await adminClient
    .from('series')
    .select('id', { count: 'exact', head: true })
    .eq('creator_id', savedCreator.id)
    .eq('is_published', true);

  if (countErr) {
    console.warn('[api/curator/profiles PATCH] Series count warning:', countErr.message);
  }

  const beforeGovernance = existingCreator
    ? {
        profile_class: existingCreator.profile_class ?? null,
        maker_level: existingCreator.maker_level ?? null,
        maker_badge_active: Boolean(existingCreator.maker_badge_active),
        maker_criteria_exempt: Boolean(existingCreator.maker_criteria_exempt),
        studio_bridge_eligible: Boolean(existingCreator.studio_bridge_eligible),
        tier: existingCreator.tier,
      }
    : null;

  const afterGovernance = {
    profile_class: savedCreator.profile_class ?? profileClass,
    maker_level: savedCreator.maker_level ?? makerLevel,
    maker_badge_active: Boolean(savedCreator.maker_badge_active),
    maker_criteria_exempt: Boolean(savedCreator.maker_criteria_exempt),
    studio_bridge_eligible: Boolean(savedCreator.studio_bridge_eligible),
    tier: savedCreator.tier,
  };

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: 'guild:promote_maker',
      action: 'profile.update_governance',
      targetType: 'creator',
      targetId: savedCreator.id,
      metadata: {
        handle: savedCreator.handle,
        created: !existingCreator,
        before: beforeGovernance,
        after: afterGovernance,
      },
    },
    adminClient
  );

  try {
    revalidatePath('/curator');
    revalidatePath('/curator/guild');
    revalidatePath('/curator/althing');
    revalidatePath('/roster');
    revalidatePath('/maker');
    revalidatePath('/forge');
    revalidatePath('/');
    revalidatePath(`/creator/${savedCreator.handle}`);
    revalidateCatalogTags([
      CACHE_TAGS.CREATORS,
      CACHE_TAGS.FEED,
      CACHE_TAGS.EXPLORE,
      CACHE_TAGS.BOUNTIES,
      CACHE_TAGS.ROSTER,
    ]);
  } catch (err) {
    console.warn('[api/curator/profiles PATCH] revalidatePath warning:', err);
  }

  const updatedProfile = toCuratorManagedProfileRow({
    authUser: resolvedAuthUser,
    creator: savedCreator,
    seriesCount: publishedCount ?? 0,
  });

  const responsePayload: CuratorProfileUpdateResponse = {
    ok: true,
    profile: updatedProfile,
  };

  return NextResponse.json(responsePayload, { status: 200 });
}
