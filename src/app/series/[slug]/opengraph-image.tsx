import { ImageResponse } from 'next/og';
import {
  OgBrandHeader,
  OgFilmstripFooter,
  OgGalleryCanvas,
  OgPill,
  OgProvenanceSeal,
  getCanonicalSiteOrigin,
  truncateOgText,
} from '@/lib/seo/og-theme';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  normalizeShowBible,
  type RawShowBibleRow,
  type SeriesAspectRatio,
  type SeriesFormat,
} from '@/lib/types/database.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const alt = 'FableForge — Synthetic Cinema Theater';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

interface SeriesOgProps {
  params: Promise<{ slug: string }> | { slug: string };
}

interface SeriesOgRow {
  id: string;
  slug: string;
  title: string;
  logline: string;
  format_type: SeriesFormat;
  primary_aspect_ratio: SeriesAspectRatio;
  usco_human_authorship_verified: boolean;
  creators:
    | { handle: string; display_name: string }
    | Array<{ handle: string; display_name: string }>
    | null;
}

interface ShowBibleStackRow {
  id: string;
  series_id: string;
  episode_id: string | null;
  generation_stack: unknown;
  updated_at: string;
}

function resolveDisplayHost(): string {
  try {
    return new URL(getCanonicalSiteOrigin()).host;
  } catch (err) {
    console.warn('[og/series] failed to resolve canonical host:', err);
    return 'fableforge-gamma.vercel.app';
  }
}

function formatSeriesEyebrow(formatType: SeriesFormat | string | null | undefined): string {
  if (formatType === 'anthology') return 'Anthology Theater';
  if (formatType === 'character_hub') return 'Character Hub';
  return 'Serialized Theater';
}

function extractStackToolNames(rows: ShowBibleStackRow[], maxTools: number): string[] {
  const ordered = [...rows].sort((a, b) => {
    if (a.episode_id === null && b.episode_id !== null) return -1;
    if (a.episode_id !== null && b.episode_id === null) return 1;
    return 0;
  });

  const seen = new Set<string>();
  const names: string[] = [];

  for (const row of ordered) {
    const rawRow: RawShowBibleRow = {
      id: row.id,
      series_id: row.series_id,
      episode_id: row.episode_id,
      generation_stack: row.generation_stack,
      character_sheets: [],
      prompt_ledger: [],
      world_lore_markdown: null,
      timeline_rules_markdown: null,
      human_authorship_log: {},
      updated_at: row.updated_at,
    };

    const bible = normalizeShowBible(rawRow);
    for (const tool of bible.generation_stack) {
      const cleanName = tool.tool_name.replace(/\s+/g, ' ').trim();
      if (!cleanName || (cleanName === 'Unknown Tool' && !tool.tool_slug)) continue;
      const key = cleanName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      names.push(truncateOgText(cleanName, 22));
      if (names.length >= maxTools) return names;
    }
  }

  return names;
}

function renderFallbackPoster(displayHost: string) {
  return new ImageResponse(
    (
      <OgGalleryCanvas>
        <OgBrandHeader
          eyebrow="Synthetic Cinema Theater"
          rightBadge={<OgProvenanceSeal verified label="Living Storyboards" />}
        />

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
            width: '100%',
          }}
        >
          <div
            style={{
              display: 'flex',
              fontSize: '48px',
              fontWeight: 700,
              color: '#191817',
              letterSpacing: '-0.025em',
              lineHeight: 1.12,
            }}
          >
            <span>FableForge — Synthetic Cinema Theater</span>
          </div>

          <div
            style={{
              display: 'flex',
              fontFamily: 'sans-serif',
              fontSize: '20px',
              lineHeight: 1.45,
              color: '#6E6A63',
              maxWidth: '920px',
            }}
          >
            <span>
              Watch serialized multi-aspect-ratio AI cinema and inspect transparent 5-module Show
              Bible dossiers and human authorship provenance.
            </span>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              flexWrap: 'wrap',
            }}
          >
            <OgPill label="Multi-Ratio Cinema" tone="charcoal" />
            <OgPill label="5-Module Show Bibles" tone="linen" />
            <OgPill label="USCO Provenance" tone="sage" />
          </div>
        </div>

        <OgFilmstripFooter
          leftText="Curated Storyboards · Behind-the-Shot Blueprints"
          rightText={displayHost}
        />
      </OgGalleryCanvas>
    ),
    { ...size }
  );
}

export default async function SeriesOpengraphImage({ params }: SeriesOgProps) {
  const displayHost = resolveDisplayHost();
  const resolvedParams = params ? await params : null;

  let normalizedSlug = (resolvedParams?.slug ?? '').trim();
  try {
    normalizedSlug = decodeURIComponent(normalizedSlug).trim();
  } catch (err) {
    console.warn('[og/series] malformed slug encoding:', err);
  }

  if (!isSupabaseConfigured() || !normalizedSlug) {
    return renderFallbackPoster(displayHost);
  }

  try {
    const supabase = await createClient();
    const { data: seriesRaw, error: seriesError } = await supabase
      .from('series')
      .select(
        'id, slug, title, logline, format_type, primary_aspect_ratio, usco_human_authorship_verified, creators ( handle, display_name )'
      )
      .eq('slug', normalizedSlug)
      .eq('is_published', true)
      .maybeSingle();

    if (seriesError) {
      console.warn('[og/series] series query error:', seriesError.message);
      return renderFallbackPoster(displayHost);
    }

    if (!seriesRaw) {
      return renderFallbackPoster(displayHost);
    }

    const series = seriesRaw as SeriesOgRow;

    const [episodesRes, biblesRes] = await Promise.all([
      supabase
        .from('episodes')
        .select('id', { count: 'exact', head: true })
        .eq('series_id', series.id),
      supabase
        .from('show_bibles')
        .select('id, series_id, episode_id, generation_stack, updated_at')
        .eq('series_id', series.id),
    ]);

    if (episodesRes.error) {
      console.warn('[og/series] episodes count error:', episodesRes.error.message);
    }
    if (biblesRes.error) {
      console.warn('[og/series] show_bibles query error:', biblesRes.error.message);
    }

    const creatorObj = Array.isArray(series.creators) ? series.creators[0] : series.creators;
    const creatorHandle = creatorObj?.handle ?? 'auteur';
    const episodeCount = episodesRes.count ?? 0;
    const episodeLabel = episodeCount === 1 ? '1 Episode' : `${episodeCount} Episodes`;
    const stackTools = biblesRes.error
      ? []
      : extractStackToolNames((biblesRes.data ?? []) as ShowBibleStackRow[], 4);

    return new ImageResponse(
      (
        <OgGalleryCanvas>
          <OgBrandHeader
            eyebrow={formatSeriesEyebrow(series.format_type)}
            rightBadge={
              <OgProvenanceSeal verified={Boolean(series.usco_human_authorship_verified)} />
            }
          />

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
              width: '100%',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
              }}
            >
              <OgPill label={series.primary_aspect_ratio} tone="charcoal" />
              <OgPill label={episodeLabel} tone="linen" />
              <OgPill label={`Directed by @${creatorHandle}`} tone="terracotta" />
            </div>

            <div
              style={{
                display: 'flex',
                fontSize: '48px',
                fontWeight: 700,
                color: '#191817',
                letterSpacing: '-0.025em',
                lineHeight: 1.12,
              }}
            >
              <span>{truncateOgText(series.title, 66)}</span>
            </div>

            <div
              style={{
                display: 'flex',
                fontFamily: 'sans-serif',
                fontSize: '19px',
                lineHeight: 1.45,
                color: '#6E6A63',
                maxWidth: '940px',
              }}
            >
              <span>{truncateOgText(series.logline, 155)}</span>
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                flexWrap: 'wrap',
                paddingTop: '4px',
              }}
            >
              <span
                style={{
                  fontFamily: 'sans-serif',
                  fontSize: '12px',
                  fontWeight: 700,
                  letterSpacing: '0.1em',
                  textTransform: 'uppercase',
                  color: '#6E6A63',
                  marginRight: '4px',
                }}
              >
                AI STACK
              </span>
              {stackTools.length > 0 ? (
                stackTools.map((toolName) => (
                  <OgPill key={toolName} label={toolName} tone="linen" />
                ))
              ) : (
                <OgPill label="5-Module Show Bible" tone="linen" />
              )}
            </div>
          </div>

          <OgFilmstripFooter
            leftText={`Directed by @${creatorHandle} · Watch & Inspect Show Bible`}
            rightText={displayHost}
          />
        </OgGalleryCanvas>
      ),
      { ...size }
    );
  } catch (err) {
    console.warn('[og/series] unexpected error rendering series poster:', err);
    return renderFallbackPoster(displayHost);
  }
}
