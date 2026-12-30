import { Suspense } from 'react';
import type { Metadata, Viewport } from 'next';
import { Newsreader, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';
import { getCurrentUserContext } from '@/lib/data/queries';
import { getCanonicalSiteOrigin } from '@/lib/seo/og-theme';
import { DesktopHeader } from '@/components/nav/DesktopHeader';
import { MobileBottomNav } from '@/components/layout/MobileBottomNav';
import { QuickFieldGuideModal } from '@/components/guide/QuickFieldGuideModal';
import { FloatingGuideCueOverlay } from '@/components/guide/FloatingGuideCueOverlay';
import { GlobalOdinShell } from '@/components/odin/GlobalOdinShell';
import { PwaRegistrar } from '@/components/pwa/PwaRegistrar';
import { PwaForgeSplash } from '@/components/pwa/PwaForgeSplash';
import { FORGE_SPLASH_SESSION_KEY } from '@/lib/pwa/forge-splash-geometry';

const FORGE_BOOT_GUARD_SCRIPT = `(function(){try{var s=location.search||'',p=location.pathname||'',d=document.documentElement;if(/[?&]splash=1(?:&|$)/.test(s)){d.classList.add('ff-force-splash');d.classList.remove('ff-skip-splash');return;}var isLaunch=p==='/launch'||p.indexOf('/launch/')===0;if(!isLaunch){var skip=/[?&]splash=0(?:&|$)/.test(s)||p==='/auth'||p.indexOf('/auth/')===0||p==='/api'||p.indexOf('/api/')===0||Boolean(navigator.webdriver)||sessionStorage.getItem('${FORGE_SPLASH_SESSION_KEY}')==='1';if(skip){d.classList.add('ff-skip-splash');}}}catch(e){void e;}})();`;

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
    apple: '/apple-touch-icon.png?v=13.1',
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
  interactiveWidget: 'resizes-content',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { user, creator, isCurator, hasOpsAccess } = await getCurrentUserContext();

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${newsreader.variable} ${plusJakartaSans.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: FORGE_BOOT_GUARD_SCRIPT }} />
      </head>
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

        <main className="mx-auto w-full max-w-7xl has-[[data-odin-docked=true]]:max-w-[1440px] md:px-6 md:py-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:pb-14 print:max-w-none print:p-0">
          {children}
        </main>

        <Suspense fallback={null}>
          <QuickFieldGuideModal />
        </Suspense>
        <Suspense fallback={null}>
          <FloatingGuideCueOverlay />
        </Suspense>
        <Suspense fallback={null}>
          <GlobalOdinShell
            isAuthenticated={Boolean(user)}
            hasOpsAccess={hasOpsAccess}
            isCurator={isCurator}
            makerLevel={creator?.maker_level ?? 1}
          />
        </Suspense>

        <PwaForgeSplash />
        <PwaRegistrar />
      </body>
    </html>
  );
}
