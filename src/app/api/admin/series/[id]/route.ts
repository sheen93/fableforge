import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { logStaffAudit, requireStaffCapability } from '@/lib/auth/staff-rbac';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import type { StaffCapability } from '@/lib/types/ops-rbac.types';
import type {
  AdminSeriesPatchPayload,
  AdminSeriesPatchResponse,
  ApiErrorResponse,
} from '@/lib/types/phase1-admin-claim.types';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface SeriesDbRecord {
  id: string;
  creator_id: string;
  slug: string;
  is_published: boolean;
  is_featured: boolean;
  usco_human_authorship_verified?: boolean;
  updated_at?: string;
  created_at?: string;
}

interface CreatorDbRecord {
  id: string;
  usco_verified?: boolean;
  updated_at?: string;
}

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

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<NextResponse<AdminSeriesPatchResponse | ApiErrorResponse>> {
  const guard = await requireStaffCapability(
    ['safety:toggle_publish', 'guild:feature_series', 'guild:verify_usco'],
    { mode: 'any' }
  );
  if (!guard.ok) {
    return errorJson(guard.message, guard.status, guard.code);
  }

  const { id } = await context.params;
  const trimmedId = id.trim();

  if (!UUID_PATTERN.test(trimmedId)) {
    return errorJson('Invalid series ID format.', 400, 'invalid_series_id');
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch (err) {
    console.warn('[api/admin/series/[id] PATCH] Invalid JSON payload:', err);
    return errorJson('Invalid JSON request body.', 400, 'invalid_json');
  }

  if (typeof rawBody !== 'object' || rawBody === null || Array.isArray(rawBody)) {
    return errorJson('Request body must be a JSON object.', 400, 'invalid_payload');
  }

  const body = rawBody as Record<string, unknown>;
  const patch: AdminSeriesPatchPayload = {};

  if ('is_published' in body && body.is_published !== undefined) {
    if (typeof body.is_published !== 'boolean') {
      return errorJson('is_published must be a boolean.', 400, 'invalid_field');
    }
    patch.is_published = body.is_published;
  }

  if ('is_featured' in body && body.is_featured !== undefined) {
    if (typeof body.is_featured !== 'boolean') {
      return errorJson('is_featured must be a boolean.', 400, 'invalid_field');
    }
    patch.is_featured = body.is_featured;
  }

  const hasUscoVerified = 'usco_verified' in body && body.usco_verified !== undefined;
  const hasUscoAlias =
    'usco_human_authorship_verified' in body &&
    body.usco_human_authorship_verified !== undefined;

  if (hasUscoVerified && typeof body.usco_verified !== 'boolean') {
    return errorJson('usco_verified must be a boolean.', 400, 'invalid_field');
  }
  if (hasUscoAlias && typeof body.usco_human_authorship_verified !== 'boolean') {
    return errorJson(
      'usco_human_authorship_verified must be a boolean.',
      400,
      'invalid_field'
    );
  }
  if (
    hasUscoVerified &&
    hasUscoAlias &&
    body.usco_verified !== body.usco_human_authorship_verified
  ) {
    return errorJson(
      'Conflicting usco_verified and usco_human_authorship_verified values.',
      400,
      'invalid_field'
    );
  }
  if (hasUscoVerified) {
    patch.usco_verified = body.usco_verified as boolean;
  } else if (hasUscoAlias) {
    patch.usco_verified = body.usco_human_authorship_verified as boolean;
  }

  if (
    patch.is_published === undefined &&
    patch.is_featured === undefined &&
    patch.usco_verified === undefined
  ) {
    return errorJson(
      'Provide at least one boolean field: is_published, is_featured, usco_verified, or usco_human_authorship_verified.',
      400,
      'empty_patch'
    );
  }

  if (
    patch.is_published !== undefined &&
    !hasCapability(guard.session, 'safety:toggle_publish')
  ) {
    return errorJson(
      'Your staff role does not include permission to change publication status.',
      403,
      'forbidden'
    );
  }

  if (
    patch.is_featured !== undefined &&
    !hasCapability(guard.session, 'guild:feature_series')
  ) {
    return errorJson(
      'Your staff role does not include permission to feature or unfeature series.',
      403,
      'forbidden'
    );
  }

  if (
    patch.usco_verified !== undefined &&
    !hasCapability(guard.session, 'guild:verify_usco')
  ) {
    return errorJson(
      'Your staff role does not include permission to change USCO verification flags.',
      403,
      'forbidden'
    );
  }

  const { data: existingSeriesRaw, error: fetchSeriesError } = await guard.adminClient
    .from('series')
    .select('*')
    .eq('id', trimmedId)
    .maybeSingle();

  if (fetchSeriesError) {
    console.error('[api/admin/series/[id] PATCH] Series lookup failed:', fetchSeriesError);
    return errorJson(
      getReadableSupabaseError(fetchSeriesError, 'Unable to load series record.'),
      500,
      'series_lookup_failed'
    );
  }

  const existingSeries = existingSeriesRaw as SeriesDbRecord | null;
  if (!existingSeries) {
    return errorJson('Series not found.', 404, 'not_found');
  }

  const { data: creatorRaw, error: fetchCreatorError } = await guard.adminClient
    .from('creators')
    .select('*')
    .eq('id', existingSeries.creator_id)
    .maybeSingle();

  if (fetchCreatorError) {
    console.error('[api/admin/series/[id] PATCH] Creator lookup failed:', fetchCreatorError);
    return errorJson(
      getReadableSupabaseError(fetchCreatorError, 'Unable to load owning creator.'),
      500,
      'creator_lookup_failed'
    );
  }

  const existingCreator = creatorRaw as CreatorDbRecord | null;

  const nowIso = new Date().toISOString();
  const seriesUpdates: Record<string, unknown> = {};

  if (patch.is_published !== undefined) {
    seriesUpdates.is_published = patch.is_published;
  }

  if (patch.is_featured !== undefined) {
    seriesUpdates.is_featured = patch.is_featured;
  }

  // Schema compatibility: 0001_initial_schema.sql stores USCO provenance on series.usco_human_authorship_verified,
  // while future/extended schemas may also store creators.usco_verified and series.updated_at.
  if (
    patch.usco_verified !== undefined &&
    'usco_human_authorship_verified' in existingSeries
  ) {
    seriesUpdates.usco_human_authorship_verified = patch.usco_verified;
  }

  if (Object.keys(seriesUpdates).length > 0 && 'updated_at' in existingSeries) {
    seriesUpdates.updated_at = nowIso;
  }

  let updatedSeries: SeriesDbRecord = existingSeries;

  if (Object.keys(seriesUpdates).length > 0) {
    const { data: updatedSeriesRaw, error: updateSeriesError } = await guard.adminClient
      .from('series')
      .update(seriesUpdates)
      .eq('id', trimmedId)
      .select('*')
      .single();

    if (updateSeriesError || !updatedSeriesRaw) {
      console.error('[api/admin/series/[id] PATCH] Series update failed:', updateSeriesError);
      return errorJson(
        getReadableSupabaseError(updateSeriesError, 'Unable to update series moderation flags.'),
        500,
        'series_update_failed'
      );
    }

    updatedSeries = updatedSeriesRaw as SeriesDbRecord;
  }

  if (
    patch.usco_verified !== undefined &&
    existingCreator &&
    'usco_verified' in existingCreator
  ) {
    const creatorUpdates: Record<string, unknown> = {
      usco_verified: patch.usco_verified,
    };
    if ('updated_at' in existingCreator) {
      creatorUpdates.updated_at = nowIso;
    }

    const { error: updateCreatorError } = await guard.adminClient
      .from('creators')
      .update(creatorUpdates)
      .eq('id', existingSeries.creator_id);

    if (updateCreatorError) {
      console.error('[api/admin/series/[id] PATCH] Creator USCO update failed:', updateCreatorError);
      return errorJson(
        getReadableSupabaseError(updateCreatorError, 'Unable to update creator USCO verification.'),
        500,
        'creator_update_failed'
      );
    }
  }

  const previousUsco =
    typeof existingSeries.usco_human_authorship_verified === 'boolean'
      ? existingSeries.usco_human_authorship_verified
      : Boolean(existingCreator?.usco_verified);

  const beforeFlags: Record<string, boolean> = {};
  const afterFlags: Record<string, boolean> = {};

  if (patch.is_published !== undefined) {
    beforeFlags.is_published = Boolean(existingSeries.is_published);
    afterFlags.is_published = patch.is_published;
  }
  if (patch.is_featured !== undefined) {
    beforeFlags.is_featured = Boolean(existingSeries.is_featured);
    afterFlags.is_featured = patch.is_featured;
  }
  if (patch.usco_verified !== undefined) {
    beforeFlags.usco_verified = previousUsco;
    afterFlags.usco_verified = patch.usco_verified;
  }

  const primaryCapability: StaffCapability =
    patch.is_published !== undefined
      ? 'safety:toggle_publish'
      : patch.is_featured !== undefined
        ? 'guild:feature_series'
        : 'guild:verify_usco';

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: primaryCapability,
      action: 'series.update_flags',
      targetType: 'series',
      targetId: updatedSeries.id,
      metadata: {
        slug: updatedSeries.slug,
        before: beforeFlags,
        after: afterFlags,
      },
    },
    guard.adminClient
  );

  try {
    revalidatePath('/curator');
    revalidatePath('/curator/guild');
    revalidatePath('/curator/safety');
    revalidatePath('/admin');
    revalidatePath('/');
    revalidatePath('/explore');
    revalidatePath(`/series/${updatedSeries.slug}`);
    revalidatePath(`/series/${updatedSeries.slug}/certificate`);
    revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES, CACHE_TAGS.CREATORS]);
  } catch (err) {
    console.warn('[api/admin/series/[id] PATCH] revalidatePath warning:', err);
  }

  const resolvedUsco =
    patch.usco_verified !== undefined
      ? patch.usco_verified
      : typeof updatedSeries.usco_human_authorship_verified === 'boolean'
        ? updatedSeries.usco_human_authorship_verified
        : Boolean(existingCreator?.usco_verified);

  const responsePayload: AdminSeriesPatchResponse = {
    ok: true,
    series: {
      id: updatedSeries.id,
      is_published: Boolean(updatedSeries.is_published),
      is_featured: Boolean(updatedSeries.is_featured),
      usco_verified: resolvedUsco,
      updated_at: updatedSeries.updated_at ?? nowIso,
    },
  };

  return NextResponse.json(responsePayload, { status: 200 });
}
