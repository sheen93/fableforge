import { NextRequest, NextResponse } from 'next/server';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import {
  ALLOWED_AFFILIATE_OVERRIDE_SLUGS,
  sanitizeAffiliateReferralCode,
} from '@/lib/community/reels-and-digest-engine';
import type { MakerLevel, ProfileClass } from '@/lib/constants/classes';
import {
  normalizeCreatorClassState,
  resolveForgeCapabilities,
} from '@/lib/constants/classes';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { CreatorTier } from '@/lib/types/database.types';
import type { CreatorAffiliateOverridesMap } from '@/lib/types/phase10-community-pilots-hooks.types';

const ALLOWED_SLUG_SET = new Set<string>(ALLOWED_AFFILIATE_OVERRIDE_SLUGS);

interface CreatorMonetizationRow {
  id: string;
  handle: string | null;
  tier: CreatorTier;
  profile_class?: ProfileClass;
  maker_level?: MakerLevel;
  maker_badge_active?: boolean;
  affiliate_overrides?: Record<string, unknown> | null;
  digest_opt_in?: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeStoredOverrides(raw: unknown): CreatorAffiliateOverridesMap {
  if (!isPlainRecord(raw)) return {};
  const result: CreatorAffiliateOverridesMap = {};
  for (const [key, val] of Object.entries(raw)) {
    const cleanKey = key.toLowerCase().trim();
    if (!ALLOWED_SLUG_SET.has(cleanKey)) continue;
    const sanitized = sanitizeAffiliateReferralCode(val);
    if (sanitized) {
      result[cleanKey] = sanitized;
    }
  }
  return result;
}

function computeCanUseMonetization(row: CreatorMonetizationRow, isCurator: boolean): boolean {
  if (isCurator) return true;
  const capabilities = resolveForgeCapabilities(
    {
      tier: row.tier,
      profile_class: row.profile_class,
      maker_level: row.maker_level,
      maker_badge_active: row.maker_badge_active,
    },
    false
  );
  if (capabilities.canUseMonetization) return true;
  return (
    row.tier === 'founding_15' ||
    row.tier === 'pro_auteur' ||
    row.tier === 'studio'
  );
}

async function fetchCreatorRow(
  db: Awaited<ReturnType<typeof createClient>> | NonNullable<ReturnType<typeof createAdminClient>>,
  userId: string
): Promise<{
  row: CreatorMonetizationRow | null;
  schema0010Applied: boolean;
  error: { message: string; code?: string | null } | null;
}> {
  const fullRes = await db
    .from('creators')
    .select(
      'id, handle, tier, profile_class, maker_level, maker_badge_active, affiliate_overrides, digest_opt_in'
    )
    .eq('auth_user_id', userId)
    .maybeSingle();

  if (!fullRes.error) {
    return {
      row: (fullRes.data as CreatorMonetizationRow | null) ?? null,
      schema0010Applied: true,
      error: null,
    };
  }

  if (!isMissingSchemaError(fullRes.error)) {
    return { row: null, schema0010Applied: true, error: fullRes.error };
  }

  // Fallback without 0003/0010 optional columns
  const midRes = await db
    .from('creators')
    .select('id, handle, tier, affiliate_overrides')
    .eq('auth_user_id', userId)
    .maybeSingle();

  if (!midRes.error) {
    return {
      row: (midRes.data as CreatorMonetizationRow | null) ?? null,
      schema0010Applied: false,
      error: null,
    };
  }

  return { row: null, schema0010Applied: false, error: midRes.error };
}

export async function GET() {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
  }

  const isCurator = isUserAdmin(user.email);
  const { row, schema0010Applied, error } = await fetchCreatorRow(supabase, user.id);

  if (error) {
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(error, 'Unable to load creator settings.') },
      { status: 400 }
    );
  }

  if (!row) {
    return NextResponse.json({
      ok: true,
      creatorHandle: null,
      makerLevel: isCurator ? 5 : 1,
      isCurator,
      canUseMonetization: isCurator,
      overrides: {} as CreatorAffiliateOverridesMap,
      digestOptIn: true,
      schema0010Applied,
    });
  }

  const normalized = normalizeCreatorClassState({
    tier: row.tier,
    profile_class: row.profile_class,
    maker_level: row.maker_level,
    maker_badge_active: row.maker_badge_active,
  });

  return NextResponse.json({
    ok: true,
    creatorHandle: row.handle ?? null,
    makerLevel: normalized.maker_level,
    isCurator,
    canUseMonetization: computeCanUseMonetization(
      { ...row, ...normalized },
      isCurator
    ),
    overrides: sanitizeStoredOverrides(row.affiliate_overrides),
    digestOptIn: typeof row.digest_opt_in === 'boolean' ? row.digest_opt_in : true,
    schema0010Applied,
  });
}

export async function PUT(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ ok: false, error: 'Supabase is not configured.' }, { status: 503 });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ ok: false, error: 'Authentication required.' }, { status: 401 });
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
    console.warn('[api/maker/affiliate-overrides PUT] invalid JSON:', err);
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const isCurator = isUserAdmin(user.email);
  const adminClient = createAdminClient();
  const db = adminClient ?? supabase;

  const { row, schema0010Applied, error: lookupErr } = await fetchCreatorRow(db, user.id);
  if (lookupErr) {
    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(lookupErr, 'Unable to load creator profile.') },
      { status: 400 }
    );
  }

  if (!row) {
    return NextResponse.json(
      { ok: false, error: 'Claim or create a creator profile before saving overrides.' },
      { status: 404 }
    );
  }

  const hasOverridesField = body.overrides !== undefined;
  const hasDigestField = body.digest_opt_in !== undefined;

  if (!hasOverridesField && !hasDigestField) {
    return NextResponse.json(
      { ok: false, error: 'Provide overrides and/or digest_opt_in to update.' },
      { status: 400 }
    );
  }

  const canUseMonetization = computeCanUseMonetization(row, isCurator);
  const updatePayload: Record<string, unknown> = {};
  let nextOverrides: CreatorAffiliateOverridesMap = sanitizeStoredOverrides(
    row.affiliate_overrides
  );

  if (hasOverridesField) {
    if (!canUseMonetization) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Custom affiliate referral overrides require Maker Level 3 (Director), Founding/Pro/Studio tier, or Curator access.',
        },
        { status: 403 }
      );
    }

    if (!isPlainRecord(body.overrides)) {
      return NextResponse.json(
        { ok: false, error: 'overrides must be a plain object mapping tool slugs to referral codes.' },
        { status: 400 }
      );
    }

    const validated: CreatorAffiliateOverridesMap = {};
    for (const [rawKey, rawVal] of Object.entries(body.overrides)) {
      const key = rawKey.toLowerCase().trim();
      if (!ALLOWED_SLUG_SET.has(key)) {
        return NextResponse.json(
          { ok: false, error: `Unsupported affiliate tool slug: "${rawKey}".` },
          { status: 400 }
        );
      }

      if (rawVal === null || (typeof rawVal === 'string' && rawVal.trim() === '')) {
        continue;
      }

      const sanitized = sanitizeAffiliateReferralCode(rawVal);
      if (!sanitized) {
        return NextResponse.json(
          {
            ok: false,
            error: `Invalid referral code for "${key}". Use 2–64 alphanumeric, underscore, or hyphen characters only (no URLs, slashes, or dots).`,
          },
          { status: 400 }
        );
      }
      validated[key] = sanitized;
    }

    nextOverrides = validated;
    updatePayload.affiliate_overrides = validated;
  }

  let nextDigestOptIn =
    typeof row.digest_opt_in === 'boolean' ? row.digest_opt_in : true;
  if (hasDigestField) {
    if (typeof body.digest_opt_in !== 'boolean') {
      return NextResponse.json(
        { ok: false, error: 'digest_opt_in must be a boolean.' },
        { status: 400 }
      );
    }
    nextDigestOptIn = body.digest_opt_in;
    if (schema0010Applied) {
      updatePayload.digest_opt_in = nextDigestOptIn;
    }
  }

  if (Object.keys(updatePayload).length === 0) {
    return NextResponse.json({
      ok: true,
      canUseMonetization,
      overrides: nextOverrides,
      digestOptIn: nextDigestOptIn,
      schema0010Applied,
      migration0010Required: !schema0010Applied,
    });
  }

  const { error: updateErr } = await db
    .from('creators')
    .update(updatePayload)
    .eq('id', row.id);

  if (updateErr) {
    if (isMissingSchemaError(updateErr) && hasDigestField) {
      // Retry saving overrides without digest_opt_in if migration 0010 column is missing.
      if (hasOverridesField) {
        const { error: retryErr } = await db
          .from('creators')
          .update({ affiliate_overrides: nextOverrides })
          .eq('id', row.id);
        if (retryErr) {
          return NextResponse.json(
            { ok: false, error: getReadableSupabaseError(retryErr, 'Unable to save overrides.') },
            { status: 400 }
          );
        }
      }
      return NextResponse.json({
        ok: true,
        canUseMonetization,
        overrides: nextOverrides,
        digestOptIn: nextDigestOptIn,
        schema0010Applied: false,
        migration0010Required: true,
      });
    }

    return NextResponse.json(
      { ok: false, error: getReadableSupabaseError(updateErr, 'Unable to update creator settings.') },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    canUseMonetization,
    overrides: nextOverrides,
    digestOptIn: nextDigestOptIn,
    schema0010Applied,
    migration0010Required: !schema0010Applied,
  });
}
