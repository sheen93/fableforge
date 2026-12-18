import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { resolveForgeCapabilities } from '@/lib/constants/classes';
import { getCurrentUserContext } from '@/lib/data/queries';
import { getReadableSupabaseError } from '@/lib/supabase/errors';
import { createClient } from '@/lib/supabase/server';
import {
  normalizeShowBible,
  type Episode,
  type RawShowBibleRow,
  type Series,
  type ShowBible,
} from '@/lib/types/database.types';
import {
  StudioWorkspace,
  type StudioSeriesBundle,
} from '@/components/studio/StudioWorkspace';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Forge — Series & Show Bible Workspace',
  description:
    'Direct serialized synthetic cinema or starter playlists, sequence multi-aspect-ratio episode filmstrips, and build USCO Show Bibles in FableForge.',
};

export default async function ForgePage() {
  const { isConfigured, user, creator, isCurator } = await getCurrentUserContext();

  if (!isConfigured) {
    return (
      <div className="px-4 sm:px-5 md:px-0 py-6">
        <div className="mx-auto max-w-lg rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-3">
          <span className="inline-flex rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
            Configuration
          </span>
          <h1 className="font-serif text-2xl font-medium text-[#191817]">
            Supabase Setup Required
          </h1>
          <p className="text-sm text-[#6E6A63]">
            Configure your Supabase credentials in{' '}
            <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-xs text-[#191817]">
              .env.local
            </code>{' '}
            to enter Creator Forge.
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    redirect('/login?next=/forge');
  }

  const resolvedIsCurator = isCurator || isUserAdmin(user.email ?? null);
  const capabilities = resolveForgeCapabilities(creator, resolvedIsCurator);

  let bundles: StudioSeriesBundle[] = [];
  let loadError: string | null = null;

  if (creator) {
    const supabase = await createClient();
    const { data: seriesRows, error: seriesError } = await supabase
      .from('series')
      .select('*')
      .eq('creator_id', creator.id)
      .order('created_at', { ascending: false });

    if (seriesError) {
      loadError = getReadableSupabaseError(seriesError, 'Unable to load your Forge series.');
    } else {
      const seriesList = (seriesRows ?? []) as Series[];
      const seriesIds = seriesList.map((s) => s.id);

      if (seriesIds.length > 0) {
        const [episodesRes, biblesRes] = await Promise.all([
          supabase
            .from('episodes')
            .select('*')
            .in('series_id', seriesIds)
            .order('season_number', { ascending: true })
            .order('episode_number', { ascending: true }),
          supabase.from('show_bibles').select('*').in('series_id', seriesIds),
        ]);

        if (episodesRes.error) {
          loadError = getReadableSupabaseError(
            episodesRes.error,
            'Unable to load episode filmstrips.'
          );
        }

        const episodesBySeries = new Map<string, Episode[]>();
        for (const ep of (episodesRes.data ?? []) as Episode[]) {
          const list = episodesBySeries.get(ep.series_id) ?? [];
          list.push(ep);
          episodesBySeries.set(ep.series_id, list);
        }

        const biblesBySeries = new Map<string, ShowBible>();
        for (const rawBible of (biblesRes.data ?? []) as RawShowBibleRow[]) {
          const normalized = normalizeShowBible(rawBible);
          const existing = biblesBySeries.get(rawBible.series_id);
          if (!existing || rawBible.episode_id === null) {
            biblesBySeries.set(rawBible.series_id, normalized);
          }
        }

        bundles = seriesList.map((series) => ({
          series,
          episodes: episodesBySeries.get(series.id) ?? [],
          showBible: biblesBySeries.get(series.id) ?? null,
        }));
      }
    }
  }

  return (
    <StudioWorkspace
      initialCreator={creator}
      initialBundles={bundles}
      userEmail={user.email ?? 'Maker'}
      capabilities={capabilities}
      isCurator={resolvedIsCurator}
      initialLoadError={loadError}
    />
  );
}
