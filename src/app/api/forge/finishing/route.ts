import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import {
  normalizeFinishingProfileRow,
  sanitizeShotEditDecisions,
  VALID_FINISHING_FPS,
  VALID_LOOK_PRESET_SLUGS,
  VALID_ROOM_TONE_PRESETS,
} from '@/lib/forge/bible-compiler';
import { clampLutParameters } from '@/lib/forge/finishing-look-engine';
import {
  authorizeForgeSeriesAccess,
  extractSeriesId,
  isRecord,
  parseJsonBodyObject,
  trimText,
  UUID_RE,
  verifyEpisodePlanBelongsToSeries,
} from '@/lib/forge/ownership';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type {
  FinishingFps,
  ForgeFinishingProfile,
  LookPresetSlug,
  RoomTonePresetSlug,
} from '@/lib/types/phase8-finishing-nle.types';
import { isSafeExternalHttpUrl } from '@/lib/video/providers';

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
    console.warn('[api/forge/finishing] authentication probe failed:', err);
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 }
    );
  }
}

export async function GET(request: NextRequest) {
  const unauthenticatedResponse = await requireAuthenticatedRequest();
  if (unauthenticatedResponse) return unauthenticatedResponse;

  const searchParams = request.nextUrl.searchParams;
  const seriesId = (
    searchParams.get('seriesId') ??
    searchParams.get('series_id') ??
    ''
  ).trim();
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const episodePlanId = (
    searchParams.get('episodePlanId') ??
    searchParams.get('episode_plan_id') ??
    ''
  ).trim();

  if (!episodePlanId) {
    return NextResponse.json(
      { error: 'episodePlanId is required.' },
      { status: 400 }
    );
  }

  const belongs = await verifyEpisodePlanBelongsToSeries(
    auth.db,
    episodePlanId,
    seriesId
  );
  if (!belongs) {
    return NextResponse.json(
      {
        error:
          'Episode plan does not belong to this series or could not be verified.',
      },
      { status: 403 }
    );
  }

  if (!UUID_RE.test(episodePlanId)) {
    const { error: probeError } = await auth.db
      .from('forge_finishing_profiles')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      return NextResponse.json({
        profile: null,
        schema0008Applied: false,
      });
    }

    return NextResponse.json(
      { error: 'A valid episodePlanId UUID is required.' },
      { status: 400 }
    );
  }

  const { data, error } = await auth.db
    .from('forge_finishing_profiles')
    .select('*')
    .eq('series_id', seriesId)
    .eq('episode_plan_id', episodePlanId)
    .maybeSingle();

  if (error) {
    if (isMissingSchemaError(error)) {
      return NextResponse.json({
        profile: null,
        schema0008Applied: false,
      });
    }

    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          error,
          'Unable to load Forge finishing profile.'
        ),
      },
      { status: 400 }
    );
  }

  const profile = data
    ? normalizeFinishingProfileRow(data, seriesId, episodePlanId)
    : null;

  return NextResponse.json({
    profile,
    schema0008Applied: true,
  });
}

export async function PUT(request: NextRequest) {
  const unauthenticatedResponse = await requireAuthenticatedRequest();
  if (unauthenticatedResponse) return unauthenticatedResponse;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const searchParams = request.nextUrl.searchParams;
  const seriesId = extractSeriesId(body, searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const episodePlanId = trimText(
    body.episodePlanId ??
      body.episode_plan_id ??
      searchParams.get('episodePlanId') ??
      searchParams.get('episode_plan_id'),
    64
  );

  if (!episodePlanId) {
    return NextResponse.json(
      { error: 'episodePlanId is required.' },
      { status: 400 }
    );
  }

  const belongs = await verifyEpisodePlanBelongsToSeries(
    auth.db,
    episodePlanId,
    seriesId
  );
  if (!belongs) {
    return NextResponse.json(
      {
        error:
          'Episode plan does not belong to this series or could not be verified.',
      },
      { status: 403 }
    );
  }

  // Validate fps (24 | 25 | 30)
  let fps: FinishingFps = 24;
  if (body.fps !== undefined && body.fps !== null) {
    const parsedFps =
      typeof body.fps === 'number' ? body.fps : Number(body.fps);
    if (
      !Number.isInteger(parsedFps) ||
      !VALID_FINISHING_FPS.has(parsedFps as FinishingFps)
    ) {
      return NextResponse.json(
        { error: 'fps must be 24, 25, or 30.' },
        { status: 400 }
      );
    }
    fps = parsedFps as FinishingFps;
  }

  // Validate look_preset_slug
  const rawLookPreset = body.look_preset_slug ?? body.lookPresetSlug;
  let lookPresetSlug: LookPresetSlug = 'kodak_2383_print';
  if (rawLookPreset !== undefined && rawLookPreset !== null) {
    if (
      typeof rawLookPreset !== 'string' ||
      !VALID_LOOK_PRESET_SLUGS.has(rawLookPreset.trim() as LookPresetSlug)
    ) {
      return NextResponse.json(
        { error: 'Unsupported look_preset_slug.' },
        { status: 400 }
      );
    }
    lookPresetSlug = rawLookPreset.trim() as LookPresetSlug;
  }

  // Clamp lut_parameters
  const rawLut = body.lut_parameters ?? body.lutParameters;
  if (rawLut !== undefined && rawLut !== null && !isRecord(rawLut)) {
    return NextResponse.json(
      { error: 'lut_parameters must be an object.' },
      { status: 400 }
    );
  }
  const lutRecord = isRecord(rawLut) ? rawLut : {};
  const lutParameters = clampLutParameters({
    contrast:
      lutRecord.contrast !== undefined ? Number(lutRecord.contrast) : undefined,
    warmth:
      lutRecord.warmth !== undefined ? Number(lutRecord.warmth) : undefined,
    saturation:
      lutRecord.saturation !== undefined
        ? Number(lutRecord.saturation)
        : undefined,
    halation:
      lutRecord.halation !== undefined ? Number(lutRecord.halation) : undefined,
    grain: lutRecord.grain !== undefined ? Number(lutRecord.grain) : undefined,
  });

  // Validate room_tone_preset
  const rawRoomTonePreset = body.room_tone_preset ?? body.roomTonePreset;
  let roomTonePreset: RoomTonePresetSlug = 'cinema_room_air';
  if (rawRoomTonePreset !== undefined && rawRoomTonePreset !== null) {
    if (
      typeof rawRoomTonePreset !== 'string' ||
      !VALID_ROOM_TONE_PRESETS.has(
        rawRoomTonePreset.trim() as RoomTonePresetSlug
      )
    ) {
      return NextResponse.json(
        { error: 'Unsupported room_tone_preset.' },
        { status: 400 }
      );
    }
    roomTonePreset = rawRoomTonePreset.trim() as RoomTonePresetSlug;
  }

  // Validate optional room_tone_url via isSafeExternalHttpUrl()
  const rawRoomToneUrl = body.room_tone_url ?? body.roomToneUrl;
  let roomToneUrl: string | null = null;
  if (rawRoomToneUrl !== undefined && rawRoomToneUrl !== null) {
    if (typeof rawRoomToneUrl !== 'string') {
      return NextResponse.json(
        { error: 'room_tone_url must be a string or null.' },
        { status: 400 }
      );
    }
    const trimmedUrl = rawRoomToneUrl.trim();
    if (trimmedUrl.length > 0) {
      if (!isSafeExternalHttpUrl(trimmedUrl)) {
        return NextResponse.json(
          { error: 'room_tone_url must be a valid HTTP or HTTPS URL.' },
          { status: 400 }
        );
      }
      roomToneUrl = trimmedUrl.slice(0, 2000);
    }
  }

  const leitmotifNotes = trimText(
    body.leitmotif_notes ?? body.leitmotifNotes,
    2000
  );

  // Sanitize shot_edit_decisions
  const rawDecisions = body.shot_edit_decisions ?? body.shotEditDecisions;
  if (
    rawDecisions !== undefined &&
    rawDecisions !== null &&
    !isRecord(rawDecisions)
  ) {
    return NextResponse.json(
      { error: 'shot_edit_decisions must be an object keyed by shot id.' },
      { status: 400 }
    );
  }
  const shotEditDecisions = sanitizeShotEditDecisions(rawDecisions);

  const now = new Date().toISOString();
  const syntheticProfile: ForgeFinishingProfile = {
    id:
      typeof body.id === 'string' && UUID_RE.test(body.id.trim())
        ? body.id.trim()
        : `local-finishing-${episodePlanId}`,
    series_id: seriesId,
    episode_plan_id: episodePlanId,
    fps,
    look_preset_slug: lookPresetSlug,
    lut_parameters: lutParameters,
    room_tone_preset: roomTonePreset,
    room_tone_url: roomToneUrl,
    leitmotif_notes: leitmotifNotes,
    shot_edit_decisions: shotEditDecisions,
    created_at: now,
    updated_at: now,
  };

  if (!UUID_RE.test(episodePlanId)) {
    const { error: probeError } = await auth.db
      .from('forge_finishing_profiles')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0008Required: true,
        profile: syntheticProfile,
      });
    }

    return NextResponse.json(
      { error: 'A valid episodePlanId UUID is required.' },
      { status: 400 }
    );
  }

  const { data: upsertedRow, error: upsertError } = await auth.db
    .from('forge_finishing_profiles')
    .upsert(
      {
        series_id: seriesId,
        episode_plan_id: episodePlanId,
        fps,
        look_preset_slug: lookPresetSlug,
        lut_parameters: lutParameters,
        room_tone_preset: roomTonePreset,
        room_tone_url: roomToneUrl,
        leitmotif_notes: leitmotifNotes,
        shot_edit_decisions: shotEditDecisions,
        updated_at: now,
      },
      {
        onConflict: 'series_id,episode_plan_id',
      }
    )
    .select('*')
    .single();

  if (upsertError) {
    if (isMissingSchemaError(upsertError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0008Required: true,
        profile: syntheticProfile,
      });
    }

    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          upsertError,
          'Unable to save Forge finishing profile.'
        ),
      },
      { status: 400 }
    );
  }

  try {
    revalidateCatalogTags([CACHE_TAGS.SERIES]);
    if (auth.series.slug) {
      revalidatePath(`/series/${auth.series.slug}`);
      revalidatePath(`/series/${auth.series.slug}/certificate`);
    }
  } catch (err) {
    console.warn('[api/forge/finishing PUT] cache revalidation warning:', err);
  }

  const persistedProfile =
    normalizeFinishingProfileRow(upsertedRow, seriesId, episodePlanId) ??
    syntheticProfile;

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0008Required: false,
    profile: persistedProfile,
  });
}
