'use client';

import { useEffect, useRef, useState, type ComponentType, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Award,
  Bookmark,
  LogIn,
  LogOut,
  PlusCircle,
  Search,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { SafeImage } from '@/components/ui/SafeImage';
import { FableForgeBrand } from '@/components/shared/FableForgeBrand';
import {
  ExploreNavIcon,
  FableNavIcon,
  ForgeNavIcon,
  MakerNavIcon,
  VaultNavIcon,
  type NavTabIconProps,
} from '@/components/nav/NavTabIcons';
import {
  TopRouteProgress,
  emitNavigationStart,
} from '@/components/nav/TopRouteProgress';
import { OdinIrisIcon } from '@/components/studio/forge/odin/OdinIrisIcon';
import { GLOBAL_ODIN_TOGGLE_EVENT } from '@/lib/odin/odin-events';

interface DesktopHeaderProps {
  userEmail: string | null;
  creatorHandle: string | null;
  creatorDisplayName: string | null;
  creatorAvatarUrl: string | null;
  isAdmin?: boolean;
  isCurator?: boolean;
  hasOpsAccess?: boolean;
}

interface DesktopNavItem {
  href: string;
  label: string;
  icon: ComponentType<NavTabIconProps>;
  active: boolean;
}

function matchesSegment(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

export function DesktopHeader({
  userEmail,
  creatorHandle,
  creatorDisplayName,
  creatorAvatarUrl,
  isAdmin = false,
  isCurator = false,
  hasOpsAccess = false,
}: DesktopHeaderProps) {
  const showOpsShield = Boolean(hasOpsAccess || isCurator || isAdmin);
  const pathname = usePathname();
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<{
    from: string;
    to: string;
  } | null>(null);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

  const optimisticPath =
    pendingNav && pendingNav.from === pathname ? pendingNav.to : null;
  const activePath = optimisticPath ?? pathname;

  useEffect(() => {
    if (!optimisticPath) return;
    const timerId = window.setTimeout(() => {
      setPendingNav(null);
    }, 2500);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [optimisticPath]);

  useEffect(() => {
    if (!menuOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [menuOpen]);

  const handleNavTap = (href: string) => {
    if (href === pathname) return;
    setPendingNav({ from: pathname, to: href });
  };

  const handleNavClick = (href: string) => {
    if (href === pathname) return;
    setPendingNav({ from: pathname, to: href });
  };

  const handleToggleGlobalOdin = () => {
    window.dispatchEvent(new CustomEvent(GLOBAL_ODIN_TOGGLE_EVENT));
  };

  const handleSearch = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = searchTerm.trim();
    const targetUrl = trimmed
      ? `/explore?q=${encodeURIComponent(trimmed)}`
      : '/explore';
    emitNavigationStart();
    router.push(targetUrl);
  };

  const handleSignOut = async () => {
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      setMenuOpen(false);
      router.refresh();
    } catch (err) {
      console.error('[DesktopHeader] signOut failed:', err);
    }
  };

  const isForgeActive =
    matchesSegment(activePath, '/forge') || matchesSegment(activePath, '/studio');
  const isBountiesActive = matchesSegment(activePath, '/bounties');
  const isRosterActive = matchesSegment(activePath, '/roster');
  const isCuratorActive =
    matchesSegment(activePath, '/curator') || matchesSegment(activePath, '/admin');

  const navItems: DesktopNavItem[] = [
    {
      href: '/',
      label: 'Fable',
      icon: FableNavIcon,
      active: activePath === '/',
    },
    {
      href: '/explore',
      label: 'Explore',
      icon: ExploreNavIcon,
      active:
        matchesSegment(activePath, '/explore') ||
        matchesSegment(activePath, '/anthology'),
    },
    {
      href: '/forge',
      label: 'Forge',
      icon: ForgeNavIcon,
      active: isForgeActive,
    },
    {
      href: '/library',
      label: 'Vault',
      icon: VaultNavIcon,
      active:
        matchesSegment(activePath, '/library') ||
        matchesSegment(activePath, '/vault'),
    },
    {
      href: '/maker',
      label: 'Maker',
      icon: MakerNavIcon,
      active: matchesSegment(activePath, '/maker'),
    },
  ];

  const initials = (creatorDisplayName || userEmail || 'FF')
    .slice(0, 2)
    .toUpperCase();
  const loginHref = `/login?next=${encodeURIComponent(pathname || '/')}`;

  return (
    <>
      <TopRouteProgress />
      <header className="sticky top-0 z-40 print:hidden border-b border-[#E2DFD7]/80 bg-[#F6F4EF]/95 backdrop-blur-md">
        {/* Warm Gallery Mobile Top Bar */}
        <div className="flex md:hidden h-[49px] items-center justify-between gap-1 px-2 min-[390px]:px-3 py-0.5">
          <div className="flex items-center gap-0 min-[390px]:gap-0.5 min-w-0">
            <Link
              href="/"
              prefetch={true}
              aria-label="FableForge Home"
              onPointerDown={() => handleNavTap('/')}
              onClick={() => handleNavClick('/')}
              className="inline-flex min-h-[44px] min-w-[44px] -ml-1.5 items-center justify-center shrink-0 group transition-opacity hover:opacity-85 motion-reduce:transition-none"
            >
              <FableForgeBrand
                variant="mark"
                tone="dark"
                size="sm"
                className="h-[26px] w-[26px] max-h-[26px] max-w-[26px]"
              />
            </Link>

            <Link
              href="/bounties"
              prefetch={true}
              aria-current={isBountiesActive ? 'page' : undefined}
              onPointerDown={() => handleNavTap('/bounties')}
              onClick={() => handleNavClick('/bounties')}
              className="inline-flex min-h-[44px] items-center px-0.5 min-[390px]:px-1.5 shrink-0 transition-opacity hover:opacity-85 motion-reduce:transition-none"
            >
              <span
                className={`h-7 px-1.5 min-[390px]:px-2 rounded-full inline-flex items-center gap-1 min-[390px]:gap-1.5 text-[12px] min-[390px]:text-[12.5px] whitespace-nowrap transition-colors ${
                  isBountiesActive
                    ? 'bg-[#ECE9E1] font-semibold text-[#191817]'
                    : 'bg-transparent font-medium text-[#5C5852]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-[5px] w-[5px] rounded-full bg-[#C84B31] shrink-0"
                />
                <span>Bounties</span>
              </span>
            </Link>

            <Link
              href="/roster"
              prefetch={true}
              aria-current={isRosterActive ? 'page' : undefined}
              aria-label="Althing · Verified Guild Roster"
              title="Althing · Hire Verified AI Directors"
              onPointerDown={() => handleNavTap('/roster')}
              onClick={() => handleNavClick('/roster')}
              className="inline-flex min-h-[44px] items-center px-0.5 min-[390px]:px-1.5 shrink-0 transition-opacity hover:opacity-85 motion-reduce:transition-none"
            >
              <span
                className={`h-7 px-1.5 min-[390px]:px-2 rounded-full inline-flex items-center gap-1 min-[390px]:gap-1.5 text-[12px] min-[390px]:text-[12.5px] whitespace-nowrap transition-colors ${
                  isRosterActive
                    ? 'bg-[#ECE9E1] font-semibold text-[#191817]'
                    : 'bg-transparent font-medium text-[#5C5852]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="h-[5px] w-[5px] rounded-full bg-[#3B6E5C] shrink-0"
                />
                <span>Althing</span>
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-0 min-[390px]:gap-0.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleGlobalOdin}
              aria-label="Ask Odin · App Guide & Co-Director"
              title="Ask Odin (⌘K)"
              data-testid="global-odin-trigger"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center transition-opacity hover:opacity-85 motion-reduce:transition-none"
            >
              <span
                aria-hidden="true"
                className="inline-flex h-[30px] w-[30px] items-center justify-center rounded-full border border-[#DCD9D0] bg-[#ECE9E1]"
              >
                <OdinIrisIcon size={17} />
              </span>
            </button>

            {showOpsShield && (
              <Link
                href="/curator"
                prefetch={true}
                aria-label="Operations Console"
                title="Operations Console"
                onPointerDown={() => handleNavTap('/curator')}
                onClick={() => handleNavClick('/curator')}
                className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center transition-opacity hover:opacity-85 motion-reduce:transition-none"
              >
                <span
                  className={`inline-flex h-[30px] w-[30px] items-center justify-center rounded-full transition-colors ${
                    isCuratorActive
                      ? 'bg-[#191817] text-[#FAF9F6]'
                      : 'bg-[#C84B31]/10 text-[#C84B31]'
                  }`}
                >
                  <ShieldCheck
                    className="h-4 w-4 shrink-0"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                </span>
              </Link>
            )}

            {userEmail ? (
              <Link
                href="/maker"
                prefetch={true}
                aria-label="Open Maker Passport"
                onPointerDown={() => handleNavTap('/maker')}
                onClick={() => handleNavClick('/maker')}
                className="inline-flex min-h-[44px] min-w-[44px] -mr-1 shrink-0 items-center justify-center transition-opacity hover:opacity-85 motion-reduce:transition-none"
              >
                <span
                  className={`flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-[#ECE9E1] border border-[#DCD9D0] text-[11.5px] font-semibold text-[#191817] ${
                    matchesSegment(activePath, '/maker') ? 'ring-1 ring-[#191817]' : ''
                  }`}
                >
                  <SafeImage
                    src={creatorAvatarUrl}
                    alt={creatorDisplayName ?? userEmail}
                    className="h-full w-full object-cover"
                    fallback={<span>{initials}</span>}
                  />
                </span>
              </Link>
            ) : (
              <Link
                href={loginHref}
                prefetch={true}
                className="inline-flex min-h-[44px] items-center -mr-1 shrink-0 transition-opacity hover:opacity-90 motion-reduce:transition-none"
              >
                <span className="h-8 inline-flex items-center gap-1 rounded-full bg-[#191817] px-3 text-[11.5px] font-semibold whitespace-nowrap text-[#FAF9F6]">
                  <LogIn className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Sign In</span>
                </span>
              </Link>
            )}
          </div>
        </div>

        {/* Desktop Editorial Header */}
        <div className="hidden md:flex mx-auto h-16 max-w-7xl items-center justify-between gap-2 lg:gap-3 xl:gap-4 px-3 lg:px-6">
          <div className="flex items-center gap-2 lg:gap-3 xl:gap-5 min-w-0">
            <Link
              href="/"
              prefetch={true}
              aria-label="FableForge Home"
              onPointerDown={() => handleNavTap('/')}
              onClick={() => handleNavClick('/')}
              className="inline-flex min-h-[44px] items-center shrink-0 group transition-opacity hover:opacity-85 motion-reduce:transition-none"
            >
              <FableForgeBrand variant="stacked" tone="dark" size="md" />
            </Link>

            <nav aria-label="Primary Navigation" className="flex items-center gap-0.5 lg:gap-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    prefetch={true}
                    aria-current={item.active ? 'page' : undefined}
                    onPointerDown={() => handleNavTap(item.href)}
                    onClick={() => handleNavClick(item.href)}
                    className={`relative inline-flex min-h-[44px] items-center gap-1 lg:gap-1.5 rounded-full border px-2 lg:px-2.5 xl:px-3.5 text-[12px] lg:text-[13px] transition-all duration-200 shrink-0 motion-reduce:transition-none ${
                      item.active
                        ? 'border-[#E2DFD7] bg-[#FFFFFF] font-semibold text-[#191817] shadow-[0_1px_3px_rgba(25,24,23,0.05)]'
                        : 'border-transparent font-medium text-[#6E6A63] hover:bg-[#ECE9E1]/75 hover:text-[#191817]'
                    }`}
                  >
                    <Icon
                      active={item.active}
                      className="h-3.5 w-3.5 lg:h-4 lg:w-4 shrink-0"
                    />
                    <span>{item.label}</span>
                    {item.active && (
                      <span
                        aria-hidden="true"
                        className="h-[5px] w-[5px] rounded-full bg-[#C84B31]"
                      />
                    )}
                  </Link>
                );
              })}
            </nav>
          </div>

          <form
            onSubmit={handleSearch}
            className="hidden lg:block relative flex-1 min-w-[140px] max-w-[210px] xl:max-w-[240px] 2xl:max-w-sm"
          >
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6A63]"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search series, @creators, AI tools..."
              aria-label="Search FableForge"
              className="min-h-[44px] w-full rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/85 pl-10 pr-4 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none transition-colors"
            />
          </form>

          <div className="flex items-center gap-1 lg:gap-2 shrink-0">
            <Link
              href="/explore"
              prefetch={true}
              aria-label="Search FableForge"
              onPointerDown={() => handleNavTap('/explore')}
              onClick={() => handleNavClick('/explore')}
              className="inline-flex lg:hidden min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/85 text-[#191817] hover:bg-white transition-colors"
            >
              <Search className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
            </Link>

            <Link
              href="/bounties"
              prefetch={true}
              aria-current={isBountiesActive ? 'page' : undefined}
              onPointerDown={() => handleNavTap('/bounties')}
              onClick={() => handleNavClick('/bounties')}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-2.5 lg:px-3 text-xs font-semibold whitespace-nowrap transition-all duration-150 motion-reduce:transition-none ${
                isBountiesActive
                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'border-[#E2DFD7] bg-white text-[#191817] hover:border-[#191817] hover:bg-[#191817] hover:text-[#FAF9F6]'
              }`}
            >
              <span
                aria-hidden="true"
                className="h-[5px] w-[5px] rounded-full bg-[#C84B31]"
              />
              <span>Bounties</span>
            </Link>

            <Link
              href="/roster"
              prefetch={true}
              aria-current={isRosterActive ? 'page' : undefined}
              aria-label="Althing · Verified Roster"
              title="Althing · Verified Roster"
              onPointerDown={() => handleNavTap('/roster')}
              onClick={() => handleNavClick('/roster')}
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-2.5 lg:px-3 text-xs font-semibold whitespace-nowrap transition-all duration-150 motion-reduce:transition-none ${
                isRosterActive
                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'border-[#E2DFD7] bg-white text-[#191817] hover:border-[#191817] hover:bg-[#191817] hover:text-[#FAF9F6]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`h-[5px] w-[5px] rounded-full ${
                  isRosterActive ? 'bg-[#E6EFEA]' : 'bg-[#3B6E5C]'
                }`}
              />
              <span>Althing</span>
            </Link>

            <button
              type="button"
              onClick={handleToggleGlobalOdin}
              aria-label="Ask Odin · App Guide & Co-Director (Cmd+K)"
              title="Ask Odin (⌘K / Ctrl+K)"
              data-testid="global-odin-trigger-desktop"
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-2.5 lg:px-3 text-[12px] lg:text-[13px] font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors whitespace-nowrap"
            >
              <OdinIrisIcon size={17} />
              <span className="hidden lg:inline">Ask Odin</span>
              <kbd
                aria-hidden="true"
                className="hidden xl:inline-flex items-center rounded border border-[#DCD9D0] bg-[#ECE9E1] px-1.5 py-0.5 font-sans text-[10px] font-semibold text-[#6E6A63]"
              >
                ⌘K
              </kbd>
            </button>

            {showOpsShield && (
              <Link
                href="/curator"
                prefetch={true}
                aria-label="Operations Console"
                title="Operations Console"
                onPointerDown={() => handleNavTap('/curator')}
                onClick={() => handleNavClick('/curator')}
                className={`inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full transition-all duration-150 motion-reduce:transition-none ${
                  isCuratorActive
                    ? 'border border-[#191817] bg-[#191817] text-[#FAF9F6] shadow-sm'
                    : 'border border-[#C84B31]/30 bg-[#F9ECE8] text-[#191817] hover:bg-[#191817] hover:text-[#FAF9F6] hover:border-[#191817]'
                }`}
              >
                <ShieldCheck className="h-4 w-4 text-[#C84B31] shrink-0" strokeWidth={2} aria-hidden="true" />
              </Link>
            )}

            {userEmail ? (
              <div ref={menuContainerRef} className="relative">
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-expanded={menuOpen}
                  aria-label="Account menu"
                  className="flex min-h-[44px] min-w-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-2 lg:px-2.5 py-1 text-xs font-medium text-[#191817] hover:border-[#DCD9D0] hover:bg-[#FAF9F6] transition-colors shadow-[0_1px_3px_rgba(25,24,23,0.04)]"
                >
                  <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-[#ECE9E1] text-[11px] font-semibold text-[#191817]">
                    <SafeImage
                      src={creatorAvatarUrl}
                      alt={creatorDisplayName ?? userEmail}
                      className="h-full w-full object-cover"
                      fallback={<span>{initials}</span>}
                    />
                  </span>
                  <span className="hidden xl:inline max-w-[110px] truncate">
                    {creatorHandle ? `@${creatorHandle}` : userEmail}
                  </span>
                </button>

                {menuOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-2xl border border-[#E2DFD7] bg-white p-2 shadow-[0_12px_36px_rgba(25,24,23,0.12)]">
                    <div className="border-b border-[#E2DFD7] px-3 py-2.5">
                      <p className="truncate font-serif text-sm font-medium text-[#191817]">
                        {creatorDisplayName || 'FableForge Member'}
                      </p>
                      <p className="truncate text-[11px] text-[#6E6A63]">{userEmail}</p>
                    </div>
                    <div className="pt-1.5 space-y-1">
                      <Link
                        href="/forge"
                        prefetch={true}
                        onClick={() => setMenuOpen(false)}
                        className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                      >
                        <PlusCircle className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
                        <span>Forge</span>
                      </Link>
                      <Link
                        href="/maker"
                        prefetch={true}
                        onClick={() => setMenuOpen(false)}
                        className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                      >
                        <Award className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Maker Passport</span>
                      </Link>
                      {creatorHandle && (
                        <Link
                          href={`/creator/${creatorHandle}`}
                          prefetch={true}
                          onClick={() => setMenuOpen(false)}
                          className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                        >
                          <UserIcon className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
                          <span>Creator Channel (@{creatorHandle})</span>
                        </Link>
                      )}
                      <Link
                        href="/library"
                        prefetch={true}
                        onClick={() => setMenuOpen(false)}
                        className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                      >
                        <Bookmark className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
                        <span>Personal Vault</span>
                      </Link>
                      {showOpsShield && (
                        <>
                          <div className="my-1 border-t border-[#E2DFD7]" />
                          <Link
                            href="/curator"
                            prefetch={true}
                            onClick={() => setMenuOpen(false)}
                            className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                          >
                            <ShieldCheck className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                            <span>Operations Console</span>
                          </Link>
                          <Link
                            href="/curator/concierge"
                            prefetch={true}
                            onClick={() => setMenuOpen(false)}
                            className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                          >
                            <Sparkles className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                            <span>Concierge Desk</span>
                          </Link>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-[#C84B31] hover:bg-[#C84B31]/8 transition-colors"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <Link
                href={loginHref}
                prefetch={true}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3 lg:px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <LogIn className="h-4 w-4" aria-hidden="true" />
                <span>Sign In</span>
              </Link>
            )}
          </div>
        </div>
      </header>
    </>
  );
}
