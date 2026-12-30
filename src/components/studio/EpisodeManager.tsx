'use client';

import { useRef, useState, type DragEvent, type FormEvent } from 'react';
import Link from 'next/link';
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
  GripVertical,
  Sparkles,
  Link2,
  Upload,
  Award,
} from 'lucide-react';
import type { AspectRatio, Episode } from '@/lib/types/database.types';
import {
  formatDuration,
  getEpisodeThumbnailUrl,
  parseVideoUrl,
} from '@/lib/video/providers';
import { parseComfyPngFile, type ParsedPngMetadata } from '@/lib/comfy-png-parser';
import { SafeImage } from '@/components/ui/SafeImage';

interface EpisodeManagerProps {
  seriesId: string;
  defaultAspectRatio: string;
  episodes: Episode[];
  onEpisodesChange: (episodes: Episode[]) => void;
  onPngMetadataImported?: (fileName: string, data: ParsedPngMetadata) => void;
  canUseAdvancedForge?: boolean;
}

const EPISODE_RATIOS: AspectRatio[] = ['2.35:1', '16:9', '4:3', '9:16', '1:1'];

export function EpisodeManager({
  seriesId,
  defaultAspectRatio,
  episodes,
  onEpisodesChange,
  onPngMetadataImported,
  canUseAdvancedForge = true,
}: EpisodeManagerProps) {
  const initialRatio: AspectRatio =
    EPISODE_RATIOS.includes(defaultAspectRatio as AspectRatio)
      ? (defaultAspectRatio as AspectRatio)
      : '16:9';

  const [composerOpen, setComposerOpen] = useState(episodes.length === 0);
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
  const [updatingRatioId, setUpdatingRatioId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Smart Intake Dropzone state
  const [dropActive, setDropActive] = useState(false);
  const [parsingPng, setParsingPng] = useState(false);
  const [intakeNotice, setIntakeNotice] = useState<{
    tone: 'sage' | 'error' | 'info';
    text: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const singleUrlInputRef = useRef<HTMLInputElement | null>(null);

  // Edit episode inline state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editUrl, setEditUrl] = useState('');
  const [editRatio, setEditRatio] = useState<AspectRatio>('16:9');
  const [editDuration, setEditDuration] = useState('120');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Native HTML5 Drag-and-Drop Reorder State
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);

  const parsedSingle = singleUrl.trim() ? parseVideoUrl(singleUrl) : null;

  const handleSingleUrlChange = (val: string) => {
    setSingleUrl(val);
    const parsed = parseVideoUrl(val);
    if (parsed?.suggestedAspectRatio) {
      setSingleRatio(parsed.suggestedAspectRatio);
    }
  };

  const openAndFocusUrlComposer = (mode: 'single' | 'batch' = 'single') => {
    setComposerOpen(true);
    setUploadMode(mode);
    if (mode === 'single') {
      window.setTimeout(() => {
        singleUrlInputRef.current?.focus();
      }, 40);
    }
  };

  const handlePngFile = async (file: File) => {
    setIntakeNotice(null);
    if (!canUseAdvancedForge) {
      setIntakeNotice({
        tone: 'info',
        text: 'ComfyUI .png metadata auto-import unlocks at Maker Level 2 (Artisan) with an active Maker Badge. Paste or drop YouTube and Vimeo links below to build your filmstrip.',
      });
      return;
    }

    if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') {
      setIntakeNotice({
        tone: 'error',
        text: 'Please choose a .png image frame exported from ComfyUI or Automatic1111.',
      });
      return;
    }

    setParsingPng(true);
    try {
      const parsed = await parseComfyPngFile(file);
      if (!parsed) {
        setIntakeNotice({
          tone: 'error',
          text: `No ComfyUI or Automatic1111 prompt metadata found inside "${file.name}".`,
        });
        return;
      }

      onPngMetadataImported?.(file.name, parsed);
      setIntakeNotice({
        tone: 'sage',
        text: `Extracted ${parsed.source === 'comfyui' ? 'ComfyUI' : parsed.source === 'automatic1111' ? 'A1111' : 'frame'} prompt metadata from "${file.name}" into Behind the Shot Blueprint below.`,
      });
    } catch (err) {
      console.warn('[EpisodeManager] PNG intake failed:', err);
      setIntakeNotice({
        tone: 'error',
        text: 'Could not read metadata from that PNG file.',
      });
    } finally {
      setParsingPng(false);
    }
  };

  const handleDropzoneDrop = async (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDropActive(false);

    const file = e.dataTransfer.files?.[0];
    if (file) {
      await handlePngFile(file);
      return;
    }

    const droppedText = e.dataTransfer.getData('text/plain').trim();
    if (droppedText && parseVideoUrl(droppedText)) {
      setComposerOpen(true);
      setUploadMode('single');
      handleSingleUrlChange(droppedText);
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
      setSuccessMsg('Episode added to filmstrip!');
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
        setErrorMsg(data.error ?? 'Batch import failed.');
        return;
      }

      onEpisodesChange([...episodes, ...data.episodes]);
      setBatchText('');
      setSuccessMsg(`Added ${data.episodes.length} episodes to your filmstrip!`);
    } catch (err) {
      console.error('[EpisodeManager] batch add failed:', err);
      setErrorMsg('Network error during batch import.');
    } finally {
      setSubmitting(false);
    }
  };

  const commitReorder = async (fromIndex: number, toIndex: number) => {
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= episodes.length ||
      toIndex >= episodes.length ||
      fromIndex === toIndex ||
      reordering
    ) {
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);

    const previousEpisodes = episodes;
    const nextOrder = [...episodes];
    const [moved] = nextOrder.splice(fromIndex, 1);
    nextOrder.splice(toIndex, 0, moved);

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
        onEpisodesChange(previousEpisodes);
        setErrorMsg(data.error ?? 'Unable to reorder episodes.');
        return;
      }
      if (data.episodes) {
        onEpisodesChange(data.episodes);
      }
    } catch (err) {
      console.error('[EpisodeManager] reorder failed:', err);
      onEpisodesChange(previousEpisodes);
      setErrorMsg('Network error reordering episodes.');
    } finally {
      setReordering(false);
    }
  };

  const handleQuickRatioChange = async (ep: Episode, nextRatio: AspectRatio) => {
    if (ep.aspect_ratio === nextRatio || updatingRatioId === ep.id) return;
    setErrorMsg(null);

    const prevEpisodes = episodes;
    onEpisodesChange(
      episodes.map((item) =>
        item.id === ep.id ? { ...item, aspect_ratio: nextRatio } : item
      )
    );
    setUpdatingRatioId(ep.id);

    try {
      const response = await fetch(`/api/studio/episodes/${ep.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aspect_ratio: nextRatio }),
      });

      const data = (await response.json()) as { episode?: Episode; error?: string };
      if (!response.ok || !data.episode) {
        onEpisodesChange(prevEpisodes);
        setErrorMsg(data.error ?? 'Failed to update aspect ratio.');
        return;
      }

      onEpisodesChange(
        episodes.map((item) => (item.id === ep.id ? data.episode! : item))
      );
    } catch (err) {
      console.error('[EpisodeManager] quick ratio update failed:', err);
      onEpisodesChange(prevEpisodes);
      setErrorMsg('Network error updating aspect ratio.');
    } finally {
      setUpdatingRatioId(null);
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
      setSuccessMsg('Episode removed and filmstrip re-numbered.');
    } catch (err) {
      console.error('[EpisodeManager] delete failed:', err);
      setErrorMsg('Network error deleting episode.');
    }
  };

  return (
    <div className="space-y-6">
      {/* 15-Second Smart Intake Dropzone */}
      <section
        onDragOver={(e) => {
          e.preventDefault();
          setDropActive(true);
        }}
        onDragLeave={() => setDropActive(false)}
        onDrop={handleDropzoneDrop}
        className={`border-2 border-dashed rounded-2xl p-5 flex flex-col items-center text-center gap-3 transition-colors ${
          dropActive
            ? 'border-[#191817] bg-[#ECE9E1]'
            : 'border-[#D4CFC3] bg-[#ECE9E1]/70'
        }`}
      >
        {canUseAdvancedForge && (
          <input
            ref={fileInputRef}
            type="file"
            accept=".png,image/png"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                await handlePngFile(file);
              }
              e.target.value = '';
            }}
            className="hidden"
          />
        )}

        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-[#191817] shadow-sm">
          <Sparkles className="h-5 w-5" strokeWidth={1.75} />
        </div>

        <p className="max-w-md text-sm text-[#191817]">
          {canUseAdvancedForge
            ? 'Paste YouTube/Vimeo links or drop a ComfyUI .png frame to auto-fill prompts in 15s'
            : 'Paste or drop YouTube and Vimeo links to sequence your Forge filmstrip'}
        </p>

        <div className="flex flex-wrap items-center justify-center gap-2">
          {canUseAdvancedForge ? (
            <button
              type="button"
              disabled={parsingPng}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] shadow-sm hover:bg-[#FAF9F6] disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" />
              {parsingPng ? 'Parsing PNG...' : 'Choose .png Frame'}
            </button>
          ) : (
            <Link
              href="/maker"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-medium text-[#57534E] hover:border-[#191817] hover:text-[#191817] transition-colors"
            >
              <Award className="h-3.5 w-3.5 text-[#3B6E5C]" />
              <span>ComfyUI .png Auto-Import · Unlocks at Lv. 2 Maker Badge</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => openAndFocusUrlComposer('single')}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
          >
            <Link2 className="h-3.5 w-3.5" />
            Paste Video Link
          </button>
        </div>

        {intakeNotice && (
          <div
            role={intakeNotice.tone === 'error' ? 'alert' : 'status'}
            className={`mt-1 w-full max-w-lg rounded-xl border px-3.5 py-2.5 text-xs ${
              intakeNotice.tone === 'sage'
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : intakeNotice.tone === 'info'
                  ? 'border-[#DCD9D0] bg-white text-[#191817]'
                  : 'border-[#C84B31]/30 bg-[#C84B31]/8 text-[#A63A22]'
            }`}
          >
            {intakeNotice.text}
          </div>
        )}
      </section>

      {/* Single / Batch Video URL Composer */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-5 shadow-[0_2px_10px_rgba(25,24,23,0.04)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-base font-medium text-[#191817]">
              Add YouTube or Vimeo Episodes
            </h3>
            <p className="text-[11px] text-[#57534E]">
              Paste a YouTube, Vimeo, or Bunny Stream link — no MP4 uploads needed.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex rounded-full bg-[#ECE9E1] p-1">
              <button
                type="button"
                onClick={() => openAndFocusUrlComposer('single')}
                className={`min-h-[44px] rounded-full px-3.5 text-xs font-semibold transition-colors ${
                  composerOpen && uploadMode === 'single'
                    ? 'bg-white text-[#191817] shadow-sm'
                    : 'text-[#57534E] hover:text-[#191817]'
                }`}
              >
                Single URL
              </button>
              <button
                type="button"
                onClick={() => openAndFocusUrlComposer('batch')}
                className={`min-h-[44px] rounded-full px-3.5 text-xs font-semibold transition-colors ${
                  composerOpen && uploadMode === 'batch'
                    ? 'bg-white text-[#191817] shadow-sm'
                    : 'text-[#57534E] hover:text-[#191817]'
                }`}
              >
                Batch Paste
              </button>
            </div>

            {composerOpen && episodes.length > 0 && (
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                aria-label="Collapse episode form"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] text-[#57534E] hover:text-[#191817]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#C84B31]/30 bg-[#C84B31]/8 p-3 text-xs text-[#A63A22]"
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-3 text-xs text-[#3B6E5C]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {composerOpen &&
          (uploadMode === 'single' ? (
            <form onSubmit={handleAddSingle} className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="ep-url" className="block text-xs font-medium text-[#57534E]">
                  YouTube or Vimeo URL *
                </label>
                <input
                  ref={singleUrlInputRef}
                  id="ep-url"
                  type="text"
                  required
                  value={singleUrl}
                  onChange={(e) => handleSingleUrlChange(e.target.value)}
                  placeholder="https://youtube.com/watch?v=... or https://youtu.be/... or https://vimeo.com/..."
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
                {singleUrl.trim() && (
                  <p className="text-[11px]">
                    {parsedSingle ? (
                      <span className="text-[#3B6E5C]">
                        Detected {parsedSingle.provider.toUpperCase()} ID:{' '}
                        <code className="rounded bg-[#E6EFEA] px-1 py-0.5 font-semibold tabular-nums">
                          {parsedSingle.externalId}
                        </code>
                        {parsedSingle.suggestedAspectRatio &&
                          ` · Auto-set ${parsedSingle.suggestedAspectRatio}`}
                      </span>
                    ) : (
                      <span className="text-[#A63A22]">
                        Unrecognized URL format. Paste a standard YouTube or Vimeo link.
                      </span>
                    )}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label htmlFor="ep-title" className="block text-xs font-medium text-[#57534E]">
                    Episode Title
                  </label>
                  <input
                    id="ep-title"
                    type="text"
                    value={singleTitle}
                    onChange={(e) => setSingleTitle(e.target.value)}
                    placeholder={`Episode ${episodes.length + 1}`}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="ep-ratio" className="block text-xs font-medium text-[#57534E]">
                    Aspect Ratio
                  </label>
                  <select
                    id="ep-ratio"
                    value={singleRatio}
                    onChange={(e) => setSingleRatio(e.target.value as AspectRatio)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                  >
                    {EPISODE_RATIOS.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor="ep-duration"
                    className="block text-xs font-medium text-[#57534E]"
                  >
                    Duration (sec)
                  </label>
                  <input
                    id="ep-duration"
                    type="number"
                    min={1}
                    value={singleDuration}
                    onChange={(e) => setSingleDuration(e.target.value)}
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="ep-summary" className="block text-xs font-medium text-[#57534E]">
                  Optional Episode Summary
                </label>
                <input
                  id="ep-summary"
                  type="text"
                  value={singleSummary}
                  onChange={(e) => setSingleSummary(e.target.value)}
                  placeholder="Brief scene description..."
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                {submitting ? 'Adding Episode...' : 'Add Episode'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleAddBatch} className="space-y-3">
              <div className="space-y-1.5">
                <label htmlFor="ep-batch" className="block text-xs font-medium text-[#57534E]">
                  Paste Multiple URLs (one per line; optional{' '}
                  <code className="rounded bg-[#ECE9E1] px-1.5 py-0.5 font-medium text-[11px] text-[#191817]">
                    URL | Custom Title
                  </code>
                  )
                </label>
                <textarea
                  id="ep-batch"
                  rows={4}
                  value={batchText}
                  onChange={(e) => setBatchText(e.target.value)}
                  placeholder={
                    'https://youtu.be/eRsGyueVLvQ | Reel 01: Opening\nhttps://vimeo.com/76979871 | Reel 02: Chase'
                  }
                  className="w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 p-3 text-base sm:text-xs tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <label htmlFor="batch-ratio" className="text-xs text-[#57534E]">
                    Default Frame:
                  </label>
                  <select
                    id="batch-ratio"
                    value={batchRatio}
                    onChange={(e) => setBatchRatio(e.target.value as AspectRatio)}
                    className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-xs text-[#191817]"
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
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
                >
                  <ListPlus className="h-4 w-4" />
                  {submitting ? 'Importing...' : 'Batch Add Episodes'}
                </button>
              </div>
            </form>
          ))}
      </div>

      {/* Episode Filmstrip Sorter */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-serif text-lg font-medium text-[#191817]">
            Episode Filmstrip
          </h3>
          <div className="flex items-center gap-2">
            {reordering && (
              <span className="text-[11px] font-medium text-[#A63A22]">Saving sequence...</span>
            )}
            <span className="text-[11px] font-medium text-[#57534E] tabular-nums">
              {episodes.length} {episodes.length === 1 ? 'REEL' : 'REELS'}
            </span>
          </div>
        </div>

        {episodes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#D4CFC3] bg-white p-8 text-center text-xs text-[#57534E]">
            No reels added yet. Paste a YouTube or Vimeo link above to start sequencing your
            filmstrip.
          </div>
        ) : (
          <div className="space-y-2.5">
            {episodes.map((ep, idx) => {
              const thumb = getEpisodeThumbnailUrl(ep);
              const isEditing = editingId === ep.id;
              const isConfirmingDelete = confirmDeleteId === ep.id;
              const isDragTarget = dragOverIndex === idx && dragIndex !== idx;
              const paddedNum = String(ep.episode_number).padStart(2, '0');

              return (
                <article
                  key={ep.id}
                  draggable={!reordering && !isEditing}
                  onDragStart={(e) => {
                    setDragIndex(idx);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', ep.id);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverIndex !== idx) {
                      setDragOverIndex(idx);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverIndex === idx) {
                      setDragOverIndex(null);
                    }
                  }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    const sourceIdx = dragIndex;
                    setDragIndex(null);
                    setDragOverIndex(null);
                    if (sourceIdx !== null && sourceIdx !== idx) {
                      await commitReorder(sourceIdx, idx);
                    }
                  }}
                  onDragEnd={() => {
                    setDragIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`rounded-xl border bg-white p-3 shadow-[0_2px_10px_rgba(25,24,23,0.05)] space-y-3 transition-colors ${
                    isDragTarget
                      ? 'border-[#191817] bg-[#FAF9F6] ring-1 ring-[#191817]/15'
                      : 'border-[#E2DFD7]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="text-xs font-semibold text-[#57534E] tabular-nums w-6 shrink-0">
                        {paddedNum}
                      </span>

                      <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-md bg-[#161514]">
                        <SafeImage
                          src={thumb}
                          alt={ep.title}
                          className="h-full w-full object-cover"
                          fallback={
                            <div className="flex h-full w-full items-center justify-center bg-[#161514]">
                              <Film className="h-4 w-4 text-[#FAF9F6]/60" />
                            </div>
                          }
                        />
                      </div>

                      <div className="min-w-0 flex-1 space-y-0.5">
                        <h4 className="truncate text-sm font-semibold text-[#191817]">
                          {ep.title}
                        </h4>
                        <p className="text-[11px] text-[#57534E] tabular-nums">
                          {ep.video_provider} · {formatDuration(ep.duration_seconds)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        title="Drag to reorder"
                        className="hidden sm:inline-flex min-h-[44px] min-w-[44px] cursor-grab items-center justify-center rounded-full text-[#57534E] hover:text-[#191817] active:cursor-grabbing"
                      >
                        <GripVertical className="h-4 w-4" />
                      </span>

                      <button
                        type="button"
                        disabled={idx === 0 || reordering}
                        onClick={() => commitReorder(idx, idx - 1)}
                        aria-label={`Move Episode ${paddedNum} up`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] disabled:opacity-35"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        disabled={idx === episodes.length - 1 || reordering}
                        onClick={() => commitReorder(idx, idx + 1)}
                        aria-label={`Move Episode ${paddedNum} down`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817] disabled:opacity-35"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingId(null) : startEditing(ep))}
                        aria-label={`Edit Episode ${paddedNum}`}
                        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817]"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>

                      {isConfirmingDelete ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteEpisode(ep.id)}
                            className="min-h-[44px] rounded-full border border-[#C84B31]/40 bg-[#FBF1EE] px-3.5 text-xs font-semibold text-[#A63A22] hover:bg-[#F9ECE8]"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[44px] rounded-full border border-[#E2DFD7] bg-white px-3 text-xs text-[#57534E]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(ep.id)}
                          aria-label={`Delete Episode ${paddedNum}`}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#57534E] hover:border-[#C84B31]/40 hover:bg-[#C84B31]/8 hover:text-[#A63A22]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Tactile Aspect-Ratio Pill Selector */}
                  <div className="flex flex-wrap items-center gap-1.5 pl-0 sm:pl-9">
                    <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-[#57534E]">
                      Frame:
                    </span>
                    {EPISODE_RATIOS.map((ratio) => {
                      const active = ep.aspect_ratio === ratio;
                      return (
                        <button
                          key={ratio}
                          type="button"
                          disabled={updatingRatioId === ep.id}
                          onClick={() => handleQuickRatioChange(ep, ratio)}
                          aria-pressed={active}
                          className={`inline-flex min-h-[44px] items-center rounded-full border px-3 text-[11px] tabular-nums transition-colors ${
                            active
                              ? 'border-[#191817] bg-[#191817] font-semibold text-[#FAF9F6]'
                              : 'border-[#DCD9D0] bg-[#ECE9E1] font-medium text-[#191817] hover:bg-[#E2DFD7]'
                          }`}
                        >
                          {ratio}
                        </button>
                      );
                    })}
                  </div>

                  {isEditing && (
                    <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-[#57534E]">
                            Title
                          </label>
                          <input
                            type="text"
                            value={editTitle}
                            onChange={(e) => setEditTitle(e.target.value)}
                            className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-[#57534E]">
                            Swap Video URL (leave blank to keep current)
                          </label>
                          <input
                            type="text"
                            value={editUrl}
                            onChange={(e) => setEditUrl(e.target.value)}
                            placeholder={`Current: ${ep.video_provider}:${ep.video_external_id}`}
                            className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-[#57534E]">
                            Aspect Ratio
                          </label>
                          <select
                            value={editRatio}
                            onChange={(e) => setEditRatio(e.target.value as AspectRatio)}
                            className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                          >
                            {EPISODE_RATIOS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-[#57534E]">
                            Duration (seconds)
                          </label>
                          <input
                            type="number"
                            min={1}
                            value={editDuration}
                            onChange={(e) => setEditDuration(e.target.value)}
                            className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="block text-[11px] font-medium text-[#57534E]">
                            Summary
                          </label>
                          <input
                            type="text"
                            value={editSummary}
                            onChange={(e) => setEditSummary(e.target.value)}
                            className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-medium text-[#57534E] hover:text-[#191817]"
                        >
                          <X className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingEdit}
                          onClick={() => handleSaveEdit(ep.id)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
                        >
                          <Save className="h-3.5 w-3.5" />
                          {savingEdit ? 'Saving...' : 'Save Episode'}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
