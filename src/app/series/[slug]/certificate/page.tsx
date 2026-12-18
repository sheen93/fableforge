import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ShieldCheck, Scale, Clock, Layers, Users, Film, Terminal, Fingerprint } from 'lucide-react';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import { computeShowBibleProvenance } from '@/lib/provenance/fingerprint';
import {
  normalizeShowBible,
  type Episode,
  type RawShowBibleRow,
  type ShowBible,
} from '@/lib/types/database.types';
import { formatDuration } from '@/lib/video/providers';
import { CertificatePrintActions } from '@/components/theater/CertificatePrintActions';

interface CertificatePageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  if (!isSupabaseConfigured()) {
    return { title: 'USCO Human Authorship Dossier' };
  }

  const { slug } = await params;
  const supabase = await createClient();
  const { data: series } = await supabase
    .from('series')
    .select('title, logline')
    .eq('slug', slug)
    .maybeSingle();

  if (!series) {
    return { title: 'Dossier Not Found' };
  }

  return {
    title: `USCO Provenance Dossier — ${series.title}`,
    description: `Official human authorship, AI generation stack, and shot-by-shot provenance ledger for ${series.title}. ${series.logline}`,
  };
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

export default async function CertificatePage({ params }: CertificatePageProps) {
  if (!isSupabaseConfigured()) {
    notFound();
  }

  const { slug } = await params;
  const supabase = await createClient();

  const { data: series, error: seriesError } = await supabase
    .from('series')
    .select(
      `
      *,
      creators ( id, handle, display_name, bio, avatar_url, tier, is_claimed )
    `
    )
    .eq('slug', slug)
    .maybeSingle();

  if (seriesError || !series) {
    notFound();
  }

  const creator = Array.isArray(series.creators) ? series.creators[0] : series.creators;
  const creatorHandle = creator?.handle ?? 'unknown';
  const creatorName = creator?.display_name ?? creatorHandle;
  const creatorBio = creator?.bio ?? null;

  const [episodesRes, biblesRes] = await Promise.all([
    supabase
      .from('episodes')
      .select('*')
      .eq('series_id', series.id)
      .order('season_number', { ascending: true })
      .order('episode_number', { ascending: true }),
    supabase.from('show_bibles').select('*').eq('series_id', series.id),
  ]);

  const episodes = (episodesRes.data ?? []) as Episode[];
  const showBibles = ((biblesRes.data ?? []) as RawShowBibleRow[]).map(normalizeShowBible);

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
  const genreTags = Array.isArray(series.genre_tags) ? (series.genre_tags as string[]) : [];
  const authorship = primaryBible?.human_authorship_log ?? {};

  return (
    <div className="mx-auto max-w-4xl px-4 py-6 md:px-0 md:py-2 space-y-5 print:max-w-none print:p-0 print:space-y-4">
      <CertificatePrintActions seriesSlug={series.slug} seriesTitle={series.title} />

      <article className="bg-[#FAF9F6] border border-[#DCD9D0] rounded-2xl p-6 sm:p-10 shadow-[0_8px_30px_rgba(25,24,23,0.06)] space-y-8 print:border-none print:shadow-none print:bg-white print:p-0">
        {/* Archival Masthead */}
        <header className="border-b-2 border-[#191817] pb-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
              <Scale className="h-4 w-4 text-[#191817]" />
              <span>Evidentiary Provenance Archive · FableForge</span>
            </div>
            <span className="text-xs font-medium text-[#191817] tabular-nums">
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
            <div className="flex items-center gap-2">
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

          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Short Reference ID
              </dt>
              <dd className="mt-1 font-medium text-[#191817] tabular-nums">
                {fingerprint.shortHash}
              </dd>
            </div>

            <div className="rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
              <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Canonical Payload Size
              </dt>
              <dd className="mt-1 font-medium text-[#191817] tabular-nums">
                {fingerprint.canonicalByteLength} bytes
              </dd>
            </div>

            <div className="rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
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

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-lg border border-[#E2DFD7] bg-white p-3 space-y-1 print:break-inside-avoid">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Manifest Scope
              </span>
              <p className="text-sm font-semibold text-[#191817] tabular-nums">
                {fingerprint.episodeCount} Episodes
              </p>
            </div>

            <div className="rounded-lg border border-[#E2DFD7] bg-white p-3 space-y-1 print:break-inside-avoid">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Manual Direction
              </span>
              <p className="text-sm font-semibold text-[#191817] tabular-nums">
                {fingerprint.humanHoursLogged} Human Authorship Hours
              </p>
            </div>

            <div className="rounded-lg border border-[#E2DFD7] bg-white p-3 space-y-1 print:break-inside-avoid">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Tooling Disclosure
              </span>
              <p className="text-sm font-semibold text-[#191817] tabular-nums">
                {fingerprint.stackToolCount} Disclosed Models
              </p>
            </div>

            <div className="rounded-lg border border-[#E2DFD7] bg-white p-3 space-y-1 print:break-inside-avoid">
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-[#DCD9D0] bg-white p-4 sm:p-5">
            <div className="space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Series Title
              </span>
              <p className="font-serif text-xl font-medium text-[#191817]">{series.title}</p>
            </div>

            <div className="space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Lead Creator / Director
              </span>
              <p className="text-sm font-semibold text-[#191817]">
                {creatorName}{' '}
                <span className="font-medium text-[#6E6A63]">@{creatorHandle}</span>
              </p>
              {creatorBio && <p className="text-xs text-[#6E6A63] leading-relaxed">{creatorBio}</p>}
            </div>

            <div className="space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Canonical Work Identifier
              </span>
              <p className="text-xs font-medium text-[#191817] break-all tabular-nums">
                /series/{series.slug} · UUID {series.id} · {fingerprint.schemaVersion}{' '}
                {fingerprint.shortHash}
              </p>
            </div>

            <div className="space-y-1">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Format, Aspect &amp; Classification
              </span>
              <p className="text-xs font-medium text-[#191817] tabular-nums">
                {series.format_type} · Primary {series.primary_aspect_ratio}
                {genreTags.length > 0 ? ` · ${genreTags.join(', ')}` : ''}
              </p>
            </div>

            <div className="sm:col-span-2 space-y-1 border-t border-[#E2DFD7] pt-3">
              <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                Logline &amp; Creative Synopsis
              </span>
              <p className="text-sm text-[#191817] leading-relaxed">{series.logline}</p>
              {series.synopsis && (
                <p className="text-xs text-[#6E6A63] leading-relaxed pt-1">{series.synopsis}</p>
              )}
            </div>
          </div>
        </section>

        {/* Section II: Human Authorship Ledger */}
        <section className="space-y-4 print:break-inside-avoid">
          <div className="flex items-center justify-between gap-2">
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

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Screenplay &amp; Direction
                </dt>
                <dd className="mt-1 font-medium text-[#191817]">
                  {authorship.script_author || `${creatorName} (@${creatorHandle})`}
                </dd>
              </div>

              <div className="rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  NLE Editing &amp; Manual Inpainting Hours
                </dt>
                <dd className="mt-1 font-medium text-[#191817] tabular-nums">
                  {authorship.nle_editor || 'Not separately specified'}
                  {authorship.manual_inpainting_hours !== undefined &&
                    ` · ${authorship.manual_inpainting_hours} hours logged`}
                </dd>
              </div>

              <div className="sm:col-span-2 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Human Compositing, Selection &amp; Arrangement Notes
                </dt>
                <dd className="mt-1 text-[#191817] leading-relaxed">
                  {authorship.compositing_notes ||
                    'No supplemental compositing notes entered in Show Bible.'}
                </dd>
              </div>

              <div className="sm:col-span-2 rounded-lg border border-[#E2DFD7] bg-[#FAF9F6] p-3">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Voice &amp; Audio Provenance
                </dt>
                <dd className="mt-1 text-[#191817] leading-relaxed">
                  {authorship.voice_provenance ||
                    'No supplemental audio provenance declaration recorded.'}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Section III: Disclosed AI Generation Stack */}
        <section className="space-y-3 print:break-inside-avoid">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
            <Layers className="h-3.5 w-3.5" />
            <span className="tabular-nums">Section III · Disclosed AI Generation Stack ({allTools.length})</span>
          </h2>

          {allTools.length === 0 ? (
            <p className="rounded-xl border border-[#DCD9D0] bg-white p-4 text-xs text-[#6E6A63]">
              No generation tools logged in the attached Show Bible.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {allTools.map((tool, idx) => (
                <div
                  key={`${tool.tool_slug}-${idx}`}
                  className="rounded-xl border border-[#DCD9D0] bg-white p-3.5 space-y-1 print:break-inside-avoid"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-sm text-[#191817]">{tool.tool_name}</span>
                    <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                      {tool.category}
                    </span>
                  </div>
                  {tool.notes && (
                    <p className="text-xs text-[#6E6A63] leading-relaxed">{tool.notes}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Section IV: Character Consistency Seeds */}
        <section className="space-y-3 print:break-inside-avoid">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
            <Users className="h-3.5 w-3.5" />
            <span className="tabular-nums">Section IV · Cast Consistency Seeds &amp; Style Locks ({allCharacters.length})</span>
          </h2>

          {allCharacters.length === 0 ? (
            <p className="rounded-xl border border-[#DCD9D0] bg-white p-4 text-xs text-[#6E6A63]">
              No character consistency sheets recorded.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {allCharacters.map((char, idx) => (
                <div
                  key={`${char.name}-${idx}`}
                  className="rounded-xl border border-[#DCD9D0] bg-white p-3.5 space-y-1.5 print:break-inside-avoid"
                >
                  <p className="font-serif text-base font-medium text-[#191817]">{char.name}</p>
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

        {/* Section V: Episodes Manifest */}
        <section className="space-y-3 print:break-inside-avoid">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
            <Film className="h-3.5 w-3.5" />
            <span className="tabular-nums">Section V · Published Episodes Manifest ({episodes.length})</span>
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
                      <td className="py-2.5 px-3 font-medium text-[#191817]">{ep.title}</td>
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

        {/* Section VI: Shot-by-Shot Prompt Ledger */}
        <section className="space-y-3">
          <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
            <Terminal className="h-3.5 w-3.5" />
            <span className="tabular-nums">Section VI · Prompt &amp; Shot Provenance Ledger ({allPromptsWithContext.length})</span>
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
                  <p className="text-xs font-medium text-[#191817] leading-relaxed tabular-nums">
                    {shot.positive_prompt}
                  </p>
                  {shot.negative_prompt && (
                    <p className="text-[11px] text-[#6E6A63]">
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
