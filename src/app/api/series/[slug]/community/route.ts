import { revalidatePath } from 'next/cache';
import { NextRequest, NextResponse } from 'next/server';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession, logStaffAudit } from '@/lib/auth/staff-rbac';
import { CACHE_TAGS, revalidateCatalogTags } from '@/lib/cache/tags';
import type { ProfileClass } from '@/lib/constants/classes';
import { normalizeCreatorClassState } from '@/lib/constants/classes';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadableSupabaseError, isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type {
  LoreEntryKind,
  PlotPollOption,
  SeriesLorePost,
  SeriesPlotPollWithTallies,
} from '@/lib/types/phase10-community-pilots-hooks.types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_ENTRY_KINDS = new Set<LoreEntryKind>([
  'technical_qa',
  'lore_theory',
  'continuity_spot',
]);

interface SeriesLookup {
  id: string;
  slug: string;
  creator_id: string;
}

interface RawPollRow {
  id: string;
  series_id: string;
  episode_number: number;
  question: string;
  options: unknown;
  is_open: boolean;
  closes_at: string | null;
  created_at: string;
}

interface RawPollVoteRow {
  poll_id: string;
  option_id: string;
  user_id: string;
}

interface CreatorOwnerRow {
  id: string;
  auth_user_id: string | null;
  handle: string;
  display_name: string;
  tier?: string;
  profile_class?: ProfileClass;
  maker_level?: number;
  maker_badge_active?: boolean;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePollOptions(raw: unknown): PlotPollOption[] {
  if (!Array.isArray(raw)) return [];
  const options: PlotPollOption[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const entry = raw[i];
    if (typeof entry === 'string') {
      const label = entry.trim().slice(0, 140);
      if (label) {
        options.push({ id: `opt-${i + 1}`, label });
      }
    } else if (isPlainRecord(entry)) {
      const label = typeof entry.label === 'string' ? entry.label.trim().slice(0, 140) : '';
      if (!label) continue;
      const id =
        typeof entry.id === 'string' && entry.id.trim()
          ? entry.id.trim().slice(0, 40)
          : `opt-${i + 1}`;
      const description =
        typeof entry.description === 'string' && entry.description.trim()
          ? entry.description.trim().slice(0, 240)
          : undefined;
      options.push(description ? { id, label, description } : { id, label });
    }
  }
  return options;
}

function buildPollsWithTallies(
  polls: RawPollRow[],
  votes: RawPollVoteRow[],
  viewerUserId: string | null
): SeriesPlotPollWithTallies[] {
  const votesByPoll = new Map<string, RawPollVoteRow[]>();
  for (const v of votes) {
    const list = votesByPoll.get(v.poll_id) ?? [];
    list.push(v);
    votesByPoll.set(v.poll_id, list);
  }

  return polls.map((poll) => {
    const baseOptions = normalizePollOptions(poll.options);
    const pollVotes = votesByPoll.get(poll.id) ?? [];
    const counts = new Map<string, number>();
    let viewerVoteOptionId: string | null = null;

    for (const v of pollVotes) {
      counts.set(v.option_id, (counts.get(v.option_id) ?? 0) + 1);
      if (viewerUserId && v.user_id === viewerUserId) {
        viewerVoteOptionId = v.option_id;
      }
    }

    const totalVotes = pollVotes.length;
    const options = baseOptions.map((opt) => {
      const voteCount = counts.get(opt.id) ?? 0;
      const percentage = totalVotes > 0 ? Math.round((voteCount / totalVotes) * 100) : 0;
      return { ...opt, votes: voteCount, percentage };
    });

    return {
      id: poll.id,
      series_id: poll.series_id,
      episode_number: poll.episode_number,
      question: poll.question,
      options,
      totalVotes,
      viewerVoteOptionId,
      is_open: Boolean(poll.is_open),
      closes_at: poll.closes_at,
      created_at: poll.created_at,
    };
  });
}

function revalidateCommunity(slug: string): void {
  revalidateCatalogTags([CACHE_TAGS.COMMUNITY, CACHE_TAGS.SERIES]);
  try {
    revalidatePath(`/series/${slug}`);
  } catch (err) {
    console.warn('[api/series/community] revalidatePath warning:', err);
  }
}

async function isSeriesOwner(
  db: Awaited<ReturnType<typeof createClient>> | NonNullable<ReturnType<typeof createAdminClient>>,
  creatorId: string,
  userId: string
): Promise<boolean> {
  const { data: creatorRow } = await db
    .from('creators')
    .select('auth_user_id')
    .eq('id', creatorId)
    .maybeSingle();

  return Boolean(
    creatorRow && (creatorRow as { auth_user_id: string | null }).auth_user_id === userId
  );
}

async function getActiveSubscriberCount(
  db: Awaited<ReturnType<typeof createClient>> | NonNullable<ReturnType<typeof createAdminClient>>,
  seriesId: string
): Promise<{ count: number; schemaMissing: boolean }> {
  const { count, error } = await db
    .from('series_subscriptions')
    .select('id', { count: 'exact', head: true })
    .eq('series_id', seriesId)
    .eq('is_active', true);

  if (error) {
    return { count: 0, schemaMissing: isMissingSchemaError(error) };
  }
  return { count: count ?? 0, schemaMissing: false };
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
  const { slug: rawSlug } = await context.params;
  const slug = rawSlug.trim().toLowerCase();

  if (!slug) {
    return NextResponse.json({ ok: false, error: 'Series slug is required.' }, { status: 400 });
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      ok: true,
      schema0010Applied: false,
      lorePosts: [] as SeriesLorePost[],
      polls: [] as SeriesPlotPollWithTallies[],
      greenlightCount: 0,
      viewerGreenlit: false,
      viewerSubscribed: false,
      subscriberCount: 0,
    });
  }

  const supabase = await createClient();
  const adminClient = createAdminClient();
  const reader = adminClient ?? supabase;

  const { data: seriesData, error: seriesErr } = await reader
    .from('series')
    .select('id, slug, creator_id')
    .eq('slug', slug)
    .maybeSingle();

  if (seriesErr || !seriesData) {
    return NextResponse.json({ ok: false, error: 'Series not found.' }, { status: 404 });
  }

  const series = seriesData as SeriesLookup;
  const episodeIdParam = request.nextUrl.searchParams.get('episodeId')?.trim() ?? '';

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const viewerUserId = user?.id ?? null;

  const [loreRes, pollsRes, greenlightsRes, subCountRes] = await Promise.all([
    reader
      .from('series_lore_posts')
      .select(
        'id, series_id, episode_number, author_user_id, author_display_name, author_handle, author_class, entry_kind, shot_timestamp_seconds, headline, body, director_reply, director_replied_at, is_canonized, helpful_count, created_at'
      )
      .eq('series_id', series.id)
      .order('is_canonized', { ascending: false })
      .order('created_at', { ascending: false }),
    reader
      .from('series_plot_polls')
      .select('id, series_id, episode_number, question, options, is_open, closes_at, created_at')
      .eq('series_id', series.id)
      .order('created_at', { ascending: false }),
    episodeIdParam && UUID_RE.test(episodeIdParam)
      ? reader
          .from('episode_pilot_greenlights')
          .select('id, user_id')
          .eq('episode_id', episodeIdParam)
      : reader
          .from('episode_pilot_greenlights')
          .select('id, user_id')
          .eq('series_id', series.id),
    getActiveSubscriberCount(reader, series.id),
  ]);

  if (
    (loreRes.error && isMissingSchemaError(loreRes.error)) ||
    (pollsRes.error && isMissingSchemaError(pollsRes.error)) ||
    (greenlightsRes.error && isMissingSchemaError(greenlightsRes.error)) ||
    subCountRes.schemaMissing
  ) {
    return NextResponse.json({
      ok: true,
      schema0010Applied: false,
      lorePosts: [] as SeriesLorePost[],
      polls: [] as SeriesPlotPollWithTallies[],
      greenlightCount: 0,
      viewerGreenlit: false,
      viewerSubscribed: false,
      subscriberCount: 0,
    });
  }

  const rawPolls = (pollsRes.data ?? []) as RawPollRow[];
  let pollVotes: RawPollVoteRow[] = [];
  if (rawPolls.length > 0) {
    const { data: votesData, error: votesErr } = await reader
      .from('series_plot_poll_votes')
      .select('poll_id, option_id, user_id')
      .in(
        'poll_id',
        rawPolls.map((p) => p.id)
      );
    if (!votesErr && votesData) {
      pollVotes = votesData as RawPollVoteRow[];
    }
  }

  const greenlightRows = (greenlightsRes.data ?? []) as Array<{ id: string; user_id: string }>;
  const greenlightCount = greenlightRows.length;
  const viewerGreenlit = Boolean(
    viewerUserId && greenlightRows.some((row) => row.user_id === viewerUserId)
  );

  // Never expose subscriber emails — only check viewer's own boolean subscription state.
  let viewerSubscribed = false;
  if (viewerUserId) {
    const { data: subRow, error: subErr } = await reader
      .from('series_subscriptions')
      .select('is_active')
      .eq('series_id', series.id)
      .eq('user_id', viewerUserId)
      .maybeSingle();

    if (subErr && isMissingSchemaError(subErr)) {
      return NextResponse.json({
        ok: true,
        schema0010Applied: false,
        lorePosts: [] as SeriesLorePost[],
        polls: [] as SeriesPlotPollWithTallies[],
        greenlightCount: 0,
        viewerGreenlit: false,
        viewerSubscribed: false,
        subscriberCount: 0,
      });
    }
    viewerSubscribed = Boolean(subRow && (subRow as { is_active: boolean }).is_active);
  }

  const lorePosts: SeriesLorePost[] = ((loreRes.data ?? []) as SeriesLorePost[]).map((post) => ({
    ...post,
    author_class:
      post.author_class === 'maker' || post.author_class === 'patron' || post.author_class === 'collector'
        ? post.author_class
        : 'collector',
  }));

  const polls = buildPollsWithTallies(rawPolls, pollVotes, viewerUserId);

  return NextResponse.json({
    ok: true,
    schema0010Applied: true,
    lorePosts,
    polls,
    greenlightCount,
    viewerGreenlit,
    viewerSubscribed,
    subscriberCount: subCountRes.count,
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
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
    console.warn('[api/series/community POST] invalid JSON:', err);
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const { slug: rawSlug } = await context.params;
  const slug = rawSlug.trim().toLowerCase();

  const { data: seriesData, error: seriesErr } = await supabase
    .from('series')
    .select('id, slug, creator_id')
    .eq('slug', slug)
    .maybeSingle();

  if (seriesErr || !seriesData) {
    return NextResponse.json({ ok: false, error: 'Series not found.' }, { status: 404 });
  }
  const series = seriesData as SeriesLookup;
  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const adminClient = createAdminClient();
  const db = adminClient ?? supabase;

  if (action === 'create_lore_post') {
    const entryKindRaw = typeof body.entryKind === 'string' ? body.entryKind.trim() : '';
    if (!VALID_ENTRY_KINDS.has(entryKindRaw as LoreEntryKind)) {
      return NextResponse.json({ ok: false, error: 'Invalid entryKind.' }, { status: 400 });
    }
    const headline = typeof body.headline === 'string' ? body.headline.trim() : '';
    const postBody = typeof body.body === 'string' ? body.body.trim() : '';
    if (headline.length < 3 || headline.length > 160) {
      return NextResponse.json(
        { ok: false, error: 'Headline must be between 3 and 160 characters.' },
        { status: 400 }
      );
    }
    if (postBody.length < 5 || postBody.length > 3000) {
      return NextResponse.json(
        { ok: false, error: 'Body must be between 5 and 3,000 characters.' },
        { status: 400 }
      );
    }

    let episodeNumber: number | null = null;
    if (body.episodeNumber !== undefined && body.episodeNumber !== null && body.episodeNumber !== '') {
      const epNum = Math.round(Number(body.episodeNumber));
      if (!Number.isInteger(epNum) || epNum <= 0) {
        return NextResponse.json(
          { ok: false, error: 'episodeNumber must be a positive integer.' },
          { status: 400 }
        );
      }
      episodeNumber = epNum;
    }

    let shotTimestampSeconds: number | null = null;
    if (
      body.shotTimestampSeconds !== undefined &&
      body.shotTimestampSeconds !== null &&
      body.shotTimestampSeconds !== ''
    ) {
      const ts = Math.round(Number(body.shotTimestampSeconds));
      if (!Number.isInteger(ts) || ts < 0) {
        return NextResponse.json(
          { ok: false, error: 'shotTimestampSeconds must be a non-negative integer.' },
          { status: 400 }
        );
      }
      shotTimestampSeconds = ts;
    }

    const metaName =
      typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name.trim()
        ? user.user_metadata.full_name.trim().slice(0, 40)
        : typeof user.user_metadata?.name === 'string' && user.user_metadata.name.trim()
          ? user.user_metadata.name.trim().slice(0, 40)
          : null;
    let authorDisplayName = metaName || 'Collector';
    let authorHandle: string | null = null;
    let authorClass: ProfileClass = 'collector';

    const creatorRes = await db
      .from('creators')
      .select('id, auth_user_id, handle, display_name, tier, profile_class, maker_level, maker_badge_active')
      .eq('auth_user_id', user.id)
      .maybeSingle();

    if (!creatorRes.error && creatorRes.data) {
      const c = creatorRes.data as CreatorOwnerRow;
      authorDisplayName = c.display_name;
      authorHandle = c.handle;
      authorClass = normalizeCreatorClassState({
        tier: c.tier as 'free' | 'founding_15' | 'pro_auteur' | 'studio' | undefined,
        profile_class: c.profile_class,
        maker_level: c.maker_level as 1 | 2 | 3 | 4 | 5 | undefined,
        maker_badge_active: c.maker_badge_active,
      }).profile_class;
    } else if (creatorRes.error && isMissingSchemaError(creatorRes.error)) {
      const fallbackCreator = await db
        .from('creators')
        .select('handle, display_name, tier')
        .eq('auth_user_id', user.id)
        .maybeSingle();
      if (fallbackCreator.data) {
        const c = fallbackCreator.data as { handle: string; display_name: string; tier?: string };
        authorDisplayName = c.display_name;
        authorHandle = c.handle;
        authorClass = normalizeCreatorClassState({
          tier: c.tier as 'free' | 'founding_15' | 'pro_auteur' | 'studio' | undefined,
        }).profile_class;
      }
    }

    const { data: inserted, error: insertErr } = await supabase
      .from('series_lore_posts')
      .insert({
        series_id: series.id,
        episode_number: episodeNumber,
        author_user_id: user.id,
        author_display_name: authorDisplayName,
        author_handle: authorHandle,
        author_class: authorClass,
        entry_kind: entryKindRaw as LoreEntryKind,
        shot_timestamp_seconds: shotTimestampSeconds,
        headline,
        body: postBody,
      })
      .select(
        'id, series_id, episode_number, author_user_id, author_display_name, author_handle, author_class, entry_kind, shot_timestamp_seconds, headline, body, director_reply, director_replied_at, is_canonized, helpful_count, created_at'
      )
      .single();

    if (insertErr) {
      if (isMissingSchemaError(insertErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(insertErr, 'Unable to publish lore post.') },
        { status: 400 }
      );
    }

    revalidateCommunity(series.slug);
    return NextResponse.json(
      { ok: true, persistedToServer: true, post: inserted as SeriesLorePost },
      { status: 201 }
    );
  }

  if (action === 'vote_plot_poll') {
    const pollId = typeof body.pollId === 'string' ? body.pollId.trim() : '';
    const optionId = typeof body.optionId === 'string' ? body.optionId.trim() : '';
    if (!UUID_RE.test(pollId) || !optionId) {
      return NextResponse.json(
        { ok: false, error: 'Valid pollId and optionId are required.' },
        { status: 400 }
      );
    }

    const { data: pollRow, error: pollErr } = await supabase
      .from('series_plot_polls')
      .select('id, series_id, episode_number, question, options, is_open, closes_at, created_at')
      .eq('id', pollId)
      .eq('series_id', series.id)
      .maybeSingle();

    if (pollErr) {
      if (isMissingSchemaError(pollErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(pollErr, 'Unable to verify poll.') },
        { status: 400 }
      );
    }

    if (!pollRow) {
      return NextResponse.json({ ok: false, error: 'Plot poll not found.' }, { status: 404 });
    }

    const typedPoll = pollRow as RawPollRow;
    if (!typedPoll.is_open) {
      return NextResponse.json({ ok: false, error: 'This plot poll is closed.' }, { status: 409 });
    }

    const validOptions = normalizePollOptions(typedPoll.options);
    if (!validOptions.some((opt) => opt.id === optionId)) {
      return NextResponse.json({ ok: false, error: 'Invalid poll option.' }, { status: 400 });
    }

    const { error: voteErr } = await supabase.from('series_plot_poll_votes').upsert(
      {
        poll_id: pollId,
        user_id: user.id,
        option_id: optionId,
      },
      { onConflict: 'poll_id,user_id' }
    );

    if (voteErr) {
      if (isMissingSchemaError(voteErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(voteErr, 'Unable to record vote.') },
        { status: 400 }
      );
    }

    const { data: votesData } = await supabase
      .from('series_plot_poll_votes')
      .select('poll_id, option_id, user_id')
      .eq('poll_id', pollId);

    const [updatedPoll] = buildPollsWithTallies(
      [typedPoll],
      (votesData ?? []) as RawPollVoteRow[],
      user.id
    );

    revalidateCommunity(series.slug);
    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      poll: updatedPoll,
    });
  }

  if (action === 'create_plot_poll') {
    const isOwner = await isSeriesOwner(db, series.creator_id, user.id);
    const staffSession = isOwner ? null : await getStaffSession();
    const isStaffModerator = Boolean(
      staffSession && hasCapability(staffSession, 'safety:moderate_community')
    );

    if (!isOwner && !isStaffModerator) {
      return NextResponse.json(
        { ok: false, error: 'Only the series director or a Curator can create plot polls.' },
        { status: 403 }
      );
    }

    const actingAsStaff = !isOwner && isStaffModerator;
    if (actingAsStaff && !adminClient) {
      return NextResponse.json(
        { ok: false, error: 'Administrative database service is temporarily unavailable.' },
        { status: 503 }
      );
    }

    const question = typeof body.question === 'string' ? body.question.trim() : '';
    if (question.length < 5 || question.length > 240) {
      return NextResponse.json(
        { ok: false, error: 'Poll question must be between 5 and 240 characters.' },
        { status: 400 }
      );
    }

    const episodeNumberRaw = body.episodeNumber !== undefined ? Number(body.episodeNumber) : 1;
    const episodeNumber =
      Number.isInteger(Math.round(episodeNumberRaw)) && Math.round(episodeNumberRaw) > 0
        ? Math.round(episodeNumberRaw)
        : 1;

    const options = normalizePollOptions(body.options);
    if (options.length < 2 || options.length > 5) {
      return NextResponse.json(
        { ok: false, error: 'Provide between 2 and 5 valid poll options.' },
        { status: 400 }
      );
    }

    const writeClient = actingAsStaff && adminClient ? adminClient : supabase;
    const { data: created, error: createErr } = await writeClient
      .from('series_plot_polls')
      .insert({
        series_id: series.id,
        episode_number: episodeNumber,
        question,
        options,
        is_open: true,
      })
      .select('id, series_id, episode_number, question, options, is_open, closes_at, created_at')
      .single();

    if (createErr) {
      if (isMissingSchemaError(createErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(createErr, 'Unable to create plot poll.') },
        { status: 400 }
      );
    }

    if (actingAsStaff && staffSession && adminClient) {
      await logStaffAudit(
        staffSession,
        {
          capabilityUsed: 'safety:moderate_community',
          action: 'safety.moderate_community_post',
          targetType: 'series_plot_poll',
          targetId: (created as RawPollRow).id,
          metadata: {
            operation: 'create_plot_poll',
            seriesSlug: series.slug,
          },
        },
        adminClient
      );
    }

    const [tallied] = buildPollsWithTallies([created as RawPollRow], [], user.id);
    revalidateCommunity(series.slug);
    return NextResponse.json(
      { ok: true, persistedToServer: true, poll: tallied },
      { status: 201 }
    );
  }

  if (action === 'toggle_pilot_greenlight') {
    const episodeId = typeof body.episodeId === 'string' ? body.episodeId.trim() : '';
    if (!UUID_RE.test(episodeId)) {
      return NextResponse.json(
        { ok: false, error: 'Valid episodeId UUID is required.' },
        { status: 400 }
      );
    }

    const { data: episodeRow, error: epErr } = await supabase
      .from('episodes')
      .select('id')
      .eq('id', episodeId)
      .eq('series_id', series.id)
      .maybeSingle();

    if (epErr || !episodeRow) {
      return NextResponse.json(
        { ok: false, error: 'Episode not found for this series.' },
        { status: 404 }
      );
    }

    const { data: existing, error: existingErr } = await supabase
      .from('episode_pilot_greenlights')
      .select('id')
      .eq('user_id', user.id)
      .eq('episode_id', episodeId)
      .maybeSingle();

    if (existingErr) {
      if (isMissingSchemaError(existingErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(existingErr, 'Unable to read greenlight state.') },
        { status: 400 }
      );
    }

    let viewerGreenlit = false;
    if (existing && typeof (existing as { id?: unknown }).id === 'string') {
      const { error: delErr } = await supabase
        .from('episode_pilot_greenlights')
        .delete()
        .eq('id', (existing as { id: string }).id)
        .eq('user_id', user.id);

      if (delErr) {
        if (isMissingSchemaError(delErr)) {
          return NextResponse.json({
            ok: true,
            persistedToServer: false,
            migration0010Required: true,
          });
        }
        return NextResponse.json(
          { ok: false, error: getReadableSupabaseError(delErr, 'Unable to remove greenlight.') },
          { status: 400 }
        );
      }
      viewerGreenlit = false;
    } else {
      const { error: insErr } = await supabase.from('episode_pilot_greenlights').insert({
        user_id: user.id,
        episode_id: episodeId,
        series_id: series.id,
      });

      if (insErr) {
        if (isMissingSchemaError(insErr)) {
          return NextResponse.json({
            ok: true,
            persistedToServer: false,
            migration0010Required: true,
          });
        }
        return NextResponse.json(
          { ok: false, error: getReadableSupabaseError(insErr, 'Unable to record greenlight.') },
          { status: 400 }
        );
      }
      viewerGreenlit = true;
    }

    const { count } = await supabase
      .from('episode_pilot_greenlights')
      .select('id', { count: 'exact', head: true })
      .eq('episode_id', episodeId);

    revalidateCommunity(series.slug);
    return NextResponse.json({
      ok: true,
      greenlightCount: count ?? 0,
      viewerGreenlit,
      persistedToServer: true,
    });
  }

  if (action === 'toggle_subscription') {
    if (!user.email) {
      return NextResponse.json(
        { ok: false, error: 'A verified email on your account is required for episode alerts.' },
        { status: 400 }
      );
    }

    // Never return subscriber email back in any API response.
    const { data: existing, error: existingErr } = await db
      .from('series_subscriptions')
      .select('id, is_active')
      .eq('user_id', user.id)
      .eq('series_id', series.id)
      .maybeSingle();

    if (existingErr) {
      if (isMissingSchemaError(existingErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(existingErr, 'Unable to update subscription.') },
        { status: 400 }
      );
    }

    let viewerSubscribed = false;
    if (existing && typeof (existing as { id?: unknown }).id === 'string') {
      const nextActive = !(existing as { is_active: boolean }).is_active;
      const { error: updErr } = await db
        .from('series_subscriptions')
        .update({ is_active: nextActive })
        .eq('id', (existing as { id: string }).id)
        .eq('user_id', user.id);

      if (updErr) {
        if (isMissingSchemaError(updErr)) {
          return NextResponse.json({
            ok: true,
            persistedToServer: false,
            migration0010Required: true,
          });
        }
        return NextResponse.json(
          { ok: false, error: getReadableSupabaseError(updErr, 'Unable to toggle subscription.') },
          { status: 400 }
        );
      }
      viewerSubscribed = nextActive;
    } else {
      const { error: insErr } = await db.from('series_subscriptions').insert({
        user_id: user.id,
        email: user.email.trim().toLowerCase(),
        series_id: series.id,
        is_active: true,
      });

      if (insErr) {
        if (isMissingSchemaError(insErr)) {
          return NextResponse.json({
            ok: true,
            persistedToServer: false,
            migration0010Required: true,
          });
        }
        return NextResponse.json(
          { ok: false, error: getReadableSupabaseError(insErr, 'Unable to subscribe to series.') },
          { status: 400 }
        );
      }
      viewerSubscribed = true;
    }

    const { count: subscriberCount } = await getActiveSubscriberCount(db, series.id);
    revalidateCommunity(series.slug);

    return NextResponse.json({
      ok: true,
      viewerSubscribed,
      subscriberCount,
      persistedToServer: true,
    });
  }

  return NextResponse.json(
    { ok: false, error: 'Unsupported community action.' },
    { status: 400 }
  );
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ slug: string }> }
) {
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
    console.warn('[api/series/community PATCH] invalid JSON:', err);
    return NextResponse.json({ ok: false, error: 'Invalid JSON request body.' }, { status: 400 });
  }

  const { slug: rawSlug } = await context.params;
  const slug = rawSlug.trim().toLowerCase();

  const { data: seriesData, error: seriesErr } = await supabase
    .from('series')
    .select('id, slug, creator_id')
    .eq('slug', slug)
    .maybeSingle();

  if (seriesErr || !seriesData) {
    return NextResponse.json({ ok: false, error: 'Series not found.' }, { status: 404 });
  }

  const series = seriesData as SeriesLookup;
  const adminClient = createAdminClient();
  const db = adminClient ?? supabase;

  const isOwner = await isSeriesOwner(db, series.creator_id, user.id);
  const staffSession = isOwner ? null : await getStaffSession();
  const isStaffModerator = Boolean(
    staffSession && hasCapability(staffSession, 'safety:moderate_community')
  );

  if (!isOwner && !isStaffModerator) {
    return NextResponse.json(
      { ok: false, error: 'Only the series director or a Curator can moderate community items.' },
      { status: 403 }
    );
  }

  const actingAsStaff = !isOwner && isStaffModerator;
  if (actingAsStaff && !adminClient) {
    return NextResponse.json(
      { ok: false, error: 'Administrative database service is temporarily unavailable.' },
      { status: 503 }
    );
  }

  const writeClient = actingAsStaff && adminClient ? adminClient : supabase;

  if (typeof body.postId === 'string') {
    const postId = body.postId.trim();
    if (!UUID_RE.test(postId)) {
      return NextResponse.json({ ok: false, error: 'Valid postId UUID is required.' }, { status: 400 });
    }

    const rawDirectorReply =
      body.director_reply !== undefined ? body.director_reply : body.directorReply;
    const rawIsCanonized =
      body.is_canonized !== undefined ? body.is_canonized : body.isCanonized;

    const updatePayload: Record<string, unknown> = {};
    if (rawDirectorReply !== undefined) {
      if (rawDirectorReply === null || rawDirectorReply === '') {
        updatePayload.director_reply = null;
        updatePayload.director_replied_at = null;
      } else if (typeof rawDirectorReply === 'string') {
        const reply = rawDirectorReply.trim();
        if (reply.length > 2000) {
          return NextResponse.json(
            { ok: false, error: 'director_reply must be 2,000 characters or fewer.' },
            { status: 400 }
          );
        }
        updatePayload.director_reply = reply;
        updatePayload.director_replied_at = new Date().toISOString();
      } else {
        return NextResponse.json(
          { ok: false, error: 'director_reply must be a string or null.' },
          { status: 400 }
        );
      }
    }

    if (typeof rawIsCanonized === 'boolean') {
      updatePayload.is_canonized = rawIsCanonized;
    }

    if (Object.keys(updatePayload).length === 0) {
      return NextResponse.json(
        { ok: false, error: 'Provide director_reply or is_canonized to update.' },
        { status: 400 }
      );
    }

    const { data: updatedPost, error: updErr } = await writeClient
      .from('series_lore_posts')
      .update(updatePayload)
      .eq('id', postId)
      .eq('series_id', series.id)
      .select(
        'id, series_id, episode_number, author_user_id, author_display_name, author_handle, author_class, entry_kind, shot_timestamp_seconds, headline, body, director_reply, director_replied_at, is_canonized, helpful_count, created_at'
      )
      .maybeSingle();

    if (updErr) {
      if (isMissingSchemaError(updErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(updErr, 'Unable to update lore post.') },
        { status: 400 }
      );
    }

    if (!updatedPost) {
      return NextResponse.json({ ok: false, error: 'Lore post not found.' }, { status: 404 });
    }

    if (actingAsStaff && staffSession && adminClient) {
      await logStaffAudit(
        staffSession,
        {
          capabilityUsed: 'safety:moderate_community',
          action: 'safety.moderate_community_post',
          targetType: 'series_lore_post',
          targetId: postId,
          metadata: {
            operation: 'update_lore_post',
            seriesSlug: series.slug,
            updatedFields: Object.keys(updatePayload),
          },
        },
        adminClient
      );
    }

    revalidateCommunity(series.slug);
    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      post: updatedPost as SeriesLorePost,
    });
  }

  if (typeof body.pollId === 'string') {
    const pollId = body.pollId.trim();
    if (!UUID_RE.test(pollId)) {
      return NextResponse.json({ ok: false, error: 'Valid pollId UUID is required.' }, { status: 400 });
    }
    if (typeof body.is_open !== 'boolean') {
      return NextResponse.json(
        { ok: false, error: 'is_open boolean is required to update a poll.' },
        { status: 400 }
      );
    }

    const { data: updatedPoll, error: updErr } = await writeClient
      .from('series_plot_polls')
      .update({ is_open: body.is_open })
      .eq('id', pollId)
      .eq('series_id', series.id)
      .select('id, series_id, episode_number, question, options, is_open, closes_at, created_at')
      .maybeSingle();

    if (updErr) {
      if (isMissingSchemaError(updErr)) {
        return NextResponse.json({
          ok: true,
          persistedToServer: false,
          migration0010Required: true,
        });
      }
      return NextResponse.json(
        { ok: false, error: getReadableSupabaseError(updErr, 'Unable to update plot poll.') },
        { status: 400 }
      );
    }

    if (!updatedPoll) {
      return NextResponse.json({ ok: false, error: 'Plot poll not found.' }, { status: 404 });
    }

    if (actingAsStaff && staffSession && adminClient) {
      await logStaffAudit(
        staffSession,
        {
          capabilityUsed: 'safety:moderate_community',
          action: 'safety.moderate_community_post',
          targetType: 'series_plot_poll',
          targetId: pollId,
          metadata: {
            operation: 'update_plot_poll',
            seriesSlug: series.slug,
            is_open: body.is_open,
          },
        },
        adminClient
      );
    }

    revalidateCommunity(series.slug);
    return NextResponse.json({
      ok: true,
      persistedToServer: true,
      poll: updatedPoll as RawPollRow,
    });
  }

  return NextResponse.json(
    { ok: false, error: 'Provide either postId or pollId to update.' },
    { status: 400 }
  );
}
