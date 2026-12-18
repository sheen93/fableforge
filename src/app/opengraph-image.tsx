import { ImageResponse } from 'next/og';
import {
  OgBrandHeader,
  OgFilmstripFooter,
  OgGalleryCanvas,
  OgPill,
  OgProvenanceSeal,
  getCanonicalSiteOrigin,
} from '@/lib/seo/og-theme';

export const runtime = 'nodejs';
export const alt = 'FableForge — Synthetic Cinema Theater & USCO Show Bible Archive';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const SPROCKET_SLOTS = [0, 1, 2, 3, 4, 5, 6] as const;

function resolveDisplayHost(): string {
  try {
    return new URL(getCanonicalSiteOrigin()).host;
  } catch (err) {
    console.warn('[og/root] failed to resolve canonical host:', err);
    return 'fableforge-gamma.vercel.app';
  }
}

function FilmstripSprockets() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
      {SPROCKET_SLOTS.map((slot) => (
        <div
          key={slot}
          style={{
            display: 'flex',
            width: '7px',
            height: '10px',
            borderRadius: '2px',
            backgroundColor: '#F6F4EF',
          }}
        />
      ))}
    </div>
  );
}

export default async function OpengraphImage() {
  const displayHost = resolveDisplayHost();

  return new ImageResponse(
    (
      <OgGalleryCanvas>
        <OgBrandHeader
          eyebrow="Curated AI Cinema Archive"
          rightBadge={<OgProvenanceSeal verified label="USCO Provenance Ready" />}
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
              alignItems: 'center',
              justifyContent: 'space-between',
              width: '100%',
              backgroundColor: '#161514',
              borderRadius: '10px',
              padding: '10px 16px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <FilmstripSprockets />
              <div
                style={{
                  display: 'flex',
                  width: '18px',
                  height: '3px',
                  borderRadius: '2px',
                  backgroundColor: '#C84B31',
                }}
              />
              <span
                style={{
                  fontFamily: 'sans-serif',
                  fontSize: '12px',
                  fontWeight: 700,
                  letterSpacing: '0.12em',
                  color: '#FAF9F6',
                }}
              >
                35MM LIVING STORYBOARD REEL
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
              <span
                style={{
                  fontFamily: 'sans-serif',
                  fontSize: '13px',
                  fontWeight: 600,
                  color: '#ECE9E1',
                }}
              >
                2.35:1 · 16:9 · 4:3 · 9:16
              </span>
              <FilmstripSprockets />
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              width: '100%',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px' }}>
              <span
                style={{
                  fontSize: '56px',
                  fontWeight: 700,
                  color: '#191817',
                  letterSpacing: '-0.03em',
                  lineHeight: 1.05,
                }}
              >
                FableForge
              </span>
              <div
                style={{
                  display: 'flex',
                  width: '10px',
                  height: '10px',
                  borderRadius: '9999px',
                  backgroundColor: '#C84B31',
                  marginBottom: '11px',
                }}
              />
            </div>

            <div
              style={{
                display: 'flex',
                fontSize: '28px',
                fontWeight: 600,
                color: '#191817',
                letterSpacing: '-0.015em',
                lineHeight: 1.2,
              }}
            >
              <span>Synthetic Cinema Theater &amp; USCO Show Bible Archive</span>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              fontFamily: 'sans-serif',
              fontSize: '18px',
              lineHeight: 1.45,
              color: '#6E6A63',
              maxWidth: '920px',
            }}
          >
            <span>
              Stream serialized AI cinema in adaptive theatrical frames, follow visionary auteurs,
              and inspect verifiable creative provenance dossiers.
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
            <OgPill label="Serialized Multi-Ratio Theater" tone="charcoal" />
            <OgPill label="5-Module Show Bibles" tone="linen" />
            <OgPill label="USCO Human Authorship Dossiers" tone="sage" />
          </div>
        </div>

        <OgFilmstripFooter
          leftText="Living Storyboards · Auteur Channels · Behind-the-Shot Provenance"
          rightText={displayHost}
        />
      </OgGalleryCanvas>
    ),
    { ...size }
  );
}
