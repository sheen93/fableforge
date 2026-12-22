import { revalidatePath } from 'next/cache';
import { NextResponse } from 'next/server';
import { resolveCanonicalOrigin } from '@/lib/auth/admin-guard';
import { logStaffAudit, requireStaffCapability } from '@/lib/auth/staff-rbac';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import type { MakerLevel, ProfileClass } from '@/lib/constants/classes';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import {
  getEpisodeThumbnailUrl,
  isSafeExternalHttpUrl,
  parseVideoUrl,
  sanitizeHandle,
  slugifyTitle,
  type ParsedVideoSource,
} from '@/lib/video/providers';
import type {
  AspectRatio,
  CharacterSheetItem,
  CreatorTier,
  GenerationStackItem,
  HumanAuthorshipLog,
  PromptLedgerItem,
  SeriesAspectRatio,
  SeriesFormat,
} from '@/lib/types/database.types';
import type {
  ApiErrorResponse,
  ConciergeCreatorDraft,
  ConciergeIngestPayload,
  ConciergeIngestResponse,
} from '@/lib/types/phase1-admin-claim.types';

type ExtendedConciergeCreator = ConciergeCreatorDraft & {
  profile_class?: ProfileClass;
  maker_level?: MakerLevel;
  maker_badge_active?: boolean;
};

type ExtendedConciergePayload = Omit<ConciergeIngestPayload, 'creator'> & {
  creator: ExtendedConciergeCreator;
};

const HANDLE_REGEX = /^[a-z0-9_]{2,32}$/;
const SLUG_REGEX = /^[a-z0-9-]{3,80}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_TIERS = new Set<CreatorTier>(['free', 'founding_15', 'pro_auteur', 'studio']);
const VALID_PROFILE_CLASSES = new Set<ProfileClass>(['collector', 'patron', 'maker']);
const VALID_FORMATS = new Set<SeriesFormat>(['serialized', 'anthology', 'character_hub']);
const VALID_SERIES_RATIOS = new Set<SeriesAspectRatio>([
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
  'mixed',
]);
const VALID_EPISODE_RATIOS = new Set<AspectRatio>(['16:9', '2.35:1', '4:3', '9:16', '1:1']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function jsonError(status: number, error: string, code: string) {
  return NextResponse.json<ApiErrorResponse>({ ok: false, error, code }, { status });
}

function cleanOptionalString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeXHandle(value: unknown): string | null {
  const raw = cleanOptionalString(value);
  if (!raw) return null;
  const cleaned = raw.replace(/^@+/, '').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 64) : null;
}

function normalizeRedditHandle(value: unknown): string | null {
  const raw = cleanOptionalString(value);
  if (!raw) return null;
  const cleaned = raw.replace(/^\/?u\//i, '').replace(/^@+/, '').trim();
  return cleaned.length > 0 ? cleaned.slice(0, 64) : null;
}

function parseConciergeVideoUrl(rawUrl: string): ParsedVideoSource | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  if (/\.(mp4|mov|webm|mkv|avi)(?:[?#].*)?$/i.test(trimmed)) {
    return null;
  }

  const parsedStandard = parseVideoUrl(trimmed);
  if (parsedStandard) {
    return parsedStandard;
  }

  if (trimmed.toLowerCase().startsWith('bunny:')) {
    const externalId = trimmed.slice('bunny:'.length).trim().replace(/^\/+|\/+$/g, '');
    if (/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(externalId)) {
      return { provider: 'bunny_stream', externalId };
    }
    return null;
  }

  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsedUrl = new URL(candidate);
    const host = parsedUrl.hostname.replace(/^www\./i, '').toLowerCase();
    const segments = parsedUrl.pathname.split('/').filter(Boolean);
    if (
      host === 'iframe.mediadelivery.net' &&
      (segments[0] === 'embed' || segments[0] === 'play') &&
      segments[1] &&
      segments[2]
    ) {
      return {
        provider: 'bunny_stream',
        externalId: `${segments[1]}/${segments[2]}`,
      };
    }
  } catch (err) {
    console.warn('[api/admin/concierge] Bunny URL parse fallback failed:', err);
  }

  return null;
}

export async function POST(request: Request) {
  const guard = await requireStaffCapability('guild:concierge_create');
  if (!guard.ok) {
    return jsonError(guard.status, guard.message, guard.code);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch (err) {
    console.warn('[api/admin/concierge POST] Invalid JSON body:', err);
    return jsonError(400, 'Invalid JSON request body.', 'invalid_json');
  }

  if (!isRecord(rawBody)) {
    return jsonError(400, 'Request payload must be a JSON object.', 'invalid_payload');
  }

  const payload = rawBody as Partial<ExtendedConciergePayload>;
  if (!isRecord(payload.creator) || !isRecord(payload.series) || !Array.isArray(payload.episodes)) {
    return jsonError(
      400,
      'Payload must include creator, series, and at least one episode.',
      'invalid_payload_structure'
    );
  }

  const { adminClient } = guard;
  const canonicalOrigin = resolveCanonicalOrigin(request.headers);

  /* ---------------------------------------------------------------------- */
  /* 1. Validate Creator Draft                                              */
  /* ---------------------------------------------------------------------- */
  const creatorMode = payload.creator.mode === 'existing' ? 'existing' : 'new';
  let targetCreatorId: string | null = null;
  let targetCreatorHandle = '';
  let targetCreatorIsClaimed = false;
  let creatorProfileClass: ProfileClass = 'maker';
  let creatorMakerLevel: MakerLevel = 2;
  let creatorMakerBadgeActive = true;

  let newCreatorInsert: {
    auth_user_id: null;
    handle: string;
    display_name: string;
    bio: string | null;
    avatar_url: string | null;
    tier: CreatorTier;
    x_handle: string | null;
    reddit_handle: string | null;
    youtube_channel_url: string | null;
    is_claimed: false;
  } | null = null;

  if (creatorMode === 'existing') {
    const existingId = cleanOptionalString(payload.creator.existingCreatorId);
    if (!existingId) {
      return jsonError(
        400,
        'Select an existing creator when using Existing Creator mode.',
        'missing_existing_creator_id'
      );
    }

    if (!UUID_REGEX.test(existingId)) {
      return jsonError(
        400,
        'Selected existing creator id must be a valid UUID.',
        'invalid_existing_creator_id'
      );
    }

    const { data: existingCreator, error: existingErr } = await adminClient
      .from('creators')
      .select('id, handle, display_name, is_claimed, tier')
      .eq('id', existingId)
      .maybeSingle();

    if (existingErr) {
      console.error('[api/admin/concierge POST] Existing creator lookup failed:', existingErr);
      return jsonError(
        500,
        getReadableSupabaseError(existingErr, 'Failed to look up existing creator.'),
        'creator_lookup_failed'
      );
    }

    if (!existingCreator) {
      return jsonError(404, 'Selected existing creator record was not found.', 'creator_not_found');
    }

    targetCreatorId = existingCreator.id;
    targetCreatorHandle = existingCreator.handle;
    targetCreatorIsClaimed = Boolean(existingCreator.is_claimed);
  } else {
    const handle = sanitizeHandle(typeof payload.creator.handle === 'string' ? payload.creator.handle : '');
    if (!HANDLE_REGEX.test(handle)) {
      return jsonError(
        400,
        'Creator handle must be 2–32 lowercase characters using letters, numbers, and underscores.',
        'invalid_handle'
      );
    }

    const displayName =
      typeof payload.creator.display_name === 'string' ? payload.creator.display_name.trim() : '';
    if (displayName.length < 2 || displayName.length > 80) {
      return jsonError(
        400,
        'Creator display name must be between 2 and 80 characters.',
        'invalid_display_name'
      );
    }

    const tierRaw = payload.creator.tier;
    if (typeof tierRaw !== 'string' || !VALID_TIERS.has(tierRaw as CreatorTier)) {
      return jsonError(400, 'Invalid creator tier selected.', 'invalid_tier');
    }

    const rawProfileClass = payload.creator.profile_class;
    if (rawProfileClass !== undefined) {
      if (
        typeof rawProfileClass !== 'string' ||
        !VALID_PROFILE_CLASSES.has(rawProfileClass as ProfileClass)
      ) {
        return jsonError(
          400,
          'Creator profile_class must be collector, patron, or maker.',
          'invalid_profile_class'
        );
      }
      creatorProfileClass = rawProfileClass as ProfileClass;
    } else {
      creatorProfileClass = 'maker';
    }

    const rawMakerLevel = payload.creator.maker_level;
    if (rawMakerLevel !== undefined) {
      if (
        typeof rawMakerLevel !== 'number' ||
        !Number.isInteger(rawMakerLevel) ||
        rawMakerLevel < 1 ||
        rawMakerLevel > 5
      ) {
        return jsonError(
          400,
          'Creator maker_level must be an integer between 1 and 5.',
          'invalid_maker_level'
        );
      }
      creatorMakerLevel = rawMakerLevel as MakerLevel;
    } else {
      creatorMakerLevel = creatorProfileClass === 'maker' ? 2 : 1;
    }

    const rawBadgeActive = payload.creator.maker_badge_active;
    if (rawBadgeActive !== undefined && typeof rawBadgeActive !== 'boolean') {
      return jsonError(
        400,
        'Creator maker_badge_active must be a boolean.',
        'invalid_maker_badge_active'
      );
    }
    creatorMakerBadgeActive =
      creatorProfileClass === 'maker'
        ? typeof rawBadgeActive === 'boolean'
          ? rawBadgeActive
          : creatorMakerLevel >= 2
        : false;

    const rawAvatar = cleanOptionalString(payload.creator.avatar_url);
    if (rawAvatar && !isSafeExternalHttpUrl(rawAvatar)) {
      return jsonError(
        400,
        'Creator avatar URL must begin with http:// or https://.',
        'invalid_avatar_url'
      );
    }

    const rawYoutube = cleanOptionalString(payload.creator.youtube_channel_url);
    if (rawYoutube && !isSafeExternalHttpUrl(rawYoutube)) {
      return jsonError(
        400,
        'YouTube channel URL must begin with http:// or https://.',
        'invalid_youtube_url'
      );
    }

    newCreatorInsert = {
      auth_user_id: null,
      handle,
      display_name: displayName,
      bio: cleanOptionalString(payload.creator.bio),
      avatar_url: rawAvatar,
      tier: tierRaw as CreatorTier,
      x_handle: normalizeXHandle(payload.creator.x_handle),
      reddit_handle: normalizeRedditHandle(payload.creator.reddit_handle),
      youtube_channel_url: rawYoutube,
      is_claimed: false,
    };
    targetCreatorHandle = handle;
  }

  /* ---------------------------------------------------------------------- */
  /* 2. Validate Series Draft                                               */
  /* ---------------------------------------------------------------------- */
  const seriesTitle =
    typeof payload.series.title === 'string' ? payload.series.title.trim() : '';
  if (seriesTitle.length < 2 || seriesTitle.length > 120) {
    return jsonError(
      400,
      'Series title must be between 2 and 120 characters.',
      'invalid_series_title'
    );
  }

  const rawSlugSource =
    typeof payload.series.slug === 'string' && payload.series.slug.trim().length > 0
      ? payload.series.slug.trim()
      : seriesTitle;
  const seriesSlug = slugifyTitle(rawSlugSource);
  if (!SLUG_REGEX.test(seriesSlug)) {
    return jsonError(
      400,
      'Series slug must be 3–80 lowercase letters, numbers, or hyphens.',
      'invalid_series_slug'
    );
  }

  const seriesLogline =
    typeof payload.series.logline === 'string' ? payload.series.logline.trim() : '';
  if (seriesLogline.length < 5 || seriesLogline.length > 400) {
    return jsonError(
      400,
      'Series logline must be between 5 and 400 characters.',
      'invalid_logline'
    );
  }

  const formatTypeRaw = payload.series.format_type;
  if (typeof formatTypeRaw !== 'string' || !VALID_FORMATS.has(formatTypeRaw as SeriesFormat)) {
    return jsonError(400, 'Invalid series format type.', 'invalid_format_type');
  }

  const primaryRatioRaw = payload.series.primary_aspect_ratio;
  if (
    typeof primaryRatioRaw !== 'string' ||
    !VALID_SERIES_RATIOS.has(primaryRatioRaw as SeriesAspectRatio)
  ) {
    return jsonError(400, 'Invalid series primary aspect ratio.', 'invalid_aspect_ratio');
  }

  const rawGenreTags = Array.isArray(payload.series.genre_tags) ? payload.series.genre_tags : [];
  const genreTagSet = new Set<string>();
  for (const tag of rawGenreTags) {
    if (typeof tag === 'string') {
      const cleaned = tag.trim().slice(0, 40);
      if (cleaned.length > 0) {
        genreTagSet.add(cleaned);
      }
    }
  }
  const genreTags = Array.from(genreTagSet);
  if (genreTags.length === 0) {
    return jsonError(
      400,
      'Select at least one genre tag so the series appears in discovery streams.',
      'missing_genre_tags'
    );
  }

  const rawPosterUrl = cleanOptionalString(payload.series.poster_url);
  if (rawPosterUrl && !isSafeExternalHttpUrl(rawPosterUrl)) {
    return jsonError(
      400,
      'Series poster URL must begin with http:// or https://.',
      'invalid_poster_url'
    );
  }

  const isPublished = typeof payload.series.is_published === 'boolean' ? payload.series.is_published : true;
  const isFeatured = typeof payload.series.is_featured === 'boolean' ? payload.series.is_featured : false;

  /* ---------------------------------------------------------------------- */
  /* 3. Validate Episodes Queue ($0/mo Zero-Storage Enforcement)            */
  /* ---------------------------------------------------------------------- */
  if (payload.episodes.length === 0) {
    return jsonError(
      400,
      'Add at least one external video episode (YouTube, Vimeo, or Bunny Stream).',
      'episodes_required'
    );
  }

  const seenEpisodeKeys = new Set<string>();
  const preparedEpisodes: Array<{
    season_number: number;
    episode_number: number;
    title: string;
    summary: string | null;
    video_provider: 'youtube' | 'vimeo' | 'bunny_stream';
    video_external_id: string;
    aspect_ratio: AspectRatio;
    duration_seconds: number;
    thumbnail_url: string | null;
    ai_disclosure_label: boolean;
  }> = [];

  for (let i = 0; i < payload.episodes.length; i += 1) {
    const rawEp = payload.episodes[i];
    if (!isRecord(rawEp)) {
      return jsonError(400, `Episode #${i + 1} must be an object.`, 'invalid_episode_item');
    }

    const seasonNumber = Number(rawEp.season_number ?? 1);
    const episodeNumber = Number(rawEp.episode_number ?? i + 1);
    if (
      !Number.isInteger(seasonNumber) ||
      seasonNumber < 1 ||
      !Number.isInteger(episodeNumber) ||
      episodeNumber < 1
    ) {
      return jsonError(
        400,
        `Episode #${i + 1} season and episode numbers must be positive integers.`,
        'invalid_episode_numbering'
      );
    }

    const pairKey = `${seasonNumber}:${episodeNumber}`;
    if (seenEpisodeKeys.has(pairKey)) {
      return jsonError(
        400,
        `Duplicate episode number S${seasonNumber}E${episodeNumber} in request. Every episode must have a unique season/episode pair.`,
        'duplicate_episode_number'
      );
    }
    seenEpisodeKeys.add(pairKey);

    const epTitle = typeof rawEp.title === 'string' ? rawEp.title.trim() : '';
    if (!epTitle) {
      return jsonError(400, `Episode #${i + 1} title is required.`, 'invalid_episode_title');
    }

    const rawVideoUrl = typeof rawEp.video_url === 'string' ? rawEp.video_url.trim() : '';
    const parsedVideo = parseConciergeVideoUrl(rawVideoUrl);
    if (!parsedVideo) {
      return jsonError(
        400,
        `Episode #${i + 1} ("${epTitle}") must use a valid YouTube, Vimeo, or Bunny Stream embed URL (zero raw video files).`,
        'invalid_video_url'
      );
    }

    const epRatioRaw = rawEp.aspect_ratio;
    const epAspectRatio: AspectRatio =
      typeof epRatioRaw === 'string' && VALID_EPISODE_RATIOS.has(epRatioRaw as AspectRatio)
        ? (epRatioRaw as AspectRatio)
        : parsedVideo.suggestedAspectRatio ??
          (primaryRatioRaw !== 'mixed' ? (primaryRatioRaw as AspectRatio) : '16:9');

    let durationSeconds = 120;
    if (rawEp.duration_seconds !== undefined && rawEp.duration_seconds !== null) {
      const parsedDuration = Number(rawEp.duration_seconds);
      if (!Number.isFinite(parsedDuration) || parsedDuration <= 0) {
        return jsonError(
          400,
          `Episode #${i + 1} duration must be a positive number of seconds.`,
          'invalid_episode_duration'
        );
      }
      durationSeconds = Math.round(parsedDuration);
    }

    const customThumb = cleanOptionalString(rawEp.thumbnail_url);
    if (customThumb && !isSafeExternalHttpUrl(customThumb)) {
      return jsonError(
        400,
        `Episode #${i + 1} thumbnail URL must begin with http:// or https://.`,
        'invalid_thumbnail_url'
      );
    }

    const resolvedThumb = getEpisodeThumbnailUrl({
      thumbnail_url: customThumb,
      video_provider: parsedVideo.provider,
      video_external_id: parsedVideo.externalId,
    });

    preparedEpisodes.push({
      season_number: seasonNumber,
      episode_number: episodeNumber,
      title: epTitle,
      summary: cleanOptionalString(rawEp.synopsis),
      video_provider: parsedVideo.provider,
      video_external_id: parsedVideo.externalId,
      aspect_ratio: epAspectRatio,
      duration_seconds: durationSeconds,
      thumbnail_url: resolvedThumb,
      ai_disclosure_label: true,
    });
  }

  /* ---------------------------------------------------------------------- */
  /* 4. Sanitize Show Bible Draft                                           */
  /* ---------------------------------------------------------------------- */
  const rawShowBible: Record<string, unknown> = isRecord(payload.showBible)
    ? (payload.showBible as unknown as Record<string, unknown>)
    : {};

  const generationStack: GenerationStackItem[] = Array.isArray(rawShowBible.generation_stack)
    ? rawShowBible.generation_stack
        .filter(isRecord)
        .map((item) => ({
          category: cleanOptionalString(item.category) ?? 'AI Pipeline',
          tool_slug: cleanOptionalString(item.tool_slug) ?? '',
          tool_name: cleanOptionalString(item.tool_name) ?? '',
          notes: cleanOptionalString(item.notes) ?? undefined,
        }))
        .filter((item) => item.tool_slug.length > 0 && item.tool_name.length > 0)
    : [];

  const characterSheets: CharacterSheetItem[] = [];
  if (Array.isArray(rawShowBible.character_sheets)) {
    for (let idx = 0; idx < rawShowBible.character_sheets.length; idx += 1) {
      const item = rawShowBible.character_sheets[idx];
      if (!isRecord(item)) continue;
      const name = cleanOptionalString(item.name);
      if (!name) continue;

      const loraUrl = cleanOptionalString(item.lora_url);
      if (loraUrl && !isSafeExternalHttpUrl(loraUrl)) {
        return jsonError(
          400,
          `Character "${name}" LoRA URL must begin with http:// or https://.`,
          'invalid_character_lora_url'
        );
      }

      const turnaroundImg = cleanOptionalString(item.turnaround_img);
      if (turnaroundImg && !isSafeExternalHttpUrl(turnaroundImg)) {
        return jsonError(
          400,
          `Character "${name}" reference image URL must begin with http:// or https://.`,
          'invalid_character_image_url'
        );
      }

      characterSheets.push({
        name,
        seed: cleanOptionalString(item.seed) ?? '',
        sref_code: cleanOptionalString(item.sref_code) ?? undefined,
        lora_url: loraUrl ?? undefined,
        turnaround_img: turnaroundImg ?? undefined,
      });
    }
  }

  const promptLedger: PromptLedgerItem[] = Array.isArray(rawShowBible.prompt_ledger)
    ? rawShowBible.prompt_ledger
        .filter(isRecord)
        .map((item) => {
          const cfgNum =
            typeof item.cfg === 'number' && Number.isFinite(item.cfg)
              ? item.cfg
              : typeof item.cfg === 'string' && item.cfg.trim()
                ? Number.parseFloat(item.cfg)
                : Number.NaN;
          return {
            shot_timestamp: cleanOptionalString(item.shot_timestamp) ?? '00:00',
            positive_prompt: cleanOptionalString(item.positive_prompt) ?? '',
            negative_prompt: cleanOptionalString(item.negative_prompt) ?? undefined,
            sampler: cleanOptionalString(item.sampler) ?? undefined,
            cfg: Number.isFinite(cfgNum) ? cfgNum : undefined,
          };
        })
        .filter((item) => item.positive_prompt.length > 0)
    : [];

  const rawAuthLog: Record<string, unknown> = isRecord(rawShowBible.human_authorship_log)
    ? rawShowBible.human_authorship_log
    : {};

  const parsedHours =
    typeof rawAuthLog.manual_inpainting_hours === 'number' &&
    Number.isFinite(rawAuthLog.manual_inpainting_hours)
      ? Math.max(0, rawAuthLog.manual_inpainting_hours)
      : typeof rawAuthLog.manual_inpainting_hours === 'string' &&
          rawAuthLog.manual_inpainting_hours.trim()
        ? Math.max(0, Number.parseFloat(rawAuthLog.manual_inpainting_hours))
        : Number.NaN;

  const humanAuthorshipLog: HumanAuthorshipLog = {
    script_author: cleanOptionalString(rawAuthLog.script_author) ?? undefined,
    manual_inpainting_hours: Number.isFinite(parsedHours) ? parsedHours : undefined,
    nle_editor: cleanOptionalString(rawAuthLog.nle_editor) ?? undefined,
    compositing_notes:
      cleanOptionalString(rawAuthLog.compositing_notes) ??
      cleanOptionalString(rawAuthLog.editorial_statement) ??
      undefined,
    voice_provenance:
      cleanOptionalString(rawAuthLog.voice_provenance) ??
      cleanOptionalString(rawAuthLog.voice_direction) ??
      undefined,
  };

  /* ---------------------------------------------------------------------- */
  /* 5. Collision Pre-Checks (Prevent Partial Writes)                       */
  /* ---------------------------------------------------------------------- */
  if (newCreatorInsert) {
    const { data: handleConflict, error: handleCheckErr } = await adminClient
      .from('creators')
      .select('id')
      .eq('handle', newCreatorInsert.handle)
      .maybeSingle();

    if (handleCheckErr) {
      console.error('[api/admin/concierge POST] Handle pre-check failed:', handleCheckErr);
      return jsonError(
        500,
        getReadableSupabaseError(handleCheckErr, 'Unable to verify creator handle uniqueness.'),
        'handle_check_failed'
      );
    }

    if (handleConflict) {
      return jsonError(
        409,
        `Creator handle "@${newCreatorInsert.handle}" already exists. Switch to "Existing Creator" mode or choose a different handle.`,
        'handle_conflict'
      );
    }
  }

  const { data: slugConflict, error: slugCheckErr } = await adminClient
    .from('series')
    .select('id')
    .eq('slug', seriesSlug)
    .maybeSingle();

  if (slugCheckErr) {
    console.error('[api/admin/concierge POST] Slug pre-check failed:', slugCheckErr);
    return jsonError(
      500,
      getReadableSupabaseError(slugCheckErr, 'Unable to verify series slug uniqueness.'),
      'slug_check_failed'
    );
  }

  if (slugConflict) {
    return jsonError(
      409,
      `Series slug "${seriesSlug}" already exists. Edit the series slug to avoid a collision.`,
      'slug_conflict'
    );
  }

  /* ---------------------------------------------------------------------- */
  /* 6. Sequential Inserts with Compensating Rollback                       */
  /* ---------------------------------------------------------------------- */
  let createdNewCreatorId: string | null = null;
  let createdSeriesId: string | null = null;

  const rollbackCreatedRows = async () => {
    if (createdSeriesId) {
      const { error: delSeriesErr } = await adminClient
        .from('series')
        .delete()
        .eq('id', createdSeriesId);
      if (delSeriesErr) {
        console.error('[api/admin/concierge POST] Rollback delete series failed:', delSeriesErr);
      }
    }
    if (createdNewCreatorId) {
      const { error: delCreatorErr } = await adminClient
        .from('creators')
        .delete()
        .eq('id', createdNewCreatorId);
      if (delCreatorErr) {
        console.error('[api/admin/concierge POST] Rollback delete creator failed:', delCreatorErr);
      }
    }
  };

  if (newCreatorInsert) {
    const uscoFlag = Boolean(payload.creator.usco_verified);
    let creatorResult = await adminClient
      .from('creators')
      .insert({
        ...newCreatorInsert,
        is_concierge_seeded: true,
        usco_verified: uscoFlag,
        profile_class: creatorProfileClass,
        maker_level: creatorMakerLevel,
        maker_badge_active: creatorMakerBadgeActive,
      })
      .select('id, handle, is_claimed')
      .single();

    if (creatorResult.error && isMissingSchemaError(creatorResult.error)) {
      creatorResult = await adminClient
        .from('creators')
        .insert({
          ...newCreatorInsert,
          profile_class: creatorProfileClass,
          maker_level: creatorMakerLevel,
          maker_badge_active: creatorMakerBadgeActive,
        })
        .select('id, handle, is_claimed')
        .single();
    }

    if (creatorResult.error && isMissingSchemaError(creatorResult.error)) {
      creatorResult = await adminClient
        .from('creators')
        .insert(newCreatorInsert)
        .select('id, handle, is_claimed')
        .single();
    }

    if (creatorResult.error || !creatorResult.data) {
      const status = creatorResult.error?.code === '23505' ? 409 : 400;
      return jsonError(
        status,
        getReadableSupabaseError(creatorResult.error, 'Unable to create concierge creator.'),
        status === 409 ? 'handle_conflict' : 'creator_insert_failed'
      );
    }

    createdNewCreatorId = creatorResult.data.id;
    targetCreatorId = creatorResult.data.id;
    targetCreatorHandle = creatorResult.data.handle;
    targetCreatorIsClaimed = Boolean(creatorResult.data.is_claimed);
  }

  if (!targetCreatorId) {
    return jsonError(500, 'Target creator ID could not be resolved.', 'creator_resolution_failed');
  }

  const hasHumanProvenance = Boolean(
    humanAuthorshipLog.script_author ||
      humanAuthorshipLog.nle_editor ||
      humanAuthorshipLog.compositing_notes ||
      humanAuthorshipLog.voice_provenance
  );
  const uscoVerified = Boolean(payload.creator.usco_verified) || hasHumanProvenance;

  const { data: insertedSeries, error: seriesInsertErr } = await adminClient
    .from('series')
    .insert({
      creator_id: targetCreatorId,
      slug: seriesSlug,
      title: seriesTitle,
      logline: seriesLogline,
      synopsis: cleanOptionalString(payload.series.synopsis),
      format_type: formatTypeRaw as SeriesFormat,
      genre_tags: genreTags,
      primary_aspect_ratio: primaryRatioRaw as SeriesAspectRatio,
      cover_poster_url: rawPosterUrl,
      usco_human_authorship_verified: uscoVerified,
      is_published: isPublished,
      is_featured: isFeatured,
    })
    .select('id, slug')
    .single();

  if (seriesInsertErr || !insertedSeries) {
    await rollbackCreatedRows();
    const status = seriesInsertErr?.code === '23505' ? 409 : 400;
    return jsonError(
      status,
      getReadableSupabaseError(seriesInsertErr, 'Unable to create series record.'),
      status === 409 ? 'slug_conflict' : 'series_insert_failed'
    );
  }

  createdSeriesId = insertedSeries.id;

  const episodeRows = preparedEpisodes.map((ep) => ({
    series_id: insertedSeries.id,
    ...ep,
  }));

  const { data: insertedEpisodes, error: episodesInsertErr } = await adminClient
    .from('episodes')
    .insert(episodeRows)
    .select('id');

  if (episodesInsertErr || !insertedEpisodes) {
    await rollbackCreatedRows();
    return jsonError(
      400,
      getReadableSupabaseError(episodesInsertErr, 'Unable to insert episodes for this series.'),
      'episodes_insert_failed'
    );
  }

  const { data: insertedBible, error: bibleInsertErr } = await adminClient
    .from('show_bibles')
    .insert({
      series_id: insertedSeries.id,
      episode_id: null,
      generation_stack: generationStack,
      character_sheets: characterSheets,
      prompt_ledger: promptLedger,
      world_lore_markdown: null,
      timeline_rules_markdown: null,
      human_authorship_log: humanAuthorshipLog,
      updated_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  if (bibleInsertErr || !insertedBible) {
    await rollbackCreatedRows();
    return jsonError(
      400,
      getReadableSupabaseError(bibleInsertErr, 'Unable to save Show Bible provenance record.'),
      'show_bible_insert_failed'
    );
  }

  /* ---------------------------------------------------------------------- */
  /* 7. Optional 1-Click Creator Claim Token Minting                        */
  /* ---------------------------------------------------------------------- */
  let claimToken: string | null = null;
  let claimUrl: string | null = null;
  let claimExpiresAt: string | null = null;

  const shouldMintToken = Boolean(payload.mintClaimToken) && !targetCreatorIsClaimed;
  if (shouldMintToken) {
    const rawDays = Number(payload.claimExpiresInDays ?? 30);
    const clampedDays = Number.isFinite(rawDays) ? Math.min(90, Math.max(1, Math.round(rawDays))) : 30;
    const mintedToken = crypto.randomUUID();
    const expiresAtIso = new Date(Date.now() + clampedDays * 24 * 60 * 60 * 1000).toISOString();

    const { error: tokenErr } = await adminClient.from('creator_claim_tokens').upsert(
      {
        creator_id: targetCreatorId,
        claim_token: mintedToken,
        expires_at: expiresAtIso,
        claimed_at: null,
      },
      { onConflict: 'creator_id' }
    );

    if (tokenErr) {
      await rollbackCreatedRows();
      console.error('[api/admin/concierge POST] Claim token upsert failed:', tokenErr);
      return jsonError(
        500,
        getReadableSupabaseError(tokenErr, 'Unable to mint creator claim token.'),
        'claim_token_upsert_failed'
      );
    }

    claimToken = mintedToken;
    claimUrl = `${canonicalOrigin}/claim/${mintedToken}`;
    claimExpiresAt = expiresAtIso;
  }

  await logStaffAudit(
    guard.session,
    {
      capabilityUsed: 'guild:concierge_create',
      action: 'concierge.create_series',
      targetType: 'series',
      targetId: insertedSeries.id,
      metadata: {
        handle: targetCreatorHandle,
        slug: insertedSeries.slug,
      },
    },
    adminClient
  );

  try {
    revalidatePath('/curator/guild');
    revalidatePath('/curator');
    revalidatePath('/maker');
    revalidatePath('/');
    revalidatePath('/explore');
    revalidatePath(`/series/${insertedSeries.slug}`);
    revalidatePath(`/creator/${targetCreatorHandle}`);
    revalidateCatalogTags([CACHE_TAGS.FEED, CACHE_TAGS.EXPLORE, CACHE_TAGS.SERIES, CACHE_TAGS.CREATORS]);
  } catch (err) {
    console.warn('[api/admin/concierge POST] revalidatePath warning:', err);
  }

  const responsePayload: ConciergeIngestResponse = {
    ok: true,
    creatorId: targetCreatorId,
    creatorHandle: targetCreatorHandle,
    seriesId: insertedSeries.id,
    seriesSlug: insertedSeries.slug,
    seriesUrl: `/series/${insertedSeries.slug}`,
    episodeCount: insertedEpisodes.length,
    showBibleId: insertedBible.id,
    claimToken,
    claimUrl,
    claimExpiresAt,
  };

  return NextResponse.json(responsePayload, { status: 201 });
}
