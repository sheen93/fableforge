import type { Metadata, Viewport } from 'next';
import './globals.css';
import { getCurrentUserContext } from '@/lib/data/queries';
import { DesktopHeader } from '@/components/nav/DesktopHeader';
import { MobileBottomNav } from '@/components/nav/MobileBottomNav';
import { PwaRegistrar } from '@/components/pwa/PwaRegistrar';

export const metadata: Metadata = {
  title: 'FableForge — Synthetic Cinema & Show Bible Provenance Hub',
  description:
    'Discover serialized AI cinema, binge multi-aspect-ratio playlists, follow creator channels, and inspect live Show Bibles.',
  manifest: '/manifest.webmanifest',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'FableForge',
  },
};

export const viewport: Viewport = {
  themeColor: '#090A0F',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { user, creator } = await getCurrentUserContext();

  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#090A0F] text-[#F8FAFC] antialiased selection:bg-[#F59E0B] selection:text-[#090A0F]">
        <DesktopHeader
          userEmail={user?.email ?? null}
          creatorHandle={creator?.handle ?? null}
          creatorDisplayName={creator?.display_name ?? null}
          creatorAvatarUrl={creator?.avatar_url ?? null}
        />

        <MobileBottomNav
          isAuthenticated={Boolean(user)}
          creatorHandle={creator?.handle ?? null}
        />

        <main className="mx-auto max-w-7xl px-3 sm:px-6 py-4 sm:py-8 pb-28 md:pb-12">
          {children}
        </main>

        <PwaRegistrar />
      </body>
    </html>
  );
}
