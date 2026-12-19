import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import { resolveForgeCapabilities } from '@/lib/constants/classes';
import { getPublicStudioRosterSnapshot } from '@/lib/studio-bridge/queries';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type { Creator } from '@/lib/types/database.types';
import type {
  RosterAvailabilityStatus,
  RosterProfileUpsertPayload,
  RosterTurnaroundWindow,
  StudioRosterProfile,
} from '@/lib/types/phase9-studio-bridge.types';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const VALID_AVAILABILITY_STATUSES = new Set<RosterAvailabilityStatus>([
  'open_for_briefs',
  'limited_availability',
  'booked',
  'hidden',
]);

const VALID_TURNAROUND_WINDOWS = new Set<RosterTurnaroundWindow>([
  '48_to_72_hours',
  '5_to_10_days',
  '2_to_4_weeks',
  'custom_retainer',
]);

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseBoundedStringArray(
  raw: unknown,
  fieldName: string,
  maxItems: number,
  maxItemLength: number
): { ok: true; values: string[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: `${fieldName} must be an array of strings.` };
  }

  if (raw.length > maxItems) {
    return {
      ok: false,
      error: `${fieldName} can contain at most ${maxItems} entries.`,
    };
  }

  const seen = new Set<string>();
  const values: string[] = [];

  for (const item of raw) {
    if (typeof item !== 'string') {
      return { ok: false, error: `${fieldName} entries must be strings.` };
    }
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (trimmed.length > maxItemLength) {
      return {
        ok: false,
        error: `Each ${fieldName} entry must be at most ${maxItemLength} characters.`,
      };
    }
    const dedupeKey = trimmed.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    values.push(trimmed);
  }

  return { ok: true, values };
}

function parseNullableUuid(
  raw: unknown,
  fieldName: string
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (raw === null || raw === undefined || raw === '') {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'string') {
    return { ok: false, error: `${fieldName} must be a UUID string or null.` };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (!UUID_PATTERN.test(trimmed)) {
    return { ok: false, error: `${fieldName} must be a valid UUID.` };
  }
  return { ok: true, value: trimmed };
}

function validateRosterPayload(
  body: Record<string, unknown>
):
  | { ok: true; payload: RosterProfileUpsertPayload }
  | { ok: false; error: string } {
  if (
    typeof body.availability_status !== 'string' ||
    !VALID_AVAILABILITY_STATUSES.has(
      body.availability_status as RosterAvailabilityStatus
    )
  ) {
    return { ok: false, error: 'Invalid availability_status value.' };
  }
  const availabilityStatus = body.availability_status as RosterAvailabilityStatus;

  if (
    typeof body.turnaround_window !== 'string' ||
    !VALID_TURNAROUND_WINDOWS.has(
      body.turnaround_window as RosterTurnaroundWindow
    )
  ) {
    return { ok: false, error: 'Invalid turnaround_window value.' };
  }
  const turnaroundWindow = body.turnaround_window as RosterTurnaroundWindow;

  if (typeof body.headline !== 'string') {
    return { ok: false, error: 'headline must be a string.' };
  }
  const headline = body.headline.trim();
  if (headline.length > 140) {
    return { ok: false, error: 'headline must be 140 characters or fewer.' };
  }

  if (typeof body.pitch_bio_markdown !== 'string') {
    return { ok: false, error: 'pitch_bio_markdown must be a string.' };
  }
  const pitchBioMarkdown = body.pitch_bio_markdown.trim();
  if (pitchBioMarkdown.length > 4000) {
    return {
      ok: false,
      error: 'pitch_bio_markdown must be 4,000 characters or fewer.',
    };
  }

  if (typeof body.location_timezone !== 'string') {
    return { ok: false, error: 'location_timezone must be a string.' };
  }
  const rawLocationTimezone = body.location_timezone.trim();
  if (rawLocationTimezone.length > 80) {
    return {
      ok: false,
      error: 'location_timezone must be 80 characters or fewer.',
    };
  }
  const locationTimezone = rawLocationTimezone || 'Remote · Global';

  let dayRateMinUsd: number | null = null;
  if (body.day_rate_min_usd !== null && body.day_rate_min_usd !== undefined) {
    if (
      typeof body.day_rate_min_usd !== 'number' ||
      !Number.isInteger(body.day_rate_min_usd) ||
      body.day_rate_min_usd < 100 ||
      body.day_rate_min_usd > 50000
    ) {
      return {
        ok: false,
        error:
          'day_rate_min_usd must be null or an integer between 100 and 50,000.',
      };
    }
    dayRateMinUsd = body.day_rate_min_usd;
  }

  if (
    typeof body.project_min_budget_usd !== 'number' ||
    !Number.isInteger(body.project_min_budget_usd) ||
    body.project_min_budget_usd < 250 ||
    body.project_min_budget_usd > 500000
  ) {
    return {
      ok: false,
      error:
        'project_min_budget_usd must be an integer between 250 and 500,000.',
    };
  }
  const projectMinBudgetUsd = body.project_min_budget_usd;

  const specialtiesRes = parseBoundedStringArray(
    body.commercial_specialties,
    'commercial_specialties',
    10,
    60
  );
  if (!specialtiesRes.ok) return specialtiesRes;

  const toolStackRes = parseBoundedStringArray(
    body.verified_tool_stack,
    'verified_tool_stack',
    12,
    60
  );
  if (!toolStackRes.ok) return toolStackRes;

  const formatsRes = parseBoundedStringArray(
    body.deliverable_formats,
    'deliverable_formats',
    6,
    24
  );
  if (!formatsRes.ok) return formatsRes;

  const creditsRes = parseBoundedStringArray(
    body.notable_credits,
    'notable_credits',
    8,
    140
  );
  if (!creditsRes.ok) return creditsRes;

  const flagshipSeriesRes = parseNullableUuid(
    body.flagship_series_id,
    'flagship_series_id'
  );
  if (!flagshipSeriesRes.ok) return flagshipSeriesRes;

  const reelEpisodeRes = parseNullableUuid(
    body.reel_episode_id,
    'reel_episode_id'
  );
  if (!reelEpisodeRes.ok) return reelEpisodeRes;

  if (typeof body.offers_nle_stems !== 'boolean') {
    return { ok: false, error: 'offers_nle_stems must be a boolean.' };
  }
  if (typeof body.likeness_ip_clean_attested !== 'boolean') {
    return {
      ok: false,
      error: 'likeness_ip_clean_attested must be a boolean.',
    };
  }
  if (typeof body.eu_ai_act_art50_ready !== 'boolean') {
    return { ok: false, error: 'eu_ai_act_art50_ready must be a boolean.' };
  }
  if (typeof body.is_listed !== 'boolean') {
    return { ok: false, error: 'is_listed must be a boolean.' };
  }

  return {
    ok: true,
    payload: {
      headline,
      availability_status: availabilityStatus,
      day_rate_min_usd: dayRateMinUsd,
      project_min_budget_usd: projectMinBudgetUsd,
      turnaround_window: turnaroundWindow,
      commercial_specialties: specialtiesRes.values,
      verified_tool_stack: toolStackRes.values,
      flagship_series_id: flagshipSeriesRes.value,
      reel_episode_id: reelEpisodeRes.value,
      location_timezone: locationTimezone,
      deliverable_formats: formatsRes.values,
      offers_nle_stems: body.offers_nle_stems,
      likeness_ip_clean_attested: body.likeness_ip_clean_attested,
      eu_ai_act_art50_ready: body.eu_ai_act_art50_ready,
      pitch_bio_markdown: pitchBioMarkdown,
      notable_credits: creditsRes.values,
      is_listed: body.is_listed,
    },
  };
}

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get('mine') === '1') {
    if (!isSupabaseConfigured()) {
      return NextResponse.json(
        { error: 'Supabase is not configured.' },
        { status: 503 }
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

    const { data: creatorRow, error: creatorError } = await supabase
      .from('creators')
      .select('*')
      .eq('auth_user_id', user.id)
      .maybeSingle();

    if (creatorError) {
      console.error('[api/studio-bridge/roster GET] creator lookup failed:', creatorError);
      return NextResponse.json(
        {
          error: getReadableSupabaseError(
            creatorError,
            'Unable to load creator profile.'
          ),
        },
        { status: 500 }
      );
    }

    const creator = (creatorRow as Creator | null) ?? null;
    const isCurator = isUserAdmin(user.email ?? null);
    const capabilities = resolveForgeCapabilities(creator, isCurator);

    let schema0009Applied = true;
    let profile: StudioRosterProfile | null = null;

    if (creator) {
      const readClient = isCurator ? (createAdminClient() ?? supabase) : supabase;
      const { data: rosterRow, error: rosterError } = await readClient
        .from('studio_roster_profiles')
        .select('*')
        .eq('creator_id', creator.id)
        .maybeSingle();

      if (rosterError) {
        if (isMissingSchemaError(rosterError)) {
          schema0009Applied = false;
        } else {
          console.error('[api/studio-bridge/roster GET] roster lookup failed:', rosterError);
          return NextResponse.json(
            {
              error: getReadableSupabaseError(
                rosterError,
                'Unable to load Studio Bridge roster profile.'
              ),
            },
            { status: 500 }
          );
        }
      } else {
        profile = (rosterRow as StudioRosterProfile | null) ?? null;
      }
    }

    return NextResponse.json({
      ok: true,
      schema0009Applied,
      isEligible: capabilities.isStudioBridgeEligible,
      isCurator,
      creatorId: creator?.id ?? null,
      creatorHandle: creator?.handle ?? null,
      profile,
    });
  }

  const snapshot = await getPublicStudioRosterSnapshot();
  return NextResponse.json(snapshot);
}

export async function PUT(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json(
      { error: 'Supabase is not configured.' },
      { status: 503 }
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

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isPlainRecord(parsed)) {
      return NextResponse.json(
        { error: 'JSON request body must be an object.' },
        { status: 400 }
      );
    }
    body = parsed;
  } catch (err) {
    console.warn('[api/studio-bridge/roster PUT] invalid JSON:', err);
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const { data: creatorRow, error: creatorError } = await supabase
    .from('creators')
    .select('*')
    .eq('auth_user_id', user.id)
    .maybeSingle();

  if (creatorError) {
    console.error('[api/studio-bridge/roster PUT] creator lookup failed:', creatorError);
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          creatorError,
          'Unable to verify creator profile.'
        ),
      },
      { status: 500 }
    );
  }

  const creator = (creatorRow as Creator | null) ?? null;
  if (!creator) {
    return NextResponse.json(
      {
        error:
          'Creator profile required before configuring a Studio Bridge roster listing.',
      },
      { status: 400 }
    );
  }

  const isCurator = isUserAdmin(user.email ?? null);
  const capabilities = resolveForgeCapabilities(creator, isCurator);
  if (!isCurator && !capabilities.isStudioBridgeEligible) {
    return NextResponse.json(
      {
        error:
          'Studio Bridge Roster access requires Maker Lv. 4 (Auteur) or Curator approval.',
      },
      { status: 403 }
    );
  }

  const validated = validateRosterPayload(body);
  if (!validated.ok) {
    return NextResponse.json({ error: validated.error }, { status: 400 });
  }
  const { payload } = validated;

  const db = isCurator ? (createAdminClient() ?? supabase) : supabase;

  if (payload.flagship_series_id) {
    const { data: seriesRow, error: seriesError } = await db
      .from('series')
      .select('id, creator_id')
      .eq('id', payload.flagship_series_id)
      .maybeSingle();

    if (seriesError) {
      console.error('[api/studio-bridge/roster PUT] flagship series check failed:', seriesError);
      return NextResponse.json(
        {
          error: getReadableSupabaseError(
            seriesError,
            'Unable to verify flagship series ownership.'
          ),
        },
        { status: 500 }
      );
    }

    if (
      !seriesRow ||
      (seriesRow as { creator_id: string }).creator_id !== creator.id
    ) {
      return NextResponse.json(
        { error: 'flagship_series_id must belong to your creator channel.' },
        { status: 403 }
      );
    }
  }

  if (payload.reel_episode_id) {
    const { data: episodeRow, error: episodeError } = await db
      .from('episodes')
      .select('id, series_id')
      .eq('id', payload.reel_episode_id)
      .maybeSingle();

    if (episodeError) {
      console.error('[api/studio-bridge/roster PUT] reel episode check failed:', episodeError);
      return NextResponse.json(
        {
          error: getReadableSupabaseError(
            episodeError,
            'Unable to verify reel episode ownership.'
          ),
        },
        { status: 500 }
      );
    }

    if (!episodeRow) {
      return NextResponse.json(
        { error: 'reel_episode_id must belong to a series on your creator channel.' },
        { status: 403 }
      );
    }

    const { data: parentSeriesRow, error: parentSeriesError } = await db
      .from('series')
      .select('id, creator_id')
      .eq('id', (episodeRow as { series_id: string }).series_id)
      .maybeSingle();

    if (parentSeriesError) {
      console.error('[api/studio-bridge/roster PUT] reel series check failed:', parentSeriesError);
      return NextResponse.json(
        {
          error: getReadableSupabaseError(
            parentSeriesError,
            'Unable to verify reel episode series ownership.'
          ),
        },
        { status: 500 }
      );
    }

    if (
      !parentSeriesRow ||
      (parentSeriesRow as { creator_id: string }).creator_id !== creator.id
    ) {
      return NextResponse.json(
        { error: 'reel_episode_id must belong to a series on your creator channel.' },
        { status: 403 }
      );
    }
  }

  const nowIso = new Date().toISOString();
  const upsertRecord = {
    creator_id: creator.id,
    ...payload,
    updated_at: nowIso,
  };

  const { data: savedRow, error: upsertError } = await db
    .from('studio_roster_profiles')
    .upsert(upsertRecord, { onConflict: 'creator_id' })
    .select('*')
    .single();

  if (upsertError) {
    if (isMissingSchemaError(upsertError)) {
      const syntheticProfile: StudioRosterProfile = {
        id: `local-${creator.id}`,
        creator_id: creator.id,
        ...payload,
        created_at: nowIso,
        updated_at: nowIso,
      };
      return NextResponse.json({
        ok: true,
        persistedToServer: false,
        migration0009Required: true,
        profile: syntheticProfile,
      });
    }

    console.error('[api/studio-bridge/roster PUT] upsert failed:', upsertError);
    return NextResponse.json(
      {
        error: getReadableSupabaseError(
          upsertError,
          'Unable to save Studio Bridge roster profile.'
        ),
      },
      { status: upsertError.code === '42501' ? 403 : 400 }
    );
  }

  try {
    revalidateCatalogTags([CACHE_TAGS.ROSTER, CACHE_TAGS.CREATORS]);
    revalidatePath('/roster');
    revalidatePath(`/creator/${creator.handle}/pitch`);
  } catch (err) {
    console.warn('[api/studio-bridge/roster PUT] revalidate warning:', err);
  }

  return NextResponse.json({
    ok: true,
    persistedToServer: true,
    migration0009Required: false,
    profile: savedRow as StudioRosterProfile,
  });
}
