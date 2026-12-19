'use client';

import { useEffect, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  Coins,
  ExternalLink,
  Info,
  LogOut,
  Save,
  ShieldCheck,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import type { Creator } from '@/lib/types/database.types';
import { isSafeExternalHttpUrl, sanitizeHandle } from '@/lib/video/providers';

const MakerAffiliateOverridesCard = dynamic(
  () =>
    import('@/components/maker/MakerAffiliateOverridesCard').then(
      (m) => m.MakerAffiliateOverridesCard
    ),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 space-y-2.5 animate-pulse">
        <div className="h-4 w-44 rounded-full bg-[#ECE9E1]" />
        <div className="h-10 rounded-xl bg-white" />
        <div className="h-10 rounded-xl bg-white" />
      </div>
    ),
  }
);

interface MakerSettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  creatorId: string | null;
  userEmail: string | null;
  initialDisplayName: string | null;
  initialHandle: string | null;
  initialBio: string | null;
  initialAvatarUrl: string | null;
  initialXHandle: string | null;
  initialYoutubeChannelUrl: string | null;
  criteriaEnforced: boolean;
  makerCriteriaExempt: boolean;
  isCurator: boolean;
  canUseMonetization?: boolean;
  makerLevel?: number;
  onProfileSaved: (creator: Creator) => void;
}

export function MakerSettingsDrawer({
  open,
  onClose,
  creatorId,
  userEmail,
  initialDisplayName,
  initialHandle,
  initialBio,
  initialAvatarUrl,
  initialXHandle,
  initialYoutubeChannelUrl,
  criteriaEnforced,
  makerCriteriaExempt,
  isCurator,
  canUseMonetization = false,
  makerLevel = 1,
  onProfileSaved,
}: MakerSettingsDrawerProps) {
  const router = useRouter();

  const [displayName, setDisplayName] = useState(initialDisplayName ?? '');
  const [handle, setHandle] = useState(initialHandle ?? '');
  const [bio, setBio] = useState(initialBio ?? '');
  const [avatarUrl, setAvatarUrl] = useState(initialAvatarUrl ?? '');
  const [xHandle, setXHandle] = useState(initialXHandle ?? '');
  const [websiteOrYoutubeUrl, setWebsiteOrYoutubeUrl] = useState(
    initialYoutubeChannelUrl ?? ''
  );

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [monetizationOpen, setMonetizationOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDisplayName(initialDisplayName ?? '');
    setHandle(initialHandle ?? '');
    setBio(initialBio ?? '');
    setAvatarUrl(initialAvatarUrl ?? '');
    setXHandle(initialXHandle ?? '');
    setWebsiteOrYoutubeUrl(initialYoutubeChannelUrl ?? '');
    setSaveError(null);
    setSaveSuccess(null);
    setSignOutError(null);
    setMonetizationOpen(false);
  }, [
    open,
    initialDisplayName,
    initialHandle,
    initialBio,
    initialAvatarUrl,
    initialXHandle,
    initialYoutubeChannelUrl,
  ]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const cleanHandlePreview = sanitizeHandle(handle);

  const handleSaveProfile = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSaveError(null);
    setSaveSuccess(null);

    const trimmedName = displayName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 80) {
      setSaveError('Display name must be between 2 and 80 characters.');
      return;
    }

    if (cleanHandlePreview.length < 2 || cleanHandlePreview.length > 32) {
      setSaveError(
        'Handle must be 2–32 lowercase characters using letters, numbers, and underscores.'
      );
      return;
    }

    const trimmedAvatar = avatarUrl.trim();
    if (trimmedAvatar && !isSafeExternalHttpUrl(trimmedAvatar)) {
      setSaveError('Avatar URL must start with http:// or https://.');
      return;
    }

    const trimmedUrl = websiteOrYoutubeUrl.trim();
    if (trimmedUrl && !isSafeExternalHttpUrl(trimmedUrl)) {
      setSaveError('Website / Channel URL must start with http:// or https://.');
      return;
    }

    const method = creatorId ? 'PATCH' : 'POST';
    setSaving(true);

    try {
      const response = await fetch('/api/studio/creator', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          display_name: trimmedName,
          handle: cleanHandlePreview,
          bio: bio.trim() || null,
          avatar_url: trimmedAvatar || null,
          x_handle: xHandle.trim().replace(/^@+/, '') || null,
          youtube_channel_url: trimmedUrl || null,
        }),
      });

      const data = (await response.json()) as {
        creator?: Creator;
        error?: string;
      };

      if (!response.ok || !data.creator) {
        setSaveError(data.error ?? 'Unable to save Maker profile settings.');
        return;
      }

      onProfileSaved(data.creator);
      setHandle(data.creator.handle);
      setDisplayName(data.creator.display_name);
      setSaveSuccess(
        creatorId
          ? 'Maker profile updated.'
          : 'Channel activated! Your Maker profile is now live.'
      );
      router.refresh();
    } catch (err) {
      console.error('[MakerSettingsDrawer] profile save error:', err);
      setSaveError('Network error saving Maker profile settings.');
    } finally {
      setSaving(false);
    }
  };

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
      onClose();
      router.refresh();
    } catch (err) {
      console.error('[MakerSettingsDrawer] signOut error:', err);
      setSignOutError('Unexpected error while signing out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="maker-settings-drawer-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex justify-end bg-[#191817]/50 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-lg flex-col border-l border-[#E2DFD7] bg-[#F6F4EF] shadow-[0_20px_60px_rgba(25,24,23,0.22)]"
      >
        {/* Sticky Drawer Header */}
        <div className="flex items-center justify-between gap-3 border-b border-[#E2DFD7] bg-white px-5 py-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
              Maker Studio &amp; Account
            </p>
            <h2
              id="maker-settings-drawer-title"
              className="font-serif text-xl sm:text-2xl font-medium tracking-[-0.01em] text-[#191817]"
            >
              Profile &amp; Settings
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings drawer"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Profile Editor Card */}
          <form
            onSubmit={handleSaveProfile}
            className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_4px_16px_rgba(25,24,23,0.04)] space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-medium text-[#191817]">
                {creatorId ? 'Channel Identity' : 'Activate Maker Channel'}
              </h3>
              {!creatorId && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                  <UserCheck className="h-3 w-3 text-[#C84B31]" aria-hidden="true" />
                  <span>Starts at Lv. 1</span>
                </span>
              )}
            </div>

            {saveError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] p-3 text-xs text-[#C84B31]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{saveError}</span>
              </div>
            )}

            {saveSuccess && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3 text-xs text-[#3B6E5C]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{saveSuccess}</span>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="maker-settings-display-name"
                className="block text-xs font-semibold text-[#191817]"
              >
                Display Name *
              </label>
              <input
                id="maker-settings-display-name"
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Kaelen Voss"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/60 px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="maker-settings-handle"
                className="block text-xs font-semibold text-[#191817]"
              >
                Channel @handle *
              </label>
              <div className="flex items-center rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/60 px-3.5 focus-within:border-[#191817] focus-within:bg-white">
                <span className="text-sm font-semibold text-[#191817]">@</span>
                <input
                  id="maker-settings-handle"
                  type="text"
                  required
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  placeholder="nebula_director"
                  className="min-h-[44px] w-full bg-transparent pl-1.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/75 focus:outline-none"
                />
              </div>
              {cleanHandlePreview && (
                <p className="text-[11px] text-[#6E6A63]">
                  Public URL:{' '}
                  <span className="font-semibold text-[#191817]">
                    /creator/{cleanHandlePreview}
                  </span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="maker-settings-bio"
                className="block text-xs font-semibold text-[#191817]"
              >
                Director Bio
              </label>
              <textarea
                id="maker-settings-bio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Directing synthetic sci-fi, archival essays, and anamorphic vignettes..."
                className="w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/60 p-3 text-sm text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 min-w-0">
              <div className="space-y-1.5">
                <label
                  htmlFor="maker-settings-website"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  Website / YouTube URL
                </label>
                <input
                  id="maker-settings-website"
                  type="url"
                  value={websiteOrYoutubeUrl}
                  onChange={(e) => setWebsiteOrYoutubeUrl(e.target.value)}
                  placeholder="https://youtube.com/@..."
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/60 px-3 text-xs text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="maker-settings-x-handle"
                  className="block text-xs font-semibold text-[#191817]"
                >
                  X / Social Handle
                </label>
                <input
                  id="maker-settings-x-handle"
                  type="text"
                  value={xHandle}
                  onChange={(e) => setXHandle(e.target.value)}
                  placeholder="@auteur"
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/60 px-3 text-xs text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="maker-settings-avatar"
                className="block text-xs font-semibold text-[#191817]"
              >
                Avatar Portrait URL
              </label>
              <input
                id="maker-settings-avatar"
                type="url"
                value={avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                placeholder="https://..."
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/60 px-3.5 text-xs text-[#191817] placeholder:text-[#6E6A63]/75 focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>
                {saving
                  ? 'Saving Settings...'
                  : creatorId
                    ? 'Save Channel Settings'
                    : 'Create Maker Channel'}
              </span>
            </button>
          </form>

          {/* Account & Criteria Status Card */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 space-y-3.5">
            <h3 className="font-serif text-lg font-medium text-[#191817]">
              Account &amp; Governance
            </h3>

            <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 p-3 space-y-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                Signed-In Account
              </p>
              <p className="text-xs sm:text-sm font-medium text-[#191817] break-all">
                {userEmail ?? 'Authenticated Member'}
              </p>
            </div>

            {!criteriaEnforced && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 p-3 text-xs text-[#191817]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <p className="leading-relaxed">
                  Testing Phase active: Automated weekly Maker criteria retention is paused
                  while Curators calibrate class levels.
                </p>
              </div>
            )}

            {makerCriteriaExempt && (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-xs font-semibold text-[#3B6E5C]">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Maker Criteria Exempt</span>
              </div>
            )}

            {/* Quick Links */}
            <div className="grid grid-cols-1 gap-2 pt-1 min-w-0">
              {(initialHandle || cleanHandlePreview) && creatorId && (
                <Link
                  href={`/creator/${initialHandle || cleanHandlePreview}`}
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center justify-between rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
                >
                  <span>View Public Channel</span>
                  <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                </Link>
              )}

              <Link
                href="/library"
                onClick={onClose}
                className="inline-flex min-h-[44px] items-center justify-between rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <span className="inline-flex items-center gap-2">
                  <Bookmark className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
                  <span>Open Personal Vault</span>
                </span>
                <ExternalLink className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
              </Link>

              {isCurator && (
                <>
                  <Link
                    href="/curator"
                    onClick={onClose}
                    className="inline-flex min-h-[44px] items-center justify-between rounded-xl border border-[#191817] bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                  >
                    <span className="inline-flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                      <span>Open Curator Console</span>
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/curator/concierge"
                    onClick={onClose}
                    className="inline-flex min-h-[44px] items-center justify-between rounded-xl border border-[#C84B31] bg-[#C84B31] px-4 text-xs font-semibold text-[#FCFBF9] hover:opacity-90 transition-opacity"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      <span>Concierge Show Builder</span>
                    </span>
                    <ExternalLink className="h-3.5 w-3.5 opacity-90" aria-hidden="true" />
                  </Link>
                </>
              )}
            </div>
          </section>

          {/* Collapsed-by-Default Revenue Splits & Weekly Digest Accordion */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-white overflow-hidden">
            <button
              type="button"
              aria-expanded={monetizationOpen}
              aria-controls="maker-monetization-accordion-panel"
              onClick={() => setMonetizationOpen((prev) => !prev)}
              className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#F6F4EF]/70 transition-colors"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Coins className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <span className="font-serif text-base font-medium text-[#191817] truncate">
                  Revenue Splits &amp; Weekly Digest
                </span>
              </span>
              <span className="flex items-center gap-2 shrink-0">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                    canUseMonetization || isCurator
                      ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                      : 'bg-[#ECE9E1] text-[#6E6A63]'
                  }`}
                >
                  {canUseMonetization || isCurator ? 'Manage' : 'Lv. 3+'}
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[#6E6A63] transition-transform duration-200 ${
                    monetizationOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </span>
            </button>

            {monetizationOpen && (
              <div
                id="maker-monetization-accordion-panel"
                className="border-t border-[#E2DFD7] p-4 bg-[#FAF9F6]"
              >
                <MakerAffiliateOverridesCard
                  creatorHandle={initialHandle || cleanHandlePreview || null}
                  canUseMonetization={Boolean(canUseMonetization || isCurator)}
                  makerLevel={makerLevel}
                  isCurator={isCurator}
                />
              </div>
            )}
          </section>

          {/* Sign Out Card */}
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 space-y-3">
            {signOutError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] p-3 text-xs text-[#C84B31]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{signOutError}</span>
              </div>
            )}

            <button
              type="button"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full border border-[#C84B31]/35 bg-[#F9ECE8] px-5 text-xs font-semibold text-[#C84B31] hover:bg-[#F9ECE8]/80 disabled:opacity-60 transition-colors"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{signingOut ? 'Signing Out...' : 'Sign Out of FableForge'}</span>
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
