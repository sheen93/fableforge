import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import {
  normalizeCraftComparisonRow,
  VALID_CRAFT_CATEGORIES,
} from '@/lib/forge/bible-compiler';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  parseJsonBodyObject,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getReadableSupabaseError,
  isMissingSchemaError,
  type SupabaseErrorLike,
} from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { SeriesCraftComparison } from '@/lib/types/phase8-finishing-nle.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

const CRAFT_BADGE_GATE_MESSAGE =
  'USCO Before/After Craft Proof unlocks with the Lv. 2 Artisan Maker Badge.';

function isDatabaseUnreachableOrAuthError(
  error: SupabaseErrorLike | null | undefined
): boolean {
  if (!error) return false;
  const code = typeof error.code === 'string' ? error.code.toLowerCase() : '';
  const msg = `${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`.toLowerCase();

  if (code === 'pgrst301' || code === 'pgrst302') {
    return true;
  }

  if (
    msg.includes('fetch failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('getaddrinfo') ||
    msg.includes('etimedout') ||
    msg.includes('network') ||
    msg.includes('invalid api key') ||
    msg.includes('no api key') ||
    msg.includes('invalid jwt') ||
    msg.includes('invalid authentication') ||
    msg.includes('signature is invalid') ||
    msg.includes('bad gateway') ||
    msg.includes('service unavailable')
  ) {
    return true;
  }

  return !error.code && msg.length > 0;
}

async function requireAuthenticatedRequest(): Promise<NextResponse | null> {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 }
    );
  }

  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) {
      return NextResponse.json(
        { error: 'Authentication required.' },
        { status: 401 }
      );
    }
    return null;
  } catch (err) {
    console.warn('[api/forge/craft-comparisons] authentication probe failed:', err);
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 }
    );
  }
}

function revalidateSeriesAndCertificate(slug: string | null | undefined): void {
  try {
    revalidateCatalogTags([CACHE_TAGS.SERIES]);
    if (slug) {
      revalidatePath(`/series/${slug}`);
      revalidatePath(`/series/${slug}/certificate`);
    }
  } catch (err) {
    console.warn('[api/forge/craft-comparisons] cache revalidation warning:', err);
  }
}

export async function GET(request: NextRequest) {
  const searchParams = request.nextUrl.searchParams;
  const seriesId = (
    searchParams.get('seriesId') ??
    searchParams.get('series_id') ??
    ''
  ).trim();

  if (!UUID_RE.test(seriesId)) {
    return NextResponse.json(
      { error: 'A valid seriesId UUID is required.' },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      comparisons: [] as SeriesCraftComparison[],
      schema0008Applied: false,
    });
  }

  try {
    const supabase = await createClient();

    let userId: string | null = null;
    let userEmail: string | null = null;
    try {
      const { data: userData } = await supabase.auth.getUser();
      userId = userData.user?.id ?? null;
      userEmail = userData.user?.email ?? null;
    } catch (authErr) {
      console.warn('[api/forge/craft-comparisons GET] auth check warning:', authErr);
    }

    const isCurator = Boolean(userId && isUserAdmin(userEmail));
    const adminClient = isCurator ? createAdminClient() : null;
    const readClient = adminClient ?? supabase;

    if (!isCurator) {
      const { data: seriesMeta, error: seriesMetaErr } = await readClient
        .from('series')
        .select('id, creator_id, is_published')
        .eq('id', seriesId)
        .maybeSingle();

      if (seriesMetaErr && isMissingSchemaError(seriesMetaErr)) {
        return NextResponse.json({
          comparisons: [] as SeriesCraftComparison[],
          schema0008Applied: false,
        });
      }

      if (seriesMeta && !(seriesMeta as { is_published?: boolean }).is_published) {
        let isOwner = false;
        if (userId) {
          const { data: creatorRow } = await readClient
            .from('creators')
            .select('id')
            .eq('auth_user_id', userId)
            .maybeSingle();
          isOwner = Boolean(
            creatorRow &&
              (creatorRow as { id: string }).id ===
                (seriesMeta as { creator_id: string }).creator_id
          );
        }
        if (!isOwner) {
          const { error: probeErr } = await readClient
            .from('series_craft_comparisons')
            .select('id')
            .limit(1);
          return NextResponse.json({
            comparisons: [] as SeriesCraftComparison[],
            schema0008Applied: !(probeErr && isMissingSchemaError(probeErr)),
          });
        }
      }
    }

    const { data, error } = await readClient
      .from('series_craft_comparisons')
      .select('*')
      .eq('series_id', seriesId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (error) {
      if (isMissingSchemaError(error) || isDatabaseUnreachableOrAuthError(error)) {
        return NextResponse.json({
          comparisons: [] as SeriesCraftComparison[],
          schema0008Applied: false,
        });
      }

      if (error.code === '42501') {
        return NextResponse.json(
          { error: 'Permission denied while reading craft comparisons.' },
          { status: 403 }
        );
      }

      return NextResponse.json(
        {
          error: getReadableSupabaseError(
            error,
            'Unable to load craft comparisons.'
          ),
        },
        { status: 400 }
      );
    }

    const comparisons = (data ?? [])
      .map((row) => normalizeCraftComparisonRow(row, seriesId))
      .filter((item): item is SeriesCraftComparison => item !== null);

    return NextResponse.json({
      comparisons,
      schema0008Applied: true,
    });
  } catch (err) {
    console.warn('[api/forge/craft-comparisons GET] fallback after error:', err);
    return NextResponse.json({
      comparisons: [] as SeriesCraftComparison[],
      schema0008Applied: false,
    });
  }
}

export async function POST(request: NextRequest) {
  const unauthenticatedResponse = await requireAuthenticatedRequest();
  if (unauthenticatedResponse) return unauthenticatedResponse;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body, request.nextUrl.searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  if (!auth.capabilities.canUseAdvancedForge) {
    return NextResponse.json({ error: CRAFT_BADGE_GATE_MESSAGE }, { status: 403 });
  }

  const title = trimText(body.title, 160);
  if (!title) {
    return NextResponse.json(
      { error: 'A craft comparison title is required.' },
      { status: 400 }
    );
  }

  const rawGenImageUrl = trimText(
    body.rawGenImageUrl ?? body.raw_gen_image_url,
    2000
  );
  if (!isSafeExternalHttpUrl(rawGenImageUrl)) {
    return NextResponse.json(
      { error: 'rawGenImageUrl must be a valid HTTP or HTTPS image URL.' },
      { status: 400 }
    );
  }

  const craftedFinalImageUrl = trimText(
    body.craftedFinalImageUrl ?? body.crafted_final_image_url,
    2000
  );
  if (!isSafeExternalHttpUrl(craftedFinalImageUrl)) {
    return NextResponse.json(
      {
        error: 'craftedFinalImageUrl must be a valid HTTP or HTTPS image URL.',
      },
      { status: 400 }
    );
  }

  // Validate episodeNumber (1..999)
  const rawEpisodeNumber = body.episodeNumber ?? body.episode_number;
  let episodeNumber = 1;
  if (rawEpisodeNumber !== undefined && rawEpisodeNumber !== null) {
    const parsedEp =
      typeof rawEpisodeNumber === 'number'
        ? rawEpisodeNumber
        : Number(rawEpisodeNumber);
    if (!Number.isInteger(parsedEp) || parsedEp < 1 || parsedEp > 999) {
      return NextResponse.json(
        { error: 'episodeNumber must be an integer between 1 and 999.' },
        { status: 400 }
      );
    }
    episodeNumber = parsedEp;
  }

  // Validate shotNumber (nullable integer 1..9999)
  const rawShotNumber = body.shotNumber ?? body.shot_number;
  let shotNumber: number | null = null;
  if (
    rawShotNumber !== undefined &&
    rawShotNumber !== null &&
    rawShotNumber !== ''
  ) {
    const parsedShot =
      typeof rawShotNumber === 'number' ? rawShotNumber : Number(rawShotNumber);
    if (!Number.isInteger(parsedShot) || parsedShot < 1 || parsedShot > 9999) {
      return NextResponse.json(
        { error: 'shotNumber must be null or an integer between 1 and 9999.' },
        { status: 400 }
      );
    }
    shotNumber = parsedShot;
  }

  // Validate manualMinutesLogged (1..2000)
  const rawMinutes = body.manualMinutesLogged ?? body.manual_minutes_logged;
  let manualMinutesLogged = 15;
  if (rawMinutes !== undefined && rawMinutes !== null) {
    const parsedMinutes =
      typeof rawMinutes === 'number' ? rawMinutes : Number(rawMinutes);
    if (
      !Number.isFinite(parsedMinutes) ||
      parsedMinutes < 1 ||
      parsedMinutes > 2000
    ) {
      return NextResponse.json(
        { error: 'manualMinutesLogged must be between 1 and 2000.' },
        { status: 400 }
      );
    }
    manualMinutesLogged = Math.round(parsedMinutes);
  }

  // Validate craftCategories against CRAFT_MODIFICATION_CATEGORIES
  const rawCategories = body.craftCategories ?? body.craft_categories;
  const craftCategories: string[] = [];
  if (rawCategories !== undefined && rawCategories !== null) {
    if (!Array.isArray(rawCategories)) {
      return NextResponse.json(
        { error: 'craftCategories must be an array.' },
        { status: 400 }
      );
    }
    const seen = new Set<string>();
    for (const item of rawCategories) {
      if (typeof item !== 'string') {
        return NextResponse.json(
          { error: 'craftCategories entries must be strings.' },
          { status: 400 }
        );
      }
      const trimmed = item.trim();
      if (!VALID_CRAFT_CATEGORIES.has(trimmed)) {
        return NextResponse.json(
          {
            error: `Unsupported craft category "${trimmed}".`,
          },
          { status: 400 }
        );
      }
      if (!seen.has(trimmed)) {
        seen.add(trimmed);
        craftCategories.push(trimmed);
      }
    }
  }

  const humanDeltaNote = trimText(
    body.humanDeltaNote ?? body.human_delta_note,
    2000
  );
  const modelUsed =
    trimText(body.modelUsed ?? body.model_used, 120) || 'Multi-Model Pipeline';
  const sortOrder = clampNumber(body.sortOrder ?? body.sort_order, 0, 10000, 0);

  const now = new Date().toISOString();
  const syntheticId =
    typeof body.id === 'string' && UUID_RE.test(body.id.trim())
      ? body.id.trim()
      : crypto.randomUUID();

  const syntheticComparison: SeriesCraftComparison = {
    id: syntheticId,
    series_id: seriesId,
    episode_number: episodeNumber,
    shot_number: shotNumber,
    title,
    raw_gen_image_url: rawGenImageUrl,
    crafted_final_image_url: craftedFinalImageUrl,
    craft_categories: craftCategories,
    human_delta_note: humanDeltaNote,
    manual_minutes_logged: manualMinutesLogged,
    model_used: modelUsed,
    sort_order: sortOrder,
    created_at: now,
  };

  const { data: inserted, error: insertError } = await auth.db
    .from('series_craft_comparisons')
    .insert({
      id: syntheticId,
      series_id: seriesId,
      episode_number: episodeNumber,
      shot_number: shotNumber,
      title,
      raw_gen_image_url: rawGenImageUrl,
      crafted_final_image_url: craftedFinalImageUrl,
      craft_categories: craftCategories,
      human_delta_note: humanDeltaNote,
      manual_minutes_logged: manualMinutesLogged,
      model_used: modelUsed,
      sort_order: sortOrder,
    })
    .select('*')
    .single();

  if (insertError) {
    if (isMissingSchemaError(insertError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0008Required: true,
        comparison: syntheticComparison,
      });
    }

    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          insertError,
          'Unable to log craft comparison proof.'
        ),
      },
      { status: 400 }
    );
  }

  revalidateSeriesAndCertificate(auth.series.slug);

  const comparison =
    normalizeCraftComparisonRow(inserted, seriesId) ?? syntheticComparison;

  return NextResponse.json(
    {
      ok: true,
      persistedToServer: true,
      migration0008Required: false,
      comparison,
    },
    { status: 201 }
  );
}

export async function DELETE(request: NextRequest) {
  const unauthenticatedResponse = await requireAuthenticatedRequest();
  if (unauthenticatedResponse) return unauthenticatedResponse;

  const parsedBody = await parseJsonBodyObject(request, true);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const searchParams = request.nextUrl.searchParams;
  const seriesId = extractSeriesId(body, searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  if (!auth.capabilities.canUseAdvancedForge) {
    return NextResponse.json({ error: CRAFT_BADGE_GATE_MESSAGE }, { status: 403 });
  }

  const comparisonId = (
    searchParams.get('id') ??
    searchParams.get('comparisonId') ??
    trimText(body.id ?? body.comparisonId, 64)
  ).trim();

  if (!comparisonId) {
    return NextResponse.json(
      { error: 'Craft comparison id is required.' },
      { status: 400 }
    );
  }

  if (!UUID_RE.test(comparisonId)) {
    const { error: probeError } = await auth.db
      .from('series_craft_comparisons')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0008Required: true,
        deletedId: comparisonId,
      });
    }

    if (
      comparisonId.startsWith('local-') ||
      comparisonId.startsWith('embedded-')
    ) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0008Required: false,
        deletedId: comparisonId,
      });
    }

    return NextResponse.json(
      { error: 'A valid craft comparison id UUID is required.' },
      { status: 400 }
    );
  }

  const { error: deleteError } = await auth.db
    .from('series_craft_comparisons')
    .delete()
    .eq('id', comparisonId)
    .eq('series_id', seriesId);

  if (deleteError) {
    if (isMissingSchemaError(deleteError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0008Required: true,
        deletedId: comparisonId,
      });
    }

    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          deleteError,
          'Unable to delete craft comparison.'
        ),
      },
      { status: 400 }
    );
  }

  revalidateSeriesAndCertificate(auth.series.slug);

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0008Required: false,
    deletedId: comparisonId,
  });
}
