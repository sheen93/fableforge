'use client';

import { useState, type FormEvent } from 'react';
import { X, AlertCircle, Check } from 'lucide-react';
import type {
  Series,
  SeriesAspectRatio,
  SeriesFormat,
} from '@/lib/types/database.types';
import { SELECTABLE_GENRES } from '@/lib/constants/genres';
import { slugifyTitle } from '@/lib/video/providers';

interface SeriesFormModalProps {
  existingSeries: Series | null;
  onClose: () => void;
  onSaved: (series: Series, isNew: boolean) => void;
}

const ASPECT_OPTIONS: SeriesAspectRatio[] = [
  '16:9',
  '2.35:1',
  '9:16',
  '4:3',
  '1:1',
  'mixed',
];

export function SeriesFormModal({
  existingSeries,
  onClose,
  onSaved,
}: SeriesFormModalProps) {
  const isEditing = Boolean(existingSeries);

  const [title, setTitle] = useState(existingSeries?.title ?? '');
  const [slug, setSlug] = useState(existingSeries?.slug ?? '');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(isEditing);
  const [logline, setLogline] = useState(existingSeries?.logline ?? '');
  const [synopsis, setSynopsis] = useState(existingSeries?.synopsis ?? '');
  const [formatType, setFormatType] = useState<SeriesFormat>(
    existingSeries?.format_type ?? 'serialized'
  );
  const [genreTags, setGenreTags] = useState<string[]>(
    existingSeries?.genre_tags ?? ['Sci-Fi']
  );
  const [primaryAspectRatio, setPrimaryAspectRatio] = useState<SeriesAspectRatio>(
    existingSeries?.primary_aspect_ratio ?? '16:9'
  );
  const [coverPosterUrl, setCoverPosterUrl] = useState(
    existingSeries?.cover_poster_url ?? ''
  );
  const [isPublished, setIsPublished] = useState(
    existingSeries?.is_published ?? true
  );
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleTitleChange = (val: string) => {
    setTitle(val);
    if (!slugManuallyEdited) {
      setSlug(val.trim() ? slugifyTitle(val) : '');
    }
  };

  const toggleGenre = (genre: string) => {
    setGenreTags((prev) =>
      prev.includes(genre) ? prev.filter((g) => g !== genre) : [...prev, genre]
    );
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);

    if (genreTags.length === 0) {
      setErrorMsg('Please select at least one genre tag.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = existingSeries
        ? `/api/studio/series/${existingSeries.id}`
        : '/api/studio/series';
      const method = existingSeries ? 'PATCH' : 'POST';

      const response = await fetch(endpoint, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          slug: slug || slugifyTitle(title),
          logline,
          synopsis: synopsis || null,
          format_type: formatType,
          genre_tags: genreTags,
          primary_aspect_ratio: primaryAspectRatio,
          cover_poster_url: coverPosterUrl || null,
          is_published: isPublished,
        }),
      });

      const data = (await response.json()) as { series?: Series; error?: string };
      if (!response.ok || !data.series) {
        setErrorMsg(data.error ?? 'Could not save series.');
        return;
      }

      onSaved(data.series, !existingSeries);
    } catch (err) {
      console.error('[SeriesFormModal] save error:', err);
      setErrorMsg('Network error saving series.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isEditing ? 'Edit Series' : 'Create New Series or Playlist'}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#090A0F]/85 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-[#1E2433] bg-[#12151E] p-5 sm:p-6 shadow-2xl space-y-5">
        <div className="flex items-center justify-between gap-3 border-b border-[#1E2433] pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#F59E0B]">
              Creator Studio
            </p>
            <h2 className="text-lg sm:text-xl font-bold text-[#F8FAFC]">
              {isEditing ? `Edit "${existingSeries?.title}"` : 'New Series or Playlist'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[#1E2433] bg-[#161B26] text-[#94A3B8] hover:text-[#F8FAFC]"
          >
            <X className="h-5 w-5" />
          </button>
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

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2.5">
            {(
              [
                {
                  key: 'serialized',
                  label: 'Serialized Show',
                  desc: 'Sequential episodes (Ep 1, 2, 3...)',
                },
                {
                  key: 'anthology',
                  label: 'Anthology Playlist',
                  desc: 'Themed collection of standalone shorts',
                },
              ] as const
            ).map((opt) => {
              const active = formatType === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFormatType(opt.key)}
                  className={`min-h-14 rounded-xl border p-3 text-left transition ${
                    active
                      ? 'border-[#F59E0B] bg-[#F59E0B]/10'
                      : 'border-[#1E2433] bg-[#090A0F] hover:border-[#94A3B8]/40'
                  }`}
                >
                  <p className="text-xs font-bold text-[#F8FAFC]">{opt.label}</p>
                  <p className="mt-0.5 text-[11px] text-[#94A3B8]">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="series-title" className="block text-xs font-medium text-[#94A3B8]">
                Title *
              </label>
              <input
                id="series-title"
                type="text"
                required
                value={title}
                onChange={(e) => handleTitleChange(e.target.value)}
                placeholder="e.g. Neon Horizon"
                className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3.5 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="series-slug" className="block text-xs font-medium text-[#94A3B8]">
                URL Slug *
              </label>
              <input
                id="series-slug"
                type="text"
                required
                value={slug}
                onChange={(e) => {
                  setSlugManuallyEdited(true);
                  setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'));
                }}
                placeholder="neon-horizon"
                className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3.5 font-mono text-xs text-[#F59E0B] focus:border-[#F59E0B] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="series-logline" className="block text-xs font-medium text-[#94A3B8]">
              Logline * (1–2 sentence pitch)
            </label>
            <textarea
              id="series-logline"
              required
              rows={2}
              value={logline}
              onChange={(e) => setLogline(e.target.value)}
              placeholder="A rogue archivist reconstructs lost orbital transmissions..."
              className="w-full rounded-xl border border-[#1E2433] bg-[#090A0F] p-3 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-[#94A3B8]">
              Genre / Category Tags * (pick 1 or more)
            </span>
            <div className="flex flex-wrap gap-2">
              {SELECTABLE_GENRES.map((genre) => {
                const selected = genreTags.includes(genre);
                return (
                  <button
                    key={genre}
                    type="button"
                    onClick={() => toggleGenre(genre)}
                    className={`inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition ${
                      selected
                        ? 'border-[#F59E0B] bg-[#F59E0B] text-[#090A0F]'
                        : 'border-[#1E2433] bg-[#090A0F] text-[#94A3B8] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {selected && <Check className="h-3.5 w-3.5" />}
                    {genre}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="series-aspect" className="block text-xs font-medium text-[#94A3B8]">
                Primary Aspect Ratio
              </label>
              <select
                id="series-aspect"
                value={primaryAspectRatio}
                onChange={(e) => setPrimaryAspectRatio(e.target.value as SeriesAspectRatio)}
                className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
              >
                {ASPECT_OPTIONS.map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="series-poster" className="block text-xs font-medium text-[#94A3B8]">
                Optional Cover Poster URL (https://...)
              </label>
              <input
                id="series-poster"
                type="url"
                value={coverPosterUrl}
                onChange={(e) => setCoverPosterUrl(e.target.value)}
                placeholder="https://..."
                className="min-h-11 w-full rounded-xl border border-[#1E2433] bg-[#090A0F] px-3.5 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="series-synopsis" className="block text-xs font-medium text-[#94A3B8]">
              Optional Full Synopsis
            </label>
            <textarea
              id="series-synopsis"
              rows={2}
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              placeholder="Extended world premise or creator notes..."
              className="w-full rounded-xl border border-[#1E2433] bg-[#090A0F] p-3 text-sm text-[#F8FAFC] focus:border-[#F59E0B] focus:outline-none"
            />
          </div>

          <label className="flex min-h-11 items-center gap-3 rounded-xl border border-[#1E2433] bg-[#090A0F] px-3.5 py-2 cursor-pointer">
            <input
              type="checkbox"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
              className="h-4 w-4 accent-[#F59E0B]"
            />
            <div>
              <span className="block text-xs font-semibold text-[#F8FAFC]">
                Publish immediately to Discovery Feed & Channel
              </span>
              <span className="block text-[11px] text-[#94A3B8]">
                Uncheck to keep this series private while uploading episodes.
              </span>
            </div>
          </label>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 rounded-xl border border-[#1E2433] bg-[#161B26] px-4 text-xs font-semibold text-[#F8FAFC]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-11 rounded-xl bg-[#F59E0B] px-5 text-xs font-bold text-[#090A0F] hover:bg-[#F59E0B]/90 disabled:opacity-50"
            >
              {submitting
                ? 'Saving...'
                : isEditing
                  ? 'Save Changes'
                  : 'Create Series & Add Episodes'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
