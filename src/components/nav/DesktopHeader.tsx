'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Award,
  Bookmark,
  Compass,
  Home,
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

interface DesktopHeaderProps {
  userEmail: string | null;
  creatorHandle: string | null;
  creatorDisplayName: string | null;
  creatorAvatarUrl: string | null;
  isAdmin?: boolean;
  isCurator?: boolean;
}

export function DesktopHeader({
  userEmail,
  creatorHandle,
  creatorDisplayName,
  creatorAvatarUrl,
  isAdmin = false,
  isCurator = false,
}: DesktopHeaderProps) {
  const isCuratorUser = Boolean(isCurator || isAdmin);
  const pathname = usePathname();
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);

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

  const handleSearch = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = searchTerm.trim();
    if (trimmed) {
      router.push(`/explore?q=${encodeURIComponent(trimmed)}`);
    } else {
      router.push('/explore');
    }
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
    pathname.startsWith('/forge') || pathname.startsWith('/studio');
  const isCuratorActive =
    pathname.startsWith('/curator') || pathname.startsWith('/admin');

  const navItems = [
    {
      href: '/',
      label: 'Fable',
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
      href: '/forge',
      label: 'Forge',
      icon: PlusCircle,
      active: isForgeActive,
    },
    {
      href: '/library',
      label: 'Vault',
      icon: Bookmark,
      active: pathname.startsWith('/library') || pathname.startsWith('/vault'),
    },
    {
      href: '/maker',
      label: 'Maker',
      icon: Award,
      active: pathname.startsWith('/maker'),
    },
  ];

  const initials = (creatorDisplayName || userEmail || 'FF').slice(0, 2).toUpperCase();

  return (
    <header className="sticky top-0 z-40 print:hidden border-b border-[#E2DFD7] bg-[#F6F4EF]/95 backdrop-blur-md">
      {/* Warm Gallery Mobile Top Bar */}
      <div className="flex md:hidden items-center justify-between gap-2 px-4 py-1.5">
        <Link
          href="/"
          className="inline-flex min-h-[44px] items-center gap-1.5 shrink-0 group"
        >
          <span className="font-serif text-[21px] font-medium tracking-[-0.02em] text-[#191817]">
            FableForge
          </span>
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-[#C84B31] transition-transform duration-150 group-hover:scale-125"
          />
        </Link>

        <div className="flex items-center gap-1.5 shrink-0">
          <Link
            href="/explore"
            aria-label="Search and explore archive"
            className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full transition-colors ${
              pathname.startsWith('/explore')
                ? 'bg-[#ECE9E1] text-[#191817]'
                : 'text-[#191817] hover:bg-[#ECE9E1]'
            }`}
          >
            <Search className="h-[18px] w-[18px]" strokeWidth={1.8} aria-hidden="true" />
          </Link>

          {isCuratorUser && (
            <Link
              href="/curator"
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all duration-150 ${
                isCuratorActive
                  ? 'border border-[#191817] bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'border border-[#C84B31]/35 bg-[#F9ECE8] text-[#191817] hover:bg-[#191817] hover:text-[#FAF9F6] hover:border-[#191817]'
              }`}
            >
              <ShieldCheck
                className={`h-3.5 w-3.5 ${isCuratorActive ? 'text-[#C84B31]' : 'text-[#C84B31]'}`}
                strokeWidth={2}
                aria-hidden="true"
              />
              <span>Curator</span>
            </Link>
          )}

          {userEmail ? (
            <Link
              href="/maker"
              aria-label="Open Maker Passport"
              className={`inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border p-1 transition-colors ${
                pathname.startsWith('/maker')
                  ? 'border-[#191817] bg-[#ECE9E1]'
                  : 'border-[#E2DFD7] bg-white hover:bg-[#ECE9E1]/60'
              }`}
            >
              <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-[#ECE9E1] text-[11px] font-semibold text-[#191817]">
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
              href="/login"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign In</span>
            </Link>
          )}
        </div>
      </div>

      {/* Desktop Editorial Header */}
      <div className="hidden md:flex mx-auto h-16 max-w-7xl items-center justify-between gap-3 lg:gap-5 px-4 lg:px-6">
        <div className="flex items-center gap-4 lg:gap-6 min-w-0">
          <Link href="/" className="inline-flex min-h-[44px] items-center gap-1.5 shrink-0 group">
            <span className="font-serif text-[23px] font-medium tracking-[-0.02em] text-[#191817]">
              FableForge
            </span>
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[#C84B31] transition-transform duration-150 group-hover:scale-125"
            />
          </Link>

          <nav aria-label="Primary Navigation" className="flex items-center gap-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={item.active ? 'page' : undefined}
                  className={`relative inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-2.5 lg:px-3.5 text-[13px] transition-colors duration-150 shrink-0 ${
                    item.active
                      ? 'bg-[#FFFFFF] font-semibold text-[#191817] border border-[#E2DFD7] shadow-[0_1px_3px_rgba(25,24,23,0.04)]'
                      : 'font-medium text-[#6E6A63] hover:text-[#191817] hover:bg-[#ECE9E1]/70'
                  }`}
                >
                  <Icon
                    className="h-3.5 w-3.5 lg:h-4 lg:w-4"
                    strokeWidth={item.active ? 2.1 : 1.7}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                  {item.active && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 rounded-full bg-[#C84B31]"
                    />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        <form onSubmit={handleSearch} className="hidden lg:block relative flex-1 max-w-xs xl:max-w-sm">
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

        <div className="flex items-center gap-2 shrink-0">
          <Link
            href="/explore"
            aria-label="Search FableForge"
            className="inline-flex lg:hidden min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/85 text-[#191817] hover:bg-white transition-colors"
          >
            <Search className="h-4 w-4" strokeWidth={1.8} aria-hidden="true" />
          </Link>

          {isCuratorUser && (
            <Link
              href="/curator"
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all duration-150 ${
                isCuratorActive
                  ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'border border-[#C84B31]/30 bg-[#F9ECE8] text-[#191817] hover:bg-[#191817] hover:text-[#FAF9F6] hover:border-[#191817]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 text-[#C84B31]" strokeWidth={2} aria-hidden="true" />
              <span>Curator</span>
            </Link>
          )}

          <Link
            href="/forge"
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-4 text-xs font-semibold transition-all duration-150 ${
              isForgeActive
                ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                : 'border border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#191817] hover:text-[#FAF9F6] hover:border-[#191817]'
            }`}
          >
            <PlusCircle className="h-4 w-4" strokeWidth={1.9} aria-hidden="true" />
            <span>Forge</span>
          </Link>

          {userEmail ? (
            <div ref={menuContainerRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-label="Account menu"
                className="flex min-h-[44px] min-w-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-2.5 py-1 text-xs font-medium text-[#191817] hover:border-[#DCD9D0] hover:bg-[#FAF9F6] transition-colors shadow-[0_1px_3px_rgba(25,24,23,0.04)]"
              >
                <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-[#ECE9E1] text-[11px] font-semibold text-[#191817]">
                  <SafeImage
                    src={creatorAvatarUrl}
                    alt={creatorDisplayName ?? userEmail}
                    className="h-full w-full object-cover"
                    fallback={<span>{initials}</span>}
                  />
                </span>
                <span className="hidden xl:inline max-w-[120px] truncate">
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
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                    >
                      <PlusCircle className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
                      <span>Forge</span>
                    </Link>
                    <Link
                      href="/maker"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                    >
                      <Award className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
                      <span>Maker Passport</span>
                    </Link>
                    {creatorHandle && (
                      <Link
                        href={`/creator/${creatorHandle}`}
                        onClick={() => setMenuOpen(false)}
                        className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                      >
                        <UserIcon className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
                        <span>Creator Channel (@{creatorHandle})</span>
                      </Link>
                    )}
                    <Link
                      href="/library"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                    >
                      <Bookmark className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
                      <span>Personal Vault</span>
                    </Link>
                    {isCuratorUser && (
                      <>
                        <div className="my-1 border-t border-[#E2DFD7]" />
                        <Link
                          href="/curator"
                          onClick={() => setMenuOpen(false)}
                          className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-semibold text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                        >
                          <ShieldCheck className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                          <span>Curator Console</span>
                        </Link>
                        <Link
                          href="/curator/concierge"
                          onClick={() => setMenuOpen(false)}
                          className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                        >
                          <Sparkles className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                          <span>Concierge Studio</span>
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
              href="/login"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Sign In</span>
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
