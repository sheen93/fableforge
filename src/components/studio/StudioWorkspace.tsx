'use client';

import { useState, type FormEvent } from 'react';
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
} from 'lucide-react';
import type {
  Creator,
  Episode,
  Series,
  ShowBible,
} from '@/lib/types/database.types';
import { sanitizeHandle } from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';
import { SeriesFormModal } from '@/components/studio/SeriesFormModal';
import { EpisodeManager } from '@/components/studio/EpisodeManager';
import { ShowBibleDrawer } from '@/components/studio/ShowBibleDrawer';

export interface StudioSeriesBundle {
  series: Series;
  episodes: Episode[];
  showBible: ShowBible | null;
}

interface StudioWorkspaceProps {
  initialCreator: Creator | null;
  initialBundles: StudioSeriesBundle[];
  userEmail: string;
}

export function StudioWorkspace({
  initialCreator,
  initialBundles,
  userEmail,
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

  // Series modal & delete state
  const [seriesModalOpen, setSeriesModalOpen] = useState(false);
  const [editingSeriesTarget, setEditingSeriesTarget] = useState<Series | null>(null);
  const [confirmDeleteSeriesId, setConfirmDeleteSeriesId] = useState<string | null>(
    null
  );
  const [seriesActionError, setSeriesActionError] = useState<string | null>(null);

  const activeBundle =
    bundles.find((b) => b.series.id === selectedSeriesId) ?? bundles[0] ?? null;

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
        creator ? 'Channel profile updated.' : 'Creator channel activated! Create your first series below.'
      );
    } catch (err) {
      console.error('[StudioWorkspace] profile save failed:', err);
      setProfileError('Network error saving creator profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleTogglePublish = async (series: Series) => {
    setSeriesActionError(null);
    const nextPublished = !series.is_published;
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
      setConfirmDeleteSeriesId(null);
    } catch (err) {
      console.error('[StudioWorkspace] delete series failed:', err);
      setSeriesActionError('Network error deleting series.');
    }
  };

  // STEP 1: 10-Second Creator Onboarding
  if (!creator) {
    const cleanPreview = sanitizeHandle(handleInput);
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-[#1E2433] bg-[#12151E] p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="space-y-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#F59E0B]/30 bg-[#F59E0B]/15 px-3 py-1 text-xs font-semibold text-[#F59E0B]">
            <Sparkles className="h-3.5 w-3.5" />
            10-Second Channel Activation
          </span>
          <h1 className="text-2xl font-bold text-[#F8FAFC]">
            Claim your FableForge Creator Studio
          </h1>
          <p className="text-xs sm:text-sm text-[#94A3B8]">
            Pick your public <code className="text-[#F59E0B]">@handle</code> to launch your
            YouTube-style channel and publish serialized AI shows or anthology playlists.
          </p>
        </div>

        {profileError && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3.5 text-xs text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
            <span>{profileError}</span>
          </div>
        )}

        <form onSubmit={handleSaveCreatorProfile} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="onboard-handle" className="block text-xs font-medium text-[#94A3B8]">
              Channel Handle * (lowercase letters, numbers, underscores)
            </label>
            <div className="flex items-center rounded-xl border border-[#1E2433] bg-[#090A0F] px-3.5 focus-within:border-[#F59E0B]">
              <span className="text-sm font-bold text-[#F59E0B]">@</span>
              <input
                id="onboard-handle"
                type="text"
                required
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value)}
                placeholder="nebula_director"
                className="min-h-11 w-full bg-transparent pl-1.5 text-sm text-[#F8FAFC] focus:outline-none"
              />
            </div>
            {cleanPreview && (
              <p className="text-[11px] text-[#94A3B8]">
                Channel URL: <code className="text-[#F59E0B]">/creator/{cleanPreview}</code>
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="onboard-name" className="block text-xs font-medium text-[#94A3B8]">
              Display Name *
            </label>
            <input
              id="onboard-name"
              type="text"
              required
              value={displayNameInput}
              onChange={(e) => setDisplayNameInput(e.target.value)}
              placeholder="Aria Chen"
              className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3.5 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="onboard-avatar" className="block text-xs font-medium text-[#94A3B8]">
              Optional Avatar Image URL
            </label>
            <input
              id="onboard-avatar"
              type="url"
              value={avatarUrlInput}
              onChange={(e) => setAvatarUrlInput(e.target.value)}
              placeholder="https://..."
              className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3.5 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="onboard-bio" className="block text-xs font-medium text-[#94A3B8]">
              Optional Channel Bio
            </label>
            <textarea
              id="onboard-bio"
              rows={2}
              value={bioInput}
              onChange={(e) => setBioInput(e.target.value)}
              placeholder="Directing synthetic sci-fi and archival worldbuilding..."
              className="w-full rounded-xl border border-[#1E2433] bg-[#090A0F] p-3 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={profileSaving}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#F59E0B] px-5 text-sm font-bold text-[#090A0F] hover:bg-[#F59E0B]/90 disabled:opacity-50"
          >
            <UserCheck className="h-4 w-4" />
            {profileSaving ? 'Activating Channel...' : 'Activate Creator Studio'}
          </button>
        </form>
      </div>
    );
  }

  const initials = creator.display_name.slice(0, 2).toUpperCase();

  return (
    <div className="space-y-6">
      {/* Creator Header Bar */}
      <section className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-4 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#F59E0B]/40 bg-[#161B26] text-base font-bold text-[#F59E0B]">
              <SafeImage
                src={creator.avatar_url}
                alt={creator.display_name}
                className="h-full w-full object-cover"
                fallback={<span>{initials}</span>}
              />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-xl sm:text-2xl font-bold text-[#F8FAFC]">
                  Creator Studio
                </h1>
                <span className="rounded-full border border-[#10B981]/30 bg-[#10B981]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#10B981]">
                  @{creator.handle}
                </span>
              </div>
              <p className="truncate text-xs text-[#94A3B8]">
                {creator.display_name} • {userEmail}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/creator/${creator.handle}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#1E2433] bg-[#161B26] px-3.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]/50"
            >
              View Channel
              <ExternalLink className="h-3.5 w-3.5 text-[#F59E0B]" />
            </Link>
            <button
              type="button"
              onClick={() => setEditingProfile((prev) => !prev)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#1E2433] bg-[#161B26] px-3.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]/50"
            >
              <Pencil className="h-3.5 w-3.5" />
              {editingProfile ? 'Close Profile' : 'Edit Channel'}
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingSeriesTarget(null);
                setSeriesModalOpen(true);
              }}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F] hover:bg-[#F59E0B]/90"
            >
              <Plus className="h-4 w-4" />
              New Series / Playlist
            </button>
          </div>
        </div>

        {profileSuccess && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 p-3 text-xs text-[#10B981]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{profileSuccess}</span>
          </div>
        )}

        {editingProfile && (
          <form
            onSubmit={handleSaveCreatorProfile}
            className="border-t border-[#1E2433] pt-4 space-y-3"
          >
            {profileError && (
              <p className="text-xs text-red-300" role="alert">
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
                className="min-h-11 rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
              />
              <input
                type="text"
                required
                value={handleInput}
                onChange={(e) => setHandleInput(e.target.value)}
                placeholder="Handle"
                className="min-h-11 rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 font-mono text-xs text-[#F59E0B]"
              />
              <input
                type="url"
                value={avatarUrlInput}
                onChange={(e) => setAvatarUrlInput(e.target.value)}
                placeholder="Avatar Image URL (https://...)"
                className="min-h-11 rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={xHandleInput}
                onChange={(e) => setXHandleInput(e.target.value)}
                placeholder="X handle (e.g. @auteur)"
                className="min-h-11 rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
              />
              <input
                type="url"
                value={ytChannelInput}
                onChange={(e) => setYtChannelInput(e.target.value)}
                placeholder="YouTube Channel URL (https://youtube.com/...)"
                className="min-h-11 rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
              />
            </div>

            <textarea
              rows={2}
              value={bioInput}
              onChange={(e) => setBioInput(e.target.value)}
              placeholder="Channel bio..."
              className="w-full rounded-xl border border-[#1E2433] bg-[#090A0F] p-3 text-xs text-[#F8FAFC]"
            />

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={profileSaving}
                className="min-h-11 rounded-xl bg-[#F59E0B] px-5 text-xs font-bold text-[#090A0F] disabled:opacity-50"
              >
                {profileSaving ? 'Saving...' : 'Save Channel Profile'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Series Selector + Workspace */}
      {bundles.length === 0 ? (
        <section className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-10 text-center space-y-4">
          <Clapperboard className="mx-auto h-10 w-10 text-[#F59E0B]" />
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[#F8FAFC]">
              Create your first Series or Playlist
            </h2>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-[#94A3B8]">
              Organize your YouTube or Vimeo shorts into an episodic series or anthology playlist
              with multi-aspect-ratio sequential playback.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingSeriesTarget(null);
              setSeriesModalOpen(true);
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-5 text-xs font-bold text-[#090A0F]"
          >
            <Plus className="h-4 w-4" />
            Create First Series
          </button>
        </section>
      ) : (
        <div className="space-y-5">
          {/* Horizontal Series Switcher */}
          <div className="no-scrollbar flex items-center gap-2.5 overflow-x-auto pb-1">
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
                  className={`flex min-h-12 shrink-0 items-center gap-2.5 rounded-2xl border px-4 py-2 text-left transition ${
                    selected
                      ? 'border-[#F59E0B] bg-[#161B26] text-[#F8FAFC]'
                      : 'border-[#1E2433] bg-[#12151E] text-[#94A3B8] hover:text-[#F8FAFC]'
                  }`}
                >
                  <Layers className="h-4 w-4 text-[#F59E0B]" />
                  <div>
                    <span className="block text-xs font-bold">{bundle.series.title}</span>
                    <span className="block text-[10px] text-[#94A3B8]">
                      {bundle.episodes.length} eps •{' '}
                      {bundle.series.is_published ? 'Published' : 'Draft'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {activeBundle && (
            <section className="rounded-2xl border border-[#1E2433] bg-[#12151E] p-4 sm:p-6 space-y-6">
              {seriesActionError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200"
                >
                  {seriesActionError}
                </div>
              )}

              {/* Active Series Control Header */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#1E2433] pb-5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-[#1E2433] bg-[#090A0F] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#F59E0B]">
                      {activeBundle.series.format_type}
                    </span>
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                        activeBundle.series.is_published
                          ? 'bg-[#10B981]/15 text-[#10B981]'
                          : 'bg-slate-500/20 text-[#94A3B8]'
                      }`}
                    >
                      {activeBundle.series.is_published ? 'Live in Feed' : 'Private Draft'}
                    </span>
                  </div>
                  <h2 className="text-xl font-bold text-[#F8FAFC]">
                    {activeBundle.series.title}
                  </h2>
                  <p className="text-xs text-[#94A3B8] max-w-2xl">
                    {activeBundle.series.logline}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/series/${activeBundle.series.slug}`}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#1E2433] bg-[#161B26] px-3.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]/50"
                  >
                    Watch Theater
                    <ExternalLink className="h-3.5 w-3.5 text-[#F59E0B]" />
                  </Link>

                  <button
                    type="button"
                    onClick={() => handleTogglePublish(activeBundle.series)}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#1E2433] bg-[#161B26] px-3.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]/50"
                  >
                    {activeBundle.series.is_published ? (
                      <>
                        <EyeOff className="h-3.5 w-3.5 text-[#94A3B8]" />
                        Unpublish
                      </>
                    ) : (
                      <>
                        <Eye className="h-3.5 w-3.5 text-[#10B981]" />
                        Publish Now
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setEditingSeriesTarget(activeBundle.series);
                      setSeriesModalOpen(true);
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#1E2433] bg-[#161B26] px-3.5 text-xs font-semibold text-[#F8FAFC] hover:border-[#F59E0B]/50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit Series
                  </button>

                  {confirmDeleteSeriesId === activeBundle.series.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDeleteSeries(activeBundle.series.id)}
                        className="min-h-11 rounded-xl bg-red-500 px-3.5 text-xs font-bold text-white"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSeriesId(null)}
                        className="min-h-11 rounded-xl border border-[#1E2433] px-3 text-xs text-[#94A3B8]"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteSeriesId(activeBundle.series.id)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 text-xs font-semibold text-red-300 hover:bg-red-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )}
                </div>
              </div>

              {/* Episode Uploader & Sorter */}
              <EpisodeManager
                key={`ep-${activeBundle.series.id}`}
                seriesId={activeBundle.series.id}
                defaultAspectRatio={activeBundle.series.primary_aspect_ratio}
                episodes={activeBundle.episodes}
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

              {/* Optional Collapsible Show Bible & AI Stack */}
              <ShowBibleDrawer
                key={`bible-${activeBundle.series.id}`}
                seriesId={activeBundle.series.id}
                initialShowBible={activeBundle.showBible}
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
            </section>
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
