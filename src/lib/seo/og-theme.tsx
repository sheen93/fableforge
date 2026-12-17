import type { ReactNode } from 'react';

export const OG_IMAGE_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = 'image/png' as const;

const DEFAULT_CANONICAL_ORIGIN = 'https://fableforge-gamma.vercel.app';

/**
 * Resolves the canonical public origin for OpenGraph URLs, Sitemaps, JSON-LD, and headless embed links.
 */
export function getCanonicalSiteOrigin(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      return DEFAULT_CANONICAL_ORIGIN;
    }
  }
  return DEFAULT_CANONICAL_ORIGIN;
}

/**
 * Truncates editorial strings cleanly without splitting mid-word when possible.
 */
export function truncateOgText(text: string | null | undefined, maxLen: number): string {
  if (!text) return '';
  const collapsed = text.replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLen) return collapsed;
  const slice = collapsed.slice(0, Math.max(0, maxLen - 1)).trimEnd();
  return `${slice}…`;
}

/**
 * Warm Gallery Paper & Ink V3 matted outer canvas + crisp exhibition card shell for Satori ImageResponse.
 * Every div explicitly declares display: 'flex' for deterministic Satori layout.
 */
export function OgGalleryCanvas({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        display: 'flex',
        width: '100%',
        height: '100%',
        backgroundColor: '#F6F4EF',
        padding: '32px',
        fontFamily: 'Georgia, serif',
        color: '#191817',
      }}
    >
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          backgroundColor: '#ECEAE4',
          borderRadius: '24px',
          border: '1px solid #DCD9D0',
          padding: '6px',
        }}
      >
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            width: '100%',
            height: '100%',
            backgroundColor: '#FFFFFF',
            borderRadius: '18px',
            border: '1px solid #E2DFD7',
            padding: '44px 50px',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}

export function OgBrandHeader({
  eyebrow,
  rightBadge,
}: {
  eyebrow: string;
  rightBadge?: ReactNode;
}) {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        width: '100%',
        paddingBottom: '20px',
        borderBottom: '1px solid #E2DFD7',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '34px',
            height: '34px',
            borderRadius: '10px',
            backgroundColor: '#191817',
            color: '#FAF9F6',
            fontSize: '20px',
            fontWeight: 700,
          }}
        >
          F
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <span
            style={{
              fontSize: '22px',
              fontWeight: 700,
              color: '#191817',
              letterSpacing: '-0.02em',
            }}
          >
            FableForge
          </span>
          <span
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '9999px',
              backgroundColor: '#C84B31',
            }}
          />
          <span
            style={{
              fontFamily: 'sans-serif',
              fontSize: '14px',
              fontWeight: 600,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              color: '#6E6A63',
            }}
          >
            {eyebrow}
          </span>
        </div>
      </div>
      {rightBadge ? (
        <div style={{ display: 'flex', alignItems: 'center' }}>{rightBadge}</div>
      ) : null}
    </div>
  );
}

export function OgPill({
  label,
  tone = 'linen',
}: {
  label: string;
  tone?: 'linen' | 'charcoal' | 'terracotta' | 'sage';
}) {
  const styles =
    tone === 'charcoal'
      ? { bg: '#191817', border: '#191817', text: '#FAF9F6' }
      : tone === 'terracotta'
        ? { bg: '#FAF0EC', border: '#E8C5BA', text: '#C84B31' }
        : tone === 'sage'
          ? { bg: '#E6EFEA', border: '#B9D6C9', text: '#3B6E5C' }
          : { bg: '#ECE9E1', border: '#DCD9D0', text: '#191817' };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        borderRadius: '9999px',
        backgroundColor: styles.bg,
        border: `1px solid ${styles.border}`,
        padding: '8px 16px',
        fontFamily: 'sans-serif',
        fontSize: '15px',
        fontWeight: 600,
        color: styles.text,
      }}
    >
      {label}
    </div>
  );
}

export function OgProvenanceSeal({
  verified,
  label,
}: {
  verified: boolean;
  label?: string;
}) {
  const text =
    label ?? (verified ? 'USCO Human Authorship Verified' : 'Show Bible Provenance Logged');
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '8px',
        borderRadius: '9999px',
        backgroundColor: verified ? '#E6EFEA' : '#ECE9E1',
        border: verified ? '1px solid #B9D6C9' : '1px solid #DCD9D0',
        padding: '8px 16px',
        fontFamily: 'sans-serif',
        fontSize: '14px',
        fontWeight: 700,
        color: verified ? '#3B6E5C' : '#6E6A63',
      }}
    >
      <span
        style={{
          width: '8px',
          height: '8px',
          borderRadius: '9999px',
          backgroundColor: verified ? '#3B6E5C' : '#6E6A63',
        }}
      />
      <span>{text}</span>
    </div>
  );
}

export function OgFilmstripFooter({
  leftText,
  rightText,
}: {
  leftText: string;
  rightText: string;
}) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        gap: '14px',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          width: '100%',
          gap: '8px',
        }}
      >
        <div
          style={{
            display: 'flex',
            width: '48px',
            height: '3px',
            backgroundColor: '#C84B31',
            borderRadius: '2px',
          }}
        />
        <div
          style={{
            display: 'flex',
            flex: 1,
            height: '1px',
            backgroundColor: '#E2DFD7',
          }}
        />
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          fontFamily: 'sans-serif',
          fontSize: '15px',
          color: '#6E6A63',
        }}
      >
        <span>{leftText}</span>
        <span style={{ fontWeight: 600, color: '#191817' }}>{rightText}</span>
      </div>
    </div>
  );
}
