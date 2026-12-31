import { NextRequest, NextResponse } from 'next/server';
import { redactSecrets } from '@/lib/forge/byok-crypto';
import {
  authorizeForgeSeriesAccess,
  clampNumber,
  extractSeriesId,
  isRecord,
  normalizeEpisodePlanRow,
  parseJsonBodyObject,
  requireAuthenticatedRequest,
  resolveAspectRatio,
  trimText,
  UUID_RE,
  VALID_ASPECT_RATIOS,
  VALID_EPISODE_STATUSES,
} from '@/lib/forge/ownership';
import {
  collectSeriesR2KeysBeforeDelete,
  purgeR2KeysAndDrainOutbox,
} from '@/lib/forge/r2-vault-service';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  getReadableSupabaseError,
  isMissingColumnError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';
import type { AspectRatio, Episode } from '@/lib/types/database.types';
import type {
  ForgeEpisodePlan,
  ForgeEpisodeStatus,
} from '@/lib/types/phase5-episodic-forge.types';

function buildSeededEpisodeTitle(episodeNumber: number, episodeCount: number): string {
  const padded = String(episodeNumber).padStart(2, '0');
  if (episodeNumber === 1) return `Ep ${padded} · Inciting Hook & World Anchor`;
  if (episodeNumber === episodeCount) return `Ep ${padded} · Season Finale & Convergence`;
  if (episodeNumber === Math.ceil(episodeCount / 2)) {
    return `Ep ${padded} · Midpoint Reversal`;
  }
  if (episodeCount >= 6 && episodeNumber === episodeCount - 1) {
    return `Ep ${padded} · Fractured Sanctuary`;
  }
  return `Ep ${padded} · Episodic Chapter`;
}

function buildSeededEpisodeLogline(episodeNumber: number, episodeCount: number): string {
  if (episodeNumber === 1) {
    return 'Establish primary character lock, world rules, and central season mystery.';
  }
  if (episodeNumber === episodeCount) {
    return 'Resolve season A-plot collision and plant the next-season hook.';
  }
  if (episodeNumber === Math.ceil(episodeCount / 2)) {
    return 'Midpoint escalation shifts protagonist leverage and raises world stakes.';
  }
  return 'Advance serialized arc with persistent World Vault continuity.';
}

async function handleSeedSeasonArc(
  body: Record<string, unknown>,
  seriesId: string,
  auth: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>
) {
  if (!auth.capabilities.canUseAdvancedForge) {
    return NextResponse.json(
      {
        error:
          'Season Arc Scaffolding (6 / 10 / 12 episodes) unlocks at Maker Lv. 2 (Artisan) with an active Maker Badge.',
      },
      { status: 403 }
    );
  }

  const rawCount = Number(body.episodeCount);
  if (rawCount !== 6 && rawCount !== 10 && rawCount !== 12) {
    return NextResponse.json(
      { error: 'episodeCount must be 6, 10, or 12.' },
      { status: 400 }
    );
  }

  const episodeCount = rawCount as 6 | 10 | 12;
  const seasonNumber = clampNumber(body.seasonNumber ?? body.season_number, 1, 99, 1);
  const defaultAspect = resolveAspectRatio(
    auth.series.primary_aspect_ratio,
    '16:9'
  );

  const [episodesRes, existingPlansRes] = await Promise.all([
    auth.db
      .from('episodes')
      .select('*')
      .eq('series_id', seriesId)
      .eq('season_number', seasonNumber)
      .order('episode_number', { ascending: true }),
    auth.db
      .from('forge_episode_plans')
      .select('*')
      .eq('series_id', seriesId)
      .eq('season_number', seasonNumber)
      .order('episode_number', { ascending: true }),
  ]);

  if (episodesRes.error) {
    return NextResponse.json(
      { error: getReadableSupabaseError(episodesRes.error, 'Unable to load episodes.') },
      { status: 400 }
    );
  }

  const publishedEpisodes = (episodesRes.data ?? []) as Episode[];
  const episodeByNumber = new Map<number, Episode>();
  for (const ep of publishedEpisodes) {
    episodeByNumber.set(ep.episode_number, ep);
  }

  const now = new Date().toISOString();

  if (existingPlansRes.error && isMissingSchemaError(existingPlansRes.error)) {
    const syntheticPlans: ForgeEpisodePlan[] = [];
    for (let epNum = 1; epNum <= episodeCount; epNum += 1) {
      const linkedEp = episodeByNumber.get(epNum);
      syntheticPlans.push({
        id: linkedEp?.id ?? crypto.randomUUID(),
        series_id: seriesId,
        linked_episode_id: linkedEp?.id ?? null,
        season_number: seasonNumber,
        episode_number: epNum,
        title: linkedEp?.title.trim() || buildSeededEpisodeTitle(epNum, episodeCount),
        status: linkedEp ? 'published' : 'concept',
        logline_beat: linkedEp?.summary?.trim() || buildSeededEpisodeLogline(epNum, episodeCount),
        a_plot_beat: '',
        b_plot_beat: '',
        cliffhanger_hook: '',
        continuity_notes: '',
        script_markdown: '',
        target_duration_seconds: linkedEp
          ? clampNumber(linkedEp.duration_seconds, 15, 3600, 120)
          : 120,
        target_aspect_ratio: linkedEp
          ? resolveAspectRatio(linkedEp.aspect_ratio, defaultAspect)
          : defaultAspect,
        created_at: linkedEp?.created_at ?? now,
        updated_at: linkedEp?.created_at ?? now,
      });
    }

    return NextResponse.json({
      ok: true,
      persistedToServer: false,
      migration0005Required: true,
      episodePlans: syntheticPlans,
    });
  }

  if (existingPlansRes.error) {
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          existingPlansRes.error,
          'Unable to check existing episode plans.'
        ),
      },
      { status: 400 }
    );
  }

  const existingPlans = (existingPlansRes.data ?? [])
    .map((row) => normalizeEpisodePlanRow(row, defaultAspect))
    .filter((item): item is ForgeEpisodePlan => item !== null);

  const existingByEpisode = new Map<number, ForgeEpisodePlan>(
    existingPlans.map((plan) => [plan.episode_number, plan])
  );

  // Preserve existing plans; link any unlinked existing plan whose episode_number now matches a published episode.
  for (const existingPlan of existingPlans) {
    const matchingEp = episodeByNumber.get(existingPlan.episode_number);
    if (!existingPlan.linked_episode_id && matchingEp) {
      await auth.db
        .from('forge_episode_plans')
        .update({
          linked_episode_id: matchingEp.id,
          updated_at: now,
        })
        .eq('id', existingPlan.id)
        .eq('series_id', seriesId);
    }
  }

  const missingRowsToUpsert: Array<{
    series_id: string;
    linked_episode_id: string | null;
    season_number: number;
    episode_number: number;
    title: string;
    status: ForgeEpisodeStatus;
    logline_beat: string;
    a_plot_beat: string;
    b_plot_beat: string;
    cliffhanger_hook: string;
    continuity_notes: string;
    script_markdown: string;
    target_duration_seconds: number;
    target_aspect_ratio: AspectRatio;
    updated_at: string;
  }> = [];

  for (let epNum = 1; epNum <= episodeCount; epNum += 1) {
    if (existingByEpisode.has(epNum)) continue;
    const linkedEp = episodeByNumber.get(epNum);

    missingRowsToUpsert.push({
      series_id: seriesId,
      linked_episode_id: linkedEp?.id ?? null,
      season_number: seasonNumber,
      episode_number: epNum,
      title: linkedEp?.title.trim() || buildSeededEpisodeTitle(epNum, episodeCount),
      status: linkedEp ? 'published' : 'concept',
      logline_beat: linkedEp?.summary?.trim() || buildSeededEpisodeLogline(epNum, episodeCount),
      a_plot_beat: '',
      b_plot_beat: '',
      cliffhanger_hook: '',
      continuity_notes: '',
      script_markdown: '',
      target_duration_seconds: linkedEp
        ? clampNumber(linkedEp.duration_seconds, 15, 3600, 120)
        : 120,
      target_aspect_ratio: linkedEp
        ? resolveAspectRatio(linkedEp.aspect_ratio, defaultAspect)
        : defaultAspect,
      updated_at: now,
    });
  }

  if (missingRowsToUpsert.length > 0) {
    const { error: upsertError } = await auth.db
      .from('forge_episode_plans')
      .upsert(missingRowsToUpsert, {
        onConflict: 'series_id,season_number,episode_number',
        ignoreDuplicates: true,
      });

    if (upsertError) {
      return NextResponse.json(
        {
          error: getReadableSupabaseError(
            upsertError,
            'Unable to scaffold season arc episode plans.'
          ),
        },
        { status: 400 }
      );
    }
  }

  const { data: allPlansData, error: reloadError } = await auth.db
    .from('forge_episode_plans')
    .select('*')
    .eq('series_id', seriesId)
    .order('season_number', { ascending: true })
    .order('episode_number', { ascending: true });

  if (reloadError) {
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          reloadError,
          'Unable to reload scaffolded episode plans.'
        ),
      },
      { status: 400 }
    );
  }

  const episodePlans = (allPlansData ?? [])
    .map((row) => normalizeEpisodePlanRow(row, defaultAspect))
    .filter((item): item is ForgeEpisodePlan => item !== null);

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0005Required: false,
    episodePlans,
  });
}

async function handleSetAutoPrune(
  body: Record<string, unknown>,
  seriesId: string,
  auth: Extract<Awaited<ReturnType<typeof authorizeForgeSeriesAccess>>, { ok: true }>
) {
  const planId = trimText(body.id ?? body.episodePlanId ?? body.episode_plan_id, 64);
  if (!planId) {
    return NextResponse.json({ error: 'Episode plan id is required.' }, { status: 400 });
  }

  const rawAutoPrune =
    body.autoPruneTakes !== undefined ? body.autoPruneTakes : body.auto_prune_takes;
  if (typeof rawAutoPrune !== 'boolean') {
    return NextResponse.json(
      { error: 'autoPruneTakes must be a boolean.' },
      { status: 400 }
    );
  }
  const autoPruneTakes = rawAutoPrune;

  if (!UUID_RE.test(planId)) {
    const { error: probeError } = await auth.db
      .from('forge_episode_plans')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        auto_prune_takes: autoPruneTakes,
        id: planId,
      });
    }

    return NextResponse.json(
      { error: 'A valid episode plan id UUID is required.' },
      { status: 400 }
    );
  }

  const { data: existingPlan, error: lookupError } = await auth.db
    .from('forge_episode_plans')
    .select('id, series_id')
    .eq('id', planId)
    .maybeSingle();

  if (lookupError) {
    if (isMissingSchemaError(lookupError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        auto_prune_takes: autoPruneTakes,
        id: planId,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(lookupError, 'Unable to verify episode plan.') },
      { status: 400 }
    );
  }

  if (!existingPlan || !isRecord(existingPlan)) {
    return NextResponse.json({ error: 'Episode plan not found.' }, { status: 404 });
  }

  if (existingPlan.series_id !== seriesId) {
    return NextResponse.json(
      { error: 'Episode plan belongs to a different series.' },
      { status: 403 }
    );
  }

  const { error: updateError } = await auth.db
    .from('forge_episode_plans')
    .update({
      auto_prune_takes: autoPruneTakes,
      updated_at: new Date().toISOString(),
    })
    .eq('id', planId)
    .eq('series_id', seriesId);

  if (updateError) {
    if (isMissingColumnError(updateError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0022Required: true,
        auto_prune_takes: autoPruneTakes,
        id: planId,
      });
    }
    if (isMissingSchemaError(updateError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        auto_prune_takes: autoPruneTakes,
        id: planId,
      });
    }
    return NextResponse.json(
      { error: getReadableSupabaseError(updateError, 'Unable to update auto-prune setting.') },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    auto_prune_takes: autoPruneTakes,
    id: planId,
  });
}

async function handleUpsertEpisodePlan(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const seriesId = extractSeriesId(body);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  if (body.mode === 'seed_season_arc') {
    return handleSeedSeasonArc(body, seriesId, auth);
  }

  if (body.mode === 'set_auto_prune') {
    return handleSetAutoPrune(body, seriesId, auth);
  }

  const rawSeason = body.season_number ?? body.seasonNumber;
  const seasonNumber = clampNumber(rawSeason, 1, 99, 1);

  const rawEpisodeNum = Number(body.episode_number ?? body.episodeNumber);
  if (!Number.isInteger(rawEpisodeNum) || rawEpisodeNum < 1 || rawEpisodeNum > 999) {
    return NextResponse.json(
      { error: 'episode_number must be an integer between 1 and 999.' },
      { status: 400 }
    );
  }

  let title = '';
  if (typeof body.title === 'string') {
    title = body.title.trim().slice(0, 160);
    if (!title) {
      return NextResponse.json(
        { error: 'Episode title is required.' },
        { status: 400 }
      );
    }
  } else if (body.title === undefined) {
    title = `Episode ${String(rawEpisodeNum).padStart(2, '0')}`;
  } else {
    return NextResponse.json(
      { error: 'Episode title must be a string.' },
      { status: 400 }
    );
  }

  let status: ForgeEpisodeStatus = 'concept';
  if (body.status !== undefined) {
    if (
      typeof body.status !== 'string' ||
      !VALID_EPISODE_STATUSES.has(body.status as ForgeEpisodeStatus)
    ) {
      return NextResponse.json(
        {
          error:
            'status must be concept, scripted, boarding, rendering, or published.',
        },
        { status: 400 }
      );
    }
    status = body.status as ForgeEpisodeStatus;
  }

  const rawAspect = body.target_aspect_ratio ?? body.targetAspectRatio;
  if (
    rawAspect !== undefined &&
    (typeof rawAspect !== 'string' || !VALID_ASPECT_RATIOS.has(rawAspect as AspectRatio))
  ) {
    return NextResponse.json(
      { error: 'Unsupported target_aspect_ratio value.' },
      { status: 400 }
    );
  }
  const targetAspectRatio = resolveAspectRatio(
    rawAspect,
    auth.series.primary_aspect_ratio
  );

  let linkedEpisodeId: string | null = null;
  const rawLinkedId = body.linked_episode_id ?? body.linkedEpisodeId;
  if (typeof rawLinkedId === 'string' && rawLinkedId.trim().length > 0) {
    const candidateLinkedId = rawLinkedId.trim();
    if (!UUID_RE.test(candidateLinkedId)) {
      return NextResponse.json(
        { error: 'Invalid linked_episode_id UUID.' },
        { status: 400 }
      );
    }
    const { data: epRow } = await auth.db
      .from('episodes')
      .select('id, series_id')
      .eq('id', candidateLinkedId)
      .maybeSingle();

    if (epRow) {
      if ((epRow as { series_id: string }).series_id !== seriesId) {
        return NextResponse.json(
          { error: 'linked_episode_id belongs to a different series.' },
          { status: 403 }
        );
      }
      linkedEpisodeId = (epRow as { id: string }).id;
    }
  }

  const hasAutoPruneInput =
    body.auto_prune_takes !== undefined || body.autoPruneTakes !== undefined;
  const autoPruneValue = Boolean(body.auto_prune_takes ?? body.autoPruneTakes);

  const now = new Date().toISOString();
  const basePayload = {
    series_id: seriesId,
    linked_episode_id: linkedEpisodeId,
    season_number: seasonNumber,
    episode_number: rawEpisodeNum,
    title,
    status,
    logline_beat: trimText(body.logline_beat, 2000),
    a_plot_beat: trimText(body.a_plot_beat, 2000),
    b_plot_beat: trimText(body.b_plot_beat, 2000),
    cliffhanger_hook: trimText(body.cliffhanger_hook, 2000),
    continuity_notes: trimText(body.continuity_notes, 4000),
    script_markdown: trimText(body.script_markdown, 50000),
    target_duration_seconds: clampNumber(
      body.target_duration_seconds ?? body.targetDurationSeconds,
      15,
      3600,
      120
    ),
    target_aspect_ratio: targetAspectRatio,
    updated_at: now,
  };
  const payload = hasAutoPruneInput
    ? { ...basePayload, auto_prune_takes: autoPruneValue }
    : basePayload;

  const planId = trimText(body.id, 64);
  const buildSyntheticPlan = (): ForgeEpisodePlan => ({
    id: planId || crypto.randomUUID(),
    ...payload,
    created_at: now,
  });

  let savedRow: unknown = null;
  let dbError: { code?: string; message?: string; details?: string; hint?: string } | null = null;
  let migration0022Required = false;

  if (planId && UUID_RE.test(planId)) {
    const { data: existingById, error: lookupError } = await auth.db
      .from('forge_episode_plans')
      .select('id, series_id')
      .eq('id', planId)
      .maybeSingle();

    if (lookupError) {
      dbError = lookupError;
    } else if (existingById) {
      if ((existingById as { series_id: string }).series_id !== seriesId) {
        return NextResponse.json(
          { error: 'Episode plan belongs to a different series.' },
          { status: 403 }
        );
      }

      let updateRes = await auth.db
        .from('forge_episode_plans')
        .update(payload)
        .eq('id', planId)
        .eq('series_id', seriesId)
        .select('*')
        .single();
      if (updateRes.error && hasAutoPruneInput && isMissingColumnError(updateRes.error)) {
        migration0022Required = true;
        updateRes = await auth.db
          .from('forge_episode_plans')
          .update(basePayload)
          .eq('id', planId)
          .eq('series_id', seriesId)
          .select('*')
          .single();
      }
      savedRow = updateRes.data;
      dbError = updateRes.error;
    } else {
      let upsertRes = await auth.db
        .from('forge_episode_plans')
        .upsert(payload, { onConflict: 'series_id,season_number,episode_number' })
        .select('*')
        .single();
      if (upsertRes.error && hasAutoPruneInput && isMissingColumnError(upsertRes.error)) {
        migration0022Required = true;
        upsertRes = await auth.db
          .from('forge_episode_plans')
          .upsert(basePayload, { onConflict: 'series_id,season_number,episode_number' })
          .select('*')
          .single();
      }
      savedRow = upsertRes.data;
      dbError = upsertRes.error;
    }
  } else {
    let upsertRes = await auth.db
      .from('forge_episode_plans')
      .upsert(payload, { onConflict: 'series_id,season_number,episode_number' })
      .select('*')
      .single();
    if (upsertRes.error && hasAutoPruneInput && isMissingColumnError(upsertRes.error)) {
      migration0022Required = true;
      upsertRes = await auth.db
        .from('forge_episode_plans')
        .upsert(basePayload, { onConflict: 'series_id,season_number,episode_number' })
        .select('*')
        .single();
    }
    savedRow = upsertRes.data;
    dbError = upsertRes.error;
  }

  if (dbError) {
    if (isMissingSchemaError(dbError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        episodePlan: buildSyntheticPlan(),
      });
    }

    if (dbError.code === '23505') {
      return NextResponse.json(
        {
          error: `An episode plan for Season ${seasonNumber} Episode ${rawEpisodeNum} already exists.`,
        },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(dbError, 'Unable to save episode plan.') },
      { status: 400 }
    );
  }

  const normalized = normalizeEpisodePlanRow(
    savedRow,
    auth.series.primary_aspect_ratio
  );

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0005Required: false,
    ...(migration0022Required ? { migration0022Required: true } : {}),
    episodePlan:
      normalized && migration0022Required && hasAutoPruneInput
        ? { ...normalized, auto_prune_takes: autoPruneValue }
        : normalized,
  });
}

export async function POST(request: NextRequest) {
  return handleUpsertEpisodePlan(request);
}

export async function PUT(request: NextRequest) {
  return handleUpsertEpisodePlan(request);
}

export async function DELETE(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const parsedBody = await parseJsonBodyObject(request, true);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.data;
  const searchParams = request.nextUrl.searchParams;
  const seriesId = extractSeriesId(body, searchParams);
  const auth = await authorizeForgeSeriesAccess(seriesId);
  if (!auth.ok) return auth.response;

  const planId = (searchParams.get('id') ?? trimText(body.id, 64)).trim();
  if (!planId) {
    return NextResponse.json({ error: 'Episode plan id is required.' }, { status: 400 });
  }

  if (!UUID_RE.test(planId)) {
    const { error: probeError } = await auth.db
      .from('forge_episode_plans')
      .select('id')
      .limit(1);

    if (probeError && isMissingSchemaError(probeError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
      });
    }

    return NextResponse.json(
      { error: 'A valid episode plan id UUID is required.' },
      { status: 400 }
    );
  }

  const explicitKeys = await collectSeriesR2KeysBeforeDelete({
    db: auth.db,
    seriesId,
    episodePlanId: planId,
  });

  const { error: deleteError } = await auth.db
    .from('forge_episode_plans')
    .delete()
    .eq('id', planId)
    .eq('series_id', seriesId);

  if (deleteError) {
    if (isMissingSchemaError(deleteError)) {
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0005Required: true,
        deletedR2Count: 0,
      });
    }

    return NextResponse.json(
      { error: getReadableSupabaseError(deleteError, 'Unable to delete episode plan.') },
      { status: 400 }
    );
  }

  let deletedR2Count = 0;
  try {
    const purgeRes = await purgeR2KeysAndDrainOutbox({
      supabaseAdmin: createAdminClient(),
      db: auth.db,
      explicitKeys,
      seriesId,
    });
    deletedR2Count = purgeRes.deletedR2Count;
  } catch (err) {
    console.warn(
      '[api/forge/episode-plans DELETE] R2 purge warning:',
      redactSecrets(err instanceof Error ? err.message : 'R2 purge failed')
    );
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0005Required: false,
    deletedId: planId,
    deletedR2Count,
  });
}
