import { NextResponse } from 'next/server';
import {
  computeShowBibleProvenance,
  PROVENANCE_SCHEMA_VERSION,
  type ProvenanceEpisodeInput,
} from '@/lib/provenance/fingerprint';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/server';
import {
  normalizeShowBible,
  type RawShowBibleRow,
  type ShowBible,
} from '@/lib/types/database.types';

const MONO_FONT_FAMILY =
  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace";

interface BadgeSeriesRow {
  id: string;
  slug: string;
  title: string;
  format_type: string;
  primary_aspect_ratio: string;
  usco_human_authorship_verified: boolean;
  creators:
    | { handle: string; display_name: string }
    | Array<{ handle: string; display_name: string }>
    | null;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderUnverifiedBadgeSvg(slug: string): string {
  const labelText = 'FABLEFORGE · UNVERIFIED';
  const dotCenterX = 13;
  const textStartX = 21;
  const estimatedTextWidth = Math.ceil(labelText.length * 7.2);
  const totalWidth = textStartX + estimatedTextWidth + 13;
  const titleText = slug
    ? `FableForge Provenance Unverified — ${slug}`
    : 'FableForge Provenance Unverified';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="28" viewBox="0 0 ${totalWidth} 28" role="img" aria-label="${escapeXml(titleText)}">`,
    `  <title>${escapeXml(titleText)}</title>`,
    `  <rect x="0.5" y="0.5" width="${totalWidth - 1}" height="27" rx="6" fill="#F6F4EF" stroke="#DCD9D0" stroke-width="1" />`,
    `  <circle cx="${dotCenterX}" cy="14" r="2" fill="#C84B31" />`,
    `  <text x="${textStartX}" y="17.5" fill="#6E6A63" font-family="${escapeXml(MONO_FONT_FAMILY)}" font-size="10.5" font-weight="600" letter-spacing="0.4" text-rendering="geometricPrecision">${escapeXml(labelText)}</text>`,
    '</svg>',
  ].join('\n');
}

function renderProvenanceBadgeSvg(params: {
  seriesTitle: string;
  uscoVerified: boolean;
  shortHash: string;
}): string {
  const leftText = 'FABLEFORGE · USCO';
  const rightText = params.uscoVerified
    ? `VERIFIED · ${params.shortHash}`
    : `LOGGED · ${params.shortHash}`;

  const dotCenterX = 13;
  const leftTextX = 21;
  const leftTextWidth = Math.ceil(leftText.length * 7.2);
  const leftWidth = leftTextX + leftTextWidth + 11;

  const rightTextWidth = Math.ceil(rightText.length * 7.2);
  const rightWidth = 12 + rightTextWidth + 12;
  const totalWidth = leftWidth + rightWidth;
  const rightCenterX = (leftWidth + rightWidth / 2).toFixed(1);

  const rightFill = params.uscoVerified ? '#E6EFEA' : '#ECE9E1';
  const rightInk = params.uscoVerified ? '#3B6E5C' : '#191817';
  const statusDescription = params.uscoVerified
    ? 'USCO Human Authorship Verified'
    : 'Show Bible Provenance Logged';
  const accessibleLabel = `FableForge ${statusDescription} — ${params.seriesTitle} (${params.shortHash})`;

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="28" viewBox="0 0 ${totalWidth} 28" role="img" aria-label="${escapeXml(accessibleLabel)}">`,
    `  <title>${escapeXml(accessibleLabel)}</title>`,
    '  <defs>',
    '    <clipPath id="ff-badge-clip">',
    `      <rect x="0.5" y="0.5" width="${totalWidth - 1}" height="27" rx="6" />`,
    '    </clipPath>',
    '  </defs>',
    '  <g clip-path="url(#ff-badge-clip)">',
    `    <rect x="0" y="0" width="${leftWidth}" height="28" fill="#F6F4EF" />`,
    `    <rect x="${leftWidth}" y="0" width="${rightWidth}" height="28" fill="${rightFill}" />`,
    `    <line x1="${leftWidth}" y1="0" x2="${leftWidth}" y2="28" stroke="#DCD9D0" stroke-width="1" />`,
    '  </g>',
    `  <rect x="0.5" y="0.5" width="${totalWidth - 1}" height="27" rx="6" fill="none" stroke="#DCD9D0" stroke-width="1" />`,
    `  <circle cx="${dotCenterX}" cy="14" r="2" fill="#C84B31" />`,
    `  <text x="${leftTextX}" y="17.5" fill="#191817" font-family="${escapeXml(MONO_FONT_FAMILY)}" font-size="10.5" font-weight="600" letter-spacing="0.4" text-rendering="geometricPrecision">${escapeXml(leftText)}</text>`,
    `  <text x="${rightCenterX}" y="17.5" text-anchor="middle" fill="${rightInk}" font-family="${escapeXml(MONO_FONT_FAMILY)}" font-size="10.5" font-weight="700" letter-spacing="0.4" text-rendering="geometricPrecision">${escapeXml(rightText)}</text>`,
    '</svg>',
  ].join('\n');
}

function buildUnverifiedResponse(slug: string, includeBody: boolean): NextResponse {
  const headers = new Headers({
    'Content-Type': 'image/svg+xml; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-FableForge-Provenance-Version': PROVENANCE_SCHEMA_VERSION,
    'X-Content-Type-Options': 'nosniff',
  });

  return new NextResponse(includeBody ? renderUnverifiedBadgeSvg(slug) : null, {
    status: 404,
    headers,
  });
}

async function handleBadgeRequest(
  rawSlug: string,
  includeBody: boolean
): Promise<NextResponse> {
  const slug = rawSlug.trim();
  if (!slug || !isSupabaseConfigured()) {
    return buildUnverifiedResponse(slug, includeBody);
  }

  try {
    const supabase = await createClient();

    const { data: seriesData, error: seriesError } = await supabase
      .from('series')
      .select(
        `
        id,
        slug,
        title,
        format_type,
        primary_aspect_ratio,
        usco_human_authorship_verified,
        creators ( handle, display_name )
      `
      )
      .eq('slug', slug)
      .eq('is_published', true)
      .maybeSingle();

    if (seriesError || !seriesData) {
      return buildUnverifiedResponse(slug, includeBody);
    }

    const series = seriesData as BadgeSeriesRow;
    const creator = Array.isArray(series.creators)
      ? series.creators[0]
      : series.creators;
    const creatorHandle = creator?.handle ?? 'unknown';

    const [episodesRes, biblesRes] = await Promise.all([
      supabase
        .from('episodes')
        .select(
          'season_number, episode_number, video_provider, video_external_id, aspect_ratio'
        )
        .eq('series_id', series.id)
        .order('season_number', { ascending: true })
        .order('episode_number', { ascending: true }),
      supabase.from('show_bibles').select('*').eq('series_id', series.id),
    ]);

    if (episodesRes.error) {
      console.warn('[api/badge] failed to load episodes:', episodesRes.error.message);
    }
    if (biblesRes.error) {
      console.warn('[api/badge] failed to load show_bibles:', biblesRes.error.message);
    }

    const episodes = (episodesRes.data ?? []) as ProvenanceEpisodeInput[];
    const showBibles = ((biblesRes.data ?? []) as RawShowBibleRow[]).map(
      normalizeShowBible
    );
    const primaryBible: ShowBible | null =
      showBibles.find((b) => b.episode_id === null) ?? showBibles[0] ?? null;

    const fingerprint = computeShowBibleProvenance({
      series: {
        slug: series.slug,
        title: series.title,
        format_type: series.format_type,
        primary_aspect_ratio: series.primary_aspect_ratio,
        usco_human_authorship_verified: Boolean(
          series.usco_human_authorship_verified
        ),
      },
      creatorHandle,
      episodes,
      showBible: primaryBible,
    });

    const svg = includeBody
      ? renderProvenanceBadgeSvg({
          seriesTitle: series.title,
          uscoVerified: fingerprint.uscoVerified,
          shortHash: fingerprint.shortHash,
        })
      : null;

    const headers = new Headers({
      'Content-Type': 'image/svg+xml; charset=utf-8',
      'Cache-Control':
        'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400',
      'X-FableForge-Provenance-Version': PROVENANCE_SCHEMA_VERSION,
      'X-FableForge-Provenance-Hash': fingerprint.sha256,
      'X-FableForge-Short-Hash': fingerprint.shortHash,
      'X-Content-Type-Options': 'nosniff',
    });

    return new NextResponse(svg, {
      status: 200,
      headers,
    });
  } catch (err) {
    console.error('[api/badge] unexpected provenance badge error:', err);
    return buildUnverifiedResponse(slug, includeBody);
  }
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
): Promise<NextResponse> {
  const { slug } = await context.params;
  return handleBadgeRequest(slug, true);
}

export async function HEAD(
  _request: Request,
  context: { params: Promise<{ slug: string }> }
): Promise<NextResponse> {
  const { slug } = await context.params;
  return handleBadgeRequest(slug, false);
}
