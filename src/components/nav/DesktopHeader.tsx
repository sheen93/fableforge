'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Flame,
  Search,
  Clapperboard,
  Bookmark,
  Compass,
  LogIn,
  LogOut,
  User as UserIcon,
  ShieldCheck,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { SafeImage } from '@/components/ui/SafeImage';

interface DesktopHeaderProps {
  userEmail: string | null;
  creatorHandle: string | null;
  creatorDisplayName: string | null;
  creatorAvatarUrl: string | null;
}

export function DesktopHeader({
  userEmail,
  creatorHandle,
  creatorDisplayName,
  creatorAvatarUrl,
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
    { href: '/', label: 'Feed', active: pathname === '/' },
    {
      href: '/explore',
      label: 'Explore',
      active: pathname.startsWith('/explore') || pathname.startsWith('/anthology'),
    },
    { href: '/library', label: 'Library', active: pathname.startsWith('/library') },
  ];

  const initials = (creatorDisplayName || userEmail || 'FF').slice(0, 2).toUpperCase();

  return (
    <header className="sticky top-0 z-40 hidden md:block border-b border-[#1E2433] bg-[#090A0F]/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-6">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2.5 shrink-0">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/40 text-[#F59E0B]">
              <Flame className="h-5 w-5" />
            </span>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold tracking-tight text-[#F8FAFC]">
                FableForge
              </span>
              <span className="hidden lg:inline-flex items-center gap-1 rounded-md border border-[#10B981]/30 bg-[#10B981]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#10B981]">
                <ShieldCheck className="h-3 w-3" />
                Cinema PWA
              </span>
            </div>
          </Link>

          <nav aria-label="Primary Navigation" className="flex items-center gap-1">
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3.5 text-sm font-medium transition ${
                  item.active
                    ? 'bg-[#161B26] text-[#F59E0B] border border-[#1E2433]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#12151E]'
                }`}
              >
                {item.href === '/explore' && <Compass className="h-4 w-4" />}
                {item.href === '/library' && <Bookmark className="h-4 w-4" />}
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        <form onSubmit={handleSearch} className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search series, genres, @creators..."
            aria-label="Search FableForge"
            className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#12151E] pl-10 pr-4 text-xs text-[#F8FAFC] placeholder:text-[#94A3B8]/70 focus:border-[#F59E0B] focus:outline-none"
          />
        </form>

        <div className="flex items-center gap-3 shrink-0">
          <Link
            href="/studio"
            className={`inline-flex min-h-11 items-center gap-2 rounded-xl px-4 text-xs font-bold transition ${
              pathname.startsWith('/studio')
                ? 'bg-[#F59E0B] text-[#090A0F]'
                : 'border border-[#F59E0B]/40 bg-[#F59E0B]/15 text-[#F59E0B] hover:bg-[#F59E0B] hover:text-[#090A0F]'
            }`}
          >
            <Clapperboard className="h-4 w-4" />
            Creator Studio
          </Link>

          {userEmail ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-expanded={menuOpen}
                aria-label="Account menu"
                className="flex min-h-11 min-w-11 items-center gap-2 rounded-xl border border-[#1E2433] bg-[#12151E] px-2.5 text-xs font-medium text-[#F8FAFC] hover:border-[#F59E0B]/50 transition"
              >
                <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-[#F59E0B]/20 text-[11px] font-bold text-[#F59E0B]">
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
                <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-[#1E2433] bg-[#161B26] p-2 shadow-2xl">
                  <div className="border-b border-[#1E2433] px-3 py-2">
                    <p className="truncate text-xs font-semibold text-[#F8FAFC]">
                      {creatorDisplayName || 'FableForge Viewer'}
                    </p>
                    <p className="truncate text-[11px] text-[#94A3B8]">{userEmail}</p>
                  </div>
                  <div className="pt-1 space-y-1">
                    {creatorHandle && (
                      <Link
                        href={`/creator/${creatorHandle}`}
                        onClick={() => setMenuOpen(false)}
                        className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-xs text-[#F8FAFC] hover:bg-[#12151E]"
                      >
                        <UserIcon className="h-4 w-4 text-[#F59E0B]" />
                        My Channel (@{creatorHandle})
                      </Link>
                    )}
                    <Link
                      href="/studio"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-xs text-[#F8FAFC] hover:bg-[#12151E]"
                    >
                      <Clapperboard className="h-4 w-4 text-[#F59E0B]" />
                      Creator Studio
                    </Link>
                    <Link
                      href="/library"
                      onClick={() => setMenuOpen(false)}
                      className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-xs text-[#F8FAFC] hover:bg-[#12151E]"
                    >
                      <Bookmark className="h-4 w-4 text-[#F59E0B]" />
                      Saved Library
                    </Link>
                    <button
                      type="button"
                      onClick={handleSignOut}
                      className="flex min-h-11 w-full items-center gap-2 rounded-xl px-3 text-left text-xs text-red-300 hover:bg-red-500/10"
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
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#1E2433] bg-[#12151E] px-4 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]/60 transition"
            >
              <LogIn className="h-4 w-4 text-[#F59E0B]" />
              Sign In
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
