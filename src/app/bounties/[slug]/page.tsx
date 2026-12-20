import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getCurrentUserContext } from '@/lib/data/queries';
import { FALLBACK_SHOWCASE_BOUNTIES } from '@/lib/progression/guild-progression';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import type {
  AspectRatio,
  CreatorSummary,
  SeriesAspectRatio,
  VideoProvider,
} from '@/lib/types/database.types';
import type {
  CanonBountyDetailSnapshot,
  CanonBountySeriesSummary,
  CanonBountyStatus,
  CanonBountySubmission,
  CanonBountySubmissionStatus,
  CanonBountyWithHost,
  CanonCharacterSeedLock,
} from '@/lib/types/phase4-bounties-maker.types';
import { BountyDetailWorkspace } from '@/components/bounties/BountyDetailWorkspace';

export const dynamic = 'force-dynamic';

const CREATOR_SUMMARY_BASE_COLUMNS =
  'id, handle, display_name, bio, avatar_url, tier, is_claimed';
const CREATOR_SUMMARY_EXTENDED_COLUMNS =
  'id, handle, display_name, bio, avatar_url, tier, is_claimed, profile_class, maker_level, maker_badge_active, studio_bridge_eligible';

interface BountyDetailPageProps {
  params: Promise<{ slug: string }>;
}

interface RawBountyDbRow {
  id: string;
  slug: string;
  host_creator_id: string;
  series_id: string | null;
  title: string;
  prompt_brief: string;
  world_rules_markdown: string;
  locked_character_seeds: unknown;
  required_aspect_ratio: SeriesAspectRatio;
  genre_tag: string;
  target_duration_seconds: number;
  xp_reward: number;
  grants_artisan_badge: boolean;
  status: CanonBountyStatus;
  deadline_at: string | null;
  created_at: string;
  creators: CreatorSummary | CreatorSummary[] | null;
  series: CanonBountySeriesSummary | CanonBountySeriesSummary[] | null;
}

interface RawSubmissionDbRow {
  id: string;
  bounty_id: string;
  submitter_user_id: string;
  submitter_creator_id: string;
  title: string;
  director_notes: string;
  video_provider: VideoProvider;
  video_external_id: string;
  aspect_ratio: AspectRatio;
  duration_seconds: number;
  tools_used: string[] | null;
  status: CanonBountySubmissionStatus;
  feedback_notes: string | null;
  promoted_episode_id: string | null;
  created_at: string;
  creators: CreatorSummary | CreatorSummary[] | null;
}

function unwrapCreator(
  raw: CreatorSummary | CreatorSummary[] | null | undefined,
  fallbackId: string
): CreatorSummary {
  const picked = Array.isArray(raw) ? raw[0] : raw;
  if (picked) return picked;
  return {
    id: fallbackId,
    handle: 'creator',
    display_name: 'FableForge Maker',
    bio: null,
    avatar_url: null,
  };
}

function normalizeCharacterSeeds(raw: unknown): CanonCharacterSeedLock[] {
  if (!Array.isArray(raw)) return [];
  const seeds: CanonCharacterSeedLock[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const name = typeof obj.name === 'string' ? obj.name.trim() : '';
    if (!name) continue;
    const seed = typeof obj.seed === 'string' ? obj.seed.trim() : '';
    seeds.push({
      name,
      seed: seed || 'open',
      sref_code:
        typeof obj.sref_code === 'string' && obj.sref_code.trim()
          ? obj.sref_code.trim()
          : undefined,
      style_notes:
        typeof obj.style_notes === 'string' && obj.style_notes.trim()
          ? obj.style_notes.trim()
          : undefined,
    });
  }
  return seeds;
}

export async function generateMetadata({
  params,
}: BountyDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const normalizedSlug = slug.trim().toLowerCase();
  const fallback = FALLBACK_SHOWCASE_BOUNTIES.find((b) => b.slug === normalizedSlug);

  if (!isSupabaseConfigured()) {
    if (!fallback) return { title: 'Bounty Not Found' };
    return {
      title: fallback.title,
      description: fallback.prompt_brief,
    };
  }

  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from('canon_bounties')
      .select('title, prompt_brief')
      .eq('slug', normalizedSlug)
      .maybeSingle();

    if (data) {
      return {
        title: data.title,
        description: data.prompt_brief,
      };
    }
  } catch (err) {
    console.warn('[BountyDetailPage metadata] fallback:', err);
  }

  if (fallback) {
    return {
      title: fallback.title,
      description: fallback.prompt_brief,
    };
  }

  return { title: 'Open-Canon Bounty' };
}

export default async function BountyDetailPage({ params }: BountyDetailPageProps) {
  const { slug } = await params;
  const normalizedSlug = slug.trim().toLowerCase();
  const fallbackMatch = FALLBACK_SHOWCASE_BOUNTIES.find((b) => b.slug === normalizedSlug);

  const userCtx = await getCurrentUserContext();

  const buildFallbackSnapshot = (schema0004Applied: boolean): CanonBountyDetailSnapshot | null => {
    if (!fallbackMatch) return null;
    const bounty: CanonBountyWithHost = {
      ...fallbackMatch,
      isFallbackShowcase: true,
    };
    const canJudge =
      Boolean(userCtx.user) &&
      (userCtx.isCurator ||
        (userCtx.creator !== null && userCtx.creator.id === bounty.host_creator_id));

    return {
      bounty,
      submissions: [],
      schema0004Applied,
      canJudge,
      viewerUserId: userCtx.user?.id ?? null,
      viewerSubmission: null,
    };
  };

  if (!isSupabaseConfigured()) {
    const snapshot = buildFallbackSnapshot(false);
    if (!snapshot) notFound();
    return (
      <BountyDetailWorkspace
        snapshot={snapshot}
        isShowcaseFallback={true}
        isAuthenticated={false}
        isCurator={userCtx.isCurator}
      />
    );
  }

  const supabase = await createClient();
  let schema0004Applied = true;
  let bountyRow: RawBountyDbRow | null = null;

  const initialRes = await supabase
    .from('canon_bounties')
    .select(
      `
      *,
      creators ( ${CREATOR_SUMMARY_EXTENDED_COLUMNS} ),
      series ( id, slug, title, format_type, primary_aspect_ratio, cover_poster_url )
    `
    )
    .eq('slug', normalizedSlug)
    .maybeSingle();

  if (initialRes.error && isMissingSchemaError(initialRes.error)) {
    const tableCheck = await supabase.from('canon_bounties').select('id').limit(1);
    if (tableCheck.error && isMissingSchemaError(tableCheck.error)) {
      schema0004Applied = false;
    } else {
      const retryRes = await supabase
        .from('canon_bounties')
        .select(
          `
          *,
          creators ( ${CREATOR_SUMMARY_BASE_COLUMNS} ),
          series ( id, slug, title, format_type, primary_aspect_ratio, cover_poster_url )
        `
        )
        .eq('slug', normalizedSlug)
        .maybeSingle();
      bountyRow = (retryRes.data as RawBountyDbRow | null) ?? null;
    }
  } else if (initialRes.error) {
    console.warn('[BountyDetailPage] bounty query error:', initialRes.error.message);
  } else {
    bountyRow = (initialRes.data as RawBountyDbRow | null) ?? null;
  }

  if (!bountyRow) {
    const snapshot = buildFallbackSnapshot(schema0004Applied);
    if (!snapshot) {
      notFound();
    }
    return (
      <BountyDetailWorkspace
        snapshot={snapshot}
        isShowcaseFallback={true}
        isAuthenticated={Boolean(userCtx.user)}
        isCurator={userCtx.isCurator}
      />
    );
  }

  let rawSubmissions: RawSubmissionDbRow[] = [];
  const subInitialRes = await supabase
    .from('canon_bounty_submissions')
    .select(
      `
      *,
      creators ( ${CREATOR_SUMMARY_EXTENDED_COLUMNS} )
    `
    )
    .eq('bounty_id', bountyRow.id)
    .order('created_at', { ascending: false });

  if (subInitialRes.error && isMissingSchemaError(subInitialRes.error)) {
    const subRetryRes = await supabase
      .from('canon_bounty_submissions')
      .select(
        `
        *,
        creators ( ${CREATOR_SUMMARY_BASE_COLUMNS} )
      `
      )
      .eq('bounty_id', bountyRow.id)
      .order('created_at', { ascending: false });
    rawSubmissions = (subRetryRes.data ?? []) as RawSubmissionDbRow[];
  } else if (subInitialRes.error) {
    console.warn('[BountyDetailPage] submissions query warning:', subInitialRes.error.message);
  } else {
    rawSubmissions = (subInitialRes.data ?? []) as RawSubmissionDbRow[];
  }

  const submissions: CanonBountySubmission[] = rawSubmissions.map((sub) => ({
    id: sub.id,
    bounty_id: sub.bounty_id,
    submitter_user_id: sub.submitter_user_id,
    submitter_creator_id: sub.submitter_creator_id,
    title: sub.title,
    director_notes: sub.director_notes ?? '',
    video_provider: sub.video_provider,
    video_external_id: sub.video_external_id,
    aspect_ratio: sub.aspect_ratio,
    duration_seconds: sub.duration_seconds,
    tools_used: Array.isArray(sub.tools_used) ? sub.tools_used : [],
    status: sub.status,
    feedback_notes: sub.feedback_notes,
    promoted_episode_id: sub.promoted_episode_id,
    created_at: sub.created_at,
    submitterCreator: unwrapCreator(sub.creators, sub.submitter_creator_id),
  }));

  const acceptedCount = submissions.filter((s) => s.status === 'accepted_canon').length;
  const parentSeries = Array.isArray(bountyRow.series)
    ? bountyRow.series[0] ?? null
    : bountyRow.series ?? null;

  const bounty: CanonBountyWithHost = {
    id: bountyRow.id,
    slug: bountyRow.slug,
    host_creator_id: bountyRow.host_creator_id,
    series_id: bountyRow.series_id,
    title: bountyRow.title,
    prompt_brief: bountyRow.prompt_brief,
    world_rules_markdown: bountyRow.world_rules_markdown,
    locked_character_seeds: normalizeCharacterSeeds(bountyRow.locked_character_seeds),
    required_aspect_ratio: bountyRow.required_aspect_ratio,
    genre_tag: bountyRow.genre_tag,
    target_duration_seconds: bountyRow.target_duration_seconds,
    xp_reward: bountyRow.xp_reward,
    grants_artisan_badge: Boolean(bountyRow.grants_artisan_badge),
    status: bountyRow.status,
    deadline_at: bountyRow.deadline_at,
    created_at: bountyRow.created_at,
    hostCreator: unwrapCreator(bountyRow.creators, bountyRow.host_creator_id),
    parentSeries,
    submissionCount: submissions.length,
    acceptedCount,
    isFallbackShowcase: false,
  };

  const canJudge =
    Boolean(userCtx.user) &&
    (userCtx.isCurator ||
      (userCtx.creator !== null && userCtx.creator.id === bounty.host_creator_id));

  const viewerSubmission = userCtx.user
    ? submissions.find((s) => s.submitter_user_id === userCtx.user!.id) ?? null
    : null;

  const snapshot: CanonBountyDetailSnapshot = {
    bounty,
    submissions,
    schema0004Applied,
    canJudge,
    viewerUserId: userCtx.user?.id ?? null,
    viewerSubmission,
  };

  return (
    <BountyDetailWorkspace
      snapshot={snapshot}
      isShowcaseFallback={false}
      isAuthenticated={Boolean(userCtx.user)}
      isCurator={userCtx.isCurator}
    />
  );
}
