'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Home, Compass, PlusCircle, Bookmark, Award } from 'lucide-react';

interface MobileBottomNavProps {
  isAuthenticated?: boolean;
  creatorHandle?: string | null;
}

export function MobileBottomNav({
  isAuthenticated = false,
  creatorHandle = null,
}: MobileBottomNavProps) {
  const pathname = usePathname();

  const makerTitle = creatorHandle
    ? `Maker Passport (@${creatorHandle})`
    : isAuthenticated
      ? 'Maker Passport'
      : 'Maker Passport (Sign In)';

  const items = [
    {
      href: '/',
      label: 'Fable',
      icon: Home,
      active: pathname === '/',
      fillWhenActive: true,
      title: undefined,
    },
    {
      href: '/explore',
      label: 'Explore',
      icon: Compass,
      active: pathname.startsWith('/explore') || pathname.startsWith('/anthology'),
      fillWhenActive: false,
      title: undefined,
    },
    {
      href: '/forge',
      label: 'Forge',
      icon: PlusCircle,
      active: pathname.startsWith('/forge') || pathname.startsWith('/studio'),
      fillWhenActive: false,
      title: undefined,
    },
    {
      href: '/library',
      label: 'Vault',
      icon: Bookmark,
      active: pathname.startsWith('/library') || pathname.startsWith('/vault'),
      fillWhenActive: true,
      title: undefined,
    },
    {
      href: '/maker',
      label: 'Maker',
      icon: Award,
      active: pathname.startsWith('/maker'),
      fillWhenActive: false,
      title: makerTitle,
    },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] inset-x-4 z-50 mx-auto max-w-[374px] rounded-full border border-[#E2DFD7] bg-[#FAF8F5]/95 px-2 py-1.5 shadow-[0_8px_30px_rgba(25,24,23,0.10)] backdrop-blur-md md:hidden print:hidden"
    >
      <div className="grid grid-cols-5 items-center">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <Link
              key={item.label}
              href={item.href}
              title={item.title}
              aria-current={item.active ? 'page' : undefined}
              className={`relative flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-1 py-1 transition-colors duration-150 ${
                item.active ? 'text-[#191817]' : 'text-[#6E6A63] hover:text-[#191817]'
              }`}
            >
              <Icon
                className="h-[19px] w-[19px]"
                strokeWidth={item.active ? 2.2 : 1.65}
                fill={item.active && item.fillWhenActive ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
              <span
                className={`text-[11px] leading-tight tracking-[0.01em] ${
                  item.active ? 'font-semibold text-[#191817]' : 'font-normal text-[#6E6A63]'
                }`}
              >
                {item.label}
              </span>
              {item.active && (
                <span
                  aria-hidden="true"
                  className="h-1 w-1 rounded-full bg-[#C84B31]"
                />
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
