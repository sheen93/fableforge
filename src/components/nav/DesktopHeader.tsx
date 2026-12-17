'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Search,
  PlusCircle,
  Bookmark,
  Compass,
  LogIn,
  LogOut,
  User as UserIcon,
  Home,
  ShieldCheck,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { SafeImage } from '@/components/ui/SafeImage';

interface DesktopHeaderProps {
  userEmail: string | null;
  creatorHandle: string | null;
  creatorDisplayName: string | null;
  creatorAvatarUrl: string | null;
  isAdmin?: boolean;
}

export function DesktopHeader({
  userEmail,
  creatorHandle,
  creatorDisplayName,
  creatorAvatarUrl,
  isAdmin = false,
}: DesktopHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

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

  const navItems = [
    { href: '/', label: 'Feed', icon: Home, active: pathname === '/' },
    {
      href: '/explore',
      label: 'Explore',
      icon: Compass,
      active: pathname.startsWith('/explore') || pathname.startsWith('/anthology'),
    },
    {
      href: '/library',
      label: 'Vault',
      icon: Bookmark,
      active: pathname.startsWith('/library') || pathname.startsWith('/vault'),
    },
  ];

  const initials = (creatorDisplayName || userEmail || 'FF').slice(0, 2).toUpperCase();

  return (
    <header className="sticky top-0 z-40 hidden md:block print:hidden border-b border-[#E2DFD7] bg-[#F6F4EF]/95 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-5 px-6">
        <div className="flex items-center gap-7">
          <Link href="/" className="flex items-baseline gap-1.5 shrink-0 group">
            <span className="font-serif text-[23px] font-medium tracking-[-0.02em] text-[#191817]">
              FableForge
            </span>
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full bg-[#C84B31] transition-transform duration-150 group-hover:scale-125"
            />
          </Link>

          <nav aria-label="Primary Navigation" className="flex items-center gap-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={item.active ? 'page' : undefined}
                  className={`relative inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-[13px] transition-colors duration-150 ${
                    item.active
                      ? 'bg-[#FFFFFF] font-semibold text-[#191817] border border-[#E2DFD7] shadow-[0_1px_3px_rgba(25,24,23,0.04)]'
                      : 'font-medium text-[#6E6A63] hover:text-[#191817] hover:bg-[#ECE9E1]/70'
                  }`}
                >
                  <Icon
                    className="h-4 w-4"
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

        <form onSubmit={handleSearch} className="relative flex-1 max-w-sm">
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
            className="min-h-[40px] w-full rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/85 pl-10 pr-4 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none transition-colors"
          />
        </form>

        <div className="flex items-center gap-2.5 shrink-0">
          {isAdmin && (
            <Link
              href="/admin"
              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-all duration-150 ${
                pathname.startsWith('/admin')
                  ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                  : 'border border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#191817] hover:text-[#FAF9F6] hover:border-[#191817]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={2} />
              Admin
            </Link>
          )}
          <Link
            href="/studio"
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-full px-4 text-xs font-semibold transition-all duration-150 ${
              pathname.startsWith('/studio')
                ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                : 'border border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#191817] hover:text-[#FAF9F6] hover:border-[#191817]'
            }`}
          >
            <PlusCircle className="h-4 w-4" strokeWidth={1.9} />
            Studio
          </Link>

          {userEmail ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-label="Account menu"
                className="flex min-h-[42px] min-w-[42px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-2.5 py-1 text-xs font-medium text-[#191817] hover:border-[#DCD9D0] hover:bg-[#FAF9F6] transition-colors shadow-[0_1px_3px_rgba(25,24,23,0.04)]"
              >
                <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-[#ECE9E1] text-[11px] font-semibold text-[#191817]">
                  <SafeImage
                    src={creatorAvatarUrl}
                    alt={creatorDisplayName ?? userEmail}
                    className="h-full w-full object-cover"
                    fallback={<span>{initials}</span>}
                  />
                </span>
                <span className="hidden lg:inline max-w-[120px] truncate">
                  {creatorHandle ? `@${creatorHandle}` : userEmail}
                </span>
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-2xl border border-[#E2DFD7] bg-white p-2 shadow-[0_12px_36px_rgba(25,24,23,0.12)]">
                  <div className="border-b border-[#E2DFD7] px-3 py-2.5">
                    <p className="truncate font-serif text-sm font-medium text-[#191817]">
                      {creatorDisplayName || 'FableForge Viewer'}
                    </p>
                    <p className="truncate text-[11px] text-[#6E6A63]">{userEmail}</p>
                  </div>
                  <div className="pt-1.5 space-y-1">
                    {creatorHandle && (
                      <Link
                        href={`/creator/${creatorHandle}`}
                        onClick={() => setMenuOpen(false)}
                        className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                      >
                        <UserIcon className="h-4 w-4 text-[#6E6A63]" />
                        My Channel (@{creatorHandle})
                      </Link>
                    )}
                    <Link
                      href="/studio"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                    >
                      <PlusCircle className="h-4 w-4 text-[#6E6A63]" />
                      Creator Studio
                    </Link>
                    {isAdmin && (
                      <>
                        <Link
                          href="/admin"
                          onClick={() => setMenuOpen(false)}
                          className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                        >
                          <ShieldCheck className="h-4 w-4 text-[#C84B31]" />
                          Founder Control Room
                        </Link>
                        <Link
                          href="/admin/concierge"
                          onClick={() => setMenuOpen(false)}
                          className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                        >
                          <PlusCircle className="h-4 w-4 text-[#C84B31]" />
                          Concierge Studio
                        </Link>
                      </>
                    )}
                    <Link
                      href="/library"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-[44px] items-center gap-2.5 rounded-xl px-3 text-xs font-medium text-[#191817] hover:bg-[#F6F4EF] transition-colors"
                    >
                      <Bookmark className="h-4 w-4 text-[#6E6A63]" />
                      Personal Vault
                    </Link>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex min-h-[44px] w-full items-center gap-2.5 rounded-xl px-3 text-left text-xs font-medium text-[#C84B31] hover:bg-[#C84B31]/8 transition-colors"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign Out
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <Link
              href="/login"
              className="inline-flex min-h-[42px] items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <LogIn className="h-4 w-4" />
              Sign In
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
