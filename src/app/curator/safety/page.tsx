import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SafetyDeskPanel } from '@/components/ops/SafetyDeskPanel';
import { RetryRouteButton } from '@/components/shared/RetryRouteButton';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import { getStaffSession } from '@/lib/auth/staff-rbac';
import { createAdminClient } from '@/lib/supabase/admin';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import type { SeriesAspectRatio, SeriesFormat } from '@/lib/types/database.types';
import type { SafetyLoreModerationRow } from '@/lib/types/ops-rbac.types';
import type { AdminSeriesRow } from '@/lib/types/phase1-admin-claim.types';
import type { LoreEntryKind } from '@/lib/types/phase10-community-pilots-hooks.types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Trust & Safety',
  robots: { index: false, follow: false },
};

interface RawSeriesRow {
  id: string;
  creator_id: string;
  title: string;
  slug: string;
  logline: string;
  format_type: SeriesFormat;
  primary_aspect_ratio: SeriesAspectRatio;
  genre_tags: string[] | null;
  cover_poster_url?: string | null;
  poster_url?: string | null;
  usco_human_authorship_verified?: boolean | null;
  is_published: boolean;
  is_featured: boolean;
  created_at: string;
  updated_at?: string | null;
}

interface RawLorePostRow {
  id: string;
  series_id: string;
  episode_number: number | null;
  author_display_name: string;
  author_handle: string | null;
  author_class: string;
  entry_kind: LoreEntryKind;
  headline: string;
  body: string;
  director_reply: string | null;
  is_canonized: boolean;
  helpful_count: number;
  created_at: string;
}

export default async function SafetyDeskPage() {
  const session = await getStaffSession();
  if (!session.isAuthenticated) {
    redirect('/login?next=/curator/safety');
  }
  if (!hasCapability(session, 'safety:read')) {
    redirect('/curator');
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return (
      <div className="rounded-2xl border border-[#C84B31]/30 bg-white p-6 space-y-4">
        <h1 className="font-serif text-xl font-medium text-[#191817]">
          Safety desk temporarily unavailable
        </h1>
        <RetryRouteButton label="Retry" />
      </div>
    );
  }

  const [seriesRes, creatorsRes, episodesRes, loreRes] = await Promise.all([
    adminClient.from('series').select('*').order('created_at', { ascending: false }),
    adminClient
      .from('creators')
      .select('id, handle, display_name, is_claimed'),
    adminClient.from('episodes').select('series_id'),
    adminClient
      .from('series_lore_posts')
      .select(
        'id, series_id, episode_number, author_display_name, author_handle, author_class, entry_kind, headline, body, director_reply, is_canonized, helpful_count, created_at'
      )
      .order('created_at', { ascending: false })
      .limit(60),
  ]);

  const seriesRows = (seriesRes.data ?? []) as RawSeriesRow[];
  const creatorMap = new Map<
    string,
    { id: string; handle: string; display_name: string; is_claimed: boolean }
  >();
  for (const c of (creatorsRes.data ?? []) as Array<{
    id: string;
    handle: string;
    display_name: string;
    is_claimed: boolean;
  }>) {
    creatorMap.set(c.id, c);
  }

  const epCounts = new Map<string, number>();
  for (const ep of (episodesRes.data ?? []) as Array<{ series_id: string }>) {
    epCounts.set(ep.series_id, (epCounts.get(ep.series_id) ?? 0) + 1);
  }

  const seriesById = new Map<string, RawSeriesRow>();
  const initialSeries: AdminSeriesRow[] = seriesRows.map((s) => {
    seriesById.set(s.id, s);
    const owner = creatorMap.get(s.creator_id);
    return {
      id: s.id,
      creator_id: s.creator_id,
      creator_handle: owner?.handle ?? 'unknown',
      creator_display_name: owner?.display_name ?? 'Unknown Creator',
      creator_is_claimed: Boolean(owner?.is_claimed),
      title: s.title,
      slug: s.slug,
      logline: s.logline,
      format_type: s.format_type,
      primary_aspect_ratio: s.primary_aspect_ratio,
      genre_tags: Array.isArray(s.genre_tags) ? s.genre_tags : [],
      poster_url: s.poster_url ?? s.cover_poster_url ?? null,
      episode_count: epCounts.get(s.id) ?? 0,
      is_published: Boolean(s.is_published),
      is_featured: Boolean(s.is_featured),
      usco_verified: Boolean(s.usco_human_authorship_verified),
      created_at: s.created_at,
      updated_at: s.updated_at ?? s.created_at,
    };
  });

  const schema0010Applied = !(
    loreRes.error && isMissingSchemaError(loreRes.error)
  );
  const initialLorePosts: SafetyLoreModerationRow[] = schema0010Applied
    ? ((loreRes.data ?? []) as RawLorePostRow[]).map((post) => {
        const s = seriesById.get(post.series_id);
        return {
          ...post,
          series_slug: s?.slug ?? '',
          series_title: s?.title ?? 'Unknown Series',
        };
      })
    : [];

  return (
    <SafetyDeskPanel
      session={session}
      initialSeries={initialSeries}
      initialLorePosts={initialLorePosts}
      schema0010Applied={schema0010Applied}
    />
  );
}
