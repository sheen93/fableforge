'use client';

import { useState, type FormEvent } from 'react';
import {
  Plus,
  ArrowUp,
  ArrowDown,
  Pencil,
  Trash2,
  Film,
  CheckCircle2,
  AlertCircle,
  ListPlus,
  Save,
  X,
} from 'lucide-react';
import type { AspectRatio, Episode } from '@/lib/types/database.types';
import {
  formatDuration,
  getEpisodeThumbnailUrl,
  parseVideoUrl,
} from '@/lib/video/providers';
import { SafeImage } from '@/components/ui/SafeImage';

interface EpisodeManagerProps {
  seriesId: string;
  defaultAspectRatio: string;
  episodes: Episode[];
  onEpisodesChange: (episodes: Episode[]) => void;
}

const EPISODE_RATIOS: AspectRatio[] = ['16:9', '2.35:1', '9:16', '4:3', '1:1'];

export function EpisodeManager({
  seriesId,
  defaultAspectRatio,
  episodes,
  onEpisodesChange,
}: EpisodeManagerProps) {
  const initialRatio: AspectRatio =
    EPISODE_RATIOS.includes(defaultAspectRatio as AspectRatio)
      ? (defaultAspectRatio as AspectRatio)
      : '16:9';

  const [uploadMode, setUploadMode] = useState<'single' | 'batch'>('single');
  const [singleUrl, setSingleUrl] = useState('');
  const [singleTitle, setSingleTitle] = useState('');
  const [singleSummary, setSingleSummary] = useState('');
  const [singleRatio, setSingleRatio] = useState<AspectRatio>(initialRatio);
  const [singleDuration, setSingleDuration] = useState('120');

  const [batchText, setBatchText] = useState('');
  const [batchRatio, setBatchRatio] = useState<AspectRatio>(initialRatio);

  const [submitting, setSubmitting] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Edit episode inline state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editRatio, setEditRatio] = useState<AspectRatio>('16:9');
  const [editDuration, setEditDuration] = useState('120');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const parsedSingle = singleUrl.trim() ? parseVideoUrl(singleUrl) : null;

  const handleSingleUrlChange = (val: string) => {
    setSingleUrl(val);
    const parsed = parseVideoUrl(val);
    if (parsed?.suggestedAspectRatio) {
      setSingleRatio(parsed.suggestedAspectRatio);
    }
  };

  const handleAddSingle = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!parsedSingle) {
      setErrorMsg('Paste a valid YouTube (watch, youtu.be, shorts) or Vimeo URL.');
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/studio/episodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          seasonNumber: 1,
          episodes: [
            {
              url: singleUrl.trim(),
              title: singleTitle.trim() || undefined,
              summary: singleSummary.trim() || undefined,
              aspect_ratio: singleRatio,
              duration_seconds: Number.parseInt(singleDuration, 10) || 120,
            },
          ],
        }),
      });

      const data = (await response.json()) as { episodes?: Episode[]; error?: string };
      if (!response.ok || !data.episodes) {
        setErrorMsg(data.error ?? 'Failed to add episode.');
        return;
      }

      onEpisodesChange([...episodes, ...data.episodes]);
      setSingleUrl('');
      setSingleTitle('');
      setSingleSummary('');
      setSuccessMsg('Episode added to playlist!');
    } catch (err) {
      console.error('[EpisodeManager] single add failed:', err);
      setErrorMsg('Network error adding episode.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddBatch = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    const lines = batchText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      setErrorMsg('Paste at least one YouTube or Vimeo URL (one per line).');
      return;
    }

    const payloadItems = lines.map((line) => {
      const [rawUrl, rawTitle] = line.split('|').map((part) => part.trim());
      const parsed = parseVideoUrl(rawUrl ?? '');
      return {
        url: rawUrl ?? '',
        title: rawTitle || undefined,
        aspect_ratio: parsed?.suggestedAspectRatio ?? batchRatio,
      };
    });

    setSubmitting(true);
    try {
      const response = await fetch('/api/studio/episodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          seasonNumber: 1,
          episodes: payloadItems,
        }),
      });

      const data = (await response.json()) as { episodes?: Episode[]; error?: string };
      if (!response.ok || !data.episodes) {
        setErrorMsg(data.error ?? 'Batch upload failed.');
        return;
      }

      onEpisodesChange([...episodes, ...data.episodes]);
      setBatchText('');
      setSuccessMsg(`Added ${data.episodes.length} episodes to your playlist!`);
    } catch (err) {
      console.error('[EpisodeManager] batch add failed:', err);
      setErrorMsg('Network error during batch upload.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= episodes.length || reordering) return;

    setErrorMsg(null);
    setSuccessMsg(null);

    const nextOrder = [...episodes];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIndex, 0, moved);

    const optimistic = nextOrder.map((ep, idx) => ({
      ...ep,
      episode_number: idx + 1,
    }));
    onEpisodesChange(optimistic);
    setReordering(true);

    try {
      const response = await fetch('/api/studio/episodes/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seriesId,
          seasonNumber: 1,
          orderedEpisodeIds: optimistic.map((ep) => ep.id),
        }),
      });

      const data = (await response.json()) as { episodes?: Episode[]; error?: string };
      if (!response.ok) {
        onEpisodesChange(episodes);
        setErrorMsg(data.error ?? 'Unable to reorder episodes.');
        return;
      }
      if (data.episodes) {
        onEpisodesChange(data.episodes);
      }
    } catch (err) {
      console.error('[EpisodeManager] reorder failed:', err);
      onEpisodesChange(episodes);
      setErrorMsg('Network error reordering episodes.');
    } finally {
      setReordering(false);
    }
  };

  const startEditing = (ep: Episode) => {
    setEditingId(ep.id);
    setEditTitle(ep.title);
    setEditSummary(ep.summary ?? '');
    setEditUrl('');
    setEditRatio(ep.aspect_ratio);
    setEditDuration(String(ep.duration_seconds));
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleSaveEdit = async (episodeId: string) => {
    setErrorMsg(null);
    setSavingEdit(true);
    try {
      const response = await fetch(`/api/studio/episodes/${episodeId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle,
          summary: editSummary,
          url: editUrl.trim() || undefined,
          aspect_ratio: editRatio,
          duration_seconds: Number.parseInt(editDuration, 10) || 120,
        }),
      });

      const data = (await response.json()) as { episode?: Episode; error?: string };
      if (!response.ok || !data.episode) {
        setErrorMsg(data.error ?? 'Failed to update episode.');
        return;
      }

      onEpisodesChange(
        episodes.map((ep) => (ep.id === episodeId ? data.episode! : ep))
      );
      setEditingId(null);
      setSuccessMsg('Episode updated.');
    } catch (err) {
      console.error('[EpisodeManager] edit failed:', err);
      setErrorMsg('Network error updating episode.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteEpisode = async (episodeId: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const response = await fetch(`/api/studio/episodes/${episodeId}`, {
        method: 'DELETE',
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setErrorMsg(data.error ?? 'Unable to delete episode.');
        return;
      }

      const remaining = episodes
        .filter((ep) => ep.id !== episodeId)
        .map((ep, idx) => ({ ...ep, episode_number: idx + 1 }));
      onEpisodesChange(remaining);
      setConfirmDeleteId(null);
      setSuccessMsg('Episode removed and playlist re-numbered.');
    } catch (err) {
      console.error('[EpisodeManager] delete failed:', err);
      setErrorMsg('Network error deleting episode.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Add Episodes Box */}
      <div className="rounded-2xl border border-[#1E2433] bg-[#090A0F] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#F8FAFC]">
              Add YouTube or Vimeo Episodes
            </h3>
            <p className="text-[11px] text-[#94A3B8]">
              Zero-cost embed architecture: paste YouTube, Shorts, or Vimeo links—no MP4 uploads
              needed.
            </p>
          </div>

          <div className="flex rounded-xl border border-[#1E2433] bg-[#12151E] p-1">
            <button
              type="button"
              onClick={() => setUploadMode('single')}
              className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition ${
                uploadMode === 'single'
                  ? 'bg-[#F59E0B] text-[#090A0F]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Single URL
            </button>
            <button
              type="button"
              onClick={() => setUploadMode('batch')}
              className={`min-h-9 rounded-lg px-3 text-xs font-semibold transition ${
                uploadMode === 'batch'
                  ? 'bg-[#F59E0B] text-[#090A0F]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              Batch Paste
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-[#10B981]/40 bg-[#10B981]/10 p-3 text-xs text-[#10B981]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {uploadMode === 'single' ? (
          <form onSubmit={handleAddSingle} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="ep-url" className="block text-xs font-medium text-[#94A3B8]">
                YouTube or Vimeo URL *
              </label>
              <input
                id="ep-url"
                type="text"
                required
                value={singleUrl}
                onChange={(e) => handleSingleUrlChange(e.target.value)}
                placeholder="https://youtube.com/watch?v=... or https://youtu.be/... or https://vimeo.com/..."
                className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#12151E] px-3.5 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
              />
              {singleUrl.trim() && (
                <p className="text-[11px]">
                  {parsedSingle ? (
                    <span className="text-[#10B981]">
                      Detected {parsedSingle.provider.toUpperCase()} ID:{' '}
                      <code className="font-mono">{parsedSingle.externalId}</code>
                      {parsedSingle.suggestedAspectRatio &&
                        ` • Auto-set ${parsedSingle.suggestedAspectRatio}`}
                    </span>
                  ) : (
                    <span className="text-red-300">
                      Unrecognized URL format. Paste a standard YouTube or Vimeo link.
                    </span>
                  )}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-1 space-y-1">
                <label htmlFor="ep-title" className="block text-xs font-medium text-[#94A3B8]">
                  Episode Title
                </label>
                <input
                  id="ep-title"
                  type="text"
                  value={singleTitle}
                  onChange={(e) => setSingleTitle(e.target.value)}
                  placeholder={`Episode ${episodes.length + 1}`}
                  className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#12151E] px-3 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor="ep-ratio" className="block text-xs font-medium text-[#94A3B8]">
                  Aspect Ratio
                </label>
                <select
                  id="ep-ratio"
                  value={singleRatio}
                  onChange={(e) => setSingleRatio(e.target.value as AspectRatio)}
                  className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#12151E] px-3 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
                >
                  {EPISODE_RATIOS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label htmlFor="ep-duration" className="block text-xs font-medium text-[#94A3B8]">
                  Duration (sec)
                </label>
                <input
                  id="ep-duration"
                  type="number"
                  min={1}
                  value={singleDuration}
                  onChange={(e) => setSingleDuration(e.target.value)}
                  className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#12151E] px-3 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="ep-summary" className="block text-xs font-medium text-[#94A3B8]">
                Optional Episode Summary
              </label>
              <input
                id="ep-summary"
                type="text"
                value={singleSummary}
                onChange={(e) => setSingleSummary(e.target.value)}
                placeholder="Brief scene description..."
                className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#12151E] px-3 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F] hover:bg-[#F59E0B]/90 disabled:opacity-50"
            >
              <Plus className="h-4 w-4" />
              {submitting ? 'Adding Episode...' : 'Add Episode'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleAddBatch} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="ep-batch" className="block text-xs font-medium text-[#94A3B8]">
                Paste Multiple URLs (one per line; optional <code>URL | Custom Title</code>)
              </label>
              <textarea
                id="ep-batch"
                rows={4}
                value={batchText}
                onChange={(e) => setBatchText(e.target.value)}
                placeholder={
                  'https://youtu.be/eRsGyueVLvQ | Reel 01: Opening\nhttps://vimeo.com/76979871 | Reel 02: Chase'
                }
                className="w-full rounded-xl border border-[#1E2433] bg-[#12151E] p-3 font-mono text-xs text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="batch-ratio" className="text-xs text-[#94A3B8]">
                  Default Frame:
                </label>
                <select
                  id="batch-ratio"
                  value={batchRatio}
                  onChange={(e) => setBatchRatio(e.target.value as AspectRatio)}
                  className="min-h-11 rounded-xl border border-[#1E2433] bg-[#12151E] px-3 text-xs text-[#F8FAFC]"
                >
                  {EPISODE_RATIOS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F] hover:bg-[#F59E0B]/90 disabled:opacity-50"
              >
                <ListPlus className="h-4 w-4" />
                {submitting ? 'Importing...' : 'Batch Add Episodes'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Playlist Order List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-[#F8FAFC]">
            Playlist Sequence ({episodes.length} {episodes.length === 1 ? 'Episode' : 'Episodes'})
          </h3>
          {reordering && (
            <span className="text-xs text-[#F59E0B]">Saving sequence...</span>
          )}
        </div>

        {episodes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#1E2433] bg-[#090A0F] p-8 text-center text-xs text-[#94A3B8]">
            No episodes added yet. Paste a YouTube or Vimeo link above to build your playlist.
          </div>
        ) : (
          <div className="space-y-2.5">
            {episodes.map((ep, idx) => {
              const thumb = getEpisodeThumbnailUrl(ep);
              const isEditing = editingId === ep.id;
              const isConfirmingDelete = confirmDeleteId === ep.id;

              return (
                <div
                  key={ep.id}
                  className="rounded-2xl border border-[#1E2433] bg-[#090A0F] p-3.5 space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#1E2433] bg-[#161B26] font-mono text-xs font-bold text-[#F59E0B]">
                        #{ep.episode_number}
                      </span>

                      <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg border border-[#1E2433] bg-[#12151E]">
                        <SafeImage
                          src={thumb}
                          alt={ep.title}
                          className="h-full w-full object-cover"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center">
                              <Film className="h-5 w-5 text-[#F59E0B]/60" />
                            </div>
                          }
                        />
                      </div>

                      <div className="min-w-0">
                        <h4 className="truncate text-sm font-bold text-[#F8FAFC]">{ep.title}</h4>
                        <p className="text-[11px] text-[#94A3B8] font-mono">
                          {ep.video_provider} • {ep.aspect_ratio} •{' '}
                          {formatDuration(ep.duration_seconds)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={idx === 0 || reordering}
                        onClick={() => handleMove(idx, -1)}
                        aria-label={`Move Episode ${ep.episode_number} up`}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[#1E2433] bg-[#12151E] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#F59E0B]/50 disabled:opacity-35"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        disabled={idx === episodes.length - 1 || reordering}
                        onClick={() => handleMove(idx, 1)}
                        aria-label={`Move Episode ${ep.episode_number} down`}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[#1E2433] bg-[#12151E] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-[#F59E0B]/50 disabled:opacity-35"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingId(null) : startEditing(ep))}
                        aria-label={`Edit Episode ${ep.episode_number}`}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[#1E2433] bg-[#12151E] text-[#94A3B8] hover:text-[#F59E0B]"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteEpisode(ep.id)}
                            className="min-h-11 rounded-xl bg-red-500 px-3 text-xs font-bold text-white"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-11 rounded-xl border border-[#1E2433] px-2.5 text-xs text-[#94A3B8]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ep.id)}
                          aria-label={`Delete Episode ${ep.episode_number}`}
                          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[#1E2433] bg-[#12151E] text-[#94A3B8] hover:text-red-400 hover:border-red-500/40"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing && (
                    <div className="rounded-xl border border-[#1E2433] bg-[#12151E] p-3.5 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="block text-[11px] text-[#94A3B8]">Title</label>
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="block text-[11px] text-[#94A3B8]">
                            Swap Video URL (leave blank to keep current)
                          </label>
                          <input
                            type="text"
                            value={editUrl}
                            onChange={(e) => setEditUrl(e.target.value)}
                            placeholder={`Current: ${ep.video_provider}:${ep.video_external_id}`}
                            className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="sm:col-span-1 space-y-1">
                          <label className="block text-[11px] text-[#94A3B8]">Aspect Ratio</label>
                          <select
                            value={editRatio}
                            onChange={(e) => setEditRatio(e.target.value as AspectRatio)}
                            className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
                          >
                            {EPISODE_RATIOS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-1 space-y-1">
                          <label className="block text-[11px] text-[#94A3B8]">
                            Duration (seconds)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={editDuration}
                            onChange={(e) => setEditDuration(e.target.value)}
                            className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
                          />
                        </div>

                        <div className="sm:col-span-1 space-y-1">
                          <label className="block text-[11px] text-[#94A3B8]">Summary</label>
                          <input
                            type="text"
                            value={editSummary}
                            onChange={(e) => setEditSummary(e.target.value)}
                            className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 text-xs text-[#F8FAFC]"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[#1E2433] px-3 text-xs text-[#94A3B8]"
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingEdit}
                          onClick={() => handleSaveEdit(ep.id)}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#F59E0B] px-4 text-xs font-bold text-[#090A0F] disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {savingEdit ? 'Saving...' : 'Save Episode'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
