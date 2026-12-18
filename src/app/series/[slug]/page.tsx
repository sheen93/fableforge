import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import {
  getCurrentUserContext,
  getSeriesInteractionState,
} from '@/lib/data/queries';
import {
  normalizeShowBible,
  type Episode,
  type RawShowBibleRow,
  type SeriesRatingSummary,
  type ShowBible,
} from '@/lib/types/database.types';
import type { EpisodeXRayCue } from '@/lib/types/phase7-comfy-xray.types';
import type { SeriesCraftComparison } from '@/lib/types/phase8-finishing-nle.types';
import { buildSeriesPageJsonLd, serializeJsonLd } from '@/lib/seo/json-ld';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import { SeriesTheater } from '@/components/theater/SeriesTheater';
import type { ShowBibleTabKey } from '@/components/showbible/ShowBibleTabs';

interface SeriesPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ep?: string; tab?: string }>;
}

const CHRONICLES_SLUG = 'chronicles-of-synthetica';
const CHRONICLES_SERIES_ID = '22222222-2222-2222-2222-222222222222';
const CHRONICLES_EP1_ID = '33333333-3333-3333-3333-333333333331';

const FALLBACK_EMPTY_RATING: SeriesRatingSummary = {
  average: 4.9,
  count: 18,
  userRating: null,
};

function isLocalSupabaseAuthOrNetworkError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const rec = error as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
    hint?: unknown;
    status?: unknown;
  };
  const msg = `${typeof rec.message === 'string' ? rec.message : ''} ${
    typeof rec.details === 'string' ? rec.details : ''
  } ${typeof rec.hint === 'string' ? rec.hint : ''}`.toLowerCase();
  const code = typeof rec.code === 'string' ? rec.code.toLowerCase() : '';
  const status = typeof rec.status === 'number' ? rec.status : null;

  if (msg.includes('jwt expired')) {
    return false;
  }

  if (
    msg.includes('invalid api key') ||
    msg.includes('no api key') ||
    msg.includes('invalid jwt') ||
    msg.includes('invalid authentication') ||
    msg.includes('signature is invalid') ||
    msg.includes('fetch failed') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound') ||
    msg.includes('getaddrinfo')
  ) {
    return true;
  }

  if (status === 401 && !msg.includes('expired')) {
    return true;
  }

  return code === 'pgrst301' || code === 'pgrst302';
}

function normalizeXRayCueRow(raw: unknown): EpisodeXRayCue | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.series_id !== 'string') {
    return null;
  }
  const startSec = Number(row.start_seconds ?? 0);
  const endSec = Number(row.end_seconds ?? 0);
  const episodeNumber = Number(row.episode_number ?? 1);
  const shotNumber = Number(row.shot_number ?? 1);

  return {
    id: row.id,
    series_id: row.series_id,
    episode_id: typeof row.episode_id === 'string' ? row.episode_id : null,
    episode_number: Number.isFinite(episodeNumber) && episodeNumber > 0 ? episodeNumber : 1,
    shot_number: Number.isFinite(shotNumber) && shotNumber > 0 ? shotNumber : 1,
    start_seconds: Number.isFinite(startSec) && startSec >= 0 ? startSec : 0,
    end_seconds:
      Number.isFinite(endSec) && endSec > (Number.isFinite(startSec) ? startSec : 0)
        ? endSec
        : (Number.isFinite(startSec) ? startSec : 0) + 5,
    scene_slugline: typeof row.scene_slugline === 'string' ? row.scene_slugline : '',
    shot_type: typeof row.shot_type === 'string' ? row.shot_type : 'medium',
    camera_motion: typeof row.camera_motion === 'string' ? row.camera_motion : 'static',
    tool_slug: typeof row.tool_slug === 'string' ? row.tool_slug : 'kling',
    model_label: typeof row.model_label === 'string' ? row.model_label : 'Kling AI',
    prompt_summary: typeof row.prompt_summary === 'string' ? row.prompt_summary : '',
    negative_prompt: typeof row.negative_prompt === 'string' ? row.negative_prompt : '',
    seed_lock: typeof row.seed_lock === 'string' ? row.seed_lock : null,
    character_names: Array.isArray(row.character_names)
      ? row.character_names.filter((name): name is string => typeof name === 'string')
      : [],
    human_craft_note:
      typeof row.human_craft_note === 'string' ? row.human_craft_note : '',
    provenance_hash:
      typeof row.provenance_hash === 'string' ? row.provenance_hash : null,
  };
}

function normalizeCraftComparisonRow(raw: unknown): SeriesCraftComparison | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (
    typeof row.id !== 'string' ||
    typeof row.series_id !== 'string' ||
    typeof row.raw_gen_image_url !== 'string' ||
    typeof row.crafted_final_image_url !== 'string'
  ) {
    return null;
  }

  const episodeNumber = Number(row.episode_number ?? 1);
  const shotNumberRaw =
    row.shot_number === null || row.shot_number === undefined
      ? null
      : Number(row.shot_number);
  const minutesRaw = Number(row.manual_minutes_logged ?? 15);
  const sortOrderRaw = Number(row.sort_order ?? 0);

  return {
    id: row.id,
    series_id: row.series_id,
    episode_number:
      Number.isFinite(episodeNumber) && episodeNumber >= 1
        ? Math.round(episodeNumber)
        : 1,
    shot_number:
      shotNumberRaw !== null &&
      Number.isFinite(shotNumberRaw) &&
      shotNumberRaw >= 1
        ? Math.round(shotNumberRaw)
        : null,
    title:
      typeof row.title === 'string' && row.title.trim()
        ? row.title.trim()
        : 'Craft Comparison',
    raw_gen_image_url: row.raw_gen_image_url,
    crafted_final_image_url: row.crafted_final_image_url,
    craft_categories: Array.isArray(row.craft_categories)
      ? row.craft_categories.filter(
          (cat): cat is string => typeof cat === 'string' && cat.trim().length > 0
        )
      : [],
    human_delta_note:
      typeof row.human_delta_note === 'string' ? row.human_delta_note : '',
    manual_minutes_logged:
      Number.isFinite(minutesRaw) && minutesRaw >= 1 && minutesRaw <= 2000
        ? Math.round(minutesRaw)
        : 15,
    model_used:
      typeof row.model_used === 'string' && row.model_used.trim()
        ? row.model_used.trim()
        : 'Multi-Model Pipeline',
    sort_order: Number.isFinite(sortOrderRaw) ? Math.round(sortOrderRaw) : 0,
    created_at:
      typeof row.created_at === 'string'
        ? row.created_at
        : '2026-12-18T00:00:00.000Z',
  };
}

function buildChroniclesShowcaseFallback(): {
  title: string;
  logline: string;
  synopsis: string;
  genreTags: string[];
  creatorHandle: string;
  creatorName: string;
  episodes: Episode[];
  showBibles: ShowBible[];
} {
  const episodes: Episode[] = [
    {
      id: CHRONICLES_EP1_ID,
      series_id: CHRONICLES_SERIES_ID,
      episode_number: 1,
      season_number: 1,
      title: 'Reel 01: Rain Over Sector 9',
      summary:
        'Anamorphic 2.35:1 establishing chapter introducing Kaelen and the recovered neural cassette.',
      video_provider: 'youtube',
      video_external_id: 'eRsGyueVLvQ',
      aspect_ratio: '2.35:1',
      duration_seconds: 888,
      thumbnail_url: null,
      ai_disclosure_label: true,
      views_count: 1420,
      created_at: '2026-12-18T00:00:00.000Z',
    },
  ];

  const showBibles: ShowBible[] = [
    {
      id: '44444444-4444-4444-4444-444444444444',
      series_id: CHRONICLES_SERIES_ID,
      episode_id: null,
      generation_stack: [
        {
          category: 'Video Motion',
          tool_slug: 'kling-1-6',
          tool_name: 'Kling 1.6 Pro',
          notes: 'Elements character lock across rain shots',
        },
        {
          category: 'Keyframes',
          tool_slug: 'comfyui',
          tool_name: 'ComfyUI / Flux Local',
          notes: 'Anamorphic 35mm base keyframes with locked seed',
        },
        {
          category: 'Voice & Foley',
          tool_slug: 'elevenlabs',
          tool_name: 'ElevenLabs STS',
          notes: 'Human actor dialogue converted via Speech-to-Speech',
        },
      ],
      character_sheets: [
        {
          name: 'Archivist Kaelen',
          seed: '384920194',
          sref_code: '--sref 4920194',
          lora_url: 'https://civitai.com',
          turnaround_img: '',
        },
      ],
      prompt_ledger: [
        {
          shot_timestamp: '00:00-00:18',
          episode_number: 1,
          shot_number: 1,
          start_seconds: 0,
          end_seconds: 18,
          scene_slugline: 'EXT. SECTOR 9 RAIN ALLEY — NIGHT',
          shot_type: 'establishing',
          camera_motion: 'slow_push_in',
          tool_slug: 'kling-1-6',
          model_label: 'Kling 1.6 Pro',
          positive_prompt:
            '35mm anamorphic wide shot, rain-slicked Sector 9 alley, tungsten sodium rim light, Kodachrome grain, Archivist Kaelen silhouette under neon awning',
          negative_prompt: 'face morphing, plastic skin, oversaturated magenta',
          sampler: 'Kling 1.6 Pro',
          cfg: 6.5,
          seed_lock: '384920194',
          character_names: ['Archivist Kaelen'],
          human_craft_note:
            'Hand-keyframed rain puddle reflections and tungsten halation LUT in DaVinci Resolve.',
        },
        {
          shot_timestamp: '00:18-00:42',
          episode_number: 1,
          shot_number: 2,
          start_seconds: 18,
          end_seconds: 42,
          scene_slugline: 'INT. MAGNETIC DECK ARCHIVE — NIGHT',
          shot_type: 'medium',
          camera_motion: 'tracking_dolly',
          tool_slug: 'comfyui',
          model_label: 'ComfyUI / Flux Local',
          positive_prompt:
            'Medium tracking shot of Archivist Kaelen threading corroded magnetic tape inside brushed steel deck, warm CRT monitor glow, shallow 50mm anamorphic focus',
          negative_prompt: 'warped text, extra fingers, motion smear',
          sampler: 'DPM++ 2M Karras',
          cfg: 7.0,
          seed_lock: '384920194',
          character_names: ['Archivist Kaelen'],
          human_craft_note:
            'ControlNet depth pass locked deck geometry; manual rotoscoped tape spool motion.',
        },
        {
          shot_timestamp: '00:42-01:12',
          episode_number: 1,
          shot_number: 3,
          start_seconds: 42,
          end_seconds: 72,
          scene_slugline: 'CU. NEURAL CASSETTE SIGNAL — CONTINUOUS',
          shot_type: 'insert',
          camera_motion: 'static',
          tool_slug: 'veo-3',
          model_label: 'Google Veo 3',
          positive_prompt:
            'Macro insert of analog oscilloscope waveform snapping into focus over wet asphalt reflections, crisp optical lens flare and subtle tape hiss ambience',
          negative_prompt: 'blurry digits, warped glass, jitter',
          sampler: 'Veo 3.1 Native',
          cfg: 6.0,
          seed_lock: '91024411',
          character_names: ['Archivist Kaelen'],
          human_craft_note:
            'Live human voiceover stem synced to frame-accurate oscilloscope HUD overlay.',
        },
      ],
      world_lore_markdown:
        '### Canon Rules of New Kowloon (2084)\n- Synthetic memories decay after 72 hours unless anchored to physical magnetic tape.\n- Civic Watch drones patrol above the 40th floor; street-level transit runs under perpetual acid drizzle.',
      timeline_rules_markdown:
        '- **2079:** Neural Reel Act criminalizes unwatermarked memory recording.\n- **2084 (Present):** Kaelen recovers Reel 01 in Sector 9.',
      human_authorship_log: {
        script_author: '100% Human Original Screenplay (Kaelen Voss, WGA Reg #992814)',
        manual_inpainting_hours: 8.5,
        nle_editor: 'DaVinci Resolve Studio 19',
        compositing_notes:
          'Manual multi-layer rotoscoping across 19 cuts, custom film halation LUT, and hand-keyframed HUD overlays.',
        voice_provenance:
          'Live human vocal performance recorded on Shure SM7B, timbre-shifted via ElevenLabs Speech-to-Speech.',
      },
      updated_at: '2026-12-18T00:00:00.000Z',
    },
  ];

  return {
    title: 'Chronicles of Synthetica',
    logline:
      'An archival investigator reconstructs illegal synthetic memories across shifting aspect ratios.',
    synopsis:
      'Set in 2084 New Kowloon, an analog tape restorer uncovers a multi-generational conspiracy hidden inside corrupted neural reels.',
    genreTags: ['Cyberpunk', 'Neo-Noir', 'Hard Sci-Fi'],
    creatorHandle: 'neon_auteur',
    creatorName: 'Kaelen Voss',
    episodes,
    showBibles,
  };
}

function buildChroniclesMetadata(): Metadata {
  const origin = getCanonicalSiteOrigin();
  const canonicalUrl = `${origin}/series/${CHRONICLES_SLUG}`;
  const fallback = buildChroniclesShowcaseFallback();
  return {
    title: fallback.title,
    description: fallback.logline,
    alternates: { canonical: canonicalUrl },
    openGraph: {
      title: fallback.title,
      description: fallback.logline,
      type: 'video.tv_show',
      url: canonicalUrl,
    },
    twitter: {
      card: 'summary_large_image',
      title: fallback.title,
      description: fallback.logline,
    },
  };
}

function normalizeTabParam(rawTab: string | undefined): ShowBibleTabKey | undefined {
  if (!rawTab) return undefined;
  const normalized = rawTab.trim().toLowerCase();
  if (normalized === 'prompts') return 'prompts';
  if (normalized === 'stack' || normalized === 'tools') return 'stack';
  if (normalized === 'characters' || normalized === 'cast') return 'characters';
  if (normalized === 'lore') return 'lore';
  if (normalized === 'usco' || normalized === 'provenance') return 'usco';
  return undefined;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;

  if (!isSupabaseConfigured()) {
    return slug === CHRONICLES_SLUG
      ? buildChroniclesMetadata()
      : { title: 'Series Theater' };
  }

  try {
    const supabase = await createClient();
    const { data: series, error: seriesError } = await supabase
      .from('series')
      .select('slug, title, logline')
      .eq('slug', slug)
      .maybeSingle();

    if (!series) {
      if (slug === CHRONICLES_SLUG && isLocalSupabaseAuthOrNetworkError(seriesError)) {
        return buildChroniclesMetadata();
      }
      return { title: 'Series Not Found' };
    }

    const origin = getCanonicalSiteOrigin();
    const canonicalUrl = `${origin}/series/${encodeURIComponent(series.slug)}`;

    return {
      title: series.title,
      description: series.logline,
      alternates: {
        canonical: canonicalUrl,
      },
      openGraph: {
        title: series.title,
        description: series.logline,
        type: 'video.tv_show',
        url: canonicalUrl,
      },
      twitter: {
        card: 'summary_large_image',
        title: series.title,
        description: series.logline,
      },
    };
  } catch (err) {
    if (slug === CHRONICLES_SLUG && isLocalSupabaseAuthOrNetworkError(err)) {
      return buildChroniclesMetadata();
    }
    return { title: 'Series Not Found' };
  }
}

export default async function SeriesPage({ params, searchParams }: SeriesPageProps) {
  const [{ slug }, queryParams, { user }] = await Promise.all([
    params,
    searchParams,
    getCurrentUserContext(),
  ]);

  const renderChroniclesFallback = () => {
    const fallback = buildChroniclesShowcaseFallback();
    const requestedEp = Number.parseInt(queryParams.ep ?? '', 10);
    const matchedIndex = Number.isInteger(requestedEp)
      ? fallback.episodes.findIndex((ep) => ep.episode_number === requestedEp)
      : -1;
    const initialEpisodeIndex = matchedIndex >= 0 ? matchedIndex : 0;
    const initialTab = normalizeTabParam(queryParams.tab);

    const tvSeriesJsonLd = buildSeriesPageJsonLd({
      series: {
        slug: CHRONICLES_SLUG,
        title: fallback.title,
        logline: fallback.logline,
        genre_tags: fallback.genreTags,
        created_at: '2026-12-18T00:00:00.000Z',
      },
      creatorHandle: fallback.creatorHandle,
      creatorName: fallback.creatorName,
      episodes: fallback.episodes,
      ratingSummary: FALLBACK_EMPTY_RATING,
    });

    return (
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: serializeJsonLd(tvSeriesJsonLd),
          }}
        />

        <SeriesTheater
          seriesId={CHRONICLES_SERIES_ID}
          seriesSlug={CHRONICLES_SLUG}
          seriesTitle={fallback.title}
          seriesLogline={fallback.logline}
          seriesSynopsis={fallback.synopsis}
          seriesPosterUrl={null}
          genreTags={fallback.genreTags}
          endorsements={{ consistency: 42, lore: 31, sound: 27 }}
          creatorHandle={fallback.creatorHandle}
          creatorName={fallback.creatorName}
          creatorAvatarUrl={null}
          uscoVerified={true}
          episodes={fallback.episodes}
          showBibles={fallback.showBibles}
          initialXRayCues={[]}
          initialEpisodeIndex={initialEpisodeIndex}
          initialTab={initialTab}
          ratingSummary={FALLBACK_EMPTY_RATING}
          initialBookmarked={false}
          isAuthenticated={false}
        />
      </>
    );
  };

  if (!isSupabaseConfigured()) {
    if (slug === CHRONICLES_SLUG) {
      return renderChroniclesFallback();
    }
    notFound();
  }

  const supabase = await createClient();

  let series: Record<string, unknown> | null = null;
  let seriesQueryError: unknown = null;

  try {
    const { data, error } = await supabase
      .from('series')
      .select(
        `
        *,
        creators ( id, handle, display_name, bio, avatar_url, tier, is_claimed )
      `
      )
      .eq('slug', slug)
      .maybeSingle();

    series = (data as Record<string, unknown> | null) ?? null;
    seriesQueryError = error;
  } catch (err) {
    seriesQueryError = err;
  }

  if (!series) {
    if (
      slug === CHRONICLES_SLUG &&
      isLocalSupabaseAuthOrNetworkError(seriesQueryError)
    ) {
      return renderChroniclesFallback();
    }
    notFound();
  }

  const rawCreators = series.creators as
    | {
        id?: string;
        handle?: string;
        display_name?: string;
        avatar_url?: string | null;
      }
    | Array<{
        id?: string;
        handle?: string;
        display_name?: string;
        avatar_url?: string | null;
      }>
    | null;
  const creator = Array.isArray(rawCreators) ? rawCreators[0] : rawCreators;
  const seriesId = String(series.id);
  const seriesSlug = String(series.slug);
  const seriesTitle = String(series.title);
  const seriesLogline = String(series.logline);
  const seriesSynopsis =
    typeof series.synopsis === 'string' ? series.synopsis : null;
  const seriesPosterUrl =
    typeof series.cover_poster_url === 'string' ? series.cover_poster_url : null;
  const creatorId = creator?.id ?? String(series.creator_id);
  const creatorHandle = creator?.handle ?? 'unknown';
  const creatorName = creator?.display_name ?? creatorHandle;
  const creatorAvatarUrl = creator?.avatar_url ?? null;

  const [
    episodesRes,
    biblesRes,
    xRayRes,
    craftComparisonsRes,
    interactionState,
  ] = await Promise.all([
    supabase
      .from('episodes')
      .select('*')
      .eq('series_id', seriesId)
      .order('season_number', { ascending: true })
      .order('episode_number', { ascending: true }),
    supabase.from('show_bibles').select('*').eq('series_id', seriesId),
    supabase
      .from('episode_xray_cues')
      .select('*')
      .eq('series_id', seriesId)
      .order('episode_number', { ascending: true })
      .order('start_seconds', { ascending: true }),
    supabase
      .from('series_craft_comparisons')
      .select('*')
      .eq('series_id', seriesId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    getSeriesInteractionState(seriesId, creatorId, user?.id ?? null),
  ]);

  let initialXRayCues: EpisodeXRayCue[] = [];
  if (xRayRes.error) {
    if (!isMissingSchemaError(xRayRes.error)) {
      console.warn(
        '[SeriesPage] episode_xray_cues query warning:',
        xRayRes.error.message
      );
    }
  } else {
    initialXRayCues = (xRayRes.data ?? [])
      .map((row) => normalizeXRayCueRow(row))
      .filter((cue): cue is EpisodeXRayCue => cue !== null);
  }

  let dbCraftComparisons: SeriesCraftComparison[] = [];
  if (craftComparisonsRes.error) {
    if (!isMissingSchemaError(craftComparisonsRes.error)) {
      console.warn(
        '[SeriesPage] series_craft_comparisons query warning:',
        craftComparisonsRes.error.message
      );
    }
  } else {
    dbCraftComparisons = (craftComparisonsRes.data ?? [])
      .map((row) => normalizeCraftComparisonRow(row))
      .filter((item): item is SeriesCraftComparison => item !== null);
  }

  const episodes = (episodesRes.data ?? []) as Episode[];
  const baseShowBibles = ((biblesRes.data ?? []) as RawShowBibleRow[]).map(
    normalizeShowBible
  );
  const showBibles: ShowBible[] =
    dbCraftComparisons.length === 0
      ? baseShowBibles
      : baseShowBibles.length > 0
        ? (() => {
            const primaryIdx = baseShowBibles.findIndex(
              (b) => b.episode_id === null
            );
            const targetIdx = primaryIdx >= 0 ? primaryIdx : 0;
            return baseShowBibles.map((bible, idx) =>
              idx === targetIdx
                ? {
                    ...bible,
                    human_authorship_log: {
                      ...bible.human_authorship_log,
                      craft_comparisons: dbCraftComparisons,
                    },
                  }
                : bible
            );
          })()
        : [
            {
              id: `craft-proof-${seriesId}`,
              series_id: seriesId,
              episode_id: null,
              generation_stack: [],
              character_sheets: [],
              prompt_ledger: [],
              world_lore_markdown: null,
              timeline_rules_markdown: null,
              human_authorship_log: {
                craft_comparisons: dbCraftComparisons,
              },
              updated_at:
                dbCraftComparisons[0]?.created_at ?? new Date().toISOString(),
            },
          ];

  const requestedEp = Number.parseInt(queryParams.ep ?? '', 10);
  const matchedIndex = Number.isInteger(requestedEp)
    ? episodes.findIndex((ep) => ep.episode_number === requestedEp)
    : -1;
  const initialEpisodeIndex = matchedIndex >= 0 ? matchedIndex : 0;
  const initialTab = normalizeTabParam(queryParams.tab);

  const genreTags = Array.isArray(series.genre_tags) ? (series.genre_tags as string[]) : [];

  const tvSeriesJsonLd = buildSeriesPageJsonLd({
    series: {
      slug: seriesSlug,
      title: seriesTitle,
      logline: seriesLogline,
      genre_tags: genreTags,
      created_at: String(series.created_at ?? ''),
    },
    creatorHandle,
    creatorName,
    episodes,
    ratingSummary: interactionState.ratingSummary,
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: serializeJsonLd(tvSeriesJsonLd),
        }}
      />

      <SeriesTheater
        seriesId={seriesId}
        seriesSlug={seriesSlug}
        seriesTitle={seriesTitle}
        seriesLogline={seriesLogline}
        seriesSynopsis={seriesSynopsis}
        seriesPosterUrl={seriesPosterUrl}
        genreTags={genreTags}
        endorsements={{
          consistency: Number(series.endorsement_consistency ?? 0),
          lore: Number(series.endorsement_lore ?? 0),
          sound: Number(series.endorsement_sound ?? 0),
        }}
        creatorHandle={creatorHandle}
        creatorName={creatorName}
        creatorAvatarUrl={creatorAvatarUrl}
        uscoVerified={Boolean(series.usco_human_authorship_verified)}
        episodes={episodes}
        showBibles={showBibles}
        initialXRayCues={initialXRayCues}
        initialEpisodeIndex={initialEpisodeIndex}
        initialTab={initialTab}
        ratingSummary={interactionState.ratingSummary}
        initialBookmarked={interactionState.isBookmarked}
        isAuthenticated={Boolean(user)}
      />
    </>
  );
}
