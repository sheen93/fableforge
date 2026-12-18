import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { ODIN_PLATFORM_SPECS } from '@/lib/forge/odin-platform-registry';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  isRecord,
  optionalText,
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
import type { EpisodeXRayCue } from '@/lib/types/phase7-comfy-xray.types';

const MAX_CUES_PER_SERIES = 1000;

const VALID_TOOL_SLUGS = new Set<string>([
  ...Object.keys(AFFILIATE_TOOLS),
  ...Object.keys(ODIN_PLATFORM_SPECS),
  ...Object.values(ODIN_PLATFORM_SPECS).map((spec) => spec.affiliateToolSlug),
]);

function resolveModelLabelFromToolSlug(toolSlug: string): string {
  if (Object.prototype.hasOwnProperty.call(ODIN_PLATFORM_SPECS, toolSlug)) {
    return ODIN_PLATFORM_SPECS[toolSlug as keyof typeof ODIN_PLATFORM_SPECS].displayName;
  }
  if (Object.prototype.hasOwnProperty.call(AFFILIATE_TOOLS, toolSlug)) {
    return AFFILIATE_TOOLS[toolSlug]?.name ?? toolSlug;
  }
  return toolSlug;
}

function isDatabaseUnreachableError(error: SupabaseErrorLike | null | undefined): boolean {
  if (!error) return false;
  const msg = `${error.message ?? ''} ${error.details ?? ''}`.toLowerCase();
  if (
    msg.includes('fetch failed') ||
    msg.includes('failed to fetch') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('etimedout') ||
    msg.includes('network') ||
    msg.includes('invalid api key') ||
    msg.includes('invalid jwt') ||
    msg.includes('bad gateway') ||
    msg.includes('service unavailable')
  ) {
    return true;
  }
  return !error.code && msg.length > 0;
}

function parseFiniteNumber(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function sanitizeCharacterNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const names: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, 80);
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    names.push(trimmed);
    if (names.length >= 24) break;
  }
  return names;
}

function normalizeXRayCueRow(raw: unknown, fallbackSeriesId: string): EpisodeXRayCue | null {
  if (!isRecord(raw)) return null;
  const id = trimText(raw.id, 64);
  const seriesId = trimText(raw.series_id, 64) || fallbackSeriesId;
  const startRaw = parseFiniteNumber(raw.start_seconds);
  const endRaw = parseFiniteNumber(raw.end_seconds);
  if (!id || startRaw === null || endRaw === null || startRaw < 0 || endRaw <= startRaw) {
    return null;
  }

  const rawToolSlug = trimText(raw.tool_slug, 64).toLowerCase();
  const toolSlug = VALID_TOOL_SLUGS.has(rawToolSlug) ? rawToolSlug : 'kling';
  const episodeId =
    typeof raw.episode_id === 'string' && UUID_RE.test(raw.episode_id.trim())
      ? raw.episode_id.trim()
      : null;

  return {
    id,
    series_id: seriesId,
    episode_id: episodeId,
    episode_number: clampNumber(raw.episode_number, 1, 999, 1),
    shot_number: clampNumber(raw.shot_number, 1, 9999, 1),
    start_seconds: Number(startRaw.toFixed(2)),
    end_seconds: Number(endRaw.toFixed(2)),
    scene_slugline: trimText(raw.scene_slugline, 240),
    shot_type: trimText(raw.shot_type, 64) || 'medium',
    camera_motion: trimText(raw.camera_motion, 64) || 'static',
    tool_slug: toolSlug,
    model_label: trimText(raw.model_label, 120) || resolveModelLabelFromToolSlug(toolSlug),
    prompt_summary: trimText(raw.prompt_summary, 4000),
    negative_prompt: trimText(raw.negative_prompt, 2000),
    seed_lock: optionalText(raw.seed_lock, 120),
    character_names: sanitizeCharacterNames(raw.character_names),
    human_craft_note: trimText(raw.human_craft_note, 1000),
    provenance_hash: optionalText(raw.provenance_hash, 128),
  };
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

  const rawEpisodeNumber = (
    searchParams.get('episodeNumber') ??
    searchParams.get('episode_number') ??
    ''
  ).trim();
  let episodeNumberFilter: number | null = null;
  if (rawEpisodeNumber) {
    const parsedEp = Number(rawEpisodeNumber);
    if (!Number.isInteger(parsedEp) || parsedEp < 1 || parsedEp > 999) {
      return NextResponse.json(
        { error: 'episodeNumber must be a positive integer.' },
        { status: 400 }
      );
    }
    episodeNumberFilter = parsedEp;
  }

  const rawEpisodeId = (
    searchParams.get('episodeId') ??
    searchParams.get('episode_id') ??
    ''
  ).trim();
  if (rawEpisodeId && !UUID_RE.test(rawEpisodeId)) {
    return NextResponse.json(
      { error: 'episodeId must be a valid UUID.' },
      { status: 400 }
    );
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      cues: [] as EpisodeXRayCue[],
      schema0007Applied: false,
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
      console.warn('[api/forge/xray GET] auth check warning:', authErr);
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
          cues: [] as EpisodeXRayCue[],
          schema0007Applied: false,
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
            .from('episode_xray_cues')
            .select('id')
            .limit(1);
          return NextResponse.json({
            cues: [] as EpisodeXRayCue[],
            schema0007Applied: !(probeErr && isMissingSchemaError(probeErr)),
          });
        }
      }
    }

    let query = readClient
      .from('episode_xray_cues')
      .select('*')
      .eq('series_id', seriesId);

    if (episodeNumberFilter !== null) {
      query = query.eq('episode_number', episodeNumberFilter);
    }
    if (rawEpisodeId) {
      query = query.eq('episode_id', rawEpisodeId);
    }

    const { data, error } = await query
      .order('episode_number', { ascending: true })
      .order('start_seconds', { ascending: true })
      .order('shot_number', { ascending: true });

    if (error) {
      if (isMissingSchemaError(error) || isDatabaseUnreachableError(error)) {
        return NextResponse.json({
          cues: [] as EpisodeXRayCue[],
          schema0007Applied: false,
        });
      }

      if (error.code === '42501') {
        return NextResponse.json(
          { error: 'Permission denied while reading X-Ray cues.' },
          { status: 403 }
        );
      }

      return NextResponse.json(
        { error: getReadableSupabaseError(error, 'Unable to load X-Ray cues.') },
        { status: 400 }
      );
    }

    const cues = (data ?? [])
      .map((row) => normalizeXRayCueRow(row, seriesId))
      .filter((cue): cue is EpisodeXRayCue => cue !== null);

    return NextResponse.json({
      cues,
      schema0007Applied: true,
    });
  } catch (err) {
    console.warn('[api/forge/xray GET] fallback after unreachable/error:', err);
    return NextResponse.json({
      cues: [] as EpisodeXRayCue[],
      schema0007Applied: false,
    });
  }
}

export async function PUT(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 }
    );
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json(
      { error: 'Authentication required.' },
      { status: 401 }
    );
  }

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body, request.nextUrl.searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  if (!Array.isArray(body.cues)) {
    return NextResponse.json(
      { error: 'cues must be an array.' },
      { status: 400 }
    );
  }

  if (body.cues.length > MAX_CUES_PER_SERIES) {
    return NextResponse.json(
      { error: `A series can sync at most ${MAX_CUES_PER_SERIES} X-Ray cues.` },
      { status: 400 }
    );
  }

  const { data: episodeRows, error: episodesError } = await auth.db
    .from('episodes')
    .select('id, episode_number')
    .eq('series_id', seriesId);

  if (episodesError && !isMissingSchemaError(episodesError)) {
    return NextResponse.json(
      { error: getReadableSupabaseError(episodesError, 'Unable to verify series episodes.') },
      { status: 400 }
    );
  }

  const validEpisodeIds = new Set<string>(
    ((episodeRows ?? []) as Array<{ id: string }>).map((row) => row.id)
  );
  const episodeIdByNumber = new Map<number, string>(
    ((episodeRows ?? []) as Array<{ id: string; episode_number: number }>).map((row) => [
      row.episode_number,
      row.id,
    ])
  );

  const seenEpisodeShotPairs = new Set<string>();
  const normalizedCues: EpisodeXRayCue[] = [];

  for (let i = 0; i < body.cues.length; i += 1) {
    const raw = body.cues[i];
    if (!isRecord(raw)) {
      return NextResponse.json(
        { error: `Cue #${i + 1} must be an object.` },
        { status: 400 }
      );
    }

    const startRaw = parseFiniteNumber(raw.start_seconds);
    const endRaw = parseFiniteNumber(raw.end_seconds);
    if (
      startRaw === null ||
      endRaw === null ||
      startRaw < 0 ||
      endRaw <= startRaw ||
      endRaw > 99999
    ) {
      return NextResponse.json(
        {
          error: `Cue #${i + 1} must have finite numeric start_seconds >= 0 and end_seconds > start_seconds.`,
        },
        { status: 400 }
      );
    }

    const startSeconds = Number(startRaw.toFixed(2));
    const endSeconds = Number(endRaw.toFixed(2));
    if (endSeconds <= startSeconds) {
      return NextResponse.json(
        {
          error: `Cue #${i + 1} end_seconds must exceed start_seconds by at least 0.01s.`,
        },
        { status: 400 }
      );
    }

    let episodeNumber = 1;
    if (raw.episode_number !== undefined && raw.episode_number !== null) {
      const parsedEp = parseFiniteNumber(raw.episode_number);
      if (parsedEp === null || !Number.isInteger(parsedEp) || parsedEp < 1 || parsedEp > 999) {
        return NextResponse.json(
          { error: `Cue #${i + 1} episode_number must be an integer between 1 and 999.` },
          { status: 400 }
        );
      }
      episodeNumber = parsedEp;
    }

    let shotNumber = i + 1;
    if (raw.shot_number !== undefined && raw.shot_number !== null) {
      const parsedShot = parseFiniteNumber(raw.shot_number);
      if (
        parsedShot === null ||
        !Number.isInteger(parsedShot) ||
        parsedShot < 1 ||
        parsedShot > 9999
      ) {
        return NextResponse.json(
          { error: `Cue #${i + 1} shot_number must be an integer between 1 and 9999.` },
          { status: 400 }
        );
      }
      shotNumber = parsedShot;
    }

    const pairKey = `${episodeNumber}:${shotNumber}`;
    if (seenEpisodeShotPairs.has(pairKey)) {
      return NextResponse.json(
        {
          error: `Duplicate cue detected for Episode ${episodeNumber}, Shot ${shotNumber}.`,
        },
        { status: 400 }
      );
    }
    seenEpisodeShotPairs.add(pairKey);

    let rawToolSlug = '';
    if (raw.tool_slug !== undefined && raw.tool_slug !== null) {
      if (typeof raw.tool_slug !== 'string') {
        return NextResponse.json(
          { error: `Cue #${i + 1} tool_slug must be a string.` },
          { status: 400 }
        );
      }
      rawToolSlug = raw.tool_slug.trim().toLowerCase();
      if (rawToolSlug && !VALID_TOOL_SLUGS.has(rawToolSlug)) {
        return NextResponse.json(
          { error: `Cue #${i + 1} has unsupported tool_slug "${rawToolSlug}".` },
          { status: 400 }
        );
      }
    }
    const toolSlug = rawToolSlug || 'kling';

    let resolvedEpisodeId: string | null = null;
    if (typeof raw.episode_id === 'string' && raw.episode_id.trim()) {
      const candidateEpisodeId = raw.episode_id.trim();
      if (!UUID_RE.test(candidateEpisodeId)) {
        return NextResponse.json(
          { error: `Cue #${i + 1} episode_id must be a valid UUID.` },
          { status: 400 }
        );
      }
      if (validEpisodeIds.has(candidateEpisodeId)) {
        resolvedEpisodeId = candidateEpisodeId;
      }
    } else {
      resolvedEpisodeId = episodeIdByNumber.get(episodeNumber) ?? null;
    }

    const cueId =
      typeof raw.id === 'string' && UUID_RE.test(raw.id.trim())
        ? raw.id.trim()
        : crypto.randomUUID();

    normalizedCues.push({
      id: cueId,
      series_id: seriesId,
      episode_id: resolvedEpisodeId,
      episode_number: episodeNumber,
      shot_number: shotNumber,
      start_seconds: startSeconds,
      end_seconds: endSeconds,
      scene_slugline: trimText(raw.scene_slugline, 240),
      shot_type: trimText(raw.shot_type, 64) || 'medium',
      camera_motion: trimText(raw.camera_motion, 64) || 'static',
      tool_slug: toolSlug,
      model_label:
        trimText(raw.model_label, 120) || resolveModelLabelFromToolSlug(toolSlug),
      prompt_summary: trimText(raw.prompt_summary, 4000),
      negative_prompt: trimText(raw.negative_prompt, 2000),
      seed_lock: optionalText(raw.seed_lock, 120),
      character_names: sanitizeCharacterNames(raw.character_names),
      human_craft_note: trimText(raw.human_craft_note, 1000),
      provenance_hash: optionalText(raw.provenance_hash, 128),
    });
  }

  let savedCues: EpisodeXRayCue[] = normalizedCues;

  if (normalizedCues.length === 0) {
    const { error: deleteErr } = await auth.db
      .from('episode_xray_cues')
      .delete()
      .eq('series_id', seriesId);

    if (deleteErr) {
      if (isMissingSchemaError(deleteErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0007Required: true,
          cues: [],
        });
      }
      return NextResponse.json(
        { error: getReadableSupabaseError(deleteErr, 'Unable to clear X-Ray cues.') },
        { status: 400 }
      );
    }
  } else {
    const { data: existingData, error: existingErr } = await auth.db
      .from('episode_xray_cues')
      .select('id, episode_number, shot_number')
      .eq('series_id', seriesId);

    if (existingErr) {
      if (isMissingSchemaError(existingErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0007Required: true,
          cues: normalizedCues,
        });
      }
      return NextResponse.json(
        { error: getReadableSupabaseError(existingErr, 'Unable to load existing X-Ray cues.') },
        { status: 400 }
      );
    }

    const existingRows = (existingData ?? []) as Array<{
      id: string;
      episode_number?: number;
      shot_number?: number;
    }>;
    const maxShotNum = existingRows.reduce(
      (max, row) => Math.max(max, Number(row.shot_number ?? 0)),
      normalizedCues.reduce((m, c) => Math.max(m, c.shot_number), 0)
    );
    const tempOffset = maxShotNum + 10000;

    // Shift existing cues temporarily so upsert never hits UNIQUE(series_id, episode_number, shot_number) without deleting data first.
    for (let i = 0; i < existingRows.length; i += 1) {
      const { error: shiftErr } = await auth.db
        .from('episode_xray_cues')
        .update({ shot_number: tempOffset + i + 1 })
        .eq('id', existingRows[i].id)
        .eq('series_id', seriesId);
      if (shiftErr) {
        return NextResponse.json(
          { error: getReadableSupabaseError(shiftErr, 'Unable to re-sequence existing X-Ray cues.') },
          { status: 400 }
        );
      }
    }

    const now = new Date().toISOString();
    const usedCueIds = new Set(normalizedCues.map((cue) => cue.id));
    const insertRows = normalizedCues.map((cue) => ({
      id: cue.id,
      series_id: seriesId,
      episode_id: cue.episode_id,
      episode_number: cue.episode_number,
      shot_number: cue.shot_number,
      start_seconds: cue.start_seconds,
      end_seconds: cue.end_seconds,
      scene_slugline: cue.scene_slugline,
      shot_type: cue.shot_type,
      camera_motion: cue.camera_motion,
      tool_slug: cue.tool_slug,
      model_label: cue.model_label,
      prompt_summary: cue.prompt_summary,
      negative_prompt: cue.negative_prompt,
      seed_lock: cue.seed_lock,
      character_names: cue.character_names,
      human_craft_note: cue.human_craft_note,
      provenance_hash: cue.provenance_hash,
      updated_at: now,
    }));

    const { data: insertedRows, error: insertErr } = await auth.db
      .from('episode_xray_cues')
      .upsert(insertRows, { onConflict: 'id' })
      .select('*');

    if (insertErr) {
      if (isMissingSchemaError(insertErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0007Required: true,
          cues: normalizedCues,
        });
      }
      return NextResponse.json(
        { error: getReadableSupabaseError(insertErr, 'Unable to save X-Ray cues.') },
        { status: 400 }
      );
    }

    // Only prune stale cues after the upsert succeeds.
    const staleIds = existingRows
      .map((row) => row.id)
      .filter((existingId) => !usedCueIds.has(existingId));
    if (staleIds.length > 0) {
      const { error: pruneErr } = await auth.db
        .from('episode_xray_cues')
        .delete()
        .in('id', staleIds)
        .eq('series_id', seriesId);
      if (pruneErr) {
        console.warn('[api/forge/xray PUT] stale cue prune warning:', pruneErr.message);
      }
    }

    savedCues = (insertedRows ?? [])
      .map((row) => normalizeXRayCueRow(row, seriesId))
      .filter((cue): cue is EpisodeXRayCue => cue !== null)
      .sort((a, b) =>
        a.episode_number !== b.episode_number
          ? a.episode_number - b.episode_number
          : a.start_seconds - b.start_seconds
      );
  }

  try {
    revalidateCatalogTags([CACHE_TAGS.SERIES, CACHE_TAGS.FEED]);
    if (auth.series.slug) {
      revalidatePath(`/series/${auth.series.slug}`);
    }
  } catch (err) {
    console.warn('[api/forge/xray PUT] cache revalidation warning:', err);
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0007Required: false,
    cues: savedCues,
  });
}
