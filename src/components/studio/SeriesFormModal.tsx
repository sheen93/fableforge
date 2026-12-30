'use client';

import { useState, type FormEvent } from 'react';
import { X, AlertCircle, Check } from 'lucide-react';
import type {
  Series,
  SeriesAspectRatio,
  SeriesFormat,
} from '@/lib/types/database.types';
import { GENRE_GROUPS } from '@/lib/constants/genres';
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
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#191817]/55 p-0 sm:p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border border-[#E2DFD7] bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 shadow-[0_20px_60px_rgba(25,24,23,0.18)] space-y-5">
        <div className="flex items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
              Creator Forge
            </p>
            <h2 className="font-serif text-xl sm:text-2xl font-medium text-[#191817]">
              {isEditing ? `Edit "${existingSeries?.title}"` : 'New Series or Playlist'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] text-[#57534E] hover:text-[#191817] transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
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
                  className={`min-h-[56px] rounded-xl border p-3 text-left transition-colors ${
                    active
                      ? 'border-[#191817] bg-[#ECE9E1] text-[#191817]'
                      : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#F6F4EF]'
                  }`}
                >
                  <p className="text-xs font-semibold text-[#191817]">{opt.label}</p>
                  <p className="mt-0.5 text-[11px] text-[#57534E]">{opt.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="series-title" className="block text-xs font-medium text-[#57534E]">
                Title *
              </label>
              <input
                id="series-title"
                type="text"
                required
                value={title}
                onChange={(e) => handleTitleChange(e.target.value)}
                placeholder="e.g. The Glass Meridian"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="series-slug" className="block text-xs font-medium text-[#57534E]">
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
                placeholder="the-glass-meridian"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3.5 text-base sm:text-xs tabular-nums text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="series-logline" className="block text-xs font-medium text-[#57534E]">
              Logline * (1–2 sentence pitch)
            </label>
            <textarea
              id="series-logline"
              required
              rows={2}
              value={logline}
              onChange={(e) => setLogline(e.target.value)}
              placeholder="A rogue archivist reconstructs lost orbital transmissions..."
              className="w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 p-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
            />
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="block text-xs font-medium text-[#57534E]">
                Genre / Category Tags * (pick 1 or more)
              </span>
              <span className="text-[11px] font-medium text-[#57534E] tabular-nums">
                {genreTags.length} selected
              </span>
            </div>
            <div className="space-y-3">
              {GENRE_GROUPS.map((group) => (
                <div
                  key={group.id}
                  className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/75 p-3.5 space-y-2.5"
                >
                  <div>
                    <p className="text-xs font-semibold text-[#191817]">{group.label}</p>
                    <p className="text-[11px] text-[#57534E]">{group.description}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {group.genres.map((genre) => {
                      const selected = genreTags.includes(genre);
                      return (
                        <button
                          key={genre}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => toggleGenre(genre)}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                            selected
                              ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                              : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                          }`}
                        >
                          {selected && <Check className="h-3.5 w-3.5" />}
                          {genre}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="series-aspect" className="block text-xs font-medium text-[#57534E]">
                Primary Aspect Ratio
              </label>
              <select
                id="series-aspect"
                value={primaryAspectRatio}
                onChange={(e) => setPrimaryAspectRatio(e.target.value as SeriesAspectRatio)}
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
              >
                {ASPECT_OPTIONS.map((ratio) => (
                  <option key={ratio} value={ratio}>
                    {ratio}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="series-poster" className="block text-xs font-medium text-[#57534E]">
                Optional Cover Poster URL (https://...)
              </label>
              <input
                id="series-poster"
                type="url"
                value={coverPosterUrl}
                onChange={(e) => setCoverPosterUrl(e.target.value)}
                placeholder="https://..."
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="series-synopsis" className="block text-xs font-medium text-[#57534E]">
              Optional Full Synopsis
            </label>
            <textarea
              id="series-synopsis"
              rows={2}
              value={synopsis}
              onChange={(e) => setSynopsis(e.target.value)}
              placeholder="Extended world premise or creator notes..."
              className="w-full rounded-xl border border-[#DCD9D0] bg-[#ECE9E1]/70 p-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
            />
          </div>

          <label className="flex min-h-[44px] items-center gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 cursor-pointer">
            <input
              type="checkbox"
              checked={isPublished}
              onChange={(e) => setIsPublished(e.target.checked)}
              className="h-4 w-4 accent-[#191817]"
            />
            <div>
              <span className="block text-xs font-semibold text-[#191817]">
                Publish immediately to Discovery Feed &amp; Channel
              </span>
              <span className="block text-[11px] text-[#57534E]">
                Uncheck to keep this series as a private draft while building your filmstrip.
              </span>
            </div>
          </label>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-full border border-[#E2DFD7] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[44px] rounded-full bg-[#191817] px-6 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50"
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
