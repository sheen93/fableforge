'use client';

import { useEffect, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Clapperboard,
  Plus,
  ExternalLink,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  UserCheck,
  Layers,
  Check,
  Award,
  ShieldCheck,
  ArrowRight,
  Lock,
} from 'lucide-react';
import {
  MAKER_LEVELS,
  PROFILE_CLASS_META,
  normalizeCreatorClassState,
  resolveForgeCapabilities,
  type ForgeCapabilities,
} from '@/lib/constants/classes';
import type {
  AspectRatio,
  Creator,
  Episode,
  Series,
  SeriesAspectRatio,
  ShowBible,
} from '@/lib/types/database.types';
import type { ParsedPngMetadata } from '@/lib/comfy-png-parser';
import { sanitizeHandle } from '@/lib/video/providers';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';
import { SeriesFormModal } from '@/components/studio/SeriesFormModal';
import { EpisodeManager } from '@/components/studio/EpisodeManager';
import {
  ShowBibleDrawer,
  type ImportedPngPayload,
} from '@/components/studio/ShowBibleDrawer';

const ForgeProductionWorkbench = dynamic(
  () =>
    import('@/components/studio/forge/ForgeProductionWorkbench').then(
      (m) => m.ForgeProductionWorkbench
    ),
  { ssr: false, loading: () => <WorkbenchSkeleton /> }
);

function WorkbenchSkeleton() {
  return (
    <div
      aria-label="Loading Forge Production OS"
      className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5 animate-pulse"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
        <div className="space-y-2">
          <div className="h-4 w-40 rounded-full bg-[#ECE9E1]" />
          <div className="h-7 w-64 rounded-lg bg-[#ECE9E1]" />
        </div>
        <div className="flex gap-2">
          <div className="h-11 w-36 rounded-full bg-[#ECE9E1]" />
          <div className="h-11 w-40 rounded-full bg-[#ECE9E1]" />
        </div>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div className="h-11 rounded-full bg-[#ECE9E1]" />
        <div className="h-11 rounded-full bg-[#ECE9E1]" />
        <div className="h-11 rounded-full bg-[#ECE9E1]" />
        <div className="h-11 rounded-full bg-[#ECE9E1]" />
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="h-64 rounded-2xl bg-[#F1EFEA]" />
        <div className="lg:col-span-2 h-64 rounded-2xl bg-[#F1EFEA]" />
      </div>
    </div>
  );
}

function resolveSeriesAspectRatio(ratio: SeriesAspectRatio): AspectRatio {
  return ratio === 'mixed' ? '16:9' : ratio;
}

export interface StudioSeriesBundle {
  series: Series;
  episodes: Episode[];
  showBible: ShowBible | null;
}

interface StudioWorkspaceProps {
  initialCreator: Creator | null;
  initialBundles: StudioSeriesBundle[];
  userEmail: string;
  capabilities?: ForgeCapabilities;
  isCurator?: boolean;
  initialLoadError?: string | null;
}

function ApprenticeFastTrackBanner() {
  return (
    <section
      aria-label="Apprentice Fast-Track Open-Canon Bounties"
      className="rounded-2xl border border-[#C84B31]/25 bg-white p-4 sm:p-5 shadow-[0_4px_16px_rgba(25,24,23,0.05)]"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#C84B31]/20 bg-[#F9ECE8] text-[#C84B31]">
            <Award className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="space-y-0.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#C84B31]">
              Open-Canon Fast-Track
            </p>
            <p className="text-xs sm:text-sm font-medium text-[#191817] leading-relaxed">
              Apprentice Fast-Track: Direct a 60s scene in an Open-Canon Bounty to earn
              your Lv. 2 Artisan Maker Badge &amp; unlock Show Bibles
            </p>
          </div>
        </div>
        <Link
          href="/bounties"
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
        >
          <span>Enter Open Bounties</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
}

export function StudioWorkspace({
  initialCreator,
  initialBundles,
  userEmail,
  capabilities,
  isCurator = false,
  initialLoadError = null,
}: StudioWorkspaceProps) {
  const [creator, setCreator] = useState<Creator | null>(initialCreator);
  const [bundles, setBundles] = useState<StudioSeriesBundle[]>(initialBundles);
  const [selectedSeriesId, setSelectedSeriesId] = useState<string | null>(
    initialBundles[0]?.series.id ?? null
  );

  // Onboarding & Profile edit state
  const [editingProfile, setEditingProfile] = useState(false);
  const [handleInput, setHandleInput] = useState(initialCreator?.handle ?? '');
  const [displayNameInput, setDisplayNameInput] = useState(
    initialCreator?.display_name ?? ''
  );
  const [avatarUrlInput, setAvatarUrlInput] = useState(
    initialCreator?.avatar_url ?? ''
  );
  const [bioInput, setBioInput] = useState(initialCreator?.bio ?? '');
  const [xHandleInput, setXHandleInput] = useState(initialCreator?.x_handle ?? '');
  const [ytChannelInput, setYtChannelInput] = useState(
    initialCreator?.youtube_channel_url ?? ''
  );
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSuccess, setProfileSuccess] = useState<string | null>(null);

  // Series modal, inline title, & delete state
  const [seriesModalOpen, setSeriesModalOpen] = useState(false);
  const [editingSeriesTarget, setEditingSeriesTarget] = useState<Series | null>(null);
  const [confirmDeleteSeriesId, setConfirmDeleteSeriesId] = useState<string | null>(
    null
  );
  const [seriesActionError, setSeriesActionError] = useState<string | null>(null);
  const [togglingPublish, setTogglingPublish] = useState(false);

  const resolvedIsCurator = Boolean(isCurator);
  const resolvedCapabilities =
    capabilities && creator === initialCreator
      ? capabilities
      : resolveForgeCapabilities(creator, resolvedIsCurator);
  const normalizedClass = normalizeCreatorClassState(creator);
  const showApprenticeFastTrack =
    !resolvedCapabilities.hasMakerBadge && !resolvedIsCurator;
  const canHostCanonBounties =
    resolvedCapabilities.isStudioBridgeEligible ||
    (resolvedCapabilities.levelNumber ?? 0) >= 4 ||
    resolvedIsCurator;

  const activeBundle =
    bundles.find((b) => b.series.id === selectedSeriesId) ?? bundles[0] ?? null;

  const [inlineTitle, setInlineTitle] = useState(activeBundle?.series.title ?? '');
  const [savingInlineTitle, setSavingInlineTitle] = useState(false);
  const [importedPng, setImportedPng] = useState<ImportedPngPayload | null>(null);
  const [productionOsSeriesId, setProductionOsSeriesId] = useState<string | null>(null);

  useEffect(() => {
    setInlineTitle(activeBundle?.series.title ?? '');
  }, [activeBundle?.series.id, activeBundle?.series.title]);

  const handleSaveCreatorProfile = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setProfileError(null);
    setProfileSuccess(null);

    const method = creator ? 'PATCH' : 'POST';
    setProfileSaving(true);
    try {
      const response = await fetch('/api/studio/creator', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          handle: sanitizeHandle(handleInput),
          display_name: displayNameInput,
          avatar_url: avatarUrlInput || null,
          bio: bioInput || null,
          x_handle: xHandleInput || null,
          youtube_channel_url: ytChannelInput || null,
        }),
      });

      const data = (await response.json()) as { creator?: Creator; error?: string };
      if (!response.ok || !data.creator) {
        setProfileError(data.error ?? 'Unable to save creator profile.');
        return;
      }

      setCreator(data.creator);
      setHandleInput(data.creator.handle);
      setDisplayNameInput(data.creator.display_name);
      setEditingProfile(false);
      setProfileSuccess(
        creator
          ? 'Channel profile updated.'
          : 'Creator Forge activated! Create your first Series or Playlist below.'
      );
    } catch (err) {
      console.error('[StudioWorkspace] profile save failed:', err);
      setProfileError('Network error saving creator profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleTogglePublish = async (series: Series) => {
    if (togglingPublish) return;
    setSeriesActionError(null);
    const nextPublished = !series.is_published;
    setTogglingPublish(true);
    try {
      const response = await fetch(`/api/studio/series/${series.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_published: nextPublished }),
      });

      const data = (await response.json()) as { series?: Series; error?: string };
      if (!response.ok || !data.series) {
        setSeriesActionError(data.error ?? 'Unable to toggle publish state.');
        return;
      }

      setBundles((prev) =>
        prev.map((b) => (b.series.id === series.id ? { ...b, series: data.series! } : b))
      );
    } catch (err) {
      console.error('[StudioWorkspace] publish toggle failed:', err);
      setSeriesActionError('Network error updating publish status.');
    } finally {
      setTogglingPublish(false);
    }
  };

  const handleSaveInlineTitle = async () => {
    if (!activeBundle) return;
    const trimmed = inlineTitle.trim();
    if (!trimmed || trimmed === activeBundle.series.title) return;
    setSeriesActionError(null);
    setSavingInlineTitle(true);
    try {
      const response = await fetch(`/api/studio/series/${activeBundle.series.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: trimmed }),
      });
      const data = (await response.json()) as { series?: Series; error?: string };
      if (!response.ok || !data.series) {
        setSeriesActionError(data.error ?? 'Unable to rename series.');
        setInlineTitle(activeBundle.series.title);
        return;
      }
      setBundles((prev) =>
        prev.map((b) =>
          b.series.id === activeBundle.series.id ? { ...b, series: data.series! } : b
        )
      );
    } catch (err) {
      console.error('[StudioWorkspace] inline title rename failed:', err);
      setSeriesActionError('Network error renaming series.');
    } finally {
      setSavingInlineTitle(false);
    }
  };

  const handleDeleteSeries = async (seriesId: string) => {
    setSeriesActionError(null);
    try {
      const response = await fetch(`/api/studio/series/${seriesId}`, {
        method: 'DELETE',
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setSeriesActionError(data.error ?? 'Unable to delete series.');
        return;
      }

      const remaining = bundles.filter((b) => b.series.id !== seriesId);
      setBundles(remaining);
      setSelectedSeriesId(remaining[0]?.series.id ?? null);
      if (productionOsSeriesId === seriesId) {
        setProductionOsSeriesId(null);
      }
      setConfirmDeleteSeriesId(null);
    } catch (err) {
      console.error('[StudioWorkspace] delete series failed:', err);
      setSeriesActionError('Network error deleting series.');
    }
  };

  const handlePngMetadataImported = (fileName: string, data: ParsedPngMetadata) => {
    setImportedPng({
      nonce: Date.now(),
      fileName,
      data,
    });
  };

  // STEP 1: 10-Second Creator Onboarding
  if (!creator) {
    const cleanPreview = sanitizeHandle(handleInput);
    return (
      <div className="px-4 sm:px-5 md:px-0 py-6">
        <div className="mx-auto max-w-xl space-y-5">
          {showApprenticeFastTrack && <ApprenticeFastTrackBanner />}
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#ECE9E1] px-3 py-1 text-xs font-semibold text-[#191817]">
                <Sparkles className="h-3.5 w-3.5 text-[#C84B31]" />
                10-Second Forge Activation
              </span>
              {resolvedIsCurator && (
                <Link
                  href="/curator"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#191817] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#3B6E5C]" />
                  Curator Console
                </Link>
              )}
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#191817]">
              Activate your @handle to enter Forge
            </h1>
            <p className="text-xs sm:text-sm text-[#6E6A63]">
              Pick your public{' '}
              <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-semibold text-xs text-[#191817]">
                @handle
              </code>{' '}
              to launch your Creator Forge channel as a Maker Lv. 1 Apprentice and publish
              serialized AI cinema, anthology playlists, or starter reels.
            </p>
          </div>

          {profileError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#C84B31]/8 p-3.5 text-xs text-[#C84B31]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{profileError}</span>
            </div>
          )}

          <form onSubmit={handleSaveCreatorProfile} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="onboard-handle"
                className="block text-xs font-medium text-[#6E6A63]"
              >
                Channel Handle * (lowercase letters, numbers, underscores)
              </label>
              <div className="flex items-center rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3.5 focus-within:border-[#191817] focus-within:bg-white">
                <span className="text-sm font-semibold text-[#191817]">@</span>
                <input
                  id="onboard-handle"
                  type="text"
                  required
                  value={handleInput}
                  onChange={(e) => setHandleInput(e.target.value)}
                  placeholder="nebula_director"
                  className="min-h-[44px] w-full bg-transparent pl-1.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:outline-none"
                />
              </div>
              {cleanPreview && (
                <p className="text-[11px] text-[#6E6A63]">
                  Channel URL:{' '}
                  <code className="font-medium text-[#191817]">/creator/{cleanPreview}</code>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="onboard-name"
                className="block text-xs font-medium text-[#6E6A63]"
              >
                Display Name *
              </label>
              <input
                id="onboard-name"
                type="text"
                required
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder="Aria Chen"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="onboard-avatar"
                className="block text-xs font-medium text-[#6E6A63]"
              >
                Optional Avatar Image URL
              </label>
              <input
                id="onboard-avatar"
                type="url"
                value={avatarUrlInput}
                onChange={(e) => setAvatarUrlInput(e.target.value)}
                placeholder="https://..."
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="onboard-bio" className="block text-xs font-medium text-[#6E6A63]">
                Optional Channel Bio
              </label>
              <textarea
                id="onboard-bio"
                rows={2}
                value={bioInput}
                onChange={(e) => setBioInput(e.target.value)}
                placeholder="Directing synthetic sci-fi and archival worldbuilding..."
                className="w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 p-3 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={profileSaving}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-6 text-sm font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
            >
              <UserCheck className="h-4 w-4" />
              {profileSaving ? 'Activating Forge...' : 'Activate Creator Forge'}
            </button>
          </form>
          </div>
        </div>
      </div>
    );
  }

  const initials = creator.display_name.slice(0, 2).toUpperCase();
  const titleIsDirty =
    Boolean(activeBundle) &&
    inlineTitle.trim().length >= 2 &&
    inlineTitle.trim() !== activeBundle?.series.title;
  const currentClassSummary =
    normalizedClass.profile_class === 'maker'
      ? `Maker Lv. ${normalizedClass.maker_level} · ${MAKER_LEVELS[normalizedClass.maker_level].title} — Beginner Forge is active.`
      : `${PROFILE_CLASS_META[normalizedClass.profile_class].label} — Beginner Forge is active.`;

  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6">
      {/* Compact Forge Header */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] font-serif text-sm font-medium text-[#191817]">
              <SafeImage
                src={creator.avatar_url}
                alt={creator.display_name}
                className="h-full w-full object-cover"
                fallback={<span>{initials}</span>}
              />
            </span>
            <div className="min-w-0 space-y-1">
              <h1 className="font-serif text-[28px] sm:text-4xl font-medium tracking-[-0.02em] text-[#191817] leading-tight">
                Creator Forge
              </h1>
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6A63]">
                <span className="font-medium text-[#191817] tabular-nums">@{creator.handle}</span>
                <ClassBadgePill creator={creator} isCurator={resolvedIsCurator} size="sm" />
                {activeBundle && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`inline-flex items-center gap-1.5 font-medium ${
                        activeBundle.series.is_published
                          ? 'text-[#3B6E5C]'
                          : 'text-[#6E6A63]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`h-1.5 w-1.5 rounded-full ${
                          activeBundle.series.is_published
                            ? 'bg-[#3B6E5C]'
                            : 'bg-[#6E6A63]'
                        }`}
                      />
                      {activeBundle.series.is_published ? 'Live in Feed' : 'Draft'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeBundle && (
              <button
                type="button"
                disabled={togglingPublish}
                onClick={() => handleTogglePublish(activeBundle.series)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
              >
                {activeBundle.series.is_published ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    Unpublish
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    Publish
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setEditingSeriesTarget(null);
                setSeriesModalOpen(true);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              New Series
            </button>

            <button
              type="button"
              onClick={() => setEditingProfile((prev) => !prev)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <Pencil className="h-3.5 w-3.5" />
              {editingProfile ? 'Close Channel' : 'Edit Channel'}
            </button>

            {resolvedIsCurator && (
              <Link
                href="/curator"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#191817] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-[#3B6E5C]" />
                Curator Console
              </Link>
            )}
          </div>
        </div>

        {initialLoadError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#C84B31]/8 p-3.5 text-xs text-[#C84B31]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{initialLoadError}</span>
          </div>
        )}

        {profileSuccess && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3 text-xs text-[#3B6E5C]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{profileSuccess}</span>
          </div>
        )}

        {editingProfile && (
          <form
            onSubmit={handleSaveCreatorProfile}
            className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_4px_16px_rgba(25,24,23,0.05)] space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="font-serif text-base font-medium text-[#191817]">
                Channel Profile · {userEmail}
              </p>
              <Link
                href={`/creator/${creator.handle}`}
                className="inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-[#6E6A63] hover:text-[#191817]"
              >
                View Channel
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>

            {profileError && (
              <p className="text-xs text-[#C84B31]" role="alert">
                {profileError}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder="Display Name"
                className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-xs text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
              <input
                type="text"
                required
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value)}
                placeholder="Handle"
                className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-xs tabular-nums text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
              <input
                type="url"
                value={avatarUrlInput}
                onChange={(e) => setAvatarUrlInput(e.target.value)}
                placeholder="Avatar Image URL (https://...)"
                className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-xs text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={xHandleInput}
                onChange={(e) => setXHandleInput(e.target.value)}
                placeholder="X handle (e.g. @auteur)"
                className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-xs text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
              <input
                type="url"
                value={ytChannelInput}
                onChange={(e) => setYtChannelInput(e.target.value)}
                placeholder="YouTube Channel URL (https://youtube.com/...)"
                className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-xs text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <textarea
              rows={2}
              value={bioInput}
              onChange={(e) => setBioInput(e.target.value)}
              placeholder="Channel bio..."
              className="w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 p-3 text-xs text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={profileSaving}
                className="min-h-[44px] rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
              >
                {profileSaving ? 'Saving...' : 'Save Channel Profile'}
              </button>
            </div>
          </form>
        )}
      </header>

      {showApprenticeFastTrack && <ApprenticeFastTrackBanner />}

      {/* Series Selector + Workspace */}
      {bundles.length === 0 ? (
        <section className="rounded-2xl border border-[#E2DFD7] bg-white p-8 sm:p-10 text-center shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
            <Clapperboard className="h-5 w-5" />
          </span>
          <div className="space-y-1.5">
            <h2 className="font-serif text-xl font-medium text-[#191817]">
              Create your first Series or Playlist
            </h2>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-[#6E6A63]">
              Organize your YouTube or Vimeo shorts into an episodic series or anthology playlist
              with multi-aspect-ratio sequential playback in Beginner Forge.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingSeriesTarget(null);
              setSeriesModalOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            Create First Series
          </button>
        </section>
      ) : (
        <div className="space-y-6">
          {/* Horizontal Series Switcher */}
          <div className="-mx-4 px-4 sm:-mx-5 sm:px-5 md:mx-0 md:px-0 flex items-center gap-2.5 overflow-x-auto no-scrollbar pb-1">
            {bundles.map((bundle) => {
              const selected = activeBundle?.series.id === bundle.series.id;
              return (
                <button
                  key={bundle.series.id}
                  type="button"
                  onClick={() => {
                    setSelectedSeriesId(bundle.series.id);
                    setConfirmDeleteSeriesId(null);
                    setSeriesActionError(null);
                  }}
                  className={`flex min-h-[50px] shrink-0 items-center gap-2.5 rounded-2xl border px-4 py-2 text-left transition-colors ${
                    selected
                      ? 'border-[#191817] bg-white text-[#191817] shadow-[0_2px_10px_rgba(25,24,23,0.06)]'
                      : 'border-[#E2DFD7] bg-[#ECE9E1]/65 text-[#6E6A63] hover:text-[#191817]'
                  }`}
                >
                  <Layers className="h-4 w-4 shrink-0 text-[#191817]" />
                  <div>
                    <span className="block text-xs font-semibold text-[#191817]">
                      {bundle.series.title}
                    </span>
                    <span className="block text-[11px] font-medium text-[#6E6A63] tabular-nums">
                      {bundle.episodes.length} eps ·{' '}
                      {bundle.series.is_published ? 'Published' : 'Draft'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {activeBundle && (
            <div className="space-y-6">
              {seriesActionError && (
                <div
                  role="alert"
                  className="rounded-xl border border-[#C84B31]/30 bg-[#C84B31]/8 p-3 text-xs text-[#C84B31]"
                >
                  {seriesActionError}
                </div>
              )}

              {productionOsSeriesId === activeBundle.series.id ? (
                <ForgeProductionWorkbench
                  key={`workbench-${activeBundle.series.id}`}
                  seriesId={activeBundle.series.id}
                  seriesSlug={activeBundle.series.slug}
                  seriesTitle={activeBundle.series.title}
                  defaultAspectRatio={resolveSeriesAspectRatio(
                    activeBundle.series.primary_aspect_ratio
                  )}
                  creatorName={creator.display_name}
                  creatorHandle={creator.handle}
                  initialShowBible={activeBundle.showBible}
                  capabilities={resolvedCapabilities}
                  isCurator={resolvedIsCurator}
                  onClose={() => setProductionOsSeriesId(null)}
                  onShowBibleCompiled={(updatedBible, uscoVerified) =>
                    setBundles((prev) =>
                      prev.map((b) =>
                        b.series.id === activeBundle.series.id
                          ? {
                              ...b,
                              showBible: updatedBible,
                              series: {
                                ...b.series,
                                usco_human_authorship_verified: uscoVerified,
                              },
                            }
                          : b
                      )
                    )
                  }
                />
              ) : (
                <>
              {/* Active Series Title + Secondary Controls */}
              <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_4px_16px_rgba(25,24,23,0.05)] space-y-4">
                <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#E2DFD7] pb-4">
                  <div className="flex-1 min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#191817]">
                        {activeBundle.series.format_type}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                          activeBundle.series.is_published
                            ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'bg-[#ECE9E1] text-[#6E6A63]'
                        }`}
                      >
                        {activeBundle.series.is_published ? 'Live in Feed' : 'Private Draft'}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="flex-1 min-w-0 block">
                        <span className="sr-only">Series Title</span>
                        <input
                          type="text"
                          value={inlineTitle}
                          onChange={(e) => setInlineTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              void handleSaveInlineTitle();
                            }
                          }}
                          className="w-full bg-transparent font-serif text-xl sm:text-2xl font-medium tracking-[-0.01em] text-[#191817] focus:outline-none border-b border-transparent focus:border-[#191817] pb-0.5"
                        />
                      </label>
                      {titleIsDirty && (
                        <button
                          type="button"
                          disabled={savingInlineTitle}
                          onClick={handleSaveInlineTitle}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] shrink-0"
                        >
                          <Check className="h-3.5 w-3.5" />
                          {savingInlineTitle ? 'Saving' : 'Save Title'}
                        </button>
                      )}
                    </div>

                    <p className="text-xs text-[#6E6A63] max-w-2xl">
                      {activeBundle.series.logline}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setProductionOsSeriesId(activeBundle.series.id)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity shadow-sm"
                    >
                      <Clapperboard className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                      <span>Production OS (Arc · World · Shots)</span>
                    </button>

                    <Link
                      href={`/series/${activeBundle.series.slug}`}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                    >
                      Watch Theater
                      <ExternalLink className="h-3.5 w-3.5" />
                    </Link>

                    {resolvedCapabilities.canUseAdvancedForge && (
                      <Link
                        href={`/series/${activeBundle.series.slug}/certificate`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 text-xs font-semibold text-[#3B6E5C] hover:bg-[#DCE9E2]"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" />
                        USCO SHA-256
                      </Link>
                    )}

                    {canHostCanonBounties && activeBundle.series.is_published && (
                      <Link
                        href={`/bounties?hostSeries=${encodeURIComponent(activeBundle.series.slug)}`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8] px-4 text-xs font-semibold text-[#C84B31] hover:bg-[#C84B31]/15 transition-colors"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Open Canon Bounty</span>
                      </Link>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setEditingSeriesTarget(activeBundle.series);
                        setSeriesModalOpen(true);
                      }}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit Series
                    </button>

                    {confirmDeleteSeriesId === activeBundle.series.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDeleteSeries(activeBundle.series.id)}
                          className="min-h-[44px] rounded-full bg-[#C84B31] px-4 text-xs font-semibold text-[#FCFBF9]"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteSeriesId(null)}
                          className="min-h-[44px] rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs text-[#6E6A63]"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSeriesId(activeBundle.series.id)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-medium text-[#C84B31] hover:bg-[#C84B31]/8"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                {/* Smart Intake Dropzone + Episode Filmstrip Sorter */}
                <EpisodeManager
                  key={`ep-${activeBundle.series.id}`}
                  seriesId={activeBundle.series.id}
                  defaultAspectRatio={activeBundle.series.primary_aspect_ratio}
                  episodes={activeBundle.episodes}
                  canUseAdvancedForge={resolvedCapabilities.canUseAdvancedForge}
                  onPngMetadataImported={handlePngMetadataImported}
                  onEpisodesChange={(nextEps) =>
                    setBundles((prev) =>
                      prev.map((b) =>
                        b.series.id === activeBundle.series.id
                          ? { ...b, episodes: nextEps }
                          : b
                      )
                    )
                  }
                />
              </div>

              {/* Advanced Forge: Show Bible Drawer (Lv. 2+ Badged Makers & Curators) or Progression Card */}
              {resolvedCapabilities.canUseAdvancedForge ? (
                <ShowBibleDrawer
                  key={`bible-${activeBundle.series.id}`}
                  seriesId={activeBundle.series.id}
                  seriesSlug={activeBundle.series.slug}
                  initialShowBible={activeBundle.showBible}
                  importedPng={importedPng}
                  onSaved={(updatedBible, uscoVerified) =>
                    setBundles((prev) =>
                      prev.map((b) =>
                        b.series.id === activeBundle.series.id
                          ? {
                              ...b,
                              showBible: updatedBible,
                              series: {
                                ...b.series,
                                usco_human_authorship_verified: uscoVerified,
                              },
                            }
                          : b
                      )
                    )
                  }
                />
              ) : (
                <section
                  aria-label="Advanced Forge Progression"
                  className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_4px_16px_rgba(25,24,23,0.04)] space-y-5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DCD9D0] bg-[#ECE9E1] px-3 py-1 text-[11px] font-semibold text-[#191817]">
                          <Lock className="h-3.5 w-3.5 text-[#C84B31]" />
                          Maker Badge Feature — Lv. 2 Artisan
                        </span>
                        <ClassBadgePill
                          creator={creator}
                          isCurator={resolvedIsCurator}
                          size="sm"
                        />
                      </div>
                      <h2 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
                        Unlock Advanced Forge &amp; Show Bible Provenance
                      </h2>
                      <p className="text-xs sm:text-sm text-[#6E6A63] max-w-2xl">
                        {currentClassSummary} Earn your{' '}
                        <span className="font-semibold text-[#191817]">
                          Maker Level 2 (Artisan) Badge
                        </span>{' '}
                        to unlock technical Show Bibles and cryptographic authorship dossiers.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      {
                        title: '5-Module Show Bible',
                        desc: 'Document AI tool stack, character consistency seeds, shot prompt ledger, world lore, and timeline rules.',
                      },
                      {
                        title: 'ComfyUI PNG Metadata Parser',
                        desc: 'Drop workflow .png frames directly into Forge to extract prompts, seeds, samplers, and CFG in seconds.',
                      },
                      {
                        title: 'USCO SHA-256 Dossiers',
                        desc: 'Generate printable Human Authorship certificates and embeddable headless SVG provenance badges.',
                      },
                      {
                        title: 'Lv. 3+ Workflow Packs & Affiliates',
                        desc: 'Progress to Lv. 3 Director to unlock Workflow Packs, Courses, Custom Affiliate Overrides, and Tip Jar.',
                      },
                    ].map((feature) => (
                      <div
                        key={feature.title}
                        className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-1"
                      >
                        <p className="flex items-center gap-1.5 text-xs font-semibold text-[#191817]">
                          <Award className="h-3.5 w-3.5 text-[#3B6E5C] shrink-0" />
                          <span>{feature.title}</span>
                        </p>
                        <p className="text-[11px] leading-relaxed text-[#6E6A63]">
                          {feature.desc}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <p className="text-[11px] text-[#6E6A63]">
                      Beginner Forge remains unlocked: add series, paste YouTube/Vimeo links,
                      reorder filmstrips, and publish anytime.
                    </p>
                    <Link
                      href="/maker"
                      className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                    >
                      <span>View Maker Progression Ladder</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </section>
              )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {seriesModalOpen && (
        <SeriesFormModal
          existingSeries={editingSeriesTarget}
          onClose={() => {
            setSeriesModalOpen(false);
            setEditingSeriesTarget(null);
          }}
          onSaved={(savedSeries, isNew) => {
            if (isNew) {
              const newBundle: StudioSeriesBundle = {
                series: savedSeries,
                episodes: [],
                showBible: null,
              };
              setBundles((prev) => [newBundle, ...prev]);
              setSelectedSeriesId(savedSeries.id);
            } else {
              setBundles((prev) =>
                prev.map((b) =>
                  b.series.id === savedSeries.id ? { ...b, series: savedSeries } : b
                )
              );
            }
            setSeriesModalOpen(false);
            setEditingSeriesTarget(null);
          }}
        />
      )}
    </div>
  );
}
