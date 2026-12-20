import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import {
  getCurrentUserContext,
  getSeriesInteractionState,
} from '@/lib/data/queries';
import {
  clampMakerLevel,
  normalizeCreatorClassState,
  type ProfileClass,
} from '@/lib/constants/classes';
import {
  normalizeShowBible,
  type AspectRatio,
  type CreatorTier,
  type Episode,
  type RawShowBibleRow,
  type SeriesRatingSummary,
  type ShowBible,
} from '@/lib/types/database.types';
import type { EpisodeXRayCue } from '@/lib/types/phase7-comfy-xray.types';
import type { SeriesCraftComparison } from '@/lib/types/phase8-finishing-nle.types';
import type {
  EndorsementCategory,
  LoreEntryKind,
  PlotPollOption,
  SeriesLorePost,
  SeriesPlotPollWithTallies,
  StoryboardPilotFrame,
} from '@/lib/types/phase10-community-pilots-hooks.types';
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

const EPISODES_BASE_COLUMNS =
  'id, series_id, episode_number, season_number, title, summary, video_provider, video_external_id, aspect_ratio, duration_seconds, thumbnail_url, ai_disclosure_label, views_count, created_at';

const EPISODES_PHASE10_COLUMNS = `${EPISODES_BASE_COLUMNS}, is_storyboard_pilot, storyboard_pilot_frames, pilot_room_tone, pilot_greenlight_count`;

const SERIES_BASE_SELECT = `
  *,
  creators ( id, auth_user_id, handle, display_name, bio, avatar_url, tier, is_claimed )
`;

const SERIES_WITH_CLASS_SELECT = `
  *,
  creators ( id, auth_user_id, handle, display_name, bio, avatar_url, tier, is_claimed, profile_class, maker_level, maker_badge_active )
`;

interface SeriesCreatorJoinRow {
  id?: string;
  auth_user_id?: string | null;
  handle?: string;
  display_name?: string;
  avatar_url?: string | null;
  tier?: CreatorTier | null;
  is_claimed?: boolean | null;
  profile_class?: ProfileClass | null;
  maker_level?: number | null;
  maker_badge_active?: boolean | null;
}

interface LoreCreatorRankRow {
  auth_user_id?: string | null;
  handle?: string | null;
  tier?: CreatorTier | null;
  profile_class?: ProfileClass | null;
  maker_level?: number | null;
  maker_badge_active?: boolean | null;
}

const VALID_ASPECT_RATIOS = new Set<AspectRatio>([
  '16:9',
  '2.35:1',
  '4:3',
  '9:16',
  '1:1',
]);

const VALID_PROFILE_CLASSES = new Set<ProfileClass>([
  'collector',
  'patron',
  'maker',
]);

const VALID_LORE_KINDS = new Set<LoreEntryKind>([
  'technical_qa',
  'lore_theory',
  'continuity_spot',
]);

const VALID_ENDORSEMENT_CATEGORIES = new Set<EndorsementCategory>([
  'consistency',
  'lore',
  'sound',
]);

function normalizePilotFrames(raw: unknown): StoryboardPilotFrame[] {
  if (!Array.isArray(raw)) return [];
  const frames: StoryboardPilotFrame[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const rawShot = Number(rec.shotNumber ?? i + 1);
    const rawDuration = Number(rec.durationSeconds ?? 5);
    const aspectCandidate =
      typeof rec.aspectRatio === 'string' ? (rec.aspectRatio as AspectRatio) : '16:9';
    frames.push({
      shotNumber: Number.isFinite(rawShot) && rawShot > 0 ? Math.round(rawShot) : i + 1,
      durationSeconds:
        Number.isFinite(rawDuration) && rawDuration > 0
          ? Math.min(60, Math.max(1.5, rawDuration))
          : 5,
      aspectRatio: VALID_ASPECT_RATIOS.has(aspectCandidate) ? aspectCandidate : '16:9',
      imageUrl: typeof rec.imageUrl === 'string' ? rec.imageUrl : null,
      sceneSlugline:
        typeof rec.sceneSlugline === 'string' ? rec.sceneSlugline : '',
      cameraMotion:
        typeof rec.cameraMotion === 'string' ? rec.cameraMotion : 'static',
      speakerName: typeof rec.speakerName === 'string' ? rec.speakerName : '',
      dialogueLine: typeof rec.dialogueLine === 'string' ? rec.dialogueLine : '',
      sfxNote: typeof rec.sfxNote === 'string' ? rec.sfxNote : '',
      toolSlug: typeof rec.toolSlug === 'string' ? rec.toolSlug : 'kling',
    });
  }
  return frames;
}

function normalizeEpisodeRow(raw: unknown): Episode | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.id !== 'string' || typeof row.series_id !== 'string') return null;
  const pilotFrames = normalizePilotFrames(row.storyboard_pilot_frames);
  const greenlightRaw = Number(row.pilot_greenlight_count ?? 0);

  return {
    id: row.id,
    series_id: row.series_id,
    episode_number: Number(row.episode_number ?? 1),
    season_number: Number(row.season_number ?? 1),
    title: typeof row.title === 'string' ? row.title : 'Untitled Episode',
    summary: typeof row.summary === 'string' ? row.summary : null,
    video_provider:
      row.video_provider === 'vimeo' || row.video_provider === 'bunny_stream'
        ? row.video_provider
        : 'youtube',
    video_external_id:
      typeof row.video_external_id === 'string' ? row.video_external_id : '',
    aspect_ratio:
      typeof row.aspect_ratio === 'string' &&
      VALID_ASPECT_RATIOS.has(row.aspect_ratio as AspectRatio)
        ? (row.aspect_ratio as AspectRatio)
        : '16:9',
    duration_seconds: Number(row.duration_seconds ?? 0),
    thumbnail_url: typeof row.thumbnail_url === 'string' ? row.thumbnail_url : null,
    ai_disclosure_label: Boolean(row.ai_disclosure_label ?? true),
    views_count: Number(row.views_count ?? 0),
    created_at:
      typeof row.created_at === 'string'
        ? row.created_at
        : '2026-12-18T00:00:00.000Z',
    is_storyboard_pilot: Boolean(row.is_storyboard_pilot),
    storyboard_pilot_frames: pilotFrames.length > 0 ? pilotFrames : undefined,
    pilot_room_tone:
      typeof row.pilot_room_tone === 'string'
        ? row.pilot_room_tone
        : 'cinema_room_air',
    pilot_greenlight_count:
      Number.isFinite(greenlightRaw) && greenlightRaw >= 0
        ? Math.round(greenlightRaw)
        : 0,
  };
}

function normalizeLorePostRow(raw: unknown): SeriesLorePost | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (
    typeof row.id !== 'string' ||
    typeof row.series_id !== 'string' ||
    typeof row.author_user_id !== 'string'
  ) {
    return null;
  }

  const classCandidate =
    typeof row.author_class === 'string'
      ? (row.author_class as ProfileClass)
      : 'collector';
  const kindCandidate =
    typeof row.entry_kind === 'string'
      ? (row.entry_kind as LoreEntryKind)
      : 'technical_qa';

  const epRaw =
    row.episode_number === null || row.episode_number === undefined
      ? null
      : Number(row.episode_number);
  const tsRaw =
    row.shot_timestamp_seconds === null || row.shot_timestamp_seconds === undefined
      ? null
      : Number(row.shot_timestamp_seconds);
  const helpfulRaw = Number(row.helpful_count ?? 0);

  return {
    id: row.id,
    series_id: row.series_id,
    episode_number:
      epRaw !== null && Number.isFinite(epRaw) && epRaw > 0
        ? Math.round(epRaw)
        : null,
    author_user_id: row.author_user_id,
    author_display_name:
      typeof row.author_display_name === 'string' && row.author_display_name.trim()
        ? row.author_display_name.trim()
        : 'Viewer',
    author_handle:
      typeof row.author_handle === 'string' && row.author_handle.trim()
        ? row.author_handle.trim()
        : null,
    author_class: VALID_PROFILE_CLASSES.has(classCandidate)
      ? classCandidate
      : 'collector',
    entry_kind: VALID_LORE_KINDS.has(kindCandidate)
      ? kindCandidate
      : 'technical_qa',
    shot_timestamp_seconds:
      tsRaw !== null && Number.isFinite(tsRaw) && tsRaw >= 0
        ? Math.floor(tsRaw)
        : null,
    headline: typeof row.headline === 'string' ? row.headline : '',
    body: typeof row.body === 'string' ? row.body : '',
    director_reply:
      typeof row.director_reply === 'string' && row.director_reply.trim()
        ? row.director_reply
        : null,
    director_replied_at:
      typeof row.director_replied_at === 'string' ? row.director_replied_at : null,
    is_canonized: Boolean(row.is_canonized),
    helpful_count:
      Number.isFinite(helpfulRaw) && helpfulRaw >= 0 ? Math.round(helpfulRaw) : 0,
    created_at:
      typeof row.created_at === 'string'
        ? row.created_at
        : '2026-12-18T00:00:00.000Z',
  };
}

function buildPlotPollsWithTallies(
  rawPolls: unknown[],
  rawVotes: unknown[],
  viewerUserId: string | null
): SeriesPlotPollWithTallies[] {
  const votesByPoll = new Map<
    string,
    Array<{ user_id: string; option_id: string }>
  >();

  for (const item of rawVotes) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    if (
      typeof row.poll_id !== 'string' ||
      typeof row.user_id !== 'string' ||
      typeof row.option_id !== 'string'
    ) {
      continue;
    }
    const existing = votesByPoll.get(row.poll_id) ?? [];
    existing.push({ user_id: row.user_id, option_id: row.option_id });
    votesByPoll.set(row.poll_id, existing);
  }

  const polls: SeriesPlotPollWithTallies[] = [];
  for (const item of rawPolls) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    if (
      typeof row.id !== 'string' ||
      typeof row.series_id !== 'string' ||
      typeof row.question !== 'string'
    ) {
      continue;
    }

    const parsedOptions: PlotPollOption[] = [];
    if (Array.isArray(row.options)) {
      for (let i = 0; i < row.options.length; i += 1) {
        const opt = row.options[i];
        if (!opt || typeof opt !== 'object' || Array.isArray(opt)) continue;
        const optRec = opt as Record<string, unknown>;
        if (typeof optRec.label !== 'string' || !optRec.label.trim()) continue;
        parsedOptions.push({
          id:
            typeof optRec.id === 'string' && optRec.id.trim()
              ? optRec.id.trim()
              : `opt_${i + 1}`,
          label: optRec.label.trim(),
          description:
            typeof optRec.description === 'string'
              ? optRec.description
              : undefined,
        });
      }
    }

    if (parsedOptions.length < 2) continue;

    const pollVotes = votesByPoll.get(row.id) ?? [];
    const countsByOption = new Map<string, number>();
    let viewerVoteOptionId: string | null = null;

    for (const vote of pollVotes) {
      countsByOption.set(
        vote.option_id,
        (countsByOption.get(vote.option_id) ?? 0) + 1
      );
      if (viewerUserId && vote.user_id === viewerUserId) {
        viewerVoteOptionId = vote.option_id;
      }
    }

    const totalVotes = parsedOptions.reduce(
      (sum, opt) => sum + (countsByOption.get(opt.id) ?? 0),
      0
    );

    const epRaw = Number(row.episode_number ?? 1);
    polls.push({
      id: row.id,
      series_id: row.series_id,
      episode_number: Number.isFinite(epRaw) && epRaw > 0 ? Math.round(epRaw) : 1,
      question: row.question,
      options: parsedOptions.map((opt) => {
        const votes = countsByOption.get(opt.id) ?? 0;
        return {
          ...opt,
          votes,
          percentage:
            totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0,
        };
      }),
      totalVotes,
      viewerVoteOptionId,
      is_open: row.is_open !== false,
      closes_at: typeof row.closes_at === 'string' ? row.closes_at : null,
      created_at:
        typeof row.created_at === 'string'
          ? row.created_at
          : '2026-12-18T00:00:00.000Z',
    });
  }

  return polls;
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
          initialLorePosts={[]}
          initialPlotPolls={[]}
          initialEndorsedCategories={[]}
          initialStackSaved={false}
          initialSubscribed={false}
          initialGreenlitEpisodeIds={[]}
          isSeriesOwnerOrCurator={false}
          isCurator={false}
          schema0010Applied={false}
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
    const primaryRes = await supabase
      .from('series')
      .select(SERIES_WITH_CLASS_SELECT)
      .eq('slug', slug)
      .maybeSingle();

    if (primaryRes.error && isMissingSchemaError(primaryRes.error)) {
      const fallbackRes = await supabase
        .from('series')
        .select(SERIES_BASE_SELECT)
        .eq('slug', slug)
        .maybeSingle();
      series = (fallbackRes.data as Record<string, unknown> | null) ?? null;
      seriesQueryError = fallbackRes.error;
    } else {
      series = (primaryRes.data as Record<string, unknown> | null) ?? null;
      seriesQueryError = primaryRes.error;
    }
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
    | SeriesCreatorJoinRow
    | SeriesCreatorJoinRow[]
    | null;
  const creator = Array.isArray(rawCreators) ? rawCreators[0] : rawCreators;
  const creatorClassState = normalizeCreatorClassState(
    creator
      ? {
          tier: creator.tier ?? undefined,
          profile_class: creator.profile_class ?? undefined,
          maker_level:
            typeof creator.maker_level === 'number'
              ? clampMakerLevel(creator.maker_level)
              : undefined,
          maker_badge_active: creator.maker_badge_active ?? undefined,
        }
      : null
  );
  const creatorAuthUserId =
    typeof creator?.auth_user_id === 'string' ? creator.auth_user_id : null;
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

  const isCurator = Boolean(user && isUserAdmin(user.email));
  const isSeriesOwnerOrCurator = Boolean(
    user &&
      (isCurator ||
        (creatorAuthUserId !== null && creatorAuthUserId === user.id))
  );

  const [
    episodesPhase10Res,
    biblesRes,
    xRayRes,
    craftComparisonsRes,
    interactionState,
    lorePostsRes,
    plotPollsRes,
    viewerEndorsementsRes,
    viewerSavedStackRes,
    viewerGreenlightsRes,
    viewerSubscriptionRes,
  ] = await Promise.all([
    supabase
      .from('episodes')
      .select(EPISODES_PHASE10_COLUMNS)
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
    supabase
      .from('series_lore_posts')
      .select(
        'id, series_id, episode_number, author_user_id, author_display_name, author_handle, author_class, entry_kind, shot_timestamp_seconds, headline, body, director_reply, director_replied_at, is_canonized, helpful_count, created_at'
      )
      .eq('series_id', seriesId)
      .order('is_canonized', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('series_plot_polls')
      .select(
        'id, series_id, episode_number, question, options, is_open, closes_at, created_at'
      )
      .eq('series_id', seriesId)
      .order('is_open', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(10),
    user
      ? supabase
          .from('series_endorsements')
          .select('category')
          .eq('series_id', seriesId)
          .eq('user_id', user.id)
      : Promise.resolve({ data: [], error: null }),
    user
      ? supabase
          .from('viewer_saved_stacks')
          .select('id, show_bible_id')
          .eq('series_id', seriesId)
          .eq('viewer_user_id', user.id)
          .limit(1)
      : Promise.resolve({ data: [], error: null }),
    user
      ? supabase
          .from('episode_pilot_greenlights')
          .select('episode_id')
          .eq('series_id', seriesId)
          .eq('user_id', user.id)
      : Promise.resolve({ data: [], error: null }),
    user
      ? supabase
          .from('series_subscriptions')
          .select('id, is_active')
          .eq('series_id', seriesId)
          .eq('user_id', user.id)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);

  let schema0010Applied = true;

  let episodes: Episode[] = [];
  if (episodesPhase10Res.error) {
    if (isMissingSchemaError(episodesPhase10Res.error)) {
      schema0010Applied = false;
      const fallbackEpisodesRes = await supabase
        .from('episodes')
        .select(EPISODES_BASE_COLUMNS)
        .eq('series_id', seriesId)
        .order('season_number', { ascending: true })
        .order('episode_number', { ascending: true });
      episodes = (fallbackEpisodesRes.data ?? [])
        .map((row) => normalizeEpisodeRow(row))
        .filter((ep): ep is Episode => ep !== null);
    } else {
      console.warn(
        '[SeriesPage] episodes query warning:',
        episodesPhase10Res.error.message
      );
    }
  } else {
    episodes = (episodesPhase10Res.data ?? [])
      .map((row) => normalizeEpisodeRow(row))
      .filter((ep): ep is Episode => ep !== null);
  }

  let initialLorePosts: SeriesLorePost[] = [];
  if (lorePostsRes.error) {
    if (isMissingSchemaError(lorePostsRes.error)) {
      schema0010Applied = false;
    } else {
      console.warn(
        '[SeriesPage] series_lore_posts query warning:',
        lorePostsRes.error.message
      );
    }
  } else {
    initialLorePosts = (lorePostsRes.data ?? [])
      .map((row) => normalizeLorePostRow(row))
      .filter((post): post is SeriesLorePost => post !== null);

    if (initialLorePosts.length > 0) {
      const authorUserIds = Array.from(
        new Set(
          initialLorePosts
            .map((post) => post.author_user_id.trim())
            .filter(Boolean)
        )
      );
      const authorHandles = Array.from(
        new Set(
          initialLorePosts
            .map((post) => post.author_handle?.trim() ?? '')
            .filter(Boolean)
        )
      );

      const loadLoreCreators = async (
        column: 'auth_user_id' | 'handle',
        values: string[]
      ): Promise<{ rows: LoreCreatorRankRow[]; hasClassColumns: boolean }> => {
        if (values.length === 0) return { rows: [], hasClassColumns: true };
        const res = await supabase
          .from('creators')
          .select(
            'auth_user_id, handle, tier, profile_class, maker_level, maker_badge_active'
          )
          .in(column, values);

        if (res.error && isMissingSchemaError(res.error)) {
          const fallbackRes = await supabase
            .from('creators')
            .select('auth_user_id, handle, tier')
            .in(column, values);
          if (fallbackRes.error) {
            console.warn(
              '[SeriesPage] lore creators fallback query warning:',
              fallbackRes.error.message
            );
            return { rows: [], hasClassColumns: false };
          }
          return {
            rows: (fallbackRes.data ?? []) as LoreCreatorRankRow[],
            hasClassColumns: false,
          };
        }

        if (res.error) {
          console.warn(
            '[SeriesPage] lore creators query warning:',
            res.error.message
          );
          return { rows: [], hasClassColumns: true };
        }

        return {
          rows: (res.data ?? []) as LoreCreatorRankRow[],
          hasClassColumns: true,
        };
      };

      const [byUserRes, byHandleRes] = await Promise.all([
        loadLoreCreators('auth_user_id', authorUserIds),
        loadLoreCreators('handle', authorHandles),
      ]);

      const rankByUserId = new Map<string, number>();
      const rankByHandle = new Map<string, number>();

      const registerCreatorRank = (
        row: LoreCreatorRankRow,
        hasClassColumns: boolean
      ) => {
        let resolvedLevel: number | null = null;
        if (hasClassColumns) {
          if (
            row.profile_class === 'maker' &&
            typeof row.maker_level === 'number'
          ) {
            resolvedLevel = clampMakerLevel(row.maker_level);
          }
        } else {
          const normalized = normalizeCreatorClassState({
            tier: row.tier ?? undefined,
          });
          if (normalized.profile_class === 'maker') {
            resolvedLevel = normalized.maker_level;
          }
        }

        if (resolvedLevel === null) return;
        if (typeof row.auth_user_id === 'string' && row.auth_user_id.trim()) {
          rankByUserId.set(row.auth_user_id.trim(), resolvedLevel);
        }
        if (typeof row.handle === 'string' && row.handle.trim()) {
          rankByHandle.set(row.handle.trim().toLowerCase(), resolvedLevel);
        }
      };

      for (const row of byUserRes.rows) {
        registerCreatorRank(row, byUserRes.hasClassColumns);
      }
      for (const row of byHandleRes.rows) {
        registerCreatorRank(row, byHandleRes.hasClassColumns);
      }

      initialLorePosts = initialLorePosts.map((post) => {
        const matchedLevel =
          rankByUserId.get(post.author_user_id.trim()) ??
          (post.author_handle
            ? rankByHandle.get(post.author_handle.trim().toLowerCase())
            : undefined);
        return matchedLevel !== undefined
          ? { ...post, author_maker_level: matchedLevel }
          : post;
      });
    }
  }

  let initialPlotPolls: SeriesPlotPollWithTallies[] = [];
  if (plotPollsRes.error) {
    if (isMissingSchemaError(plotPollsRes.error)) {
      schema0010Applied = false;
    } else {
      console.warn(
        '[SeriesPage] series_plot_polls query warning:',
        plotPollsRes.error.message
      );
    }
  } else if (Array.isArray(plotPollsRes.data) && plotPollsRes.data.length > 0) {
    const pollIds = plotPollsRes.data
      .map((row) =>
        row && typeof row === 'object' && 'id' in row
          ? String((row as { id: unknown }).id)
          : ''
      )
      .filter(Boolean);
    let rawVotes: unknown[] = [];
    if (pollIds.length > 0) {
      const votesRes = await supabase
        .from('series_plot_poll_votes')
        .select('poll_id, user_id, option_id')
        .in('poll_id', pollIds);
      if (votesRes.error) {
        if (isMissingSchemaError(votesRes.error)) {
          schema0010Applied = false;
        } else {
          console.warn(
            '[SeriesPage] series_plot_poll_votes query warning:',
            votesRes.error.message
          );
        }
      } else {
        rawVotes = votesRes.data ?? [];
      }
    }
    initialPlotPolls = buildPlotPollsWithTallies(
      plotPollsRes.data,
      rawVotes,
      user?.id ?? null
    );
  }

  let initialEndorsedCategories: EndorsementCategory[] = [];
  if (viewerEndorsementsRes.error) {
    if (isMissingSchemaError(viewerEndorsementsRes.error)) {
      schema0010Applied = false;
    } else {
      console.warn(
        '[SeriesPage] series_endorsements query warning:',
        viewerEndorsementsRes.error.message
      );
    }
  } else if (Array.isArray(viewerEndorsementsRes.data)) {
    initialEndorsedCategories = viewerEndorsementsRes.data
      .map((row) =>
        row && typeof row === 'object' && 'category' in row
          ? String((row as { category: unknown }).category)
          : ''
      )
      .filter((cat): cat is EndorsementCategory =>
        VALID_ENDORSEMENT_CATEGORIES.has(cat as EndorsementCategory)
      );
  }

  let initialStackSaved = false;
  if (viewerSavedStackRes.error) {
    if (isMissingSchemaError(viewerSavedStackRes.error)) {
      schema0010Applied = false;
    } else {
      console.warn(
        '[SeriesPage] viewer_saved_stacks query warning:',
        viewerSavedStackRes.error.message
      );
    }
  } else {
    initialStackSaved =
      Array.isArray(viewerSavedStackRes.data) &&
      viewerSavedStackRes.data.length > 0;
  }

  let initialGreenlitEpisodeIds: string[] = [];
  if (viewerGreenlightsRes.error) {
    if (isMissingSchemaError(viewerGreenlightsRes.error)) {
      schema0010Applied = false;
    } else {
      console.warn(
        '[SeriesPage] episode_pilot_greenlights query warning:',
        viewerGreenlightsRes.error.message
      );
    }
  } else if (Array.isArray(viewerGreenlightsRes.data)) {
    initialGreenlitEpisodeIds = viewerGreenlightsRes.data
      .map((row) =>
        row && typeof row === 'object' && 'episode_id' in row
          ? String((row as { episode_id: unknown }).episode_id)
          : ''
      )
      .filter(Boolean);
  }

  let initialSubscribed = false;
  if (viewerSubscriptionRes.error) {
    if (isMissingSchemaError(viewerSubscriptionRes.error)) {
      schema0010Applied = false;
    } else {
      console.warn(
        '[SeriesPage] series_subscriptions query warning:',
        viewerSubscriptionRes.error.message
      );
    }
  } else if (
    viewerSubscriptionRes.data &&
    typeof viewerSubscriptionRes.data === 'object' &&
    'is_active' in viewerSubscriptionRes.data
  ) {
    initialSubscribed = Boolean(
      (viewerSubscriptionRes.data as { is_active: unknown }).is_active
    );
  }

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
        creatorClass={creatorClassState.profile_class}
        creatorMakerLevel={creatorClassState.maker_level}
        creatorMakerBadgeActive={creatorClassState.maker_badge_active}
        uscoVerified={Boolean(series.usco_human_authorship_verified)}
        episodes={episodes}
        showBibles={showBibles}
        initialXRayCues={initialXRayCues}
        initialEpisodeIndex={initialEpisodeIndex}
        initialTab={initialTab}
        ratingSummary={interactionState.ratingSummary}
        initialBookmarked={interactionState.isBookmarked}
        isAuthenticated={Boolean(user)}
        initialLorePosts={initialLorePosts}
        initialPlotPolls={initialPlotPolls}
        initialEndorsedCategories={initialEndorsedCategories}
        initialStackSaved={initialStackSaved}
        initialSubscribed={initialSubscribed}
        initialGreenlitEpisodeIds={initialGreenlitEpisodeIds}
        isSeriesOwnerOrCurator={isSeriesOwnerOrCurator}
        isCurator={isCurator}
        schema0010Applied={schema0010Applied}
      />
    </>
  );
}
