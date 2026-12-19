import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { resolveForgeCapabilities } from '@/lib/constants/classes';
import { getCurrentUserContext } from '@/lib/data/queries';
import {
  getReadableSupabaseError,
  isMissingSchemaError,
} from '@/lib/supabase/errors';
import { createClient } from '@/lib/supabase/server';
import {
  normalizeShowBible,
  type Episode,
  type RawShowBibleRow,
  type Series,
  type ShowBible,
} from '@/lib/types/database.types';
import type {
  MakerToolkitCategory,
  MakerToolkitItem,
} from '@/lib/types/phase4-bounties-maker.types';
import type { ForgeTopMode } from '@/lib/types/phase11-ultimate-forge-ui.types';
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

function inferToolkitCategory(
  toolSlug: string,
  toolName: string,
  rawCategory: string
): MakerToolkitCategory {
  const combined = `${toolSlug} ${toolName} ${rawCategory}`.toLowerCase();
  if (
    combined.includes('elevenlabs') ||
    combined.includes('audio') ||
    combined.includes('voice') ||
    combined.includes('suno') ||
    combined.includes('udio') ||
    combined.includes('sound')
  ) {
    return 'audio_voice';
  }
  if (
    combined.includes('lora') ||
    combined.includes('comfy') ||
    combined.includes('checkpoint') ||
    combined.includes('controlnet')
  ) {
    return 'lora_checkpoint';
  }
  if (
    combined.includes('midjourney') ||
    combined.includes('flux') ||
    combined.includes('ideogram') ||
    combined.includes('image') ||
    combined.includes('dalle')
  ) {
    return 'image_model';
  }
  if (
    combined.includes('resolve') ||
    combined.includes('davinci') ||
    combined.includes('premiere') ||
    combined.includes('nle') ||
    combined.includes('edit') ||
    combined.includes('curious')
  ) {
    return 'editing_nle';
  }
  if (combined.includes('prompt')) {
    return 'prompt_preset';
  }
  return 'video_model';
}

interface ForgePageProps {
  searchParams?: Promise<{ mode?: string; series?: string }>;
}

export default async function ForgePage({ searchParams }: ForgePageProps) {
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const rawMode = resolvedSearchParams.mode;
  const hasExplicitMode =
    rawMode === 'desk' || rawMode === 'projects' || rawMode === 'toolkit';
  const initialMode: ForgeTopMode =
    rawMode === 'toolkit'
      ? 'toolkit'
      : rawMode === 'projects'
        ? 'projects'
        : 'desk';
  const initialSeriesSlug =
    typeof resolvedSearchParams.series === 'string' &&
    resolvedSearchParams.series.trim().length > 0
      ? resolvedSearchParams.series.trim()
      : null;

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
  let toolkitItems: MakerToolkitItem[] = [];
  let schema0004Applied = true;
  const autoDetectedTools: MakerToolkitItem[] = [];
  const seenToolKeys = new Set<string>();

  const supabase = await createClient();

  const [seriesRes, toolkitRes] = await Promise.all([
    creator
      ? supabase
          .from('series')
          .select('*')
          .eq('creator_id', creator.id)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as Series[], error: null }),
    supabase
      .from('maker_toolkit_items')
      .select('*')
      .eq('user_id', user.id)
      .order('is_pinned', { ascending: false })
      .order('created_at', { ascending: false }),
  ]);

  if (toolkitRes.error) {
    if (isMissingSchemaError(toolkitRes.error)) {
      schema0004Applied = false;
    } else {
      console.warn(
        '[ForgePage] maker_toolkit_items warning:',
        toolkitRes.error.message
      );
    }
  } else {
    toolkitItems = ((toolkitRes.data ?? []) as MakerToolkitItem[]).map(
      (item) => ({
        ...item,
        source: 'manual',
      })
    );
  }

  if (creator) {
    if (seriesRes.error) {
      loadError = getReadableSupabaseError(
        seriesRes.error,
        'Unable to load your Forge series.'
      );
    } else {
      const seriesList = (seriesRes.data ?? []) as Series[];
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
        const seriesTitleById = new Map<string, string>();
        for (const series of seriesList) {
          seriesTitleById.set(series.id, series.title);
        }

        for (const rawBible of (biblesRes.data ?? []) as RawShowBibleRow[]) {
          const normalized = normalizeShowBible(rawBible);
          const existing = biblesBySeries.get(rawBible.series_id);
          if (!existing || rawBible.episode_id === null) {
            biblesBySeries.set(rawBible.series_id, normalized);
          }

          const parentTitle = seriesTitleById.get(rawBible.series_id) ?? 'Series';
          for (const stackItem of normalized.generation_stack) {
            const cleanName = stackItem.tool_name.trim();
            if (!cleanName) continue;
            const dedupeKey = (stackItem.tool_slug || cleanName).toLowerCase();
            if (seenToolKeys.has(dedupeKey)) continue;
            seenToolKeys.add(dedupeKey);

            const affiliateConfig = stackItem.tool_slug
              ? AFFILIATE_TOOLS[stackItem.tool_slug]
              : undefined;
            const category = inferToolkitCategory(
              stackItem.tool_slug,
              cleanName,
              stackItem.category
            );

            autoDetectedTools.push({
              id: `showbible-${normalized.id}-${dedupeKey}`,
              user_id: user.id,
              creator_id: creator.id,
              tool_name: cleanName,
              category,
              tool_slug: stackItem.tool_slug || null,
              external_url: affiliateConfig?.baseUrl ?? null,
              preset_notes:
                stackItem.notes && stackItem.notes.trim().length > 0
                  ? `${stackItem.notes.trim()} · ${parentTitle}`
                  : `Used in Show Bible · ${parentTitle}`,
              is_pinned: false,
              created_at: normalized.updated_at,
              source: 'show_bible',
            });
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
      initialToolkitItems={toolkitItems}
      autoDetectedTools={autoDetectedTools}
      schema0004Applied={schema0004Applied}
      initialMode={initialMode}
      hasExplicitMode={hasExplicitMode}
      initialSeriesSlug={initialSeriesSlug}
    />
  );
}
