import { randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import {
  BLUEPRINT_MAX_BYTES,
  extractAndParseFableForgeBlueprint,
  isSafeBlueprintHttpsUrl,
  previewAndSanitizeBlueprint,
  slugifyBlueprintSegment,
  type BlueprintImportApiResponse,
  type BlueprintImportSeriesSnapshot,
  type BlueprintPreflightCounts,
  type FableForgeBlueprintV1,
} from '@/lib/forge/blueprint-io';
import { redactSecrets } from '@/lib/forge/byok-crypto';
import {
  authorizeForgeSeriesAccess,
  isRecord,
  requireAuthenticatedRequest,
  UUID_RE,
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
import type { Creator, Series } from '@/lib/types/database.types';
import type {
  ForgeDialogueDeliveryMode,
  ForgeStateVariant,
} from '@/lib/types/phase5-episodic-forge.types';
import type { ShotEditDecision } from '@/lib/types/phase8-finishing-nle.types';
import { sanitizeHandle } from '@/lib/video/providers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type BlueprintImportMode =
  | 'create_or_upsert_series'
  | 'merge_into_active_series';

const RATE_LIMIT_MAX = 15;
const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const MAX_RATE_MAP_KEYS = 500;
const MAX_HANDLE_ATTEMPTS = 4;
const MAX_SLUG_RETRIES = 3;

const userImportTimestamps = new Map<string, number[]>();

function checkRateLimit(userId: string): {
  allowed: boolean;
  retryAfterSec: number;
} {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;

  if (userImportTimestamps.size > MAX_RATE_MAP_KEYS) {
    for (const [key, timestamps] of userImportTimestamps.entries()) {
      const active = timestamps.filter((ts) => ts > windowStart);
      if (active.length === 0) {
        userImportTimestamps.delete(key);
      } else {
        userImportTimestamps.set(key, active);
      }
    }
  }

  const recent = (userImportTimestamps.get(userId) ?? []).filter(
    (ts) => ts > windowStart
  );
  if (recent.length >= RATE_LIMIT_MAX) {
    const oldest = recent[0] ?? now;
    const retryAfterSec = Math.max(
      1,
      Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)
    );
    userImportTimestamps.set(userId, recent);
    return { allowed: false, retryAfterSec };
  }

  recent.push(now);
  userImportTimestamps.set(userId, recent);
  return { allowed: true, retryAfterSec: 0 };
}

function safeHttpsOrNull(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return isSafeBlueprintHttpsUrl(trimmed) ? trimmed : null;
}

function normalizeSeriesSlug(raw: string): string {
  const slug = slugifyBlueprintSegment(raw, 80)
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  if (slug.length >= 3 && /^[a-z0-9-]+$/.test(slug)) {
    return slug;
  }
  return 'blueprint-project';
}

function mintUniqueSlug(baseSlug: string): string {
  const prefix = baseSlug.slice(0, 75).replace(/-+$/g, '') || 'bp';
  const suffix = randomBytes(2).toString('hex');
  return `${prefix}-${suffix}`;
}

function deriveStarterHandleBase(user: User): string {
  const meta = isRecord(user.user_metadata) ? user.user_metadata : {};
  const emailPrefix =
    typeof user.email === 'string' ? user.email.split('@')[0] ?? '' : '';
  const rawCandidate =
    (typeof meta.user_name === 'string' && meta.user_name.trim()) ||
    (typeof meta.preferred_username === 'string' && meta.preferred_username.trim()) ||
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    emailPrefix ||
    'maker';

  const slugged = slugifyBlueprintSegment(rawCandidate, 32).replace(/-/g, '_');
  const sanitized = sanitizeHandle(slugged);
  if (sanitized.length >= 2) {
    return sanitized;
  }
  return 'maker';
}

function deriveStarterDisplayName(user: User): string {
  const meta = isRecord(user.user_metadata) ? user.user_metadata : {};
  const emailPrefix =
    typeof user.email === 'string' ? user.email.split('@')[0] ?? '' : '';
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
    (typeof meta.name === 'string' && meta.name.trim()) ||
    emailPrefix ||
    'FableForge Maker';
  const trimmed = rawName.trim().slice(0, 80);
  return trimmed.length >= 2 ? trimmed : 'FableForge Maker';
}

function toSeriesSnapshot(series: Series): BlueprintImportSeriesSnapshot {
  return {
    id: series.id,
    slug: series.slug,
    title: series.title,
    logline: series.logline,
    synopsis: series.synopsis ?? null,
    format_type: series.format_type,
    genre_tags: Array.isArray(series.genre_tags) ? series.genre_tags : [],
    primary_aspect_ratio: series.primary_aspect_ratio,
    cover_poster_url: series.cover_poster_url ?? null,
    is_published: Boolean(series.is_published),
    creator_id: series.creator_id,
    created_at: series.created_at,
  };
}

function sanitizeStateVariantsForWrite(
  variants: ReadonlyArray<ForgeStateVariant>
): ForgeStateVariant[] {
  return variants.slice(0, 24).map((variant) => {
    const safeUrl = safeHttpsOrNull(variant.referenceImageUrl);
    const cleaned: ForgeStateVariant = {
      id: variant.id.slice(0, 64),
      label: variant.label.slice(0, 80),
      episodeRange: variant.episodeRange.slice(0, 40),
      promptDelta: variant.promptDelta.slice(0, 1500),
    };
    if (safeUrl) {
      cleaned.referenceImageUrl = safeUrl;
    }
    return cleaned;
  });
}

function foldDeliveryCueIntoCraftNote(
  note: string,
  deliveryMode: ForgeDialogueDeliveryMode
): string {
  const trimmed = note.trim();
  const cue =
    deliveryMode === 'telepathy_closed_mouth'
      ? '[Closed-Mouth Telepathy]'
      : deliveryMode === 'offscreen_vo'
        ? '[Off-Screen VO]'
        : '';
  if (!cue) {
    return trimmed.slice(0, 1000);
  }
  if (trimmed.toLowerCase().includes(cue.toLowerCase())) {
    return trimmed.slice(0, 1000);
  }
  const merged = trimmed ? `${cue} ${trimmed}` : cue;
  return merged.slice(0, 1000);
}

async function ensureCreatorForUser(
  supabase: SupabaseClient,
  user: User
): Promise<
  | { ok: true; creator: Creator }
  | { ok: false; status: number; error: string }
> {
  const { data: existing, error: lookupError } = await supabase
    .from('creators')
    .select('*')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (lookupError) {
    if (isMissingSchemaError(lookupError)) {
      return {
        ok: false,
        status: 503,
        error: 'Creator profile tables are not available yet.',
      };
    }
    return {
      ok: false,
      status: 400,
      error: getReadableSupabaseError(
        lookupError,
        'Unable to verify your creator profile.'
      ),
    };
  }

  if (existing) {
    return { ok: true, creator: existing as Creator };
  }

  const handleBase = deriveStarterHandleBase(user);
  const displayName = deriveStarterDisplayName(user);
  let lastError: { code?: string | null; message?: string | null; details?: string | null; hint?: string | null } | null = null;

  for (let attempt = 0; attempt < MAX_HANDLE_ATTEMPTS; attempt += 1) {
    const candidateHandle =
      attempt === 0
        ? handleBase.slice(0, 32).replace(/_+$/g, '') || 'maker'
        : `${handleBase.slice(0, 27).replace(/_+$/g, '') || 'maker'}_${randomBytes(2).toString('hex')}`;

    const baseFields = {
      auth_user_id: user.id,
      handle: candidateHandle,
      display_name: displayName,
      is_claimed: true,
    };

    let { data: inserted, error: insertError } = await supabase
      .from('creators')
      .insert({
        ...baseFields,
        profile_class: 'maker',
        maker_level: 1,
        maker_badge_active: false,
      })
      .select('*')
      .single();

    if (insertError && isMissingColumnError(insertError)) {
      const fallbackRes = await supabase
        .from('creators')
        .insert(baseFields)
        .select('*')
        .single();
      inserted = fallbackRes.data;
      insertError = fallbackRes.error;
    }

    if (!insertError && inserted) {
      return { ok: true, creator: inserted as Creator };
    }

    lastError = insertError;
    if (insertError?.code === '23505') {
      const { data: raceCreator } = await supabase
        .from('creators')
        .select('*')
        .eq('auth_user_id', user.id)
        .maybeSingle();
      if (raceCreator) {
        return { ok: true, creator: raceCreator as Creator };
      }
      continue;
    }

    break;
  }

  if (lastError?.code === '42501') {
    return {
      ok: false,
      status: 403,
      error: 'Permission denied while creating your starter creator profile.',
    };
  }

  if (lastError && isMissingSchemaError(lastError)) {
    return {
      ok: false,
      status: 503,
      error: 'Creator profile tables are not available yet.',
    };
  }

  return {
    ok: false,
    status: 400,
    error: getReadableSupabaseError(
      lastError,
      'Unable to initialize a creator profile for this import.'
    ),
  };
}

async function resolveOrCreateDraftSeries(
  supabase: SupabaseClient,
  creator: Creator,
  bp: FableForgeBlueprintV1
): Promise<
  | { ok: true; series: Series }
  | { ok: false; status: number; error: string }
> {
  const baseSlug = normalizeSeriesSlug(bp.series.slug || bp.series.title);
  const { data: existingRow, error: lookupError } = await supabase
    .from('series')
    .select('*')
    .eq('slug', baseSlug)
    .maybeSingle();

  if (lookupError) {
    if (isMissingSchemaError(lookupError)) {
      return {
        ok: false,
        status: 503,
        error: 'Core series tables are not available yet.',
      };
    }
    return {
      ok: false,
      status: 400,
      error: getReadableSupabaseError(lookupError, 'Unable to check existing series.'),
    };
  }

  let initialSlug = baseSlug;
  if (existingRow) {
    const existingSeries = existingRow as Series;
    if (existingSeries.creator_id === creator.id) {
      return { ok: true, series: existingSeries };
    }
    initialSlug = mintUniqueSlug(baseSlug);
  }

  const baseInsertPayload = {
    creator_id: creator.id,
    title: bp.series.title.slice(0, 120),
    logline: bp.series.logline.slice(0, 320),
    synopsis: bp.series.synopsis ? bp.series.synopsis.slice(0, 4000) : null,
    format_type: bp.series.formatType,
    genre_tags: bp.series.genreTags,
    primary_aspect_ratio: bp.series.primaryAspectRatio,
    cover_poster_url: safeHttpsOrNull(bp.series.coverPosterUrl),
    is_published: false,
  };

  let candidateSlug = initialSlug;
  let lastError: { code?: string | null; message?: string | null; details?: string | null; hint?: string | null } | null = null;

  for (let attempt = 0; attempt <= MAX_SLUG_RETRIES; attempt += 1) {
    const { data: inserted, error: insertError } = await supabase
      .from('series')
      .insert({
        ...baseInsertPayload,
        slug: candidateSlug,
      })
      .select('*')
      .single();

    if (!insertError && inserted) {
      return { ok: true, series: inserted as Series };
    }

    lastError = insertError;
    if (insertError?.code === '23505') {
      candidateSlug = mintUniqueSlug(baseSlug);
      continue;
    }

    break;
  }

  if (lastError && isMissingSchemaError(lastError)) {
    return {
      ok: false,
      status: 503,
      error: 'Core series tables are not available yet.',
    };
  }

  if (lastError?.code === '42501') {
    return {
      ok: false,
      status: 403,
      error: 'Permission denied while creating a draft series.',
    };
  }

  return {
    ok: false,
    status: 400,
    error: getReadableSupabaseError(lastError, 'Unable to create draft series.'),
  };
}

export async function POST(request: NextRequest) {
  const authPrecheck = await requireAuthenticatedRequest();
  if (!authPrecheck.ok) return authPrecheck.response;

  const { user, supabase } = authPrecheck;
  const rate = checkRateLimit(user.id);
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Too many blueprint imports. Please wait a moment and try again.',
      } satisfies BlueprintImportApiResponse,
      {
        status: 429,
        headers: {
          'Retry-After': String(rate.retryAfterSec),
        },
      }
    );
  }

  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number(contentLengthHeader);
    if (Number.isFinite(declaredLength) && declaredLength > BLUEPRINT_MAX_BYTES) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Blueprint payload exceeds the 512 KB size limit.',
        } satisfies BlueprintImportApiResponse,
        { status: 413 }
      );
    }
  }

  let rawBody = '';
  try {
    rawBody = await request.text();
  } catch (err) {
    console.warn('[api/forge/blueprint/import] failed reading body:', err);
    return NextResponse.json(
      { ok: false, error: 'Unable to read request body.' } satisfies BlueprintImportApiResponse,
      { status: 400 }
    );
  }

  if (Buffer.byteLength(rawBody, 'utf8') > BLUEPRINT_MAX_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Blueprint payload exceeds the 512 KB size limit.',
      } satisfies BlueprintImportApiResponse,
      { status: 413 }
    );
  }

  if (!rawBody.trim()) {
    return NextResponse.json(
      {
        ok: false,
        error: 'JSON request body is required.',
      } satisfies BlueprintImportApiResponse,
      { status: 400 }
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody) as unknown;
    if (!isRecord(parsed)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Request body must be a JSON object.',
        } satisfies BlueprintImportApiResponse,
        { status: 400 }
      );
    }
    body = parsed;
  } catch (err) {
    console.warn('[api/forge/blueprint/import] invalid JSON body:', err);
    return NextResponse.json(
      {
        ok: false,
        error: 'Invalid JSON request body.',
      } satisfies BlueprintImportApiResponse,
      { status: 400 }
    );
  }

  const rawText = typeof body.rawText === 'string' ? body.rawText : '';
  if (!rawText.trim()) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Blueprint rawText is required.',
      } satisfies BlueprintImportApiResponse,
      { status: 400 }
    );
  }

  if (Buffer.byteLength(rawText, 'utf8') > BLUEPRINT_MAX_BYTES) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Blueprint payload exceeds the 512 KB size limit.',
      } satisfies BlueprintImportApiResponse,
      { status: 413 }
    );
  }

  const dryRun = body.dryRun === true;
  if (
    body.importMode !== undefined &&
    body.importMode !== 'create_or_upsert_series' &&
    body.importMode !== 'merge_into_active_series'
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Invalid importMode value.',
      } satisfies BlueprintImportApiResponse,
      { status: 400 }
    );
  }
  const importMode: BlueprintImportMode =
    body.importMode === 'merge_into_active_series'
      ? 'merge_into_active_series'
      : 'create_or_upsert_series';

  if (
    body.targetSeriesId !== undefined &&
    body.targetSeriesId !== null &&
    typeof body.targetSeriesId !== 'string'
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: 'targetSeriesId must be a valid UUID string.',
      } satisfies BlueprintImportApiResponse,
      { status: 400 }
    );
  }
  const targetSeriesId =
    typeof body.targetSeriesId === 'string' ? body.targetSeriesId.trim() : '';

  const parsedBlueprint = extractAndParseFableForgeBlueprint(rawText);
  const preflight = previewAndSanitizeBlueprint(parsedBlueprint);

  if (dryRun) {
    const dryRunResponse: BlueprintImportApiResponse = {
      ok: preflight.valid,
      dryRun: true,
      preflight,
      counts: preflight.counts,
      sanitizedFixesApplied: preflight.sanitizedFixesApplied,
      warnings: preflight.warnings,
    };
    return NextResponse.json(dryRunResponse, { status: 200 });
  }

  if (!preflight.valid || !preflight.normalizedBlueprint) {
    const invalidResponse: BlueprintImportApiResponse = {
      ok: false,
      preflight,
      counts: preflight.counts,
      sanitizedFixesApplied: preflight.sanitizedFixesApplied,
      warnings: preflight.warnings,
      error: preflight.errors[0] ?? 'Blueprint validation failed.',
    };
    return NextResponse.json(invalidResponse, { status: 400 });
  }

  const bp = preflight.normalizedBlueprint;
  const warnings: string[] = [...preflight.warnings];
  let migration0015Required = false;

  // Resolve target series & ownership
  let db: SupabaseClient = supabase;
  let targetSeries: Series;
  let importingCreatorId: string | null = null;

  const mergeRequested =
    importMode === 'merge_into_active_series' || targetSeriesId.length > 0;

  if (mergeRequested) {
    if (!targetSeriesId || !UUID_RE.test(targetSeriesId)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'A valid targetSeriesId UUID is required to merge into an active series.',
        } satisfies BlueprintImportApiResponse,
        { status: 400 }
      );
    }

    const auth = await authorizeForgeSeriesAccess(targetSeriesId);
    if (!auth.ok) return auth.response;

    db = auth.db;
    targetSeries = auth.series;
    importingCreatorId = auth.creator?.id ?? null;
  } else {
    const creatorResult = await ensureCreatorForUser(supabase, user);
    if (!creatorResult.ok) {
      return NextResponse.json(
        { ok: false, error: creatorResult.error } satisfies BlueprintImportApiResponse,
        { status: creatorResult.status }
      );
    }
    importingCreatorId = creatorResult.creator.id;

    const seriesResult = await resolveOrCreateDraftSeries(
      supabase,
      creatorResult.creator,
      bp
    );
    if (!seriesResult.ok) {
      return NextResponse.json(
        { ok: false, error: seriesResult.error } satisfies BlueprintImportApiResponse,
        { status: seriesResult.status }
      );
    }
    targetSeries = seriesResult.series;
  }

  const now = new Date().toISOString();

  // (1) Hydrate maker_toolkit_items (strictly under the importing user's session)
  let armoryPersistedCount = 0;
  if (bp.armoryPresets.length > 0) {
    const { data: existingToolkitRows, error: toolkitLookupError } = await supabase
      .from('maker_toolkit_items')
      .select('id, tool_name')
      .eq('user_id', user.id);

    if (toolkitLookupError) {
      if (isMissingSchemaError(toolkitLookupError)) {
        warnings.push(
          'Armory presets were skipped because your workspace toolkit table is not active yet.'
        );
      } else {
        console.warn(
          '[api/forge/blueprint/import] toolkit lookup warning:',
          toolkitLookupError.message
        );
        warnings.push('Armory presets could not be checked against your existing toolkit.');
      }
    } else {
      const toolkitByLowerName = new Map<string, string>();
      for (const row of existingToolkitRows ?? []) {
        if (!isRecord(row)) continue;
        const id = typeof row.id === 'string' ? row.id : '';
        const name = typeof row.tool_name === 'string' ? row.tool_name.trim().toLowerCase() : '';
        if (id && name) {
          toolkitByLowerName.set(name, id);
        }
      }

      for (const preset of bp.armoryPresets) {
        const cleanToolName = preset.toolName.trim().slice(0, 80);
        if (!cleanToolName) continue;
        const lowerName = cleanToolName.toLowerCase();
        const existingId = toolkitByLowerName.get(lowerName);
        const safeUrl = safeHttpsOrNull(preset.externalUrl);
        const sharedFields = {
          creator_id: importingCreatorId,
          tool_name: cleanToolName,
          category: preset.category,
          tool_slug: preset.toolSlug ? preset.toolSlug.slice(0, 80) : null,
          external_url: safeUrl,
          preset_notes: preset.presetNotes ? preset.presetNotes.slice(0, 2000) : null,
          is_pinned: preset.isPinned ?? true,
        };

        if (existingId) {
          const { error: updateErr } = await supabase
            .from('maker_toolkit_items')
            .update(sharedFields)
            .eq('id', existingId)
            .eq('user_id', user.id);

          if (updateErr) {
            if (isMissingSchemaError(updateErr)) {
              warnings.push(
                'Armory presets were skipped because your workspace toolkit table is not active yet.'
              );
              break;
            }
            console.warn(
              '[api/forge/blueprint/import] toolkit update warning:',
              updateErr.message
            );
            warnings.push(`Armory preset "${cleanToolName}" could not be updated.`);
            continue;
          }
          armoryPersistedCount += 1;
        } else {
          const { data: insertedItem, error: insertErr } = await supabase
            .from('maker_toolkit_items')
            .insert({
              user_id: user.id,
              ...sharedFields,
            })
            .select('id, tool_name')
            .single();

          if (insertErr) {
            if (isMissingSchemaError(insertErr)) {
              warnings.push(
                'Armory presets were skipped because your workspace toolkit table is not active yet.'
              );
              break;
            }
            console.warn(
              '[api/forge/blueprint/import] toolkit insert warning:',
              insertErr.message
            );
            warnings.push(`Armory preset "${cleanToolName}" could not be saved.`);
            continue;
          }

          if (isRecord(insertedItem) && typeof insertedItem.id === 'string') {
            toolkitByLowerName.set(lowerName, insertedItem.id);
          }
          armoryPersistedCount += 1;
        }
      }
    }
  }

  // (2) Upsert forge_episode_plans
  const clampedTargetDuration = Math.min(
    3600,
    Math.max(15, Math.round(bp.episodeArc.targetDurationSeconds))
  );

  const { data: upsertedPlan, error: planError } = await db
    .from('forge_episode_plans')
    .upsert(
      {
        series_id: targetSeries.id,
        season_number: bp.episodeArc.seasonNumber,
        episode_number: bp.episodeArc.episodeNumber,
        title: bp.episodeArc.title.slice(0, 160),
        status: bp.episodeArc.status,
        logline_beat: bp.episodeArc.loglineBeat.slice(0, 2000),
        a_plot_beat: bp.episodeArc.aPlotBeat.slice(0, 2000),
        b_plot_beat: bp.episodeArc.bPlotBeat.slice(0, 2000),
        cliffhanger_hook: bp.episodeArc.cliffhangerHook.slice(0, 2000),
        continuity_notes: bp.episodeArc.continuityNotes.slice(0, 4000),
        script_markdown: bp.episodeArc.scriptMarkdown.slice(0, 50000),
        target_duration_seconds: clampedTargetDuration,
        target_aspect_ratio: bp.episodeArc.targetAspectRatio,
        updated_at: now,
      },
      { onConflict: 'series_id,season_number,episode_number' }
    )
    .select('id')
    .single();

  if (planError || !upsertedPlan || typeof (upsertedPlan as { id?: unknown }).id !== 'string') {
    if (planError && isMissingSchemaError(planError)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Episodic Forge tables are not installed yet.',
        } satisfies BlueprintImportApiResponse,
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(planError, 'Unable to save episode plan.'),
      } satisfies BlueprintImportApiResponse,
      { status: 400 }
    );
  }

  const episodePlanId = (upsertedPlan as { id: string }).id;

  // (3) Upsert forge_world_assets (case-insensitive match by asset_type + name)
  const { data: existingAssetsData, error: existingAssetsError } = await db
    .from('forge_world_assets')
    .select('id, asset_type, name, sort_order')
    .eq('series_id', targetSeries.id);

  if (existingAssetsError) {
    if (isMissingSchemaError(existingAssetsError)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Episodic Forge tables are not installed yet.',
        } satisfies BlueprintImportApiResponse,
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(
          existingAssetsError,
          'Unable to load existing World Vault assets.'
        ),
      } satisfies BlueprintImportApiResponse,
      { status: 400 }
    );
  }

  const existingAssetMap = new Map<string, { id: string; sortOrder: number }>();
  let nextSortOrder = 0;

  for (const row of existingAssetsData ?? []) {
    if (!isRecord(row)) continue;
    const id = typeof row.id === 'string' ? row.id : '';
    const assetType = typeof row.asset_type === 'string' ? row.asset_type.trim() : '';
    const name = typeof row.name === 'string' ? row.name.trim().toLowerCase() : '';
    const sortOrder =
      typeof row.sort_order === 'number' && Number.isFinite(row.sort_order)
        ? Math.round(row.sort_order)
        : 0;
    if (id && assetType && name) {
      existingAssetMap.set(`${assetType}::${name}`, { id, sortOrder });
    }
    if (sortOrder >= nextSortOrder) {
      nextSortOrder = sortOrder + 1;
    }
  }

  const keyToUuidMap = new Map<string, string>();
  let persistedAssetCount = 0;

  for (const asset of bp.worldAssets) {
    const cleanName = asset.name.trim().slice(0, 120);
    const lookupKey = `${asset.assetType}::${cleanName.toLowerCase()}`;
    const existingEntry = existingAssetMap.get(lookupKey);
    const sortOrder = existingEntry ? existingEntry.sortOrder : nextSortOrder;
    if (!existingEntry) {
      nextSortOrder += 1;
    }

    const assetPayload = {
      series_id: targetSeries.id,
      creator_id: targetSeries.creator_id,
      asset_type: asset.assetType,
      name: cleanName,
      role_tag: asset.roleTag.slice(0, 120),
      visual_prompt: asset.visualPrompt.slice(0, 4000),
      negative_prompt: asset.negativePrompt.slice(0, 2000),
      seed_lock: asset.seedLock ? asset.seedLock.slice(0, 120) : null,
      model_checkpoint: asset.modelCheckpoint ? asset.modelCheckpoint.slice(0, 120) : null,
      lora_hash: asset.loraHash ? asset.loraHash.slice(0, 300) : null,
      voice_profile: asset.voiceProfile ? asset.voiceProfile.slice(0, 240) : null,
      reference_image_url: safeHttpsOrNull(asset.referenceImageUrl),
      state_variants: sanitizeStateVariantsForWrite(asset.stateVariants),
      camera_lut_rules: asset.cameraLutRules,
      sort_order: sortOrder,
      updated_at: now,
    };

    const assetMutation = existingEntry
      ? await db
          .from('forge_world_assets')
          .update(assetPayload)
          .eq('id', existingEntry.id)
          .eq('series_id', targetSeries.id)
          .select('id')
          .single()
      : await db
          .from('forge_world_assets')
          .insert(assetPayload)
          .select('id')
          .single();

    if (
      assetMutation.error ||
      !assetMutation.data ||
      typeof (assetMutation.data as { id?: unknown }).id !== 'string'
    ) {
      if (assetMutation.error && isMissingSchemaError(assetMutation.error)) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Episodic Forge tables are not installed yet.',
          } satisfies BlueprintImportApiResponse,
          { status: 503 }
        );
      }
      return NextResponse.json(
        {
          ok: false,
          error: getReadableSupabaseError(
            assetMutation.error,
            `Unable to save World Vault asset "${cleanName}".`
          ),
        } satisfies BlueprintImportApiResponse,
        { status: 400 }
      );
    }

    const persistedId = (assetMutation.data as { id: string }).id;
    existingAssetMap.set(lookupKey, { id: persistedId, sortOrder });
    keyToUuidMap.set(asset.key, persistedId);
    keyToUuidMap.set(asset.key.toLowerCase(), persistedId);
    persistedAssetCount += 1;
  }

  // (4) Upsert forge_shot_cards in place by shot_number (preserves forge_shot_takes ON DELETE CASCADE)
  const { data: existingShotsData, error: existingShotsError } = await db
    .from('forge_shot_cards')
    .select('id, shot_number')
    .eq('episode_plan_id', episodePlanId)
    .eq('series_id', targetSeries.id);

  if (existingShotsError) {
    if (isMissingSchemaError(existingShotsError)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Episodic Forge tables are not installed yet.',
        } satisfies BlueprintImportApiResponse,
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: getReadableSupabaseError(
          existingShotsError,
          'Unable to load existing episode shots.'
        ),
      } satisfies BlueprintImportApiResponse,
      { status: 400 }
    );
  }

  const existingShots: Array<{ id: string; shotNumber: number }> = [];
  const existingShotIdByNumber = new Map<number, string>();

  for (const row of existingShotsData ?? []) {
    if (!isRecord(row)) continue;
    const id = typeof row.id === 'string' ? row.id : '';
    const shotNumber = Number(row.shot_number);
    if (id && Number.isInteger(shotNumber) && shotNumber > 0) {
      existingShots.push({ id, shotNumber });
      existingShotIdByNumber.set(shotNumber, id);
    }
  }

  const shotNumberToUuidMap = new Map<number, string>();
  const sortedShots = [...bp.shots].sort((a, b) => a.shotNumber - b.shotNumber);

  if (sortedShots.length > 0) {
    const fullRows = sortedShots.map((shot) => {
      const charAssetIds: string[] = [];
      const seenCharIds = new Set<string>();
      for (const symKey of shot.characterKeys) {
        const uuid =
          keyToUuidMap.get(symKey) ?? keyToUuidMap.get(symKey.toLowerCase());
        if (uuid && !seenCharIds.has(uuid)) {
          seenCharIds.add(uuid);
          charAssetIds.push(uuid);
        }
      }

      const characterStateMap: Record<string, string> = {};
      if (shot.characterStates) {
        for (const [symKey, label] of Object.entries(shot.characterStates)) {
          const uuid =
            keyToUuidMap.get(symKey) ?? keyToUuidMap.get(symKey.toLowerCase());
          const cleanLabel = label.trim().slice(0, 80);
          if (uuid && cleanLabel) {
            characterStateMap[uuid] = cleanLabel;
          }
        }
      }

      const firstCharUuid = charAssetIds[0];
      const wardrobeVariantLabel =
        shot.wardrobeVariantLabel?.trim().slice(0, 80) ||
        (firstCharUuid ? characterStateMap[firstCharUuid] ?? null : null);

      const locationAssetId = shot.locationKey
        ? keyToUuidMap.get(shot.locationKey) ??
          keyToUuidMap.get(shot.locationKey.toLowerCase()) ??
          null
        : null;
      const lensAssetId = shot.lensKey
        ? keyToUuidMap.get(shot.lensKey) ??
          keyToUuidMap.get(shot.lensKey.toLowerCase()) ??
          null
        : null;

      const clampedDuration = Number(
        Math.min(120, Math.max(0.5, shot.durationSeconds)).toFixed(1)
      );

      const reusedId = existingShotIdByNumber.get(shot.shotNumber) ?? randomUUID();

      return {
        id: reusedId,
        episode_plan_id: episodePlanId,
        series_id: targetSeries.id,
        shot_number: shot.shotNumber,
        scene_slugline: shot.sceneSlugline.slice(0, 200),
        shot_type: shot.shotType,
        camera_motion: shot.cameraMotion,
        aspect_ratio: shot.aspectRatio,
        duration_seconds: clampedDuration,
        target_model: shot.targetModel.slice(0, 80) || 'Veo',
        visual_prompt: shot.visualPrompt.slice(0, 4000),
        negative_prompt: shot.negativePrompt.slice(0, 2000),
        seed_used: shot.seedUsed ? shot.seedUsed.slice(0, 120) : null,
        sampler_cfg: shot.samplerCfg ? shot.samplerCfg.slice(0, 120) : null,
        dialogue_line: shot.dialogueLine.slice(0, 2000),
        speaker_name: shot.speakerName.slice(0, 80),
        sfx_ambient_note: shot.sfxAmbientNote.slice(0, 500),
        first_frame_url: safeHttpsOrNull(shot.firstFrameUrl),
        last_frame_url: safeHttpsOrNull(shot.lastFrameUrl),
        links_from_prev_end_frame: Boolean(shot.linksFromPrevEndFrame),
        character_asset_ids: charAssetIds,
        wardrobe_variant_label: wardrobeVariantLabel,
        character_state_map: characterStateMap,
        dialogue_delivery_mode: shot.dialogueDeliveryMode,
        prompt_density_mode: shot.promptDensityMode,
        location_asset_id: locationAssetId,
        lens_asset_id: lensAssetId,
        human_craft_note: shot.humanCraftNote.slice(0, 1000),
        render_status: shot.renderStatus,
        updated_at: now,
      };
    });

    let { data: persistedShots, error: shotError } = await db
      .from('forge_shot_cards')
      .upsert(fullRows, { onConflict: 'id' })
      .select('id, shot_number');

    if (shotError && isMissingColumnError(shotError)) {
      migration0015Required = true;
      const fallbackRows = fullRows.map((row) => {
        const {
          character_state_map: _csm,
          dialogue_delivery_mode: deliveryMode,
          prompt_density_mode: _pdm,
          human_craft_note: craftNote,
          ...rest
        } = row;
        void _csm;
        void _pdm;
        return {
          ...rest,
          human_craft_note: foldDeliveryCueIntoCraftNote(craftNote, deliveryMode),
        };
      });

      const retryRes = await db
        .from('forge_shot_cards')
        .upsert(fallbackRows, { onConflict: 'id' })
        .select('id, shot_number');
      persistedShots = retryRes.data;
      shotError = retryRes.error;

      if (!shotError) {
        warnings.push(
          'Per-character state maps and vocal delivery columns are not active yet; telepathy and voiceover cues were preserved inside each shot craft note.'
        );
      }
    }

    if (shotError) {
      if (isMissingSchemaError(shotError)) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Episodic Forge tables are not installed yet.',
          } satisfies BlueprintImportApiResponse,
          { status: 503 }
        );
      }
      return NextResponse.json(
        {
          ok: false,
          error: getReadableSupabaseError(shotError, 'Unable to save blueprint shots.'),
        } satisfies BlueprintImportApiResponse,
        { status: 400 }
      );
    }

    for (const row of persistedShots ?? []) {
      if (!isRecord(row)) continue;
      const id = typeof row.id === 'string' ? row.id : '';
      const shotNumber = Number(row.shot_number);
      if (id && Number.isInteger(shotNumber) && shotNumber > 0) {
        shotNumberToUuidMap.set(shotNumber, id);
      }
    }

    const incomingShotNumbers = new Set(fullRows.map((row) => row.shot_number));
    const staleShotIds = existingShots
      .filter((row) => !incomingShotNumbers.has(row.shotNumber))
      .map((row) => row.id);

    if (staleShotIds.length > 0) {
      const explicitKeys = await collectSeriesR2KeysBeforeDelete({
        db,
        seriesId: targetSeries.id,
        shotIds: staleShotIds,
      });

      const { error: pruneError } = await db
        .from('forge_shot_cards')
        .delete()
        .in('id', staleShotIds)
        .eq('episode_plan_id', episodePlanId)
        .eq('series_id', targetSeries.id);

      if (pruneError) {
        console.warn(
          '[api/forge/blueprint/import] stale shot prune warning:',
          pruneError.message
        );
        warnings.push('Some older shots outside this blueprint range could not be removed.');
      } else {
        try {
          await purgeR2KeysAndDrainOutbox({
            supabaseAdmin: createAdminClient(),
            db,
            explicitKeys,
            seriesId: targetSeries.id,
          });
        } catch (err) {
          console.warn(
            '[api/forge/blueprint/import] stale shot R2 purge warning:',
            redactSecrets(err instanceof Error ? err.message : 'R2 purge failed')
          );
        }
      }
    }
  } else if (existingShots.length > 0) {
    warnings.push(
      'This blueprint did not include shots, so existing episode shots were kept intact.'
    );
    for (const existingShot of existingShots) {
      shotNumberToUuidMap.set(existingShot.shotNumber, existingShot.id);
    }
  }

  // (5) Upsert forge_finishing_profiles (preserving existing Keyframe Canvas annotations by shot UUID)
  if (bp.finishing) {
    const existingAnnotationsByShotId = new Map<
      string,
      ShotEditDecision['canvasAnnotations']
    >();
    const { data: existingFinishingRow, error: existingFinishingError } = await db
      .from('forge_finishing_profiles')
      .select('shot_edit_decisions')
      .eq('series_id', targetSeries.id)
      .eq('episode_plan_id', episodePlanId)
      .maybeSingle();

    if (
      !existingFinishingError &&
      existingFinishingRow &&
      isRecord(existingFinishingRow.shot_edit_decisions)
    ) {
      for (const [existingShotId, existingDecision] of Object.entries(
        existingFinishingRow.shot_edit_decisions
      )) {
        if (
          isRecord(existingDecision) &&
          Array.isArray(existingDecision.canvasAnnotations)
        ) {
          existingAnnotationsByShotId.set(
            existingShotId,
            existingDecision.canvasAnnotations as ShotEditDecision['canvasAnnotations']
          );
        }
      }
    }

    const shotEditDecisions: Record<string, ShotEditDecision> = {};
    for (const decision of bp.finishing.shotEditDecisions) {
      const shotUuid = shotNumberToUuidMap.get(decision.shotNumber);
      if (!shotUuid || !UUID_RE.test(shotUuid)) continue;
      shotEditDecisions[shotUuid] = {
        shotCardId: shotUuid,
        trimInSeconds: decision.trimInSeconds,
        trimOutSeconds: decision.trimOutSeconds,
        jlAudioOffsetSeconds: decision.jlAudioOffsetSeconds,
        transition: decision.transition,
        canvasAnnotations: existingAnnotationsByShotId.get(shotUuid) ?? [],
      };
    }

    const { error: finishingError } = await db
      .from('forge_finishing_profiles')
      .upsert(
        {
          series_id: targetSeries.id,
          episode_plan_id: episodePlanId,
          fps: bp.finishing.fps,
          look_preset_slug: bp.finishing.lookPresetSlug,
          lut_parameters: bp.finishing.lutParameters,
          room_tone_preset: bp.finishing.roomTonePreset,
          room_tone_url: safeHttpsOrNull(bp.finishing.roomToneUrl),
          leitmotif_notes: bp.finishing.leitmotifNotes.slice(0, 2000),
          shot_edit_decisions: shotEditDecisions,
          updated_at: now,
        },
        { onConflict: 'series_id,episode_plan_id' }
      );

    if (finishingError) {
      if (isMissingSchemaError(finishingError)) {
        warnings.push(
          'Finishing profile settings were skipped because the Finishing Suite table is not active yet.'
        );
      } else {
        console.warn(
          '[api/forge/blueprint/import] finishing profile upsert warning:',
          finishingError.message
        );
        warnings.push('Finishing profile settings could not be saved.');
      }
    }
  }

  revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES]);

  const counts: BlueprintPreflightCounts = {
    armoryPresets: armoryPersistedCount,
    worldAssets: persistedAssetCount,
    shots: shotNumberToUuidMap.size,
    estimatedDurationSeconds: preflight.counts.estimatedDurationSeconds,
  };

  const successResponse: BlueprintImportApiResponse = {
    ok: true,
    seriesId: targetSeries.id,
    seriesSlug: targetSeries.slug,
    series: toSeriesSnapshot(targetSeries),
    episodePlanId,
    seasonNumber: bp.episodeArc.seasonNumber,
    episodeNumber: bp.episodeArc.episodeNumber,
    counts,
    sanitizedFixesApplied: preflight.sanitizedFixesApplied,
    warnings,
    migration0015Required,
  };

  return NextResponse.json(successResponse, { status: 200 });
}
