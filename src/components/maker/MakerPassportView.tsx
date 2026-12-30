'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Award,
  BookmarkCheck,
  Briefcase,
  CheckCircle2,
  Circle,
  Clapperboard,
  Compass,
  Crown,
  Database,
  ExternalLink,
  Film,
  Flame,
  Info,
  Layers,
  Lock,
  LogIn,
  Play,
  PlusCircle,
  Settings,
  ShieldCheck,
  Sparkles,
  Trophy,
  Wrench,
} from 'lucide-react';
import {
  MAKER_LEVELS,
  MAKER_LEVEL_NUMBERS,
  PROFILE_CLASS_META,
  isAlthingEligible,
  type MakerLevel,
} from '@/lib/constants/classes';
import type { Creator } from '@/lib/types/database.types';
import type {
  CanonBountySubmissionStatus,
  CanonBountyWithHost,
  MakerHubSnapshot,
} from '@/lib/types/phase4-bounties-maker.types';
import {
  formatDuration,
  getEpisodeThumbnailUrl,
} from '@/lib/video/providers';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { MakerSettingsDrawer } from '@/components/maker/MakerSettingsDrawer';
import { SafeImage } from '@/components/ui/SafeImage';

const MakerStudioBridgePanel = dynamic(
  () =>
    import('@/components/maker/MakerStudioBridgePanel').then(
      (m) => m.MakerStudioBridgePanel
    ),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
        <div className="h-5 w-44 rounded-full bg-[#ECE9E1] animate-pulse" />
        <div className="h-8 w-3/4 rounded-xl bg-[#F1EFEA] animate-pulse" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
          <div className="h-12 rounded-xl bg-[#F6F4EF] animate-pulse" />
          <div className="h-12 rounded-xl bg-[#F6F4EF] animate-pulse" />
        </div>
      </div>
    ),
  }
);

type HubTab = 'videos' | 'guild' | 'studio-bridge';

interface MakerPassportViewProps {
  snapshot: MakerHubSnapshot;
  openBounties: CanonBountyWithHost[];
  isSignedIn?: boolean;
  initialTab?: HubTab;
}

const LEVEL_XP_THRESHOLDS: Record<MakerLevel, number> = {
  1: 0,
  2: 100,
  3: 300,
  4: 700,
  5: 1500,
};

const LEVEL_CAPABILITY_LABELS: Record<MakerLevel, string[]> = {
  1: ['Beginner Forge', 'Starter Playlists', 'Episode Sequencing'],
  2: [
    'Maker Badge',
    'Advanced Forge',
    '5-Module Show Bible',
    'ComfyUI PNG Parser',
    'USCO Dossiers',
  ],
  3: [
    'Creator Monetization',
    'Workflow Packs',
    'Courses & Tip Jar',
    'Affiliate Overrides',
  ],
  4: [
    'Althing (Lv. 4–5)',
    'Production Hiring Assembly',
    'Open-Canon Bounty Hosting',
    'Custom Channel Domain',
  ],
  5: [
    'Guild Pinnacle Seal',
    'Top Althing Placement',
    'Anthology Curation',
  ],
};

const SUBMISSION_STATUS_STYLES: Record<
  CanonBountySubmissionStatus,
  { label: string; className: string }
> = {
  submitted: {
    label: 'Submitted',
    className: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
  },
  shortlisted: {
    label: 'Shortlisted',
    className: 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#A63A22]',
  },
  accepted_canon: {
    label: 'Accepted Canon',
    className: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
  },
  archived: {
    label: 'Archived',
    className: 'border-[#E2DFD7] bg-[#F1EFEA] text-[#57534E]',
  },
};

interface ClaimRankResponse {
  ok?: boolean;
  error?: string;
  message?: string;
  newLevel?: number;
  maker_level?: number;
  makerLevel?: number;
}

export function MakerPassportView({
  snapshot,
  openBounties,
  isSignedIn: isSignedInProp,
  initialTab = 'videos',
}: MakerPassportViewProps) {
  const router = useRouter();
  const isSignedIn = isSignedInProp ?? snapshot.isAuthenticated;

  const [activeTab, setActiveTab] = useState<HubTab>(initialTab);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [profileState, setProfileState] = useState({
    creatorId: snapshot.creatorId,
    creatorHandle: snapshot.creatorHandle,
    creatorDisplayName: snapshot.creatorDisplayName,
    creatorBio: snapshot.creatorBio,
    avatarUrl: snapshot.avatarUrl,
    xHandle: snapshot.xHandle,
    youtubeChannelUrl: snapshot.youtubeChannelUrl,
    profileClass: snapshot.profileClass,
    makerLevel: snapshot.makerLevel,
    makerBadgeActive: snapshot.makerBadgeActive,
    makerCriteriaExempt: snapshot.makerCriteriaExempt,
    studioBridgeEligible: snapshot.studioBridgeEligible,
  });

  const [selectedLadderLevel, setSelectedLadderLevel] = useState<MakerLevel>(
    snapshot.progression.currentLevel
  );
  const [claimingRank, setClaimingRank] = useState(false);
  const [claimMessage, setClaimMessage] = useState<string | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);

  const handleProfileSaved = (updatedCreator: Creator) => {
    setProfileState((prev) => ({
      ...prev,
      creatorId: updatedCreator.id,
      creatorHandle: updatedCreator.handle,
      creatorDisplayName: updatedCreator.display_name,
      creatorBio: updatedCreator.bio,
      avatarUrl: updatedCreator.avatar_url,
      xHandle: updatedCreator.x_handle,
      youtubeChannelUrl: updatedCreator.youtube_channel_url,
      profileClass: updatedCreator.profile_class ?? prev.profileClass,
      makerLevel: updatedCreator.maker_level ?? prev.makerLevel,
      makerBadgeActive:
        updatedCreator.maker_badge_active ?? prev.makerBadgeActive,
      makerCriteriaExempt:
        updatedCreator.maker_criteria_exempt ?? prev.makerCriteriaExempt,
      studioBridgeEligible:
        updatedCreator.studio_bridge_eligible ?? prev.studioBridgeEligible,
    }));
  };

  const handleClaimEarnedRank = async () => {
    if (claimingRank) return;
    setClaimError(null);
    setClaimMessage(null);
    setClaimingRank(true);

    try {
      const response = await fetch('/api/progression/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });

      const data = (await response.json()) as ClaimRankResponse;
      if (!response.ok) {
        setClaimError(
          data.error ?? 'Unable to claim your earned Guild rank right now.'
        );
        return;
      }

      const claimedLevel =
        data.newLevel ?? data.makerLevel ?? data.maker_level ?? null;
      setClaimMessage(
        data.message ??
          (claimedLevel
            ? `Rank claimed! You are now Maker Lv. ${claimedLevel} (${MAKER_LEVELS[claimedLevel as MakerLevel]?.title ?? 'Elevated'}).`
            : 'Earned Guild rank claimed!')
      );
      router.refresh();
    } catch (err) {
      console.error('[MakerPassportView] claim rank failed:', err);
      setClaimError('Network error claiming earned rank. Please try again.');
    } finally {
      setClaimingRank(false);
    }
  };

  if (!snapshot.isConfigured) {
    return (
      <div className="px-4 sm:px-5 md:px-0 py-6">
        <div className="mx-auto max-w-2xl rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
            <Database className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
            <span>Configuration Required</span>
          </div>
          <h1 className="font-serif text-2xl sm:text-[28px] font-medium tracking-[-0.02em] text-[#191817]">
            Connect Supabase for the Maker Hub
          </h1>
          <p className="text-sm text-[#6E6A63] leading-relaxed">
            Configure your Supabase project credentials in your environment configuration to access
            your Shows &amp; Pilots, Apprentice-to-Master Guild ranks, and Althing placement. AI
            tools and keys live inside the{' '}
            <Link
              href="/forge?mode=armory"
              className="font-semibold text-[#A63A22] underline underline-offset-4 hover:opacity-80"
            >
              Forge Armory
            </Link>
            .
          </p>
          <div className="flex flex-wrap gap-3">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <span>Return to Fable Feed</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link
              href="/bounties"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <Trophy className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
              <span>View Open-Canon Bounties</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (!isSignedIn) {
    return (
      <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6 min-w-0 overflow-x-clip">
        <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-9 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-7 min-w-0">
          <div className="max-w-2xl space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
              <Clapperboard className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              <span>Shows &amp; Pilots, Guild Ranks &amp; Althing</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[#191817]">
              Direct Serialized Worlds &amp; Rise from Apprentice to Master
            </h1>
            <p className="text-sm sm:text-base leading-relaxed text-[#6E6A63]">
              Your Maker Hub unites every show and pilot you publish, the five-level Guild ladder
              powered by Show Bibles and Open-Canon Bounties, and Althing studio placement. Manage
              AI engines and BYOK keys anytime in the{' '}
              <Link
                href="/forge?mode=armory"
                className="font-semibold text-[#A63A22] underline underline-offset-4 hover:opacity-80"
              >
                Forge Armory
              </Link>
              .
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3 min-w-0">
            <article className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/75 p-5 space-y-2.5">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white border border-[#E2DFD7] text-[#191817]">
                <Film className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
              </div>
              <h2 className="font-serif text-lg font-medium text-[#191817]">
                Shows &amp; Pilots
              </h2>
              <p className="text-xs leading-relaxed text-[#6E6A63]">
                Review all your external YouTube, Vimeo, and Bunny embeds, multi-ratio playlists,
                and submitted Open-Canon Bounty vignettes in one showcase.
              </p>
            </article>

            <article className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/75 p-5 space-y-2.5">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white border border-[#E2DFD7] text-[#191817]">
                <Wrench className="h-4 w-4 text-[#3B6E5C]" aria-hidden="true" />
              </div>
              <h2 className="font-serif text-lg font-medium text-[#191817]">
                Althing &amp; Forge Armory
              </h2>
              <p className="text-xs leading-relaxed text-[#6E6A63]">
                Eligible Lv. 4–5 Auteurs access Althing casting &amp; Bounty hosting here. Visit the{' '}
                <Link
                  href="/forge?mode=armory"
                  className="font-semibold text-[#A63A22] underline underline-offset-4 hover:opacity-80"
                >
                  Forge Armory
                </Link>{' '}
                for workflows, LoRAs, and BYOK engine keys.
              </p>
            </article>

            <article className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/45 p-5 space-y-2.5">
              <div className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white border border-[#3B6E5C]/25 text-[#3B6E5C]">
                <Trophy className="h-4 w-4" aria-hidden="true" />
              </div>
              <h2 className="font-serif text-lg font-medium text-[#191817]">
                Guild &amp; Open-Canon Bounties
              </h2>
              <p className="text-xs leading-relaxed text-[#6E6A63]">
                Earn Guild XP across episodes, Show Bibles, and Bounty scenes—advancing from Lv. 1
                Apprentice to Lv. 2 Artisan Badge and Lv. 4–5 Althing.
              </p>
            </article>
          </div>

          {/* Apprentice -> Master Path */}
          <div className="rounded-xl border border-[#E2DFD7] bg-[#F1EFEA]/75 p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                5-Level Apprentice → Master Progression Path
              </p>
              <span className="text-[11px] font-semibold text-[#A63A22] tabular-nums">
                {openBounties.length} Active Open-Canon Bounties
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5 min-w-0">
              {MAKER_LEVEL_NUMBERS.map((level) => {
                const meta = MAKER_LEVELS[level];
                const threshold = LEVEL_XP_THRESHOLDS[level];
                return (
                  <div
                    key={level}
                    className="rounded-lg border border-[#E2DFD7] bg-white px-3 py-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <p className="text-[11px] font-semibold text-[#A63A22] tabular-nums">
                        Lv. {meta.level}
                      </p>
                      <span className="text-[10px] font-semibold text-[#6E6A63] tabular-nums">
                        {threshold} XP
                      </span>
                    </div>
                    <p className="font-serif text-sm font-medium text-[#191817]">
                      {meta.title}
                    </p>
                    <p className="text-[11px] text-[#6E6A63] leading-snug">
                      {level === 1 && 'Beginner Forge'}
                      {level === 2 && 'Maker Badge & Show Bible'}
                      {level === 3 && 'Creator Monetization'}
                      {level === 4 && 'Althing & Bounties'}
                      {level === 5 && 'Guild Pinnacle Seal'}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Class Summary Strip */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 min-w-0">
            <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 space-y-1.5">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E6A63]">
                <BookmarkCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{PROFILE_CLASS_META.collector.label}</span>
              </span>
              <p className="text-xs text-[#6E6A63] leading-relaxed">
                {PROFILE_CLASS_META.collector.description}
              </p>
            </div>
            <div className="rounded-xl border border-[#C84B31]/25 bg-[#F9ECE8]/45 p-4 space-y-1.5">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#A63A22]">
                <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{PROFILE_CLASS_META.patron.label}</span>
              </span>
              <p className="text-xs text-[#6E6A63] leading-relaxed">
                {PROFILE_CLASS_META.patron.description}
              </p>
            </div>
            <div className="rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA]/45 p-4 space-y-1.5">
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#3B6E5C]">
                <Award className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{PROFILE_CLASS_META.maker.label} · Lv. 1–5</span>
              </span>
              <p className="text-xs text-[#6E6A63] leading-relaxed">
                {PROFILE_CLASS_META.maker.description}
              </p>
            </div>
          </div>

          {/* Primary CTAs */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/login?next=/maker"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <LogIn className="h-4 w-4" aria-hidden="true" />
              <span>Sign In to Open Maker Hub</span>
            </Link>
            <Link
              href="/bounties"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#C84B31]/40 bg-[#F9ECE8] px-5 text-xs font-semibold text-[#A63A22] hover:bg-[#F9ECE8]/80 transition-colors"
            >
              <Trophy className="h-4 w-4" aria-hidden="true" />
              <span>Explore Open-Canon Bounties</span>
            </Link>
            <Link
              href="/explore"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <Compass className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
              <span>Browse Worlds</span>
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const displayName =
    profileState.creatorDisplayName || snapshot.userEmail || 'FableForge Member';
  const initials = displayName.slice(0, 2).toUpperCase();
  const { progression } = snapshot;
  const classMeta = PROFILE_CLASS_META[profileState.profileClass];

  const isUnactivatedCollector =
    !profileState.creatorId &&
    profileState.profileClass === 'collector' &&
    !snapshot.isCurator;
  const isPatronAccount =
    profileState.profileClass === 'patron' && !snapshot.isCurator;
  const canClaimEarnedRank =
    progression.eligibleForAutoLevelUp &&
    Boolean(profileState.creatorId) &&
    !isPatronAccount;

  const hasVideosOrSeries =
    snapshot.videos.length > 0 ||
    snapshot.seriesList.length > 0 ||
    snapshot.bountySubmissions.length > 0;
  const isStudioBridgeEligible = isAlthingEligible({
    profileClass: profileState.profileClass,
    makerLevel: profileState.makerLevel,
    creatorTier: snapshot.creatorTier,
    studioBridgeEligible: profileState.studioBridgeEligible,
    isCurator: snapshot.isCurator,
  });
  const compactMobileXp =
    progression.totalXp >= 1000
      ? `${(progression.totalXp / 1000).toFixed(1)}k`
      : `${progression.totalXp}`;

  const selectedLevelMeta = MAKER_LEVELS[selectedLadderLevel];
  const selectedCapabilities = LEVEL_CAPABILITY_LABELS[selectedLadderLevel];

  return (
    <div className="px-3 sm:px-5 md:px-0 pt-2.5 md:pt-0 space-y-3 md:space-y-6 min-w-0 overflow-x-clip">
      {/* Compact 2-Row Passport Header */}
      <header className="rounded-2xl border border-[#E2DFD7] bg-white p-3.5 md:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-2.5 md:space-y-4 min-w-0">
        {/* Row 1: Identity & Actions */}
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 md:gap-4 min-w-0 flex-1">
            <div className="flex h-10 w-10 md:h-14 md:w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] font-serif text-sm md:text-base font-medium text-[#191817]">
              <SafeImage
                src={profileState.avatarUrl}
                alt={displayName}
                className="h-full w-full object-cover"
                fallback={<span>{initials}</span>}
              />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                <h1 className="font-serif text-[18px] md:text-[24px] font-semibold leading-tight tracking-[-0.01em] text-[#191817] truncate md:whitespace-normal md:break-words">
                  {displayName}
                </h1>
                {profileState.creatorHandle ? (
                  <Link
                    href={`/creator/${profileState.creatorHandle}`}
                    className="inline-flex min-h-[44px] min-w-[44px] max-w-full items-center text-[13px] font-medium text-[#6E6A63] hover:text-[#191817] transition-colors truncate"
                  >
                    @{profileState.creatorHandle}
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="inline-flex min-h-[44px] shrink-0 items-center text-[13px] font-semibold text-[#A63A22] underline underline-offset-4 hover:opacity-80"
                  >
                    Set @handle
                  </button>
                )}
                <ClassBadgePill
                  profileClass={profileState.profileClass}
                  makerLevel={profileState.makerLevel}
                  makerBadgeActive={profileState.makerBadgeActive}
                  isCurator={snapshot.isCurator}
                  size="sm"
                />
              </div>
            </div>
          </div>

          {/* Quick Header Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/forge"
              className="hidden md:inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              <span>Open Forge</span>
            </Link>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Account & Maker Settings"
              className="inline-flex md:hidden min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#FAF9F6] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <Settings className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Open Maker Settings"
              className="hidden md:inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <Settings className="h-4 w-4 text-[#6E6A63]" aria-hidden="true" />
              <span>Settings</span>
            </button>
          </div>
        </div>

        {/* Row 2: Compact Guild Rank & XP Bar */}
        {isUnactivatedCollector ? (
          <div className="flex items-center">
            <span className="inline-flex min-h-[28px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1 text-[11px] font-medium text-[#6E6A63]">
              Account Class · No Maker Rank yet
            </span>
          </div>
        ) : isPatronAccount ? (
          <div className="flex items-center">
            <span className="inline-flex min-h-[28px] items-center gap-1.5 rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-3 py-1 text-[11px] font-medium text-[#A63A22]">
              Patron Supporter Standing
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 rounded-full bg-[#F1EFEA] border border-[#E2DFD7]/80 px-3 py-1 min-h-[28px] w-full md:max-w-md">
            <span className="text-[11px] font-semibold text-[#191817] whitespace-nowrap tabular-nums">
              {progression.currentLevel === 5 || progression.nextLevelMinXp === null
                ? `Lv. ${progression.currentLevel} · ${MAKER_LEVELS[progression.currentLevel].title}`
                : `Lv. ${progression.currentLevel} · ${progression.totalXp}/${progression.nextLevelMinXp} XP`}
            </span>
            <div
              aria-label={`Guild level ${progression.currentLevel} progress ${progression.progressPercent}%`}
              className="h-1.5 flex-1 min-w-[48px] overflow-hidden rounded-full bg-[#E2DFD7]"
            >
              <div
                className="h-full rounded-full bg-[#C84B31] transition-all duration-300"
                style={{ width: `${progression.progressPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Rank-Up / Claim Feedback Banner */}
        {(canClaimEarnedRank || claimMessage || claimError) && (
          <div className="space-y-2 pt-1">
            {claimError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-4 py-3 text-xs text-[#A63A22]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{claimError}</span>
              </div>
            )}

            {claimMessage && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 py-3 text-xs text-[#3B6E5C]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{claimMessage}</span>
              </div>
            )}

            {canClaimEarnedRank && !claimMessage && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/70 px-4 py-3">
                <div className="flex items-center gap-2.5 text-xs text-[#191817]">
                  <Sparkles className="h-4 w-4 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                  <span>
                    You have earned{' '}
                    <span className="font-semibold">
                      Lv. {Math.min(4, progression.earnedLevelFromXp)}{' '}
                      {
                        MAKER_LEVELS[
                          Math.min(4, progression.earnedLevelFromXp) as MakerLevel
                        ].title
                      }
                    </span>{' '}
                    with <span className="font-semibold tabular-nums">{progression.totalXp} XP</span>!
                  </span>
                </div>
                <button
                  type="button"
                  disabled={claimingRank}
                  onClick={() => void handleClaimEarnedRank()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#3B6E5C] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-60 transition-opacity"
                >
                  <Award className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{claimingRank ? 'Claiming...' : 'Claim Earned Rank'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Collector -> Become a Maker Onboarding Banner */}
        {isUnactivatedCollector && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-4 py-3.5">
            <div className="space-y-1 min-w-0">
              <p className="text-xs font-semibold text-[#191817]">
                Become a Maker (Lv. 1 Apprentice)
              </p>
              <p className="text-xs leading-relaxed text-[#6E6A63]">
                You&apos;re currently signed in as a <strong className="text-[#191817]">Collector</strong>.
                Set a public <span className="font-medium text-[#191817]">@handle</span> in Forge to
                activate your Maker channel and unlock the 5-level Guild ladder.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <span>Set @handle</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Primary Segmented Capsule Pill Bar (Default Tab = Shows & Pilots) */}
      <nav aria-label="Maker Hub Sections" className="min-w-0">
        <div
          role="tablist"
          className="grid grid-cols-3 sm:inline-flex items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/85 p-1 w-full sm:w-auto min-w-0"
        >
          <button
            type="button"
            role="tab"
            id="tab-videos"
            aria-selected={activeTab === 'videos'}
            aria-controls="panel-videos"
            onClick={() => setActiveTab('videos')}
            className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1 sm:gap-1.5 rounded-full px-2 sm:px-4 text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all ${
              activeTab === 'videos'
                ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                : 'text-[#57534E] hover:text-[#191817]'
            }`}
          >
            <Film className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="sm:hidden">Shows</span>
            <span className="hidden sm:inline">Shows &amp; Pilots</span>
            <span
              className={`shrink-0 rounded-full px-1.5 sm:px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                activeTab === 'videos'
                  ? 'bg-white/15 text-[#FAF9F6]'
                  : 'bg-white text-[#191817]'
              }`}
            >
              {snapshot.videos.length + snapshot.seriesList.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-guild"
            data-guide-anchor="guild-tab"
            aria-selected={activeTab === 'guild'}
            aria-controls="panel-guild"
            onClick={() => setActiveTab('guild')}
            className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1 sm:gap-1.5 rounded-full px-2 sm:px-4 text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all ${
              activeTab === 'guild'
                ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                : 'text-[#57534E] hover:text-[#191817]'
            }`}
          >
            <Trophy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Guild</span>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 sm:px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                activeTab === 'guild'
                  ? 'bg-white/15 text-[#FAF9F6]'
                  : 'bg-white text-[#191817]'
              }`}
            >
              {canClaimEarnedRank && (
                <span className="h-1.5 w-1.5 rounded-full bg-[#C84B31]" aria-hidden="true" />
              )}
              <span className="sm:hidden">{compactMobileXp}</span>
              <span className="hidden sm:inline">{progression.totalXp} XP</span>
            </span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-studio-bridge"
            aria-selected={activeTab === 'studio-bridge'}
            aria-controls="panel-studio-bridge"
            onClick={() => setActiveTab('studio-bridge')}
            className={`inline-flex min-h-[44px] min-w-0 items-center justify-center gap-1 sm:gap-1.5 rounded-full px-2 sm:px-4 text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all ${
              activeTab === 'studio-bridge'
                ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                : 'text-[#57534E] hover:text-[#191817]'
            }`}
          >
            <Briefcase className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Althing</span>
            {isStudioBridgeEligible || snapshot.isCurator ? (
              <span
                aria-hidden="true"
                className="sm:hidden h-1.5 w-1.5 shrink-0 rounded-full bg-[#3B6E5C]"
              />
            ) : (
              <Lock
                aria-hidden="true"
                className={`sm:hidden h-3 w-3 shrink-0 ${
                  activeTab === 'studio-bridge' ? 'text-[#FAF9F6]/75' : 'text-[#57534E]'
                }`}
              />
            )}
            <span
              className={`hidden sm:inline-flex shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                activeTab === 'studio-bridge'
                  ? 'bg-white/15 text-[#FAF9F6]'
                  : isStudioBridgeEligible || snapshot.isCurator
                    ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                    : 'bg-white text-[#6E6A63]'
              }`}
            >
              {isStudioBridgeEligible || snapshot.isCurator ? 'Active' : 'Lv. 4+'}
            </span>
          </button>
        </div>
      </nav>

      {/* TAB 1: MY VIDEOS & SERIES (DEFAULT) */}
      {activeTab === 'videos' && (
        <div
          role="tabpanel"
          id="panel-videos"
          aria-labelledby="tab-videos"
          className="space-y-4 md:space-y-7"
        >
          {!hasVideosOrSeries ? (
            <section className="rounded-2xl border border-[#E2DFD7] bg-white p-8 sm:p-10 text-center shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]">
                <Clapperboard className="h-6 w-6" aria-hidden="true" />
              </div>
              <div className="mx-auto max-w-lg space-y-2">
                <h2 className="font-serif text-2xl font-medium text-[#191817]">
                  Your Maker Reel Is Ready for Scene One
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed text-[#6E6A63]">
                  Paste YouTube, Vimeo, or Bunny Stream links in Creator Forge to build your first
                  series or anthology playlist—or direct a 60-second side vignette for an
                  Open-Canon Bounty.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/forge"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  <PlusCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Upload Your First Video in Forge</span>
                </Link>
                <Link
                  href="/bounties"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#C84B31]/40 bg-[#F9ECE8] px-5 text-xs font-semibold text-[#A63A22] hover:bg-[#F9ECE8]/80 transition-colors"
                >
                  <Trophy className="h-4 w-4" aria-hidden="true" />
                  <span>Try an Open-Canon Bounty</span>
                </Link>
              </div>
            </section>
          ) : (
            <>
              {/* Uploaded Episodes / Videos Grid */}
              <section className="space-y-3 md:space-y-3.5">
                <div className="space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-serif text-lg sm:text-xl md:text-2xl font-medium text-[#191817] leading-tight min-w-0 truncate">
                      <span className="md:hidden">Uploaded Episodes</span>
                      <span className="hidden md:inline">Uploaded Videos &amp; Episodes</span>
                    </h2>
                    <span className="shrink-0 rounded-full border border-[#E2DFD7] bg-white px-2.5 md:px-3 py-0.5 md:py-1 text-[11px] md:text-xs font-semibold text-[#6E6A63] tabular-nums whitespace-nowrap">
                      {snapshot.videos.length}{' '}
                      {snapshot.videos.length === 1 ? 'video' : 'videos'}
                    </span>
                  </div>
                  <p className="hidden md:block text-xs text-[#6E6A63]">
                    External cinema embeds published across your series and anthology playlists.
                  </p>
                </div>

                {snapshot.videos.length === 0 ? (
                  <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="font-serif text-lg font-medium text-[#191817]">
                        Series created — add your first video episode
                      </p>
                      <p className="text-xs text-[#6E6A63]">
                        Open Forge to paste a YouTube or Vimeo link into your series timeline.
                      </p>
                    </div>
                    <Link
                      href="/forge"
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6]"
                    >
                      <PlusCircle className="h-4 w-4" aria-hidden="true" />
                      <span>Add Episode in Forge</span>
                    </Link>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 min-w-0">
                    {snapshot.videos.map((video) => (
                      <article
                        key={video.id}
                        className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_6px_24px_rgba(25,24,23,0.05)] min-w-0"
                      >
                        <div>
                          {/* Cinema Stage Thumbnail */}
                          <div className="relative aspect-video w-full overflow-hidden bg-[#161514]">
                            <SafeImage
                              src={video.thumbnailUrl}
                              alt={video.title}
                              className="h-full w-full object-cover"
                              fallback={
                                <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[#FAF9F6]/70">
                                  <Film className="h-7 w-7" aria-hidden="true" />
                                  <span className="text-[11px] font-medium uppercase tracking-wider">
                                    {video.videoProvider}
                                  </span>
                                </div>
                              }
                            />

                            <div className="absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
                              <span className="rounded-full bg-[#161514]/85 px-2.5 py-1 text-[10px] font-semibold text-[#FAF9F6] backdrop-blur-sm tabular-nums">
                                S{video.seasonNumber} · E{video.episodeNumber}
                              </span>
                              <span className="rounded-full bg-[#161514]/85 px-2.5 py-1 text-[10px] font-semibold text-[#FAF9F6] backdrop-blur-sm tabular-nums">
                                {video.aspectRatio}
                              </span>
                            </div>

                            <span className="absolute bottom-2.5 right-2.5 rounded-full bg-[#161514]/85 px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF9F6] backdrop-blur-sm tabular-nums">
                              {formatDuration(video.durationSeconds)}
                            </span>
                          </div>

                          <div className="p-4 space-y-2">
                            <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-2.5 py-0.5 text-[11px] font-medium text-[#57534E]">
                              {video.seriesTitle}
                            </span>
                            <h3 className="font-serif text-lg font-medium leading-snug text-[#191817]">
                              {video.title}
                            </h3>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 border-t border-[#E2DFD7] px-4 py-3">
                          <Link
                            href={`/series/${video.seriesSlug}?ep=${video.episodeNumber}`}
                            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Watch in Theater</span>
                          </Link>
                          <Link
                            href={`/forge?series=${encodeURIComponent(video.seriesId)}`}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                          >
                            Edit in Forge
                          </Link>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </section>

              {/* Series & Playlists Grid */}
              {snapshot.seriesList.length > 0 && (
                <section className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
                        Series &amp; Playlists
                      </h2>
                      <p className="text-xs text-[#6E6A63]">
                        Serialized universes, anthologies, and Show Bible status across your
                        catalog.
                      </p>
                    </div>
                    <span className="rounded-full border border-[#E2DFD7] bg-white px-3 py-1 text-xs font-semibold text-[#6E6A63] tabular-nums">
                      {snapshot.seriesList.length}{' '}
                      {snapshot.seriesList.length === 1 ? 'series' : 'series'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2 min-w-0">
                    {snapshot.seriesList.map((series) => (
                      <article
                        key={series.id}
                        className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_4px_16px_rgba(25,24,23,0.04)] space-y-4 min-w-0"
                      >
                        <div className="flex items-start gap-4">
                          <div className="h-20 w-28 shrink-0 overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#161514]">
                            <SafeImage
                              src={series.coverPosterUrl}
                              alt={series.title}
                              className="h-full w-full object-cover"
                              fallback={
                                <div className="flex h-full w-full items-center justify-center text-[#FAF9F6]/65">
                                  <Layers className="h-5 w-5" aria-hidden="true" />
                                </div>
                              }
                            />
                          </div>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                                  series.isPublished
                                    ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                                    : 'bg-[#ECE9E1] text-[#57534E]'
                                }`}
                              >
                                {series.isPublished ? 'Published' : 'Draft'}
                              </span>
                              <span className="rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[10px] font-semibold text-[#191817] tabular-nums">
                                {series.episodeCount} eps · {series.primaryAspectRatio}
                              </span>
                              {series.uscoVerified && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                                  <span>USCO</span>
                                </span>
                              )}
                              {series.hasShowBible && (
                                <span className="rounded-full border border-[#DCD9D0] bg-[#F1EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#191817]">
                                  Show Bible
                                </span>
                              )}
                            </div>

                            <h3 className="font-serif text-lg font-medium text-[#191817] break-words">
                              {series.title}
                            </h3>
                            <p className="text-xs leading-relaxed text-[#6E6A63] line-clamp-2">
                              {series.logline}
                            </p>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 border-t border-[#E2DFD7] pt-3">
                          <Link
                            href={`/series/${series.slug}`}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Open Theater</span>
                          </Link>
                          <Link
                            href={`/forge?series=${encodeURIComponent(series.id)}`}
                            className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                          >
                            Edit in Forge
                          </Link>
                          {(series.hasShowBible || series.uscoVerified) && (
                            <Link
                              href={`/series/${series.slug}/certificate`}
                              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA]/70 px-4 text-xs font-semibold text-[#3B6E5C] hover:bg-[#E6EFEA] transition-colors"
                            >
                              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>USCO Dossier</span>
                            </Link>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              )}

              {/* Open-Canon Bounty Scenes Submitted */}
              {snapshot.bountySubmissions.length > 0 && (
                <section className="space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
                        Open-Canon Bounty Scenes
                      </h2>
                      <p className="text-xs text-[#6E6A63]">
                        Side vignettes and scene entries you submitted to Open-Canon world prompts.
                      </p>
                    </div>
                    <Link
                      href="/bounties"
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                    >
                      <span>Browse Bounties</span>
                      <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                    </Link>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 min-w-0">
                    {snapshot.bountySubmissions.map((entry) => {
                      const thumbUrl = getEpisodeThumbnailUrl({
                        video_provider: entry.videoProvider,
                        video_external_id: entry.videoExternalId,
                      });
                      const badge = SUBMISSION_STATUS_STYLES[entry.status];

                      return (
                        <article
                          key={entry.submissionId}
                          className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[#E2DFD7] bg-white shadow-[0_4px_16px_rgba(25,24,23,0.04)]"
                        >
                          <div>
                            <div className="relative aspect-video w-full overflow-hidden bg-[#161514]">
                              <SafeImage
                                src={thumbUrl}
                                alt={entry.title}
                                className="h-full w-full object-cover"
                                fallback={
                                  <div className="flex h-full w-full items-center justify-center text-[#FAF9F6]/65">
                                    <Trophy className="h-6 w-6" aria-hidden="true" />
                                  </div>
                                }
                              />
                              <span className="absolute bottom-2.5 right-2.5 rounded-full bg-[#161514]/85 px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF9F6] tabular-nums">
                                {entry.aspectRatio} · {formatDuration(entry.durationSeconds)}
                              </span>
                            </div>

                            <div className="p-4 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span
                                  className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${badge.className}`}
                                >
                                  {badge.label}
                                </span>
                                <span className="text-[11px] font-medium text-[#6E6A63]">
                                  Bounty Scene
                                </span>
                              </div>
                              <h3 className="font-serif text-lg font-medium text-[#191817]">
                                {entry.title}
                              </h3>
                              <p className="text-xs text-[#6E6A63]">
                                Prompt: {entry.bountyTitle}
                              </p>
                            </div>
                          </div>

                          <div className="border-t border-[#E2DFD7] px-4 py-3">
                            <Link
                              href={`/bounties/${entry.bountySlug}`}
                              className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                            >
                              <span>Inspect Bounty Prompt</span>
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                            </Link>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: GUILD & BOUNTIES */}
      {activeTab === 'guild' && (
        <div
          role="tabpanel"
          id="panel-guild"
          aria-labelledby="tab-guild"
          className="space-y-6"
        >
          {/* Account Class Card OR Guild XP Hero + 1-Click Claim Card */}
          {isUnactivatedCollector ? (
            <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
              <div className="space-y-2 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <ClassBadgePill
                    profileClass="collector"
                    isCurator={false}
                    size="md"
                  />
                  <span className="rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 py-1 text-xs font-medium text-[#57534E]">
                    Maker Rank Inactive
                  </span>
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-medium tracking-[-0.01em] text-[#191817]">
                  Become a Maker (Lv. 1 Apprentice)
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed text-[#6E6A63]">
                  Your account class is <strong className="text-[#191817]">Collector</strong> — ideal
                  for saving series, curating Tastemaker Reels, and rating films. Setting a public{' '}
                  <span className="font-semibold text-[#191817]">@handle</span> in Forge activates your
                  Maker channel and unlocks the 5-level Guild ladder (Lv. 1 Apprentice through Lv. 5
                  Master).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  <span>Set @handle &amp; Start Lv. 1</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
                <Link
                  href="/forge"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  <span>Open Forge</span>
                </Link>
              </div>
            </section>
          ) : isPatronAccount ? (
            <section className="rounded-2xl border border-[#C84B31]/25 bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
              <div className="space-y-2 max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <ClassBadgePill
                    profileClass="patron"
                    isCurator={false}
                    size="md"
                  />
                  <span className="rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-3 py-1 text-xs font-semibold text-[#A63A22]">
                    Supporter Benefits Active
                  </span>
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-medium tracking-[-0.01em] text-[#191817]">
                  Patron Supporter Standing
                </h2>
                <p className="text-xs sm:text-sm leading-relaxed text-[#6E6A63]">
                  Patrons back independent synthetic cinema directly rather than grinding Maker XP.
                  Your account carries Patron crediting across backed productions and priority
                  showcase visibility on community reels.
                </p>
              </div>
              <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/85 p-4 text-xs text-[#191817]">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                  <span>Patron crediting on supported series &amp; productions</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                  <span>Priority showcase placement for curated Tastemaker Reels</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                  <span>Direct access to Althing briefs &amp; commercial roster discovery</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                  <span>Optional Maker channel activation whenever you direct a film</span>
                </li>
              </ul>
              <div className="flex flex-wrap items-center gap-2.5">
                <Link
                  href="/reels"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  <span>Explore Tastemaker Reels</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  href="/roster"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  <span>Browse Althing Roster</span>
                </Link>
              </div>
            </section>
          ) : (
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <ClassBadgePill
                    profileClass={profileState.profileClass}
                    makerLevel={profileState.makerLevel}
                    makerBadgeActive={profileState.makerBadgeActive}
                    isCurator={snapshot.isCurator}
                    size="md"
                  />
                  {progression.canHostCanonBounties && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-xs font-semibold text-[#3B6E5C]">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Bounty Hosting &amp; Althing Active</span>
                    </span>
                  )}
                </div>
                <h2 className="font-serif text-2xl sm:text-3xl font-medium tracking-[-0.01em] text-[#191817]">
                  Lv. {progression.currentLevel} · {progression.currentTitle}
                </h2>
                <p className="text-xs sm:text-sm text-[#6E6A63]">
                  {profileState.profileClass === 'maker'
                    ? MAKER_LEVELS[profileState.makerLevel].summary
                    : `${classMeta.label} — ${classMeta.description}`}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {canClaimEarnedRank && (
                  <button
                    type="button"
                    disabled={claimingRank}
                    onClick={() => void handleClaimEarnedRank()}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#3B6E5C] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-60 transition-opacity"
                  >
                    <Award className="h-4 w-4" aria-hidden="true" />
                    <span>{claimingRank ? 'Claiming Rank...' : 'Claim Earned Rank'}</span>
                  </button>
                )}
                <Link
                  href="/bounties"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  <Trophy className="h-4 w-4" aria-hidden="true" />
                  <span>Open-Canon Bounties</span>
                </Link>
              </div>
            </div>

            {/* Progress Track */}
            <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/85 p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#191817] tabular-nums">
                  {progression.totalXp} Total Guild XP
                </span>
                <span className="font-medium text-[#6E6A63] tabular-nums">
                  {progression.isCuratorAppointedOnly
                    ? 'Lv. 5 Master is appointed by FableForge Curators'
                    : progression.nextLevel && progression.nextLevelMinXp !== null
                      ? `${Math.max(0, progression.nextLevelMinXp - progression.totalXp)} XP until Lv. ${progression.nextLevel} (${progression.nextLevelTitle})`
                      : 'Pinnacle Guild Standing Reached'}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#ECE9E1]">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    progression.progressPercent >= 100 && progression.missingSecondaryGates.length === 0
                      ? 'bg-[#3B6E5C]'
                      : 'bg-[#C84B31]'
                  }`}
                  style={{ width: `${progression.progressPercent}%` }}
                />
              </div>

              {progression.missingSecondaryGates.length > 0 && (
                <div
                  role="status"
                  className="flex items-start gap-2.5 rounded-lg border border-[#C84B31]/25 bg-[#F9ECE8] px-3 py-2.5 text-xs text-[#191817]"
                >
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                  <div className="min-w-0 space-y-1">
                    <p className="font-semibold text-[#A63A22]">
                      XP threshold reached — complete remaining requirement(s) to advance:
                    </p>
                    <ul className="space-y-0.5 text-[#191817]">
                      {progression.missingSecondaryGates.map((gate) => (
                        <li key={gate} className="font-medium tabular-nums">
                          · {gate}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </div>

            {/* XP Breakdown Tiles */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6 min-w-0">
              {[
                { label: 'Episodes', xp: progression.breakdown.episodeXp, hint: '+25 XP/ep' },
                {
                  label: 'Show Bibles',
                  xp: progression.breakdown.showBibleXp,
                  hint: '+50 XP/bible',
                },
                { label: 'USCO Dossiers', xp: progression.breakdown.uscoXp, hint: '+40 XP' },
                {
                  label: 'Bounty Entries',
                  xp: progression.breakdown.submissionXp,
                  hint: '+35 XP',
                },
                {
                  label: 'Accepted Canon',
                  xp: progression.breakdown.acceptedCanonXp,
                  hint: '+120 XP',
                },
                {
                  label: 'Endorsements',
                  xp: progression.breakdown.endorsementXp,
                  hint: '+10 XP',
                },
              ].map((tile) => (
                <div
                  key={tile.label}
                  className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 space-y-1"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                    {tile.label}
                  </p>
                  <p className="font-serif text-xl font-medium text-[#191817] tabular-nums">
                    {tile.xp} XP
                  </p>
                  <p className="text-[11px] text-[#6E6A63] tabular-nums">{tile.hint}</p>
                </div>
              ))}
            </div>

            {/* Milestone Checklist */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="font-serif text-lg font-medium text-[#191817]">
                  Guild Progression Milestones
                </h3>
                <span className="text-xs font-medium text-[#6E6A63] tabular-nums">
                  {progression.milestones.filter((m) => m.completed).length} /{' '}
                  {progression.milestones.length} completed
                </span>
              </div>

              <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 min-w-0">
                {progression.milestones.map((milestone) => {
                  const badgeText =
                    milestone.xpLabel ??
                    (milestone.xpValue > 0 ? `+${milestone.xpValue} XP` : '');
                  return (
                    <li
                      key={milestone.id}
                      className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 ${
                        milestone.completed
                          ? 'border-[#3B6E5C]/30 bg-[#E6EFEA]/60'
                          : 'border-[#E2DFD7] bg-[#FAF9F6]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {milestone.completed ? (
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#3B6E5C]"
                            aria-hidden="true"
                          />
                        ) : (
                          <Circle
                            className="mt-0.5 h-4 w-4 shrink-0 text-[#6E6A63]"
                            aria-hidden="true"
                          />
                        )}
                        <span className="text-xs leading-relaxed text-[#191817]">
                          {milestone.label}
                        </span>
                      </div>
                      {badgeText && (
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            milestone.completed
                              ? 'bg-white text-[#3B6E5C]'
                              : milestone.isBonusXp === false
                                ? 'border border-[#DCD9D0] bg-white text-[#191817]'
                                : 'bg-[#ECE9E1] text-[#57534E]'
                          }`}
                        >
                          {badgeText}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            {!snapshot.criteriaEnforced && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/65 px-4 py-3 text-xs text-[#191817]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <p className="leading-relaxed">
                  Testing Phase: Automated weekly activity retention checks are paused while
                  Curators calibrate class levels.
                </p>
              </div>
            )}
          </section>
          )}

          {/* Interactive 5-Level Apprentice -> Master Ladder */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                  Interactive Guild Ladder
                </p>
                <h2 className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.01em] text-[#191817]">
                  Apprentice → Master Progression
                </h2>
              </div>
              <span className="inline-flex self-start sm:self-auto items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-xs font-medium text-[#57534E] tabular-nums">
                Active: Lv. {progression.currentLevel} · {progression.currentTitle}
              </span>
            </div>

            {/* Interactive 5-Stage Selector Strip */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-5 min-w-0">
              {MAKER_LEVEL_NUMBERS.map((level) => {
                const meta = MAKER_LEVELS[level];
                const isSelected = selectedLadderLevel === level;
                const isCompleted = level <= progression.currentLevel && (level >= 2 || progression.currentLevel >= 2);
                const isCurrent = level === progression.currentLevel;

                return (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setSelectedLadderLevel(level)}
                    aria-pressed={isSelected}
                    className={`flex min-h-[76px] flex-col justify-between rounded-xl border p-3.5 text-left transition-all ${
                      isSelected
                        ? 'border-[#191817] bg-[#191817] text-[#FAF9F6] shadow-[0_6px_20px_rgba(25,24,23,0.12)]'
                        : isCompleted
                          ? 'border-[#3B6E5C]/35 bg-[#E6EFEA]/55 text-[#191817] hover:bg-[#E6EFEA]'
                          : 'border-[#E2DFD7] bg-[#FAF9F6] text-[#191817] hover:bg-[#ECE9E1]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 w-full">
                      <span
                        className={`text-[11px] font-semibold uppercase tracking-wider tabular-nums ${
                          isSelected ? 'text-[#FAF9F6]/80' : 'text-[#A63A22]'
                        }`}
                      >
                        Lv. {meta.level}
                      </span>
                      {isCompleted ? (
                        <CheckCircle2
                          className={`h-3.5 w-3.5 ${
                            isSelected ? 'text-[#FAF9F6]' : 'text-[#3B6E5C]'
                          }`}
                          aria-hidden="true"
                        />
                      ) : isCurrent ? (
                        <Flame
                          className={`h-3.5 w-3.5 ${
                            isSelected ? 'text-[#FAF9F6]' : 'text-[#C84B31]'
                          }`}
                          aria-hidden="true"
                        />
                      ) : (
                        <Lock
                          className={`h-3.5 w-3.5 ${
                            isSelected ? 'text-[#FAF9F6]/70' : 'text-[#6E6A63]'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                    <div>
                      <p className="font-serif text-base font-medium">{meta.title}</p>
                      <p
                        className={`text-[11px] tabular-nums ${
                          isSelected ? 'text-[#FAF9F6]/75' : 'text-[#6E6A63]'
                        }`}
                      >
                        {LEVEL_XP_THRESHOLDS[level]} XP
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected Tier Detail Panel */}
            <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/85 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#A63A22] tabular-nums">
                    Level {selectedLevelMeta.level}
                  </span>
                  <h3 className="font-serif text-xl font-medium text-[#191817]">
                    {selectedLevelMeta.title}
                  </h3>
                  {selectedLadderLevel === progression.currentLevel && (
                    <span className="rounded-full bg-[#191817] px-2.5 py-0.5 text-[11px] font-semibold text-[#FAF9F6]">
                      Current Stage
                    </span>
                  )}
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold tabular-nums ${
                    selectedLevelMeta.badgeGranted
                      ? progression.currentLevel >= selectedLadderLevel &&
                        (profileState.makerBadgeActive || snapshot.isCurator)
                        ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                        : 'border-[#E2DFD7] bg-[#F1EFEA] text-[#57534E]'
                      : 'border-[#E2DFD7] bg-white text-[#191817]'
                  }`}
                >
                  {selectedLevelMeta.badgeGranted ? (
                    progression.currentLevel >= selectedLadderLevel &&
                    (profileState.makerBadgeActive || snapshot.isCurator) ? (
                      <>
                        <Award className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
                        <span>Maker Badge Unlocked</span>
                      </>
                    ) : (
                      <>
                        <Lock className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                        <span>Locked · Reach Lv. {selectedLadderLevel}</span>
                      </>
                    )
                  ) : (
                    <>
                      <Briefcase className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                      <span>Starter Tier</span>
                    </>
                  )}
                </span>
              </div>

              <p className="text-xs sm:text-sm leading-relaxed text-[#6E6A63]">
                {selectedLevelMeta.summary}
              </p>

              <div className="flex flex-wrap gap-1.5 pt-1">
                {selectedCapabilities.map((cap) => (
                  <span
                    key={cap}
                    className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-white px-3 py-1 text-[11px] font-medium text-[#191817]"
                  >
                    {cap}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* Active Open-Canon Bounties */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                  Collaborative Worldbuilding
                </p>
                <h2 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
                  Active Open-Canon Bounties
                </h2>
              </div>
              <Link
                href="/bounties"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <span>View All Bounties</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </div>

            {openBounties.length === 0 ? (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-5 text-xs sm:text-sm text-[#6E6A63]">
                No Open-Canon Bounties are open right now. Check back soon or explore the feed.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 min-w-0">
                {openBounties.map((bounty) => (
                  <article
                    key={bounty.id}
                    className="flex flex-col justify-between rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 sm:p-5 space-y-4 min-w-0"
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-2.5 py-0.5 text-[11px] font-semibold text-[#A63A22] tabular-nums">
                            +{bounty.xp_reward} XP
                          </span>
                          <span className="rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#191817]">
                            {bounty.genre_tag}
                          </span>
                          <span className="rounded-full border border-[#E2DFD7] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
                            {bounty.required_aspect_ratio} ·{' '}
                            {formatDuration(bounty.target_duration_seconds)}
                          </span>
                        </div>
                        {bounty.grants_artisan_badge && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-0.5 text-[10px] font-semibold text-[#3B6E5C]">
                            <Award className="h-3 w-3" aria-hidden="true" />
                            <span>Artisan Path</span>
                          </span>
                        )}
                      </div>

                      <h3 className="font-serif text-lg font-medium text-[#191817]">
                        {bounty.title}
                      </h3>
                      <p className="text-xs leading-relaxed text-[#6E6A63] line-clamp-3">
                        {bounty.prompt_brief}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2DFD7] pt-3">
                      <span className="text-[11px] text-[#6E6A63] tabular-nums">
                        Host @{bounty.hostCreator.handle} · {bounty.submissionCount}{' '}
                        {bounty.submissionCount === 1 ? 'entry' : 'entries'}
                      </span>
                      <Link
                        href={`/bounties/${bounty.slug}`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                      >
                        <span>Enter Bounty</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: ALTHING */}
      {activeTab === 'studio-bridge' && (
        <div
          role="tabpanel"
          id="panel-studio-bridge"
          aria-labelledby="tab-studio-bridge"
          className="min-w-0"
        >
          <MakerStudioBridgePanel
            creatorId={profileState.creatorId}
            creatorHandle={profileState.creatorHandle}
            creatorDisplayName={profileState.creatorDisplayName}
            isEligible={isStudioBridgeEligible}
            isCurator={snapshot.isCurator}
            makerLevel={profileState.makerLevel}
            currentXp={progression.totalXp}
            uscoVerifiedCount={progression.uscoVerifiedCount}
            seriesOptions={snapshot.seriesList.map((series) => ({
              id: series.id,
              slug: series.slug,
              title: series.title,
            }))}
            episodeOptions={snapshot.videos.map((video) => ({
              id: video.id,
              seriesId: video.seriesId,
              title: video.title,
              seasonNumber: video.seasonNumber,
              episodeNumber: video.episodeNumber,
            }))}
          />
        </div>
      )}

      {/* Slide-Over Settings Drawer */}
      <MakerSettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        creatorId={profileState.creatorId}
        userEmail={snapshot.userEmail}
        initialDisplayName={profileState.creatorDisplayName}
        initialHandle={profileState.creatorHandle}
        initialBio={profileState.creatorBio}
        initialAvatarUrl={profileState.avatarUrl}
        initialXHandle={profileState.xHandle}
        initialYoutubeChannelUrl={profileState.youtubeChannelUrl}
        criteriaEnforced={snapshot.criteriaEnforced}
        makerCriteriaExempt={profileState.makerCriteriaExempt}
        isCurator={snapshot.isCurator}
        canUseMonetization={
          (profileState.makerBadgeActive && profileState.makerLevel >= 3) ||
          snapshot.isCurator
        }
        makerLevel={profileState.makerLevel}
        currentXp={progression.totalXp}
        showBibleCount={progression.showBibleCount}
        onProfileSaved={handleProfileSaved}
      />
    </div>
  );
}
