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
  type CreatorTier,
  type RawShowBibleRow,
} from '@/lib/types/database.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const alt = 'FableForge — Auteur Channel & Signature Toolkit';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

interface CreatorOgProps {
  params: Promise<{ handle: string }> | { handle: string };
}

interface CreatorOgRow {
  id: string;
  handle: string;
  display_name: string;
  bio: string | null;
  tier: CreatorTier;
  is_claimed: boolean;
}

interface CreatorSeriesRow {
  id: string;
  usco_human_authorship_verified: boolean;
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
    console.warn('[og/creator] failed to resolve canonical host:', err);
    return 'fableforge-gamma.vercel.app';
  }
}

function formatTierLabel(tier: CreatorTier | string | null | undefined): string {
  if (tier === 'founding_15') return 'Founding 15';
  if (tier === 'pro_auteur') return 'Pro Auteur';
  if (tier === 'studio') return 'Studio';
  return 'Auteur Channel';
}

function extractSignatureTools(rows: ShowBibleStackRow[], maxTools: number): string[] {
  const seen = new Set<string>();
  const tools: string[] = [];

  for (const row of rows) {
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
    for (const item of bible.generation_stack) {
      const cleanName = item.tool_name.replace(/\s+/g, ' ').trim();
      if (!cleanName || (cleanName === 'Unknown Tool' && !item.tool_slug)) continue;
      const key = cleanName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      tools.push(truncateOgText(cleanName, 22));
      if (tools.length >= maxTools) return tools;
    }
  }

  return tools;
}

function renderFallbackPoster(displayHost: string) {
  return new ImageResponse(
    (
      <OgGalleryCanvas>
        <OgBrandHeader
          eyebrow="Creator Channel"
          rightBadge={<OgProvenanceSeal verified label="Auteur Archive" />}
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
            <span>FableForge — Auteur Channels</span>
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
              Explore independent synthetic cinema directors, serialized storyboards, and
              reproducible 5-module Show Bible toolkits.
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
            <OgPill label="Founding 15 Auteurs" tone="terracotta" />
            <OgPill label="Signature AI Toolkits" tone="linen" />
            <OgPill label="USCO Provenance" tone="sage" />
          </div>
        </div>

        <OgFilmstripFooter
          leftText="Auteur Channels · Living Storyboards · Show Bibles"
          rightText={displayHost}
        />
      </OgGalleryCanvas>
    ),
    { ...size }
  );
}

export default async function CreatorOpengraphImage({ params }: CreatorOgProps) {
  const displayHost = resolveDisplayHost();
  const resolvedParams = params ? await params : null;

  let decodedHandle = resolvedParams?.handle ?? '';
  try {
    decodedHandle = decodeURIComponent(decodedHandle);
  } catch (err) {
    console.warn('[og/creator] malformed handle encoding:', err);
  }

  const normalizedHandle = decodedHandle.trim().replace(/^@+/, '').toLowerCase();

  if (!isSupabaseConfigured() || !normalizedHandle) {
    return renderFallbackPoster(displayHost);
  }

  try {
    const supabase = await createClient();
    const { data: creatorRaw, error: creatorError } = await supabase
      .from('creators')
      .select('id, handle, display_name, bio, tier, is_claimed')
      .eq('handle', normalizedHandle)
      .maybeSingle();

    if (creatorError) {
      console.warn('[og/creator] creator lookup error:', creatorError.message);
      return renderFallbackPoster(displayHost);
    }

    if (!creatorRaw) {
      return renderFallbackPoster(displayHost);
    }

    const creator = creatorRaw as CreatorOgRow;

    const { data: seriesRowsRaw, error: seriesError } = await supabase
      .from('series')
      .select('id, usco_human_authorship_verified')
      .eq('creator_id', creator.id)
      .eq('is_published', true);

    if (seriesError) {
      console.warn('[og/creator] series lookup error:', seriesError.message);
    }

    const seriesRows = (seriesRowsRaw ?? []) as CreatorSeriesRow[];
    const publishedCount = seriesRows.length;
    const uscoVerifiedCount = seriesRows.filter((s) => s.usco_human_authorship_verified).length;
    const seriesIds = seriesRows.map((s) => s.id);

    let toolkitPills: string[] = [];
    if (seriesIds.length > 0) {
      const { data: biblesRaw, error: biblesError } = await supabase
        .from('show_bibles')
        .select('id, series_id, episode_id, generation_stack, updated_at')
        .in('series_id', seriesIds);

      if (biblesError) {
        console.warn('[og/creator] show_bibles lookup error:', biblesError.message);
      } else {
        toolkitPills = extractSignatureTools((biblesRaw ?? []) as ShowBibleStackRow[], 4);
      }
    }

    const tierLabel = formatTierLabel(creator.tier);
    const seriesCountLabel = `${publishedCount} Published Series`;
    const bioExcerpt =
      truncateOgText(creator.bio, 155) ||
      `Explore ${publishedCount} published series and Show Bible blueprints directed by @${creator.handle} on FableForge.`;

    const sealLabel =
      uscoVerifiedCount > 0
        ? `${uscoVerifiedCount} USCO Verified`
        : creator.is_claimed
          ? 'Verified Auteur'
          : 'Exhibition Channel';

    return new ImageResponse(
      (
        <OgGalleryCanvas>
          <OgBrandHeader
            eyebrow="Creator Channel"
            rightBadge={
              <OgProvenanceSeal
                verified={uscoVerifiedCount > 0 || Boolean(creator.is_claimed)}
                label={sealLabel}
              />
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
              <OgPill
                label={tierLabel}
                tone={creator.tier === 'founding_15' ? 'terracotta' : 'charcoal'}
              />
              <OgPill label={seriesCountLabel} tone="linen" />
              <OgPill label={`@${creator.handle}`} tone="linen" />
            </div>

            <div
              style={{
                display: 'flex',
                fontSize: '50px',
                fontWeight: 700,
                color: '#191817',
                letterSpacing: '-0.025em',
                lineHeight: 1.1,
              }}
            >
              <span>{truncateOgText(creator.display_name, 44)}</span>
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
              <span>{bioExcerpt}</span>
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
                SIGNATURE TOOLKIT
              </span>
              {toolkitPills.length > 0 ? (
                toolkitPills.map((toolName) => (
                  <OgPill key={toolName} label={toolName} tone="linen" />
                ))
              ) : (
                <OgPill label="Show Bible Blueprints" tone="linen" />
              )}
            </div>
          </div>

          <OgFilmstripFooter
            leftText={`@${creator.handle} · Living Storyboards & Show Bibles`}
            rightText={displayHost}
          />
        </OgGalleryCanvas>
      ),
      { ...size }
    );
  } catch (err) {
    console.warn('[og/creator] unexpected error rendering creator poster:', err);
    return renderFallbackPoster(displayHost);
  }
}
