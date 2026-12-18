'use client';

import { useEffect, useState, type ComponentType } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ExploreNavIcon,
  FableNavIcon,
  ForgeNavIcon,
  MakerNavIcon,
  VaultNavIcon,
  type NavTabIconProps,
} from '@/components/nav/NavTabIcons';

interface MobileBottomNavProps {
  isAuthenticated?: boolean;
  creatorHandle?: string | null;
}

interface NavTabConfig {
  href: string;
  label: string;
  icon: ComponentType<NavTabIconProps>;
  title?: string;
}

const PREFETCH_ROUTES = [
  '/',
  '/explore',
  '/forge',
  '/library',
  '/maker',
  '/bounties',
] as const;

function matchesSegment(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

function resolveActiveTabIndex(path: string): number {
  if (path === '/') return 0;
  if (
    matchesSegment(path, '/explore') ||
    matchesSegment(path, '/anthology') ||
    matchesSegment(path, '/bounties')
  ) {
    return 1;
  }
  if (matchesSegment(path, '/forge') || matchesSegment(path, '/studio')) {
    return 2;
  }
  if (matchesSegment(path, '/library') || matchesSegment(path, '/vault')) {
    return 3;
  }
  if (matchesSegment(path, '/maker')) {
    return 4;
  }
  return -1;
}

export function MobileBottomNav({
  isAuthenticated = false,
  creatorHandle = null,
}: MobileBottomNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [pendingNav, setPendingNav] = useState<{
    from: string;
    to: string;
  } | null>(null);

  const optimisticPath =
    pendingNav && pendingNav.from === pathname ? pendingNav.to : null;
  const activePath = optimisticPath ?? pathname;
  const activeIndex = resolveActiveTabIndex(activePath);

  useEffect(() => {
    const prefetchCoreRoutes = () => {
      try {
        for (const route of PREFETCH_ROUTES) {
          router.prefetch(route);
        }
      } catch (err) {
        console.warn('[MobileBottomNav] Route prefetch skipped:', err);
      }
    };

    if (
      typeof window !== 'undefined' &&
      typeof window.requestIdleCallback === 'function'
    ) {
      const idleId = window.requestIdleCallback(prefetchCoreRoutes, {
        timeout: 1500,
      });
      return () => {
        window.cancelIdleCallback(idleId);
      };
    }

    const timerId = window.setTimeout(prefetchCoreRoutes, 150);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [router]);

  useEffect(() => {
    if (!optimisticPath) return;
    const timeoutId = window.setTimeout(() => {
      setPendingNav(null);
    }, 2500);
    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [optimisticPath]);

  const handleOptimisticTap = (href: string) => {
    if (href === pathname) return;
    setPendingNav({ from: pathname, to: href });
  };

  const handleTabClick = (href: string) => {
    if (href === pathname) return;
    setPendingNav({ from: pathname, to: href });
  };

  const makerTitle = creatorHandle
    ? `Maker Passport (@${creatorHandle})`
    : isAuthenticated
      ? 'Maker Passport'
      : 'Maker Passport (Sign In)';

  const tabs: NavTabConfig[] = [
    { href: '/', label: 'Fable', icon: FableNavIcon },
    { href: '/explore', label: 'Explore', icon: ExploreNavIcon },
    { href: '/forge', label: 'Forge', icon: ForgeNavIcon },
    { href: '/library', label: 'Vault', icon: VaultNavIcon },
    { href: '/maker', label: 'Maker', icon: MakerNavIcon, title: makerTitle },
  ];

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] inset-x-4 z-50 mx-auto max-w-[374px] rounded-full border border-[#E2DFD7] bg-[#FAF8F5]/95 px-2 py-1.5 shadow-[0_8px_30px_rgba(25,24,23,0.10)] backdrop-blur-md md:hidden print:hidden"
    >
      <div className="relative grid grid-cols-5 items-center">
        {activeIndex >= 0 && (
          <div
            aria-hidden="true"
            style={{
              transform: `translate3d(calc(${activeIndex} * 100%), 0, 0)`,
            }}
            className="pointer-events-none absolute inset-y-0 left-0 w-1/5 px-0.5 transition-transform duration-[320ms] ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform motion-reduce:transition-none"
          >
            <div className="flex h-full w-full items-end justify-center rounded-full bg-[#ECE9E1]/85 pb-[3px] shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]">
              <span className="h-[5px] w-[5px] rounded-full bg-[#C84B31]" />
            </div>
          </div>
        )}

        {tabs.map((tab, index) => {
          const isActive = index === activeIndex;
          const Icon = tab.icon;
          return (
            <Link
              key={tab.label}
              href={tab.href}
              prefetch={true}
              title={tab.title}
              aria-current={isActive ? 'page' : undefined}
              onPointerDown={() => handleOptimisticTap(tab.href)}
              onPointerCancel={() => setPendingNav(null)}
              onClick={() => handleTabClick(tab.href)}
              className={`relative z-10 flex min-h-[48px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-1 pt-1 pb-2.5 transition-colors duration-150 select-none ${
                isActive
                  ? 'text-[#191817]'
                  : 'text-[#6E6A63] hover:text-[#191817]'
              }`}
            >
              <span
                className={`inline-flex items-center justify-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                  isActive
                    ? 'scale-105 -translate-y-0.5'
                    : 'scale-100 translate-y-0'
                }`}
              >
                <Icon active={isActive} className="h-[19px] w-[19px]" />
              </span>
              <span
                className={`text-[11px] leading-tight tracking-[0.01em] ${
                  isActive
                    ? 'font-semibold text-[#191817]'
                    : 'font-normal text-[#6E6A63]'
                }`}
              >
                {tab.label}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
