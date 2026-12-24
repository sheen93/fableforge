import type { Metadata, Viewport } from 'next';
import { Newsreader, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { getCurrentUserContext } from '@/lib/data/queries';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import { DesktopHeader } from '@/components/nav/DesktopHeader';
import { MobileBottomNav } from '@/components/layout/MobileBottomNav';
import { PwaRegistrar } from '@/components/pwa/PwaRegistrar';
import { PwaForgeSplash } from '@/components/pwa/PwaForgeSplash';

const newsreader = Newsreader({
  subsets: ['latin'],
  variable: '--font-newsreader',
  display: 'swap',
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

function resolveMetadataBase(): URL {
  return new URL(getCanonicalSiteOrigin());
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    default: 'FableForge — Synthetic Cinema & Living Storyboards',
    template: '%s · FableForge',
  },
  description:
    'Museum-grade serialized AI cinema, living storyboards, creator channels, and transparent Show Bible provenance.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/icon',
    apple: '/apple-touch-icon.png?v=13',
  },
  openGraph: {
    title: 'FableForge — Synthetic Cinema & Living Storyboards',
    description:
      'Discover serialized AI cinema, binge multi-aspect-ratio storyboards, follow auteurs, and inspect Show Bible blueprints.',
    type: 'website',
    siteName: 'FableForge',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'FableForge — Synthetic Cinema & Living Storyboards',
    description:
      'Serialized AI cinema, living storyboards, and USCO-ready Show Bible provenance.',
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'FableForge',
  },
};

export const viewport: Viewport = {
  themeColor: '#F6F4EF',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { user, creator, isCurator, hasOpsAccess } = await getCurrentUserContext();

  return (
    <html
      lang="en"
      className={`${newsreader.variable} ${plusJakartaSans.variable}`}
    >
      <body className="min-h-screen bg-[#F6F4EF] text-[#191817] font-sans antialiased selection:bg-[#C84B31]/15 selection:text-[#191817]">
        <DesktopHeader
          userEmail={user?.email ?? null}
          creatorHandle={creator?.handle ?? null}
          creatorDisplayName={creator?.display_name ?? null}
          creatorAvatarUrl={creator?.avatar_url ?? null}
          isCurator={isCurator}
          hasOpsAccess={hasOpsAccess}
        />

        <MobileBottomNav
          isAuthenticated={Boolean(user)}
          creatorHandle={creator?.handle ?? null}
        />

        <main className="mx-auto w-full max-w-7xl md:px-6 md:py-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-14 print:max-w-none print:p-0">
          {children}
        </main>

        <PwaForgeSplash />
        <PwaRegistrar />
      </body>
    </html>
  );
}
