import type { Metadata, Viewport } from 'next';
import { Newsreader, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { isUserAdmin } from '@/lib/auth/admin-guard';
import { getCurrentUserContext } from '@/lib/data/queries';
import { DesktopHeader } from '@/components/nav/DesktopHeader';
import { MobileBottomNav } from '@/components/layout/MobileBottomNav';
import { PwaRegistrar } from '@/components/pwa/PwaRegistrar';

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

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

function resolveMetadataBase(): URL {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (raw) {
    try {
      return new URL(raw);
    } catch {
      // Fall back to canonical production origin
    }
  }
  return new URL('https://fableforge.app');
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
  const { user, creator } = await getCurrentUserContext();
  const isAdmin = isUserAdmin(user?.email ?? null);

  return (
    <html
      lang="en"
      className={`${newsreader.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-[#F6F4EF] text-[#191817] font-sans antialiased selection:bg-[#C84B31]/15 selection:text-[#191817]">
        <DesktopHeader
          userEmail={user?.email ?? null}
          creatorHandle={creator?.handle ?? null}
          creatorDisplayName={creator?.display_name ?? null}
          creatorAvatarUrl={creator?.avatar_url ?? null}
          isAdmin={isAdmin}
        />

        <MobileBottomNav
          isAuthenticated={Boolean(user)}
          creatorHandle={creator?.handle ?? null}
        />

        <main className="mx-auto w-full max-w-7xl md:px-6 md:py-6 pb-28 md:pb-14 print:max-w-none print:p-0">
          {children}
        </main>

        <PwaRegistrar />
      </body>
    </html>
  );
}
