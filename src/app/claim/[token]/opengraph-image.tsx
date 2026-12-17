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
import { createAdminClient } from '@/lib/supabase/admin';
import type { CreatorTier } from '@/lib/types/database.types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const alt = 'FableForge Founding Creator Invitation';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface ClaimOgProps {
  params: Promise<{ token: string }> | { token: string };
}

interface ClaimTokenRow {
  creator_id: string;
  expires_at: string;
  claimed_at: string | null;
}

interface ClaimCreatorRow {
  id: string;
  handle: string;
  display_name: string;
  tier: CreatorTier;
  is_claimed: boolean;
  auth_user_id: string | null;
}

interface ClaimSeriesRow {
  id: string;
  title: string;
}

function resolveDisplayHost(): string {
  try {
    return new URL(getCanonicalSiteOrigin()).host;
  } catch (err) {
    console.warn('[og/claim] failed to resolve canonical host:', err);
    return 'fableforge-gamma.vercel.app';
  }
}

function formatTierLabel(tier: CreatorTier | string | null | undefined): string {
  if (tier === 'founding_15') return 'Founding 15';
  if (tier === 'pro_auteur') return 'Pro Auteur';
  if (tier === 'studio') return 'Studio';
  return 'Founding Creator';
}

function renderGenericInvitationPoster(displayHost: string) {
  return new ImageResponse(
    (
      <OgGalleryCanvas>
        <OgBrandHeader
          eyebrow="Creator Onboarding"
          rightBadge={<OgProvenanceSeal verified label="Founding Invitation" />}
        />

        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
            width: '100%',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <OgPill label="Founding Creator Program" tone="terracotta" />
            <OgPill label="Creator Studio" tone="linen" />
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
            <span>FableForge Founding Creator Invitation</span>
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
              Verify channel ownership to manage serialized AI cinema playlists, 5-module Show
              Bibles, and USCO Human Authorship dossiers.
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <OgPill label="1-Click Show Bible & USCO Provenance Claim" tone="sage" />
            <OgPill label="Zero-Cost External Embeds" tone="linen" />
          </div>
        </div>

        <OgFilmstripFooter
          leftText="FableForge Founding Creator Onboarding"
          rightText={displayHost}
        />
      </OgGalleryCanvas>
    ),
    { ...size }
  );
}

export default async function ClaimOpengraphImage({ params }: ClaimOgProps) {
  const displayHost = resolveDisplayHost();
  const resolvedParams = params ? await params : null;
  const normalizedToken = (resolvedParams?.token ?? '').trim().toLowerCase();

  if (!UUID_PATTERN.test(normalizedToken)) {
    return renderGenericInvitationPoster(displayHost);
  }

  const adminClient = createAdminClient();
  if (!adminClient) {
    return renderGenericInvitationPoster(displayHost);
  }

  try {
    const { data: tokenRowRaw, error: tokenError } = await adminClient
      .from('creator_claim_tokens')
      .select('creator_id, expires_at, claimed_at')
      .eq('claim_token', normalizedToken)
      .maybeSingle();

    if (tokenError) {
      console.warn('[og/claim] claim token lookup error:', tokenError.message);
      return renderGenericInvitationPoster(displayHost);
    }

    const tokenRow = tokenRowRaw as ClaimTokenRow | null;
    if (!tokenRow || tokenRow.claimed_at !== null) {
      return renderGenericInvitationPoster(displayHost);
    }

    const expiresMs = new Date(tokenRow.expires_at).getTime();
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) {
      return renderGenericInvitationPoster(displayHost);
    }

    const [{ data: creatorRaw, error: creatorError }, { data: seriesRowsRaw, error: seriesError }] =
      await Promise.all([
        adminClient
          .from('creators')
          .select('id, handle, display_name, tier, is_claimed, auth_user_id')
          .eq('id', tokenRow.creator_id)
          .maybeSingle(),
        adminClient
          .from('series')
          .select('id, title')
          .eq('creator_id', tokenRow.creator_id)
          .order('is_featured', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(1),
      ]);

    if (creatorError) {
      console.warn('[og/claim] creator lookup error:', creatorError.message);
      return renderGenericInvitationPoster(displayHost);
    }

    if (seriesError) {
      console.warn('[og/claim] series lookup error:', seriesError.message);
    }

    const creator = creatorRaw as ClaimCreatorRow | null;
    if (!creator || creator.is_claimed || creator.auth_user_id !== null) {
      return renderGenericInvitationPoster(displayHost);
    }

    const seriesRows = (seriesRowsRaw ?? []) as ClaimSeriesRow[];
    const primarySeriesTitle = seriesRows[0]?.title
      ? truncateOgText(seriesRows[0].title, 52)
      : 'Founding Channel';

    return new ImageResponse(
      (
        <OgGalleryCanvas>
          <OgBrandHeader
            eyebrow="Founding Creator Onboarding"
            rightBadge={<OgProvenanceSeal verified label="Private Dossier Ready" />}
          />

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '18px',
              width: '100%',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <OgPill label={formatTierLabel(creator.tier)} tone="terracotta" />
              <OgPill label={primarySeriesTitle} tone="charcoal" />
            </div>

            <div
              style={{
                display: 'flex',
                fontSize: '46px',
                fontWeight: 700,
                color: '#191817',
                letterSpacing: '-0.025em',
                lineHeight: 1.15,
              }}
            >
              <span>{`Founding Creator Dossier Prepared for @${creator.handle}`}</span>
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
                {`${truncateOgText(creator.display_name, 36)} — Verify channel ownership to publish Show Bibles, attach prompt ledgers, and anchor USCO human authorship provenance.`}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <OgPill label="1-Click Show Bible & USCO Provenance Claim" tone="sage" />
              <OgPill label="Creator Studio Unlocked" tone="linen" />
            </div>
          </div>

          <OgFilmstripFooter
            leftText="1-Click Show Bible & USCO Provenance Claim"
            rightText={displayHost}
          />
        </OgGalleryCanvas>
      ),
      { ...size }
    );
  } catch (err) {
    console.warn('[og/claim] unexpected error rendering claim poster:', err);
    return renderGenericInvitationPoster(displayHost);
  }
}
