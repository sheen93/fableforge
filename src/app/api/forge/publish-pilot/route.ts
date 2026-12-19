import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { compileShotCardsToStoryboardPilotFrames } from '@/lib/community/reels-and-digest-engine';
import { VALID_ROOM_TONE_PRESETS } from '@/lib/forge/bible-compiler';
import {
  authorizeForgeSeriesAccess,
  isRecord,
  normalizeEpisodePlanRow,
  normalizeShotCardRow,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  trimText,
  UUID_RE,
} from '@/lib/forge/ownership';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import type { ForgeEpisodePlan, ForgeShotCard } from '@/lib/types/phase5-episodic-forge.types';
import type { RoomTonePresetSlug } from '@/lib/types/phase8-finishing-nle.types';

const PILOT_SENTINEL_VIDEO_PROVIDER = 'youtube' as const;
const PILOT_SENTINEL_VIDEO_ID = 'FFPILOT0000'; // Exactly 11 chars to satisfy 0001 YouTube constraints.

interface ExistingEpisodeRow {
  id: string;
  season_number: number;
  episode_number: number;
  title: string;
  video_provider: string | null;
  video_external_id: string | null;
  thumbnail_url: string | null;
}

function sanitizeFallbackShots(
  raw: unknown,
  seriesId: string,
  episodePlanId: string,
  seriesDefaultAspect: string | null | undefined
): ForgeShotCard[] {
  if (!Array.isArray(raw)) return [];
  const shots: ForgeShotCard[] = [];
  for (let i = 0; i < raw.length && shots.length < 200; i += 1) {
    const item = raw[i];
    if (!isRecord(item)) continue;
    const normalized = normalizeShotCardRow(
      {
        ...item,
        id: trimText(item.id, 64) || crypto.randomUUID(),
        episode_plan_id: trimText(item.episode_plan_id, 64) || episodePlanId,
        series_id: seriesId,
        shot_number:
          typeof item.shot_number === 'number' && Number.isFinite(item.shot_number)
            ? item.shot_number
            : i + 1,
      },
      seriesDefaultAspect
    );
    if (normalized) {
      shots.push(normalized);
    }
  }
  return shots;
}

function resolveRoomTonePreset(raw: unknown): RoomTonePresetSlug {
  if (typeof raw === 'string') {
    const candidate = raw.trim() as RoomTonePresetSlug;
    if (VALID_ROOM_TONE_PRESETS.has(candidate)) {
      return candidate;
    }
  }
  return 'cinema_room_air';
}

export async function POST(request: NextRequest) {
  // 1. Auth check strictly before reading/parsing request JSON.
  const authCheck = await requireAuthenticatedRequest();
  if (!authCheck.ok) {
    return authCheck.response;
  }

  // 2. Parse and validate JSON object body safely.
  const bodyResult = await parseJsonBodyObject(request, false);
  if (!bodyResult.ok) {
    return bodyResult.response;
  }
  const body = bodyResult.data;

  const seriesId = trimText(body.seriesId ?? body.series_id, 64);
  const episodePlanId = trimText(body.episodePlanId ?? body.episode_plan_id, 64);
  const titleOverride = trimText(body.title, 160);
  const roomTonePreset = resolveRoomTonePreset(body.roomTonePreset ?? body.room_tone_preset);
  const keepExistingVideo = Boolean(body.keepExistingVideo ?? body.keep_existing_video);

  if (!UUID_RE.test(seriesId)) {
    return NextResponse.json(
      { error: 'A valid seriesId UUID is required.' },
      { status: 400 }
    );
  }
  if (!episodePlanId) {
    return NextResponse.json(
      { error: 'An episodePlanId is required.' },
      { status: 400 }
    );
  }

  // 3. Verify series ownership or Curator (open to ALL Maker levels Lv. 1–5).
  const access = await authorizeForgeSeriesAccess(seriesId);
  if (!access.ok) {
    return access.response;
  }

  const { db, series } = access;
  const fallbackShots = sanitizeFallbackShots(
    body.shotCards ?? body.shots,
    series.id,
    episodePlanId,
    series.primary_aspect_ratio
  );

  // 4. Load forge_episode_plans row and its forge_shot_cards.
  if (!UUID_RE.test(episodePlanId)) {
    const { error: probeError } = await db
      .from('forge_episode_plans')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      if (fallbackShots.length < 2) {
        return NextResponse.json(
          {
            error:
              'At least 2 shot cards are required to compile a Playable Storyboard Pilot.',
          },
          { status: 400 }
        );
      }
      const { frames, totalDurationSeconds } =
        compileShotCardsToStoryboardPilotFrames(fallbackShots);
      return NextResponse.json(
        {
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
          frameCount: frames.length,
          totalDurationSeconds: Math.max(15, Math.round(totalDurationSeconds)),
          roomTonePreset,
          seriesSlug: series.slug,
        },
        { status: 200 }
      );
    }

    return NextResponse.json(
      { error: 'A valid episodePlanId UUID is required.' },
      { status: 400 }
    );
  }

  const [{ data: planRaw, error: planError }, { data: shotsRaw, error: shotsError }] =
    await Promise.all([
      db
        .from('forge_episode_plans')
        .select('*')
        .eq('id', episodePlanId)
        .eq('series_id', series.id)
        .maybeSingle(),
      db
        .from('forge_shot_cards')
        .select('*')
        .eq('episode_plan_id', episodePlanId)
        .eq('series_id', series.id)
        .order('shot_number', { ascending: true }),
    ]);

  if ((planError && isMissingSchemaError(planError)) || (shotsError && isMissingSchemaError(shotsError))) {
    if (fallbackShots.length < 2) {
      return NextResponse.json(
        {
          error:
            'At least 2 shot cards are required to compile a Playable Storyboard Pilot.',
        },
        { status: 400 }
      );
    }
    const { frames, totalDurationSeconds } =
      compileShotCardsToStoryboardPilotFrames(fallbackShots);
    return NextResponse.json(
      {
        ok: true,
        persistedToServer: false,
        migration0010Required: true,
        frameCount: frames.length,
        totalDurationSeconds: Math.max(15, Math.round(totalDurationSeconds)),
        roomTonePreset,
        seriesSlug: series.slug,
      },
      { status: 200 }
    );
  }

  if (planError) {
    console.error('[api/forge/publish-pilot] failed loading episode plan:', planError);
    return NextResponse.json(
      { error: getReadableSupabaseError(planError, 'Failed to load episode plan.') },
      { status: 500 }
    );
  }

  if (shotsError) {
    console.error('[api/forge/publish-pilot] failed loading shot cards:', shotsError);
    return NextResponse.json(
      { error: getReadableSupabaseError(shotsError, 'Failed to load episode shot cards.') },
      { status: 500 }
    );
  }

  const plan: ForgeEpisodePlan | null = normalizeEpisodePlanRow(
    planRaw,
    series.primary_aspect_ratio
  );
  if (!plan) {
    return NextResponse.json(
      { error: 'Episode plan not found for this series.' },
      { status: 404 }
    );
  }

  const dbShots: ForgeShotCard[] = (shotsRaw ?? [])
    .map((row) => normalizeShotCardRow(row, series.primary_aspect_ratio))
    .filter((shot): shot is ForgeShotCard => shot !== null);

  if (dbShots.length < 2) {
    return NextResponse.json(
      {
        error:
          'At least 2 saved shot cards are required to publish a Playable Storyboard Pilot. Add and save shots in Room 3 first.',
      },
      { status: 400 }
    );
  }

  const { frames, totalDurationSeconds } =
    compileShotCardsToStoryboardPilotFrames(dbShots);
  const pilotDurationSeconds = Math.max(15, Math.round(totalDurationSeconds));
  const pilotTitle = titleOverride || plan.title || `Episode ${plan.episode_number} Pilot`;
  const pilotThumbnail =
    frames.find((frame) => Boolean(frame.imageUrl))?.imageUrl ??
    series.cover_poster_url ??
    null;
  const pilotSummary =
    plan.logline_beat ||
    plan.a_plot_beat ||
    'Playable Storyboard Pilot compiled directly from the Forge Shot Sequencer.';

  // 5. Locate existing linked or slot-matching episode to preserve 0001 UNIQUE(series_id, season_number, episode_number).
  let existingEpisode: ExistingEpisodeRow | null = null;

  if (plan.linked_episode_id && UUID_RE.test(plan.linked_episode_id)) {
    const { data: byId, error: byIdError } = await db
      .from('episodes')
      .select(
        'id, season_number, episode_number, title, video_provider, video_external_id, thumbnail_url'
      )
      .eq('id', plan.linked_episode_id)
      .eq('series_id', series.id)
      .maybeSingle();

    if (byIdError) {
      if (isMissingSchemaError(byIdError)) {
        return NextResponse.json(
          {
            ok: true,
            persistedToServer: false,
            migration0010Required: true,
            frameCount: frames.length,
            totalDurationSeconds: pilotDurationSeconds,
            roomTonePreset,
            seriesSlug: series.slug,
          },
          { status: 200 }
        );
      }
      console.warn('[api/forge/publish-pilot] lookup by linked_episode_id failed:', byIdError);
    } else if (byId) {
      existingEpisode = byId as ExistingEpisodeRow;
    }
  }

  if (!existingEpisode) {
    const { data: bySlot, error: bySlotError } = await db
      .from('episodes')
      .select(
        'id, season_number, episode_number, title, video_provider, video_external_id, thumbnail_url'
      )
      .eq('series_id', series.id)
      .eq('season_number', plan.season_number)
      .eq('episode_number', plan.episode_number)
      .maybeSingle();

    if (bySlotError) {
      if (isMissingSchemaError(bySlotError)) {
        return NextResponse.json(
          {
            ok: true,
            persistedToServer: false,
            migration0010Required: true,
            frameCount: frames.length,
            totalDurationSeconds: pilotDurationSeconds,
            roomTonePreset,
            seriesSlug: series.slug,
          },
          { status: 200 }
        );
      }
      console.warn('[api/forge/publish-pilot] lookup by season/episode slot failed:', bySlotError);
    } else if (bySlot) {
      existingEpisode = bySlot as ExistingEpisodeRow;
    }
  }

  const hasRealExistingVideo = Boolean(
    existingEpisode?.video_external_id &&
      existingEpisode.video_external_id.trim().length > 0 &&
      existingEpisode.video_external_id.trim() !== PILOT_SENTINEL_VIDEO_ID
  );
  const preserveVideo = Boolean(keepExistingVideo && hasRealExistingVideo);

  let savedEpisodeId: string | null = null;
  let savedSeasonNumber = plan.season_number;
  let savedEpisodeNumber = plan.episode_number;
  let savedTitle = pilotTitle;

  if (existingEpisode) {
    const updatePayload: Record<string, unknown> = {
      is_storyboard_pilot: true,
      storyboard_pilot_frames: frames,
      pilot_room_tone: roomTonePreset,
      duration_seconds: pilotDurationSeconds,
    };

    if (!preserveVideo) {
      updatePayload.video_provider = PILOT_SENTINEL_VIDEO_PROVIDER;
      updatePayload.video_external_id = PILOT_SENTINEL_VIDEO_ID;
    }

    if (titleOverride) {
      updatePayload.title = titleOverride;
    }

    if (pilotThumbnail && !existingEpisode.thumbnail_url) {
      updatePayload.thumbnail_url = pilotThumbnail;
    }

    const { data: updated, error: updateError } = await db
      .from('episodes')
      .update(updatePayload)
      .eq('id', existingEpisode.id)
      .eq('series_id', series.id)
      .select('id, season_number, episode_number, title')
      .single();

    if (updateError) {
      if (isMissingSchemaError(updateError)) {
        return NextResponse.json(
          {
            ok: true,
            persistedToServer: false,
            migration0010Required: true,
            frameCount: frames.length,
            totalDurationSeconds: pilotDurationSeconds,
            roomTonePreset,
            seriesSlug: series.slug,
          },
          { status: 200 }
        );
      }
      console.error('[api/forge/publish-pilot] episode update failed:', updateError);
      return NextResponse.json(
        { error: getReadableSupabaseError(updateError, 'Failed to update storyboard pilot.') },
        { status: 500 }
      );
    }

    const row = updated as {
      id: string;
      season_number: number;
      episode_number: number;
      title: string;
    };
    savedEpisodeId = row.id;
    savedSeasonNumber = row.season_number;
    savedEpisodeNumber = row.episode_number;
    savedTitle = row.title;
  } else {
    const { data: inserted, error: insertError } = await db
      .from('episodes')
      .insert({
        series_id: series.id,
        season_number: plan.season_number,
        episode_number: plan.episode_number,
        title: pilotTitle,
        summary: pilotSummary,
        video_provider: PILOT_SENTINEL_VIDEO_PROVIDER,
        video_external_id: PILOT_SENTINEL_VIDEO_ID,
        aspect_ratio: plan.target_aspect_ratio,
        duration_seconds: pilotDurationSeconds,
        thumbnail_url: pilotThumbnail,
        ai_disclosure_label: true,
        is_storyboard_pilot: true,
        storyboard_pilot_frames: frames,
        pilot_room_tone: roomTonePreset,
      })
      .select('id, season_number, episode_number, title')
      .single();

    if (insertError) {
      if (isMissingSchemaError(insertError)) {
        return NextResponse.json(
          {
            ok: true,
            persistedToServer: false,
            migration0010Required: true,
            frameCount: frames.length,
            totalDurationSeconds: pilotDurationSeconds,
            roomTonePreset,
            seriesSlug: series.slug,
          },
          { status: 200 }
        );
      }
      console.error('[api/forge/publish-pilot] episode insert failed:', insertError);
      return NextResponse.json(
        { error: getReadableSupabaseError(insertError, 'Failed to publish storyboard pilot.') },
        { status: 500 }
      );
    }

    const row = inserted as {
      id: string;
      season_number: number;
      episode_number: number;
      title: string;
    };
    savedEpisodeId = row.id;
    savedSeasonNumber = row.season_number;
    savedEpisodeNumber = row.episode_number;
    savedTitle = row.title;
  }

  // 6. Link forge_episode_plans.linked_episode_id cleanly.
  if (savedEpisodeId && plan.linked_episode_id !== savedEpisodeId) {
    const { error: linkError } = await db
      .from('forge_episode_plans')
      .update({
        linked_episode_id: savedEpisodeId,
        updated_at: new Date().toISOString(),
      })
      .eq('id', plan.id)
      .eq('series_id', series.id);

    if (linkError && !isMissingSchemaError(linkError)) {
      console.warn('[api/forge/publish-pilot] failed linking episode plan:', linkError);
    }
  }

  // 7. Revalidate catalog cache tags and series theater route.
  revalidateCatalogTags([CACHE_TAGS.SERIES, CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE]);
  revalidatePath(`/series/${series.slug}`);

  return NextResponse.json(
    {
      ok: true,
      persistedToServer: true,
      migration0010Required: false,
      episodeId: savedEpisodeId,
      seasonNumber: savedSeasonNumber,
      episodeNumber: savedEpisodeNumber,
      title: savedTitle,
      seriesSlug: series.slug,
      watchPath: `/series/${series.slug}?ep=${savedEpisodeNumber}`,
      frameCount: frames.length,
      totalDurationSeconds: pilotDurationSeconds,
      roomTonePreset,
      keptExistingVideo: preserveVideo,
    },
    { status: 200 }
  );
}
