'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Flame,
  Home,
  Compass,
  Clapperboard,
  Bookmark,
  User as UserIcon,
  Search,
} from 'lucide-react';

interface MobileBottomNavProps {
  isAuthenticated: boolean;
  creatorHandle: string | null;
}

export function MobileBottomNav({ isAuthenticated, creatorHandle }: MobileBottomNavProps) {
  const pathname = usePathname();

  const profileHref = creatorHandle
    ? `/creator/${creatorHandle}`
    : isAuthenticated
      ? '/studio'
      : '/login';

  const profileLabel = creatorHandle
    ? 'Channel'
    : isAuthenticated
      ? 'Profile'
      : 'Sign In';

  const items = [
    {
      href: '/',
      label: 'Feed',
      icon: Home,
      active: pathname === '/',
    },
    {
      href: '/explore',
      label: 'Explore',
      icon: Compass,
      active: pathname.startsWith('/explore') || pathname.startsWith('/anthology'),
    },
    {
      href: '/studio',
      label: 'Studio',
      icon: Clapperboard,
      active: pathname.startsWith('/studio'),
    },
    {
      href: '/library',
      label: 'Library',
      icon: Bookmark,
      active: pathname.startsWith('/library'),
    },
    {
      href: profileHref,
      label: profileLabel,
      icon: UserIcon,
      active:
        (creatorHandle ? pathname.startsWith(`/creator/${creatorHandle}`) : false) ||
        pathname.startsWith('/login'),
    },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-[#1E2433] bg-[#090A0F]/92 px-4 backdrop-blur-md md:hidden">
        <Link href="/" className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#F59E0B]">
            <Flame className="h-4 w-4" />
          </span>
          <span className="text-sm font-bold tracking-tight text-[#F8FAFC]">FableForge</span>
        </Link>

        <div className="flex items-center gap-1.5">
          <Link
            href="/explore"
            aria-label="Search & Explore"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[#1E2433] bg-[#12151E] text-[#94A3B8] hover:text-[#F8FAFC]"
          >
            <Search className="h-4 w-4" />
          </Link>
          <Link
            href={isAuthenticated ? '/login' : '/login'}
            className="inline-flex min-h-11 items-center rounded-xl border border-[#1E2433] bg-[#12151E] px-3 text-xs font-semibold text-[#F8FAFC]"
          >
            {isAuthenticated ? (creatorHandle ? `@${creatorHandle}` : 'Account') : 'Sign In'}
          </Link>
        </div>
      </header>

      <nav
        aria-label="Mobile Bottom Navigation"
        className="fixed bottom-0 left-0 right-0 z-50 border-t border-[#1E2433] bg-[#090A0F]/92 backdrop-blur-xl pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <div className="grid grid-cols-5 items-center px-1">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                href={item.href}
                className={`flex min-h-[56px] min-w-[44px] flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition ${
                  item.active ? 'text-[#F59E0B]' : 'text-[#94A3B8] hover:text-[#F8FAFC]'
                }`}
              >
                <Icon
                  className={`h-5 w-5 ${item.active ? 'text-[#F59E0B]' : 'text-[#94A3B8]'}`}
                />
                <span className="truncate max-w-full">{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
