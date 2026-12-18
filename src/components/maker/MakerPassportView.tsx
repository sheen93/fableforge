'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Award,
  Bookmark,
  BookmarkCheck,
  Briefcase,
  CheckCircle2,
  Circle,
  Clapperboard,
  Compass,
  Crown,
  Database,
  ExternalLink,
  Info,
  Lock,
  LogIn,
  LogOut,
  PlusCircle,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  MAKER_LEVELS,
  MAKER_LEVEL_NUMBERS,
  PROFILE_CLASS_META,
  type MakerLevel,
} from '@/lib/constants/classes';
import type { MakerPassportViewModel } from '@/lib/types/phase3-class-curator.types';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';

interface MakerPassportViewProps {
  passport: MakerPassportViewModel;
}

const LEVEL_CAPABILITY_LABELS: Record<MakerLevel, string[]> = {
  1: ['Beginner Forge', 'Starter Playlists', 'Episode Sequencing'],
  2: ['Maker Badge', 'Advanced Forge', '5-Module Show Bible', 'ComfyUI PNG Parser', 'USCO Dossiers'],
  3: ['Creator Monetization', 'Workflow Packs', 'Courses & Tip Jar', 'Affiliate Overrides'],
  4: ['Studio Bridge (Lv. 4–5)', 'Production Hiring Roster', 'Custom Channel Domain', 'Showcase Priority'],
  5: ['Guild Pinnacle Seal', 'Top Studio Bridge Placement', 'Anthology Curation'],
};

export function MakerPassportView({ passport }: MakerPassportViewProps) {
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  const handleSignOut = async () => {
    setSignOutError(null);
    setSigningOut(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut();
      if (error) {
        setSignOutError(error.message || 'Unable to sign out right now.');
        return;
      }
      router.refresh();
    } catch (err) {
      console.error('[MakerPassportView] signOut error:', err);
      setSignOutError('Unexpected error while signing out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  };

  if (!passport.isConfigured) {
    return (
      <div className="px-4 sm:px-5 md:px-0 py-6">
        <div className="mx-auto max-w-2xl rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
            <Database className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
            <span>Configuration Required</span>
          </div>
          <h1 className="font-serif text-2xl sm:text-[28px] font-medium tracking-[-0.02em] text-[#191817]">
            Connect Supabase for Maker Passports
          </h1>
          <p className="text-sm text-[#6E6A63] leading-relaxed">
            Configure your Supabase project credentials in your environment configuration to inspect
            Collector, Patron, and 5-Level Maker identity progression.
          </p>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <span>Return to Fable Feed</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    );
  }

  if (!passport.isAuthenticated) {
    return (
      <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-8">
        <section className="rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-9 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              <Award className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              <span>FableForge Guild &amp; Identity</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[#191817]">
              Maker Passport &amp; Class Progression
            </h1>
            <p className="text-sm sm:text-base leading-relaxed text-[#6E6A63]">
              Every member on FableForge carries a transparent identity class—from archive curation
              as a Collector and production patronage to the five-tier Maker Guild unlocking Show
              Bible authoring, monetization, and Studio Bridge placement.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            {/* Collector */}
            <article className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/75 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-xs font-semibold text-[#6E6A63]">
                  <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{PROFILE_CLASS_META.collector.label}</span>
                </span>
                <span className="text-[11px] font-medium text-[#6E6A63]">Entry Class</span>
              </div>
              <p className="font-serif text-lg font-medium text-[#191817]">
                {PROFILE_CLASS_META.collector.tagline}
              </p>
              <p className="text-xs leading-relaxed text-[#6E6A63]">
                {PROFILE_CLASS_META.collector.description}
              </p>
            </article>

            {/* Patron */}
            <article className="rounded-xl border border-[#C84B31]/25 bg-[#F9ECE8]/55 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-3 py-1 text-xs font-semibold text-[#C84B31]">
                  <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{PROFILE_CLASS_META.patron.label}</span>
                </span>
                <span className="text-[11px] font-medium text-[#C84B31]">Supporter</span>
              </div>
              <p className="font-serif text-lg font-medium text-[#191817]">
                {PROFILE_CLASS_META.patron.tagline}
              </p>
              <p className="text-xs leading-relaxed text-[#6E6A63]">
                {PROFILE_CLASS_META.patron.description}
              </p>
            </article>

            {/* Maker */}
            <article className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/55 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-xs font-semibold text-[#3B6E5C] tabular-nums">
                  <Award className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{PROFILE_CLASS_META.maker.label} · Lv. 1–5</span>
                </span>
                <span className="text-[11px] font-medium text-[#3B6E5C]">Guild Ladder</span>
              </div>
              <p className="font-serif text-lg font-medium text-[#191817]">
                {PROFILE_CLASS_META.maker.tagline}
              </p>
              <p className="text-xs leading-relaxed text-[#6E6A63]">
                {PROFILE_CLASS_META.maker.description}
              </p>
            </article>
          </div>

          <div className="rounded-xl border border-[#E2DFD7] bg-[#F1EFEA]/70 p-4 sm:p-5 space-y-3">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              5-Level Maker Guild Progression
            </p>
            <div className="grid gap-2.5 sm:grid-cols-5">
              {MAKER_LEVEL_NUMBERS.map((level) => {
                const meta = MAKER_LEVELS[level];
                return (
                  <div
                    key={level}
                    className="rounded-lg border border-[#E2DFD7] bg-white px-3 py-2.5 space-y-1"
                  >
                    <p className="text-[11px] font-semibold text-[#C84B31] tabular-nums">
                      Lv. {meta.level}
                    </p>
                    <p className="font-serif text-sm font-medium text-[#191817]">
                      {meta.title}
                    </p>
                    <p className="text-[11px] text-[#6E6A63] leading-snug">
                      {level === 1 && 'Beginner Forge'}
                      {level === 2 && 'Maker Badge & Show Bible'}
                      {level === 3 && 'Creator Monetization'}
                      {level === 4 && 'Studio Bridge & Domain'}
                      {level === 5 && 'Guild Pinnacle Seal'}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/login?next=/maker"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Sign In to View Your Passport</span>
            </Link>
            <Link
              href="/explore"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <Compass className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
              <span>Browse Archive</span>
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const displayName =
    passport.creatorDisplayName || passport.userEmail || 'FableForge Member';
  const initials = displayName.slice(0, 2).toUpperCase();
  const classMeta = PROFILE_CLASS_META[passport.profileClass];
  const isBadgedMaker =
    passport.profileClass === 'maker' &&
    passport.makerBadgeActive &&
    passport.makerLevel >= 2;
  const hasStudioBridge =
    passport.isCurator ||
    passport.studioBridgeEligible ||
    (passport.profileClass === 'maker' && passport.makerLevel >= 4);
  const hasAdvancedForge = passport.isCurator || isBadgedMaker;

  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6">
      {/* Page Intro */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
            Guild Identity &amp; Class Progression
          </p>
          <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[#191817]">
            Maker Passport
          </h1>
        </div>
        <p className="text-xs sm:text-sm text-[#6E6A63]">
          Your active FableForge standing, Forge entitlements, and Guild progression.
        </p>
      </div>

      {/* Prominent Curator Quick Launch Card */}
      {passport.isCurator && (
        <section
          aria-label="Curator Quick Launch"
          className="rounded-2xl border border-[#191817] bg-[#191817] p-5 sm:p-6 text-[#FAF9F6] shadow-[0_8px_30px_rgba(25,24,23,0.14)]"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/50 bg-[#C84B31]/20 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#FAF9F6]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Curator Governance Authority</span>
              </div>
              <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.01em] text-[#FAF9F6]">
                Curator Control &amp; Concierge Desk
              </h2>
              <p className="text-xs sm:text-sm leading-relaxed text-[#FAF9F6]/80">
                Calibrate Collector, Patron, and Maker Lv. 1–5 statuses, issue testing-phase
                exemptions, approve Studio Bridge eligibility, and onboard curated series.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                href="/curator"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#FAF9F6] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <ShieldCheck className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                <span>Open Curator Console</span>
              </Link>
              <Link
                href="/curator/concierge"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#C84B31] bg-[#C84B31] px-5 text-xs font-semibold text-[#FCFBF9] hover:opacity-90 transition-opacity"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>Concierge Show Builder</span>
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Class Passport Card */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-4 min-w-0">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] text-base font-semibold text-[#191817]">
              <SafeImage
                src={passport.avatarUrl}
                alt={displayName}
                className="h-full w-full object-cover"
                fallback={<span>{initials}</span>}
              />
            </div>

            <div className="min-w-0 space-y-1.5">
              <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.01em] text-[#191817] break-words">
                {displayName}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs sm:text-sm text-[#6E6A63]">
                {passport.creatorHandle && (
                  <span className="font-medium text-[#191817]">
                    @{passport.creatorHandle}
                  </span>
                )}
                {passport.userEmail && (
                  <span className="break-all">{passport.userEmail}</span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <ClassBadgePill
                  profileClass={passport.profileClass}
                  makerLevel={passport.makerLevel}
                  makerBadgeActive={passport.makerBadgeActive}
                  isCurator={passport.isCurator}
                  size="md"
                />
                {passport.isCurator && (
                  <ClassBadgePill
                    profileClass={passport.profileClass}
                    makerLevel={passport.makerLevel}
                    makerBadgeActive={passport.makerBadgeActive}
                    isCurator={false}
                    size="sm"
                  />
                )}
                {passport.makerCriteriaExempt && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    <span>Criteria Exempt</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
                hasAdvancedForge
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]'
              }`}
            >
              <Clapperboard className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{hasAdvancedForge ? 'Advanced Forge Unlocked' : 'Beginner Forge Active'}</span>
            </span>
          </div>
        </div>

        {/* Testing-Phase Criteria Banner */}
        {!passport.criteriaEnforced && (
          <div className="flex items-start gap-3 rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/65 px-4 py-3 text-xs sm:text-sm text-[#191817]">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
            <p className="leading-relaxed">
              Testing Phase: Automated weekly Maker activity retention is paused while Curators
              calibrate class levels.
            </p>
          </div>
        )}

        {/* Passport Summary Tiles */}
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/70 p-4 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Identity Standing
            </p>
            <p className="font-serif text-lg font-medium text-[#191817]">
              {passport.profileClass === 'maker'
                ? `Maker Lv. ${passport.makerLevel} · ${MAKER_LEVELS[passport.makerLevel].title}`
                : classMeta.label}
            </p>
            <p className="text-xs text-[#6E6A63]">{classMeta.tagline}</p>
          </div>

          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/70 p-4 space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Published Catalog
            </p>
            <p className="font-serif text-lg font-medium text-[#191817] tabular-nums">
              {passport.seriesCount} Series Published
            </p>
            <p className="text-xs text-[#6E6A63]">
              {passport.creatorHandle
                ? `Channel live at @${passport.creatorHandle}`
                : 'Claim a handle inside Forge'}
            </p>
          </div>

          <div
            className={`rounded-xl border p-4 space-y-1 ${
              hasStudioBridge
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/60'
                : 'border-[#E2DFD7] bg-[#F6F4EF]/70'
            }`}
          >
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Studio Bridge (Lv. 4–5)
            </p>
            <div className="flex items-center gap-1.5">
              {hasStudioBridge ? (
                <CheckCircle2 className="h-4 w-4 text-[#3B6E5C] shrink-0" aria-hidden="true" />
              ) : (
                <Briefcase className="h-4 w-4 text-[#6E6A63] shrink-0" aria-hidden="true" />
              )}
              <p
                className={`font-serif text-lg font-medium ${
                  hasStudioBridge ? 'text-[#3B6E5C]' : 'text-[#191817]'
                }`}
              >
                {hasStudioBridge ? 'Eligible' : 'Unlocks at Lv. 4'}
              </p>
            </div>
            <p className="text-xs text-[#6E6A63]">
              {hasStudioBridge
                ? 'Production House Hiring Roster & showcase priority active.'
                : 'Achieve Lv. 4 Auteur or Curator approval for roster access.'}
            </p>
          </div>
        </div>

        {/* Sign Out Error */}
        {signOutError && (
          <div className="flex items-center gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-4 py-3 text-xs text-[#C84B31]">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{signOutError}</span>
          </div>
        )}

        {/* Action Pills */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <Link
            href="/forge"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
          >
            <PlusCircle className="h-4 w-4" aria-hidden="true" />
            <span>Open Forge</span>
          </Link>

          {passport.creatorHandle && (
            <Link
              href={`/creator/${passport.creatorHandle}`}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <span>View Public Channel</span>
              <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
            </Link>
          )}

          <Link
            href="/library"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <Bookmark className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
            <span>Open Vault</span>
          </Link>

          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8]/70 px-5 text-xs font-semibold text-[#C84B31] hover:bg-[#F9ECE8] disabled:opacity-60 transition-colors"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{signingOut ? 'Signing Out...' : 'Sign Out'}</span>
          </button>
        </div>
      </section>

      {/* 5-Level Maker Progression Ladder */}
      <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-1">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Guild Advancement
            </p>
            <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.01em] text-[#191817]">
              5-Level Maker Progression Ladder
            </h2>
          </div>
          <span className="inline-flex self-start sm:self-auto items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-xs font-medium text-[#6E6A63] tabular-nums">
            {passport.profileClass === 'maker'
              ? `Current Stage: Lv. ${passport.makerLevel} · ${MAKER_LEVELS[passport.makerLevel].title}`
              : `Current Class: ${classMeta.label}`}
          </span>
        </div>

        {passport.profileClass !== 'maker' && (
          <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-4 py-3 text-xs sm:text-sm text-[#6E6A63]">
            You are currently classed as{' '}
            <span className="font-semibold text-[#191817]">{classMeta.label}</span>. Create your
            first series in <Link href="/forge" className="font-semibold text-[#191817] underline underline-offset-4">Forge</Link> to
            begin the Maker ladder at Lv. 1 Apprentice.
          </div>
        )}

        <ol className="space-y-3">
          {MAKER_LEVEL_NUMBERS.map((level) => {
            const meta = MAKER_LEVELS[level];
            const isMaker = passport.profileClass === 'maker';
            const isCurrent = isMaker && passport.makerLevel === level;
            const isReached =
              isMaker &&
              level <= passport.makerLevel &&
              (level === 1 || passport.makerBadgeActive || level < passport.makerLevel);
            const isSageCompleted = isReached && (level >= 2 || passport.makerLevel >= 2);
            const capabilityTags = LEVEL_CAPABILITY_LABELS[level];

            return (
              <li
                key={level}
                className={`rounded-xl border p-4 sm:p-5 transition-colors ${
                  isSageCompleted
                    ? 'border-[#3B6E5C]/35 bg-[#E6EFEA]/45'
                    : isCurrent
                      ? 'border-[#191817]/40 bg-[#ECE9E1]/55'
                      : 'border-[#E2DFD7] bg-[#FAF9F6]'
                }`}
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3.5">
                    <span
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                        isSageCompleted
                          ? 'bg-[#3B6E5C] text-[#FAF9F6]'
                          : isCurrent
                            ? 'bg-[#191817] text-[#FAF9F6]'
                            : 'border border-[#DCD9D0] bg-white text-[#6E6A63]'
                      }`}
                    >
                      {isSageCompleted ? (
                        <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      ) : isCurrent ? (
                        <Circle className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                      ) : (
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </span>

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold uppercase tracking-wider text-[#C84B31] tabular-nums">
                          Level {meta.level}
                        </span>
                        <h3 className="font-serif text-lg font-medium text-[#191817]">
                          {meta.title}
                        </h3>
                        {isCurrent && (
                          <span className="inline-flex items-center rounded-full bg-[#191817] px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF9F6]">
                            Current Level
                          </span>
                        )}
                        {!isCurrent && isSageCompleted && (
                          <span className="inline-flex items-center rounded-full bg-[#E6EFEA] border border-[#3B6E5C]/30 px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                            Completed
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm leading-relaxed text-[#6E6A63]">
                        {meta.summary}
                      </p>
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {capabilityTags.map((tag) => (
                          <span
                            key={tag}
                            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                              isSageCompleted
                                ? 'border-[#3B6E5C]/25 bg-white text-[#3B6E5C]'
                                : 'border-[#E2DFD7] bg-white text-[#6E6A63]'
                            }`}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0 sm:text-right pl-11 sm:pl-0">
                    {meta.badgeGranted ? (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                          isSageCompleted
                            ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'bg-[#ECE9E1] text-[#6E6A63]'
                        }`}
                      >
                        <Award className="h-3 w-3" aria-hidden="true" />
                        <span>Maker Badge</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center rounded-full bg-[#F1EFEA] px-2.5 py-1 text-[11px] font-medium text-[#6E6A63]">
                        Starter Tier
                      </span>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}
