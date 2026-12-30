'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clapperboard,
  Clock,
  ExternalLink,
  Film,
  Layers,
  Loader2,
  LogOut,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { FableForgeBrand } from '@/components/shared/FableForgeBrand';
import { SafeImage } from '@/components/ui/SafeImage';
import {
  MAKER_LEVELS,
  normalizeCreatorClassState,
} from '@/lib/constants/classes';
import { createClient } from '@/lib/supabase/client';
import type { CreatorTier } from '@/lib/types/database.types';
import type {
  ApiErrorResponse,
  ClaimConflictInfo,
  ClaimMergeStrategy,
  ClaimPageViewModel,
  ClaimRedeemPayload,
  ClaimRedeemResponse,
} from '@/lib/types/phase1-admin-claim.types';
import { isSafeExternalHttpUrl, sanitizeHandle } from '@/lib/video/providers';

interface ClaimInvitationBannerProps {
  viewModel: ClaimPageViewModel;
}

interface ConflictErrorPayload extends ApiErrorResponse {
  existingCreatorId?: string;
  existingHandle?: string;
  existingDisplayName?: string;
  existingSeriesCount?: number;
}

const HANDLE_PATTERN = /^[a-z0-9_]{2,32}$/;

const TIER_LABELS: Record<CreatorTier, string> = {
  free: 'Creator',
  founding_15: 'Founding 15',
  pro_auteur: 'Pro Auteur',
  studio: 'Studio',
};

function GoogleGLogo() {
  return (
    <svg viewBox="0 0 24 24" className="h-[18px] w-[18px] shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.105-2.96l-3.88-3.05c-1.09.73-2.49 1.16-4.225 1.16-3.24 0-5.99-2.19-6.97-5.14H1.02v3.14C3.04 21.15 7.21 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.03 14.01c-.25-.73-.39-1.51-.39-2.31s.14-1.58.39-2.31V6.25H1.02C.37 7.55 0 9.01 0 11.7s.37 4.15 1.02 5.45l4.01-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.075 1.19 15.295 0 12 0 7.21 0 3.04 2.85 1.02 6.85l4.01 3.14c.98-2.95 3.73-5.24 6.97-5.24Z"
      />
    </svg>
  );
}

function formatExpirationDate(isoString: string | null): string {
  if (!isoString) return 'Limited invitation';
  const parsed = new Date(isoString);
  if (Number.isNaN(parsed.getTime())) return 'Limited invitation';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(parsed);
}

function buildLoginHref(token: string): string {
  return `/login?next=${encodeURIComponent(`/claim/${token}`)}`;
}

export function ClaimInvitationBanner({ viewModel }: ClaimInvitationBannerProps) {
  const router = useRouter();
  const { status, token, expiresAt, targetCreator, targetSeries, authenticatedUser } = viewModel;

  const [displayNameInput, setDisplayNameInput] = useState(targetCreator?.display_name ?? '');
  const [handleInput, setHandleInput] = useState(targetCreator?.handle ?? '');
  const [bioInput, setBioInput] = useState(targetCreator?.bio ?? '');

  const [oauthLoading, setOauthLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [runtimeConflict, setRuntimeConflict] = useState<ClaimConflictInfo | null>(null);
  const [claimResult, setClaimResult] = useState<ClaimRedeemResponse | null>(null);

  const effectiveConflict = runtimeConflict ?? viewModel.conflict;
  const totalEpisodesReady = targetSeries.reduce((sum, s) => sum + s.episode_count, 0);

  useEffect(() => {
    if (!claimResult) return;
    const timer = window.setTimeout(() => {
      router.push(claimResult.redirectTo);
      router.refresh();
    }, 1100);
    return () => window.clearTimeout(timer);
  }, [claimResult, router]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setOauthLoading(true);
    try {
      const supabase = createClient();
      const nextPath = `/claim/${token}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
        },
      });
      if (error) {
        setErrorMsg(error.message);
        setOauthLoading(false);
      }
    } catch (err) {
      console.error('[ClaimInvitationBanner] Google OAuth error:', err);
      setErrorMsg('Unable to start Google sign-in right now. Please try email sign-in below.');
      setOauthLoading(false);
    }
  };

  const handleSwitchAccount = async () => {
    setErrorMsg(null);
    setSigningOut(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signOut();
      if (error) {
        setErrorMsg(error.message);
      } else {
        setRuntimeConflict(null);
        router.refresh();
      }
    } catch (err) {
      console.error('[ClaimInvitationBanner] signOut error:', err);
      setErrorMsg('Unable to sign out right now. Please refresh and try again.');
    } finally {
      setSigningOut(false);
    }
  };

  const submitClaim = async (strategy: ClaimMergeStrategy) => {
    setErrorMsg(null);

    const payload: ClaimRedeemPayload = {
      token,
      mergeStrategy: strategy,
    };

    if (strategy !== 'transfer_series_to_existing') {
      const trimmedDisplayName = displayNameInput.trim();
      if (trimmedDisplayName.length < 2 || trimmedDisplayName.length > 80) {
        setErrorMsg('Display name must be between 2 and 80 characters.');
        return;
      }

      const cleanedHandle = sanitizeHandle(handleInput);
      if (!HANDLE_PATTERN.test(cleanedHandle)) {
        setErrorMsg(
          'Handle must be 2–32 lowercase characters using only letters, numbers, and underscores.'
        );
        return;
      }

      const trimmedBio = bioInput.trim();
      if (trimmedBio.length > 1000) {
        setErrorMsg('Short bio must be 1,000 characters or fewer.');
        return;
      }

      payload.updatedDisplayName = trimmedDisplayName;
      payload.updatedHandle = cleanedHandle;
      payload.updatedBio = trimmedBio;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await res.json()) as ClaimRedeemResponse | ConflictErrorPayload;

      if (!res.ok || !data.ok) {
        const errPayload = data as ConflictErrorPayload;
        if (res.status === 409 && errPayload.code === 'existing_creator_conflict') {
          setRuntimeConflict({
            hasExistingProfile: true,
            existingCreatorId: errPayload.existingCreatorId ?? null,
            existingHandle: errPayload.existingHandle ?? null,
            existingDisplayName: errPayload.existingDisplayName ?? null,
            existingSeriesCount: errPayload.existingSeriesCount ?? 1,
            isAlreadyThisCreator: false,
          });
          setErrorMsg(null);
          return;
        }

        setErrorMsg(errPayload.error || 'Unable to complete channel claim. Please try again.');
        return;
      }

      setClaimResult(data);
      router.refresh();
    } catch (err) {
      console.error('[ClaimInvitationBanner] POST /api/claim error:', err);
      setErrorMsg('Network error while claiming your channel. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaimFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void submitClaim('auto');
  };

  // Celebratory Success State (just claimed OR owner revisiting their claimed link)
  if (claimResult || (status === 'already_claimed' && effectiveConflict.isAlreadyThisCreator)) {
    const activeHandle = claimResult?.creatorHandle ?? targetCreator?.handle ?? 'creator';
    const transferredCount = claimResult?.transferredSeriesCount ?? 0;

    return (
      <section aria-label="Channel Claimed" className="px-4 pt-4 md:px-0 md:pt-0">
        <div className="rounded-2xl border border-[#3B6E5C]/30 bg-white p-6 sm:p-8 shadow-[0_8px_30px_rgba(25,24,23,0.06)] space-y-5">
          <div className="border-b border-[#E2DFD7] pb-4">
            <FableForgeBrand variant="stacked" tone="dark" size="md" />
          </div>
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2.5 max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-3 py-1 text-xs font-semibold text-[#3B6E5C]">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>
                  {claimResult ? 'Channel Ownership Claimed' : 'Ownership Verified'}
                </span>
              </div>

              <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#191817]">
                Welcome to your channel, @{activeHandle}
              </h1>

              <p className="text-sm text-[#6E6A63] leading-relaxed">
                {transferredCount > 0
                  ? `Imported ${transferredCount} ${transferredCount === 1 ? 'series' : 'series'} into @${activeHandle}. Your Forge workspace, episodes, and Show Bible blueprints are now under your account.`
                  : 'Your creator profile, series episodes, and Show Bible provenance records are now bound to your account.'}
                {claimResult ? ' Redirecting you to your channel hub...' : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <Link
                href={`/creator/${activeHandle}`}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 py-2.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
              >
                <span>Open @{activeHandle}</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/forge"
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 py-2.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <Clapperboard className="h-4 w-4" />
                <span>Open Forge</span>
              </Link>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // Non-valid Recovery States (no private data exposed)
  if (status !== 'valid' || !targetCreator) {
    const recoveryCopy: Record<
      Exclude<ClaimPageViewModel['status'], 'valid'>,
      { badge: string; title: string; body: string; showSignIn: boolean }
    > = {
      not_configured: {
        badge: 'Service Unavailable',
        title: 'Claim engine is not configured',
        body: 'Supabase service credentials are missing in this environment. Return to the FableForge showcase while configuration completes.',
        showSignIn: false,
      },
      not_found: {
        badge: 'Invitation Not Found',
        title: 'We could not find that claim link',
        body: 'This invitation URL may have been mistyped or revoked. Double-check your invite link or browse the showcase.',
        showSignIn: true,
      },
      expired: {
        badge: 'Invitation Expired',
        title: 'This creator claim link has expired',
        body: 'For channel security, concierge invitations expire automatically. Reach out to the FableForge team for a fresh link or sign in to Forge.',
        showSignIn: true,
      },
      already_claimed: {
        badge: 'Already Claimed',
        title: 'This creator channel has already been claimed',
        body: 'Ownership for this invitation has already been redeemed. If you are the creator who claimed it, sign in to manage your channel and Show Bibles.',
        showSignIn: true,
      },
    };

    const activeCopy = recoveryCopy[status === 'valid' ? 'not_found' : status];

    return (
      <section aria-label="Claim Status" className="px-4 pt-4 md:px-0 md:pt-0">
        <div className="mx-auto max-w-2xl rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-10 shadow-[0_8px_30px_rgba(25,24,23,0.06)] space-y-5">
          <div className="border-b border-[#E2DFD7] pb-4">
            <FableForgeBrand variant="stacked" tone="dark" size="md" />
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-[#C84B31]/25 bg-[#F9ECE8] px-3 py-1 text-xs font-semibold text-[#A63A22]">
            <AlertCircle className="h-3.5 w-3.5" />
            <span>{activeCopy.badge}</span>
          </div>

          <div className="space-y-2">
            <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#191817]">
              {activeCopy.title}
            </h1>
            <p className="text-sm text-[#6E6A63] leading-relaxed">{activeCopy.body}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full bg-[#191817] px-5 py-2.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
            >
              <span>Browse FableForge Showcase</span>
              <ArrowRight className="h-4 w-4" />
            </Link>

            {activeCopy.showSignIn && (
              <Link
                href={buildLoginHref(token)}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 py-2.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <span>Sign In to Forge</span>
              </Link>
            )}
          </div>
        </div>
      </section>
    );
  }

  const creatorInitials = (targetCreator.display_name || targetCreator.handle || 'FF')
    .slice(0, 2)
    .toUpperCase();
  const tierLabel = TIER_LABELS[targetCreator.tier] ?? 'Creator';
  const hasConflictPrompt =
    Boolean(authenticatedUser) &&
    effectiveConflict.hasExistingProfile &&
    effectiveConflict.existingSeriesCount > 0 &&
    !effectiveConflict.isAlreadyThisCreator;
  const sanitizedPreview = sanitizeHandle(handleInput);
  const normalizedClassState = normalizeCreatorClassState(targetCreator);
  const rankMeta = MAKER_LEVELS[normalizedClassState.maker_level];
  const rankExplanation =
    normalizedClassState.profile_class === 'maker'
      ? `Maker Lv. ${rankMeta.level} · ${rankMeta.title}: ${rankMeta.summary}`
      : 'Starts as Collector with Beginner Forge access. Earn Maker Lv. 2 (Artisan) to unlock 5-module Show Bibles and USCO SHA-256 dossiers.';

  return (
    <section aria-label="Creator Channel Claim Invitation" className="px-3.5 pt-3 md:px-0 md:pt-0">
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-3.5 sm:p-8 shadow-[0_8px_30px_rgba(25,24,23,0.06)] space-y-3 sm:space-y-6">
        {/* Top Brand Masthead, Eyebrow & Trust Badges */}
        <div className="space-y-2 sm:space-y-4 border-b border-[#E2DFD7] pb-2.5 sm:pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
            <div className="sm:hidden flex items-center gap-2 min-w-0">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]" aria-hidden="true" />
              <span className="truncate font-serif text-base font-medium text-[#191817]">
                Claim @{targetCreator.handle}
              </span>
            </div>
            <div className="hidden sm:block">
              <FableForgeBrand variant="stacked" tone="dark" size="md" />
            </div>
            <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Expires {formatExpirationDate(expiresAt)}</span>
            </span>
          </div>

          <div className="hidden sm:flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#A63A22]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#C84B31]" aria-hidden="true" />
              Creator Channel Invitation
            </span>

            <ClassBadgePill creator={targetCreator} size="md" />

            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1 text-xs font-semibold text-[#191817]">
              <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
              {tierLabel}
            </span>

            {targetCreator.usco_verified && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/25 bg-[#E6EFEA] px-3 py-1 text-xs font-medium text-[#3B6E5C]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>USCO Provenance Ready</span>
              </span>
            )}
          </div>
        </div>

        {/* Main 2-Column Editorial Invitation Layout (action card first on mobile fold) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
          {/* Left on desktop / below fold on mobile: Prepared Concierge Channel Preview */}
          <div className="order-2 lg:order-1 min-w-0 lg:col-span-6 space-y-4 sm:space-y-5">
            <div className="flex flex-wrap items-center gap-2 sm:hidden">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#A63A22]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#C84B31]" aria-hidden="true" />
                Creator Channel Invitation
              </span>
              <ClassBadgePill creator={targetCreator} size="sm" />
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1 text-xs font-semibold text-[#191817]">
                <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                {tierLabel}
              </span>
            </div>
            <div className="flex items-start gap-4">
              <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] font-serif text-lg font-medium text-[#191817]">
                <SafeImage
                  src={targetCreator.avatar_url}
                  alt={targetCreator.display_name}
                  className="h-full w-full object-cover"
                  fallback={<span>{creatorInitials}</span>}
                />
              </div>

              <div className="min-w-0 space-y-1">
                <h1 className="font-serif text-2xl sm:text-[30px] font-medium tracking-[-0.02em] text-[#191817] leading-tight">
                  Claim {targetCreator.display_name}
                </h1>
                <p className="text-xs font-medium text-[#6E6A63]">@{targetCreator.handle}</p>
                {targetCreator.bio && (
                  <p className="pt-1 text-sm text-[#6E6A63] leading-relaxed">{targetCreator.bio}</p>
                )}
              </div>
            </div>

            {/* Maker Rank & Founding Status Explanation */}
            <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-3.5 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <ClassBadgePill creator={targetCreator} size="sm" />
                <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#6E6A63]">
                  {tierLabel} Status
                </span>
              </div>
              <p className="text-xs leading-relaxed text-[#6E6A63]">{rankExplanation}</p>
            </div>

            {/* Social Links Preview */}
            {(targetCreator.x_handle ||
              targetCreator.reddit_handle ||
              isSafeExternalHttpUrl(targetCreator.youtube_channel_url)) && (
              <div className="flex flex-wrap items-center gap-2">
                {targetCreator.x_handle && (
                  <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1 text-[11px] font-medium text-[#191817]">
                    X @{targetCreator.x_handle.replace(/^@+/, '')}
                  </span>
                )}
                {targetCreator.reddit_handle && (
                  <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3 py-1 text-[11px] font-medium text-[#191817]">
                    u/{targetCreator.reddit_handle.replace(/^u\//i, '')}
                  </span>
                )}
                {isSafeExternalHttpUrl(targetCreator.youtube_channel_url) && (
                  <a
                    href={targetCreator.youtube_channel_url!}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-1 text-[11px] font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                  >
                    <span>YouTube</span>
                    <ExternalLink className="h-3 w-3 text-[#6E6A63]" />
                  </a>
                )}
              </div>
            )}

            {/* Stats Strip */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E6A63]">
                  <Layers className="h-3.5 w-3.5 text-[#C84B31]" />
                  <span>Series</span>
                </div>
                <p className="mt-1 text-lg font-semibold tabular-nums text-[#191817]">
                  {targetSeries.length}
                </p>
              </div>

              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E6A63]">
                  <Film className="h-3.5 w-3.5 text-[#C84B31]" />
                  <span>Episodes</span>
                </div>
                <p className="mt-1 text-lg font-semibold tabular-nums text-[#191817]">
                  {totalEpisodesReady}
                </p>
              </div>

              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E6A63]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#3B6E5C]" />
                  <span>Status</span>
                </div>
                <p className="mt-1 text-xs font-semibold uppercase tracking-[0.08em] text-[#3B6E5C]">
                  Ready
                </p>
              </div>
            </div>

            {/* Prepared Series List */}
            {targetSeries.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6A63]">
                  Prepared Showcase &amp; Show Bibles
                </p>
                <div className="space-y-2">
                  {targetSeries.map((series) => (
                    <div
                      key={series.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-serif text-sm font-medium text-[#191817]">
                          {series.title}
                        </p>
                        <p className="text-[11px] font-medium text-[#6E6A63] tabular-nums">
                          {series.primary_aspect_ratio} · {series.episode_count}{' '}
                          {series.episode_count === 1 ? 'episode' : 'episodes'}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] ${
                          series.is_published
                            ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'bg-[#ECE9E1] text-[#57534E]'
                        }`}
                      >
                        {series.is_published ? 'Published' : 'Draft Preview'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Right on desktop / first above fold on mobile: 1-Click OAuth or Authenticated Claim Form */}
          <div
            id="claim-action-card"
            className="order-1 lg:order-2 min-w-0 scroll-mt-20 lg:col-span-6 rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 sm:p-6 space-y-4 sm:space-y-5"
          >
            {errorMsg && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#C84B31]/30 bg-white p-3.5 text-xs text-[#A63A22]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {!authenticatedUser ? (
              <div className="space-y-4">
                <div className="space-y-1.5">
                  <h2 className="font-serif text-xl font-medium text-[#191817]">
                    Verify your identity to take ownership
                  </h2>
                  <p className="text-xs sm:text-sm text-[#6E6A63] leading-relaxed">
                    Sign in in one click to bind{' '}
                    <span className="font-medium text-[#191817]">@{targetCreator.handle}</span> and
                    unlock Forge editing, episode sorting, and Show Bible publishing.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={oauthLoading}
                  className="flex min-h-[48px] w-full items-center justify-center gap-3 rounded-full bg-[#191817] px-5 py-3 text-sm font-semibold text-[#FAF9F6] shadow-[0_4px_14px_rgba(25,24,23,0.14)] hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white">
                    <GoogleGLogo />
                  </span>
                  <span>
                    {oauthLoading
                      ? 'Connecting to Google...'
                      : 'Continue with Google to Claim Channel'}
                  </span>
                </button>

                <div className="flex items-center justify-center pt-1">
                  <Link
                    href={buildLoginHref(token)}
                    className="inline-flex min-h-[44px] items-center justify-center rounded-full px-4 text-xs font-medium text-[#6E6A63] underline underline-offset-4 hover:text-[#191817] transition-colors"
                  >
                    Use Email / Magic Link Instead
                  </Link>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Signed-In User Bar */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-white px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-[#3B6E5C]">
                      Signed In Account
                    </p>
                    <p className="truncate text-xs font-medium text-[#191817]">
                      {authenticatedUser.email ?? 'Authenticated FableForge User'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleSwitchAccount}
                    disabled={signingOut || submitting}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs font-medium text-[#6E6A63] hover:text-[#191817] hover:bg-[#ECE9E1] transition-colors disabled:opacity-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{signingOut ? 'Signing out...' : 'Switch'}</span>
                  </button>
                </div>

                {hasConflictPrompt ? (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-[#C84B31]/30 bg-white p-4 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-[#A63A22]">
                        Existing Creator Profile Detected
                      </p>
                      <p className="text-sm text-[#191817] leading-relaxed">
                        You already manage{' '}
                        <span className="font-semibold">
                          @{effectiveConflict.existingHandle}
                        </span>{' '}
                        ({effectiveConflict.existingSeriesCount}{' '}
                        {effectiveConflict.existingSeriesCount === 1 ? 'series' : 'series'}).
                      </p>
                      <p className="text-xs text-[#6E6A63] leading-relaxed">
                        Importing moves all prepared concierge series and missing social metadata
                        into your existing{' '}
                        <span className="font-medium">@{effectiveConflict.existingHandle}</span>{' '}
                        channel while keeping every existing work intact.
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void submitClaim('transfer_series_to_existing')}
                      disabled={submitting}
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 py-3 text-sm font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity disabled:opacity-50"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Importing Series into @{effectiveConflict.existingHandle}...</span>
                        </>
                      ) : (
                        <>
                          <span>Import Series into My Existing Channel</span>
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleClaimFormSubmit} className="space-y-4">
                    {effectiveConflict.hasExistingProfile &&
                      effectiveConflict.existingSeriesCount === 0 && (
                        <div className="rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA] px-3.5 py-2.5 text-xs text-[#3B6E5C]">
                          Your empty starter profile (@{effectiveConflict.existingHandle}) will be
                          seamlessly replaced by this prepared channel.
                        </div>
                      )}

                    <div className="space-y-1.5">
                      <label
                        htmlFor="claim-display-name"
                        className="block text-xs font-medium text-[#6E6A63]"
                      >
                        Display Name
                      </label>
                      <input
                        id="claim-display-name"
                        type="text"
                        required
                        minLength={2}
                        maxLength={80}
                        value={displayNameInput}
                        onChange={(e) => setDisplayNameInput(e.target.value)}
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3.5 py-2 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:outline-none"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="claim-handle"
                          className="block text-xs font-medium text-[#6E6A63]"
                        >
                          Channel Handle
                        </label>
                        <span className="text-[11px] font-medium text-[#6E6A63]">
                          /creator/{sanitizedPreview || '...'}
                        </span>
                      </div>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-medium text-[#6E6A63]">
                          @
                        </span>
                        <input
                          id="claim-handle"
                          type="text"
                          required
                          maxLength={32}
                          value={handleInput}
                          onChange={(e) => setHandleInput(e.target.value)}
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white pl-8 pr-3.5 py-2 text-base sm:text-sm font-medium text-[#191817] focus:border-[#191817] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="claim-bio"
                        className="block text-xs font-medium text-[#6E6A63]"
                      >
                        Short Bio
                      </label>
                      <textarea
                        id="claim-bio"
                        rows={2}
                        maxLength={1000}
                        value={bioInput}
                        onChange={(e) => setBioInput(e.target.value)}
                        placeholder="Tell viewers about your directing style and AI toolstack..."
                        className="w-full rounded-xl border border-[#DCD9D0] bg-white px-3.5 py-2.5 text-base sm:text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 py-3 text-sm font-semibold text-[#FAF9F6] shadow-[0_4px_14px_rgba(25,24,23,0.14)] hover:opacity-90 transition-opacity disabled:opacity-50"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Claiming Channel Ownership...</span>
                        </>
                      ) : (
                        <>
                          <span>Claim Ownership Now</span>
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  </form>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
