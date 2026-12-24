import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  Clock,
  Film,
  Fingerprint,
  Layers,
  Scale,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Users,
} from 'lucide-react';
import { CertificatePrintActions } from '@/components/theater/CertificatePrintActions';
import { FableForgeBrand } from '@/components/shared/FableForgeBrand';
import { SafeImage } from '@/components/ui/SafeImage';
import { normalizeCraftComparisonRow } from '@/lib/forge/bible-compiler';
import { computeShowBibleProvenance } from '@/lib/provenance/fingerprint';
import { isMissingSchemaError } from '@/lib/supabase/errors';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  normalizeShowBible,
  type EmbeddedCraftComparison,
  type Episode,
  type RawShowBibleRow,
  type ShowBible,
} from '@/lib/types/database.types';
import type { SeriesCraftComparison } from '@/lib/types/phase8-finishing-nle.types';
import { formatDuration } from '@/lib/video/providers';

interface CertificatePageProps {
  params: Promise<{ slug: string }>;
}

interface CertificateCreatorRecord {
  id?: string;
  handle?: string | null;
  display_name?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  tier?: string | null;
  is_claimed?: boolean | null;
}

interface CertificateSeriesRecord {
  id: string;
  slug: string;
  title: string;
  logline: string;
  synopsis: string | null;
  format_type: string;
  primary_aspect_ratio: string;
  genre_tags: unknown;
  usco_human_authorship_verified: boolean;
  created_at: string;
  creators?: CertificateCreatorRecord | CertificateCreatorRecord[] | null;
}

const CHRONICLES_SLUG = 'chronicles-of-synthetica';
const CHRONICLES_SERIES_ID = '22222222-2222-2222-2222-222222222222';
const CHRONICLES_EP1_ID = '33333333-3333-3333-3333-333333333331';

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

function buildChroniclesCertificateFallback(): {
  series: CertificateSeriesRecord;
  creatorHandle: string;
  creatorName: string;
  creatorBio: string | null;
  episodes: Episode[];
  showBibles: ShowBible[];
  craftComparisons: EmbeddedCraftComparison[];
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
        script_author:
          '100% Human Original Screenplay (Kaelen Voss, WGA Reg #992814)',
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
    series: {
      id: CHRONICLES_SERIES_ID,
      slug: CHRONICLES_SLUG,
      title: 'Chronicles of Synthetica',
      logline:
        'An archival investigator reconstructs illegal synthetic memories across shifting aspect ratios.',
      synopsis:
        'Set in 2084 New Kowloon, an analog tape restorer uncovers a multi-generational conspiracy hidden inside corrupted neural reels.',
      format_type: 'serialized',
      primary_aspect_ratio: '2.35:1',
      genre_tags: ['Cyberpunk', 'Neo-Noir', 'Hard Sci-Fi'],
      usco_human_authorship_verified: true,
      created_at: '2026-12-18T00:00:00.000Z',
    },
    creatorHandle: 'neon_auteur',
    creatorName: 'Kaelen Voss',
    creatorBio: null,
    episodes,
    showBibles,
    craftComparisons: [],
  };
}

function buildChroniclesCertificateMetadata(): Metadata {
  const fallback = buildChroniclesCertificateFallback();
  return {
    title: `USCO Provenance Dossier — ${fallback.series.title}`,
    description: `Official human authorship, AI generation stack, and shot-by-shot provenance ledger for ${fallback.series.title}. ${fallback.series.logline}`,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;

  if (!isSupabaseConfigured()) {
    return slug === CHRONICLES_SLUG
      ? buildChroniclesCertificateMetadata()
      : { title: 'USCO Human Authorship Dossier' };
  }

  try {
    const supabase = await createClient();
    const { data: series, error: seriesError } = await supabase
      .from('series')
      .select('title, logline')
      .eq('slug', slug)
      .maybeSingle();

    if (!series) {
      if (
        slug === CHRONICLES_SLUG &&
        isLocalSupabaseAuthOrNetworkError(seriesError)
      ) {
        return buildChroniclesCertificateMetadata();
      }
      return { title: 'Dossier Not Found' };
    }

    return {
      title: `USCO Provenance Dossier — ${series.title}`,
      description: `Official human authorship, AI generation stack, and shot-by-shot provenance ledger for ${series.title}. ${series.logline}`,
    };
  } catch (err) {
    if (slug === CHRONICLES_SLUG && isLocalSupabaseAuthOrNetworkError(err)) {
      return buildChroniclesCertificateMetadata();
    }
    return { title: 'Dossier Not Found' };
  }
}

function formatIsoDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(iso));
  } catch (err) {
    console.warn('[certificate] unable to format date:', err);
    return iso.slice(0, 10);
  }
}

function renderCertificateDocument(params: {
  series: CertificateSeriesRecord;
  creatorHandle: string;
  creatorName: string;
  creatorBio: string | null;
  episodes: Episode[];
  showBibles: ShowBible[];
  craftComparisons: EmbeddedCraftComparison[];
}) {
  const {
    series,
    creatorHandle,
    creatorName,
    creatorBio,
    episodes,
    showBibles,
    craftComparisons,
  } = params;

  const primaryBible: ShowBible | null =
    showBibles.find((b) => b.episode_id === null) ?? showBibles[0] ?? null;

  const fingerprint = computeShowBibleProvenance({
    series,
    creatorHandle,
    episodes,
    showBible: primaryBible,
  });

  const episodeLookup = new Map<string, Episode>();
  for (const ep of episodes) {
    episodeLookup.set(ep.id, ep);
  }

  const mergedToolsMap = new Map<
    string,
    { category: string; tool_slug: string; tool_name: string; notes?: string }
  >();
  for (const bible of showBibles) {
    for (const tool of bible.generation_stack) {
      const key = `${tool.tool_slug || tool.tool_name}:${tool.category}`;
      if (!mergedToolsMap.has(key)) {
        mergedToolsMap.set(key, tool);
      }
    }
  }
  const allTools = Array.from(mergedToolsMap.values());

  const mergedCharactersMap = new Map<
    string,
    { name: string; seed: string; sref_code?: string; lora_url?: string }
  >();
  for (const bible of showBibles) {
    for (const char of bible.character_sheets) {
      const key = `${char.name}:${char.seed}`;
      if (!mergedCharactersMap.has(key)) {
        mergedCharactersMap.set(key, char);
      }
    }
  }
  const allCharacters = Array.from(mergedCharactersMap.values());

  const allPromptsWithContext = showBibles.flatMap((bible) => {
    const linkedEp = bible.episode_id ? episodeLookup.get(bible.episode_id) : null;
    const epLabel = linkedEp
      ? `S${linkedEp.season_number}·E${linkedEp.episode_number}`
      : 'Series Master';
    return bible.prompt_ledger.map((shot) => ({
      epLabel,
      shot,
    }));
  });

  const dossierReference = `FF-USCO-${series.id.slice(0, 8).toUpperCase()}`;
  const publicationDate = formatIsoDate(series.created_at);
  const genreTags = Array.isArray(series.genre_tags)
    ? series.genre_tags.filter((tag): tag is string => typeof tag === 'string')
    : [];
  const authorship = primaryBible?.human_authorship_log ?? {};
  const totalCraftProofMinutes = craftComparisons.reduce(
    (sum, item) =>
      sum +
      (Number.isFinite(item.manual_minutes_logged)
        ? Math.max(0, item.manual_minutes_logged)
        : 0),
    0
  );

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 md:px-0 md:py-2 space-y-5 print:max-w-none print:p-0 print:space-y-4">
      <CertificatePrintActions seriesSlug={series.slug} seriesTitle={series.title} />

      <article className="bg-[#FAF9F6] border border-[#DCD9D0] rounded-2xl p-6 sm:p-10 shadow-[0_8px_30px_rgba(25,24,23,0.06)] space-y-8 print:border-none print:shadow-none print:bg-white print:p-0">
        {/* Archival Masthead */}
        <header className="border-b-2 border-[#191817] pb-6 space-y-4">
          <div className="flex flex-wrap items-start sm:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 min-w-0">
              <FableForgeBrand variant="stacked" tone="dark" size="lg" />
              <span
                aria-hidden="true"
                className="hidden sm:block h-8 w-px bg-[#DCD9D0] shrink-0"
              />
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
                <Scale className="h-4 w-4 text-[#191817] shrink-0" aria-hidden="true" />
                <span>Evidentiary Provenance Archive</span>
              </div>
            </div>
            <span className="text-xs font-medium text-[#191817] tabular-nums shrink-0">
              REF: {dossierReference}
            </span>
          </div>

          <h1 className="font-serif text-2xl sm:text-4xl font-medium tracking-[-0.02em] text-[#191817] text-balance">
            U.S. Copyright Office — Human Authorship &amp; Provenance Dossier
          </h1>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            {series.usco_human_authorship_verified ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 py-1.5 text-xs font-semibold text-[#3B6E5C]">
                <ShieldCheck className="h-4 w-4" />
                Verified Human-Guided Authorship Ledger
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3.5 py-1.5 text-xs font-medium text-[#6E6A63]">
                Creator Provenance Declaration (Self-Logged)
              </span>
            )}

            <span className="text-xs font-medium text-[#6E6A63] tabular-nums">
              Published: {publicationDate}
            </span>
          </div>
        </header>

        {/* Cryptographic Content Fingerprint Seal Box */}
        <section className="rounded-xl border border-[#DCD9D0] bg-white p-4 sm:p-5 space-y-4 print:break-inside-avoid">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Fingerprint className="h-4 w-4 text-[#C84B31] shrink-0" />
              <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#191817]">
                Cryptographic Content Fingerprint ({fingerprint.schemaVersion} SHA-256)
              </h2>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold tabular-nums ${
                fingerprint.uscoVerified
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]'
              }`}
            >
              <span>{fingerprint.uscoVerified ? 'VERIFIED' : 'LOGGED'}</span>
              <span aria-hidden="true">·</span>
              <span>{fingerprint.shortHash}</span>
            </span>
          </div>

          <div className="rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 space-y-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              Canonical SHA-256 Digest
            </span>
            <p className="text-xs sm:text-[13px] font-medium text-[#191817] break-all select-all tabular-nums">
              {fingerprint.sha256}
            </p>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs min-w-0">
            <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Short Reference ID
              </dt>
              <dd className="mt-1 font-medium text-[#191817] tabular-nums">
                {fingerprint.shortHash}
              </dd>
            </div>

            <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Canonical Payload Size
              </dt>
              <dd className="mt-1 font-medium text-[#191817] tabular-nums">
                {fingerprint.canonicalByteLength} bytes
              </dd>
            </div>

            <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Provenance Schema
              </dt>
              <dd className="mt-1 font-medium text-[#191817] tabular-nums">
                {fingerprint.schemaVersion}
              </dd>
            </div>
          </dl>
        </section>

        {/* EU AI Act Article 50 & USCO Human Authorship Arrangement Summary */}
        <section className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 sm:p-5 space-y-3.5 print:break-inside-avoid">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#191817]">
              EU AI Act Article 50 Synthetic Media Transparency &amp; USCO Human Authorship Arrangement Summary
            </h2>
            <span className="text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
              Art. 50 · 37 C.F.R.
            </span>
          </div>

          <p className="text-xs text-[#6E6A63] leading-relaxed">
            Machine-verifiable synthetic media disclosure and human creative arrangement metrics
            aggregated directly from the published series manifest and Show Bible ledger.
          </p>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 min-w-0">
            <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-white p-3 space-y-1 print:break-inside-avoid">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Manifest Scope
              </span>
              <p className="text-sm font-semibold text-[#191817] tabular-nums">
                {fingerprint.episodeCount} Episodes
              </p>
            </div>

            <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-white p-3 space-y-1 print:break-inside-avoid">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Manual Direction
              </span>
              <p className="text-sm font-semibold text-[#191817] tabular-nums">
                {fingerprint.humanHoursLogged} Human Authorship Hours
              </p>
            </div>

            <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-white p-3 space-y-1 print:break-inside-avoid">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Tooling Disclosure
              </span>
              <p className="text-sm font-semibold text-[#191817] tabular-nums">
                {fingerprint.stackToolCount} Disclosed Models
              </p>
            </div>

            <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-white p-3 space-y-1 print:break-inside-avoid">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Shot Provenance
              </span>
              <p className="text-sm font-semibold text-[#191817] tabular-nums">
                {fingerprint.promptEntryCount} Prompt Records
              </p>
            </div>
          </div>
        </section>

        {/* Section I: Work & Auteur Identification */}
        <section className="space-y-4 print:break-inside-avoid">
          <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
            Section I · Work &amp; Lead Auteur Identification
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 min-w-0 rounded-xl border border-[#DCD9D0] bg-white p-4 sm:p-5">
            <div className="min-w-0 space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Series Title
              </span>
              <p className="font-serif text-xl font-medium text-[#191817] break-words">
                {series.title}
              </p>
            </div>

            <div className="min-w-0 space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Lead Creator / Director
              </span>
              <p className="text-sm font-semibold text-[#191817] break-words">
                {creatorName}{' '}
                <span className="font-medium text-[#6E6A63]">@{creatorHandle}</span>
              </p>
              {creatorBio && (
                <p className="text-xs text-[#6E6A63] leading-relaxed break-words">
                  {creatorBio}
                </p>
              )}
            </div>

            <div className="min-w-0 space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Canonical Work Identifier
              </span>
              <p className="text-xs font-medium text-[#191817] break-all tabular-nums">
                /series/{series.slug} · UUID {series.id} · {fingerprint.schemaVersion}{' '}
                {fingerprint.shortHash}
              </p>
            </div>

            <div className="min-w-0 space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Format, Aspect &amp; Classification
              </span>
              <p className="text-xs font-medium text-[#191817] tabular-nums break-words">
                {series.format_type} · Primary {series.primary_aspect_ratio}
                {genreTags.length > 0 ? ` · ${genreTags.join(', ')}` : ''}
              </p>
            </div>

            <div className="min-w-0 sm:col-span-2 space-y-1 border-t border-[#E2DFD7] pt-3">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Logline &amp; Creative Synopsis
              </span>
              <p className="text-sm text-[#191817] leading-relaxed">{series.logline}</p>
              {series.synopsis && (
                <p className="text-xs text-[#6E6A63] leading-relaxed pt-1">
                  {series.synopsis}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Section II: Human Authorship Ledger */}
        <section className="space-y-4 print:break-inside-avoid">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              Section II · Human Authorship &amp; Creative Modification Log
            </h2>
            <span className="text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
              37 C.F.R. Provenance Disclosure
            </span>
          </div>

          <div className="rounded-xl border border-[#DCD9D0] bg-white p-4 sm:p-5 space-y-4">
            <p className="text-xs text-[#6E6A63] leading-relaxed">
              In accordance with U.S. Copyright Office guidance on works containing AI-generated
              material, this ledger separates human creative direction, screenplay authorship,
              manual inpainting, non-linear editing, sound assembly, and arrangement from
              machine-assisted generation tools.
            </p>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs min-w-0">
              <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Screenplay &amp; Direction
                </dt>
                <dd className="mt-1 font-medium text-[#191817] break-words">
                  {authorship.script_author || `${creatorName} (@${creatorHandle})`}
                </dd>
              </div>

              <div className="min-w-0 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  NLE Editing &amp; Manual Inpainting Hours
                </dt>
                <dd className="mt-1 font-medium text-[#191817] tabular-nums break-words">
                  {authorship.nle_editor || 'Not separately specified'}
                  {authorship.manual_inpainting_hours !== undefined &&
                    ` · ${authorship.manual_inpainting_hours} hours logged`}
                </dd>
              </div>

              <div className="min-w-0 sm:col-span-2 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Human Compositing, Selection &amp; Arrangement Notes
                </dt>
                <dd className="mt-1 text-[#191817] leading-relaxed break-words">
                  {authorship.compositing_notes ||
                    'No supplemental compositing notes entered in Show Bible.'}
                </dd>
              </div>

              <div className="min-w-0 sm:col-span-2 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Voice &amp; Audio Provenance
                </dt>
                <dd className="mt-1 text-[#191817] leading-relaxed break-words">
                  {authorship.voice_provenance ||
                    'No supplemental audio provenance declaration recorded.'}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Section III: Visual Human-Modification & Post-Production Finishing Ledger */}
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span className="tabular-nums">
                Section III · Visual Human-Modification &amp; Post-Production Finishing Ledger ({craftComparisons.length})
              </span>
            </h2>
            {craftComparisons.length > 0 && (
              <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                {totalCraftProofMinutes} min verified manual modification
              </span>
            )}
          </div>

          <div className="rounded-xl border border-[#DCD9D0] bg-white p-4 sm:p-5 space-y-4 print:break-inside-avoid">
            <div className="rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Post-Production Finishing &amp; Color Look Summary
                </span>
                {authorship.finishing_look_summary && (
                  <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#3B6E5C]">
                    Finishing Profile Logged
                  </span>
                )}
              </div>
              <p className="text-xs text-[#191817] leading-relaxed tabular-nums break-words">
                {authorship.finishing_look_summary ||
                  'No supplemental post-production LUT, room-tone bed, or NLE timeline finishing summary recorded.'}
              </p>
            </div>

            {craftComparisons.length === 0 ? (
              <p className="rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 text-xs text-[#6E6A63]">
                No visual before/after craft modification proofs logged for this series yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-4 min-w-0">
                {craftComparisons.map((proof, idx) => (
                  <div
                    key={`${proof.id}-${idx}`}
                    className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 space-y-3 print:break-inside-avoid"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <h3 className="font-serif text-base font-medium text-[#191817] break-words">
                          {proof.title}
                        </h3>
                        <p className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                          Episode {String(proof.episode_number).padStart(2, '0')}
                          {proof.shot_number !== null
                            ? ` · Shot ${String(proof.shot_number).padStart(2, '0')}`
                            : ' · Sequence'}
                          {proof.model_used ? ` · ${proof.model_used}` : ''}
                        </p>
                      </div>

                      <span className="inline-flex shrink-0 items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C] tabular-nums">
                        {proof.manual_minutes_logged} min logged
                      </span>
                    </div>

                    {proof.craft_categories.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {proof.craft_categories.map((category) => (
                          <span
                            key={category}
                            className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-2.5 py-0.5 text-[10px] font-semibold text-[#191817]"
                          >
                            {category}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                      <div className="min-w-0 space-y-1.5">
                        <span className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                          Raw AI Generation (Before)
                        </span>
                        <div className="overflow-hidden rounded-lg border border-[#DCD9D0] bg-[#ECE9E1]">
                          <SafeImage
                            src={proof.raw_gen_image_url}
                            alt={`${proof.title} — Raw AI generation frame`}
                            className="aspect-video w-full object-cover"
                            fallback={
                              <div className="flex aspect-video w-full items-center justify-center px-3 text-center text-[11px] text-[#6E6A63]">
                                Raw generation frame archived
                              </div>
                            }
                          />
                        </div>
                      </div>

                      <div className="min-w-0 space-y-1.5">
                        <span className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-[#3B6E5C]">
                          Human-Crafted Final (After)
                        </span>
                        <div className="overflow-hidden rounded-lg border border-[#3B6E5C]/40 bg-[#ECE9E1]">
                          <SafeImage
                            src={proof.crafted_final_image_url}
                            alt={`${proof.title} — Human-crafted final frame`}
                            className="aspect-video w-full object-cover"
                            fallback={
                              <div className="flex aspect-video w-full items-center justify-center px-3 text-center text-[11px] text-[#6E6A63]">
                                Human-crafted final frame archived
                              </div>
                            }
                          />
                        </div>
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#E2DFD7] bg-white p-3 space-y-1">
                      <span className="block text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                        Human Modification Delta Note
                      </span>
                      <p className="text-xs text-[#191817] leading-relaxed break-words">
                        {proof.human_delta_note ||
                          'Manual human retouching, compositing, and color finishing applied.'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Section IV: Disclosed AI Generation Stack */}
        <section className="space-y-3 print:break-inside-avoid">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
            <Layers className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              Section IV · Disclosed AI Generation Stack ({allTools.length})
            </span>
          </h2>

          {allTools.length === 0 ? (
            <p className="rounded-xl border border-[#DCD9D0] bg-white p-4 text-xs text-[#6E6A63]">
              No generation tools logged in the attached Show Bible.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
              {allTools.map((tool, idx) => (
                <div
                  key={`${tool.tool_slug}-${idx}`}
                  className="min-w-0 rounded-xl border border-[#DCD9D0] bg-white p-3.5 space-y-1 print:break-inside-avoid"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-sm text-[#191817] break-words">
                      {tool.tool_name}
                    </span>
                    <span className="shrink-0 rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                      {tool.category}
                    </span>
                  </div>
                  {tool.notes && (
                    <p className="text-xs text-[#6E6A63] leading-relaxed break-words">
                      {tool.notes}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section V: Character Consistency Seeds */}
        <section className="space-y-3 print:break-inside-avoid">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
            <Users className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              Section V · Cast Consistency Seeds &amp; Style Locks ({allCharacters.length})
            </span>
          </h2>

          {allCharacters.length === 0 ? (
            <p className="rounded-xl border border-[#DCD9D0] bg-white p-4 text-xs text-[#6E6A63]">
              No character consistency sheets recorded.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
              {allCharacters.map((char, idx) => (
                <div
                  key={`${char.name}-${idx}`}
                  className="min-w-0 rounded-xl border border-[#DCD9D0] bg-white p-3.5 space-y-1.5 print:break-inside-avoid"
                >
                  <p className="font-serif text-base font-medium text-[#191817] break-words">
                    {char.name}
                  </p>
                  <div className="flex flex-wrap gap-2 text-[11px] font-medium text-[#6E6A63] tabular-nums">
                    {char.seed && <span>Seed: {char.seed}</span>}
                    {char.sref_code && <span>· {char.sref_code}</span>}
                  </div>
                  {char.lora_url && (
                    <p className="text-[10px] font-medium text-[#6E6A63] break-all">
                      Weights: {char.lora_url}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section VI: Episodes Manifest */}
        <section className="space-y-3 print:break-inside-avoid">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
            <Film className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              Section VI · Published Episodes Manifest ({episodes.length})
            </span>
          </h2>

          {episodes.length === 0 ? (
            <p className="rounded-xl border border-[#DCD9D0] bg-white p-4 text-xs text-[#6E6A63]">
              No episodes published to this series manifest yet.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#DCD9D0] bg-white">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2DFD7] bg-[#ECE9E1]/60 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                    <th className="py-2.5 px-3">Index</th>
                    <th className="py-2.5 px-3">Episode Title</th>
                    <th className="py-2.5 px-3">Aspect</th>
                    <th className="py-2.5 px-3">Runtime</th>
                    <th className="py-2.5 px-3">Source ID</th>
                    <th className="py-2.5 px-3">Disclosure</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2DFD7]">
                  {episodes.map((ep) => (
                    <tr key={ep.id} className="print:break-inside-avoid">
                      <td className="py-2.5 px-3 font-medium text-[#191817] tabular-nums">
                        S{ep.season_number}·E{String(ep.episode_number).padStart(2, '0')}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#191817]">
                        {ep.title}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#6E6A63] tabular-nums">
                        {ep.aspect_ratio}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#6E6A63] tabular-nums">
                        {formatDuration(ep.duration_seconds)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-[#6E6A63] tabular-nums">
                        {ep.video_provider}:{ep.video_external_id}
                      </td>
                      <td className="py-2.5 px-3">
                        {ep.ai_disclosure_label ? (
                          <span className="text-[#3B6E5C] font-medium">Disclosed</span>
                        ) : (
                          <span className="text-[#6E6A63]">Standard</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Section VII: Shot-by-Shot Prompt Ledger */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
            <Terminal className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              Section VII · Prompt &amp; Shot Provenance Ledger ({allPromptsWithContext.length})
            </span>
          </h2>

          {allPromptsWithContext.length === 0 ? (
            <p className="rounded-xl border border-[#DCD9D0] bg-white p-4 text-xs text-[#6E6A63]">
              No shot-level prompt records logged.
            </p>
          ) : (
            <div className="space-y-2.5">
              {allPromptsWithContext.map(({ epLabel, shot }, idx) => (
                <div
                  key={`${epLabel}-${shot.shot_timestamp}-${idx}`}
                  className="rounded-xl border border-[#DCD9D0] bg-white p-3.5 space-y-1.5 print:break-inside-avoid"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[#6E6A63] tabular-nums">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[#191817]">
                      <Clock className="h-3 w-3 text-[#C84B31]" />
                      {epLabel} · {shot.shot_timestamp}
                    </span>
                    <span>
                      {shot.sampler ?? 'Standard Sampler'}
                      {shot.cfg !== undefined ? ` · CFG ${shot.cfg}` : ''}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-[#191817] leading-relaxed tabular-nums break-words">
                    {shot.positive_prompt}
                  </p>
                  {shot.negative_prompt && (
                    <p className="text-[11px] text-[#6E6A63] break-words">
                      <span className="font-semibold text-[#C84B31]">Negative:</span>{' '}
                      {shot.negative_prompt}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Archival Footer */}
        <footer className="border-t border-[#DCD9D0] pt-4 flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-[#6E6A63] tabular-nums">
          <span>
            FableForge Synthetic Cinema Registry · Dossier {dossierReference} ·{' '}
            {fingerprint.schemaVersion} {fingerprint.shortHash}
          </span>
          <span>Generated from verified production database state</span>
        </footer>
      </article>
    </div>
  );
}

export default async function CertificatePage({ params }: CertificatePageProps) {
  const { slug } = await params;

  if (!isSupabaseConfigured()) {
    if (slug === CHRONICLES_SLUG) {
      return renderCertificateDocument(buildChroniclesCertificateFallback());
    }
    notFound();
  }

  let series: CertificateSeriesRecord | null = null;
  let seriesQueryError: unknown = null;
  let supabaseClient: Awaited<ReturnType<typeof createClient>> | null = null;

  try {
    supabaseClient = await createClient();
    const { data, error } = await supabaseClient
      .from('series')
      .select(
        `
        *,
        creators ( id, handle, display_name, bio, avatar_url, tier, is_claimed )
      `
      )
      .eq('slug', slug)
      .maybeSingle();

    series = (data as CertificateSeriesRecord | null) ?? null;
    seriesQueryError = error;
  } catch (err) {
    seriesQueryError = err;
  }

  if (!series || !supabaseClient) {
    if (
      slug === CHRONICLES_SLUG &&
      isLocalSupabaseAuthOrNetworkError(seriesQueryError)
    ) {
      return renderCertificateDocument(buildChroniclesCertificateFallback());
    }
    notFound();
  }

  const creator = Array.isArray(series.creators)
    ? series.creators[0]
    : series.creators;
  const creatorHandle = creator?.handle ?? 'unknown';
  const creatorName = creator?.display_name ?? creatorHandle;
  const creatorBio = creator?.bio ?? null;

  const [episodesRes, biblesRes, craftComparisonsRes] = await Promise.all([
    supabaseClient
      .from('episodes')
      .select('*')
      .eq('series_id', series.id)
      .order('season_number', { ascending: true })
      .order('episode_number', { ascending: true }),
    supabaseClient.from('show_bibles').select('*').eq('series_id', series.id),
    supabaseClient
      .from('series_craft_comparisons')
      .select('*')
      .eq('series_id', series.id)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false }),
  ]);

  const episodes = (episodesRes.data ?? []) as Episode[];
  const showBibles = ((biblesRes.data ?? []) as RawShowBibleRow[]).map(
    normalizeShowBible
  );
  const primaryBible: ShowBible | null =
    showBibles.find((b) => b.episode_id === null) ?? showBibles[0] ?? null;

  let dbCraftComparisons: EmbeddedCraftComparison[] = [];
  if (craftComparisonsRes.error) {
    if (!isMissingSchemaError(craftComparisonsRes.error)) {
      console.warn(
        '[certificate] series_craft_comparisons query warning:',
        craftComparisonsRes.error.message
      );
    }
  } else {
    dbCraftComparisons = (craftComparisonsRes.data ?? [])
      .map((row) => normalizeCraftComparisonRow(row, series.id))
      .filter((item): item is SeriesCraftComparison => item !== null)
      .map((item) => ({
        id: item.id,
        episode_number: item.episode_number,
        shot_number: item.shot_number,
        title: item.title,
        raw_gen_image_url: item.raw_gen_image_url,
        crafted_final_image_url: item.crafted_final_image_url,
        craft_categories: item.craft_categories,
        human_delta_note: item.human_delta_note,
        manual_minutes_logged: item.manual_minutes_logged,
        model_used: item.model_used,
      }));
  }

  const craftComparisons: EmbeddedCraftComparison[] =
    dbCraftComparisons.length > 0
      ? dbCraftComparisons
      : primaryBible?.human_authorship_log?.craft_comparisons ?? [];

  return renderCertificateDocument({
    series,
    creatorHandle,
    creatorName,
    creatorBio,
    episodes,
    showBibles,
    craftComparisons,
  });
}
