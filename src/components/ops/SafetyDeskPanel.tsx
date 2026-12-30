'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  MessageSquare,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';
import { hasCapability } from '@/lib/auth/staff-capabilities';
import type { ProfileClass } from '@/lib/constants/classes';
import type { LoreEntryKind } from '@/lib/types/phase10-community-pilots-hooks.types';
import type {
  SafetyDeskPanelProps,
  SafetyLoreModerationRow,
} from '@/lib/types/ops-rbac.types';
import type {
  AdminSeriesPatchResponse,
  AdminSeriesRow,
} from '@/lib/types/phase1-admin-claim.types';

type PublicationFilter = 'all' | 'published' | 'unpublished';

const LORE_KIND_LABELS: Record<LoreEntryKind, string> = {
  technical_qa: 'Technical Q&A',
  lore_theory: 'Lore Theory',
  continuity_spot: 'Continuity Spot',
};

function toProfileClass(value: string): ProfileClass {
  if (value === 'patron' || value === 'maker') return value;
  return 'collector';
}

function formatShortDate(iso: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return '—';
  return new Date(parsed).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function readApiError(payload: unknown, fallback: string): string {
  if (typeof payload === 'object' && payload !== null && 'error' in payload) {
    const maybeErr = (payload as { error?: unknown }).error;
    if (typeof maybeErr === 'string' && maybeErr.trim().length > 0) {
      return maybeErr;
    }
  }
  return fallback;
}

export function SafetyDeskPanel({
  session,
  initialSeries,
  initialLorePosts,
  schema0010Applied,
}: SafetyDeskPanelProps) {
  const canTogglePublish = hasCapability(session, 'safety:toggle_publish');
  const canModerateCommunity = hasCapability(
    session,
    'safety:moderate_community'
  );
  const canQuarantine = hasCapability(session, 'safety:quarantine_media');
  const isReadOnly = !canTogglePublish && !canModerateCommunity;

  const [seriesRows, setSeriesRows] = useState<AdminSeriesRow[]>(initialSeries);
  const [lorePosts, setLorePosts] =
    useState<SafetyLoreModerationRow[]>(initialLorePosts);

  const [pubFilter, setPubFilter] = useState<PublicationFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [busySeriesId, setBusySeriesId] = useState<string | null>(null);

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);

  const [noticeBanner, setNoticeBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const publishedCount = useMemo(
    () => seriesRows.filter((row) => row.is_published).length,
    [seriesRows]
  );
  const unpublishedCount = seriesRows.length - publishedCount;

  const filteredSeries = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return seriesRows.filter((row) => {
      if (pubFilter === 'published' && !row.is_published) return false;
      if (pubFilter === 'unpublished' && row.is_published) return false;
      if (!query) return true;
      return (
        row.title.toLowerCase().includes(query) ||
        row.creator_handle.toLowerCase().includes(query) ||
        row.creator_display_name.toLowerCase().includes(query)
      );
    });
  }, [seriesRows, pubFilter, searchQuery]);

  const handleTogglePublish = async (series: AdminSeriesRow) => {
    if (!canTogglePublish) return;
    setNoticeBanner(null);
    setErrorBanner(null);
    setBusySeriesId(series.id);

    try {
      const nextPublished = !series.is_published;
      const res = await fetch(`/api/admin/series/${series.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_published: nextPublished }),
      });

      const data: unknown = await res.json();
      if (!res.ok) {
        setErrorBanner(
          readApiError(data, 'Unable to update publication state.')
        );
        return;
      }

      const typed = data as AdminSeriesPatchResponse;
      setSeriesRows((prev) =>
        prev.map((item) =>
          item.id === series.id
            ? {
                ...item,
                is_published: typed.series.is_published,
                is_featured: typed.series.is_featured,
                usco_verified: typed.series.usco_verified,
                updated_at: typed.series.updated_at,
              }
            : item
        )
      );

      setNoticeBanner(
        typed.series.is_published
          ? `Restored "${series.title}" to public catalog.`
          : `Unpublished "${series.title}" from public catalog.`
      );
    } catch (err) {
      console.error('[SafetyDeskPanel] toggle publish failed:', err);
      setErrorBanner('Network error while updating publication state.');
    } finally {
      setBusySeriesId(null);
    }
  };

  const handleDeleteLorePost = async (post: SafetyLoreModerationRow) => {
    if (!canModerateCommunity) return;
    setNoticeBanner(null);
    setErrorBanner(null);
    setDeletingPostId(post.id);

    try {
      const res = await fetch('/api/curator/safety', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: post.id }),
      });

      const data: unknown = await res.json();
      if (!res.ok) {
        setErrorBanner(readApiError(data, 'Unable to remove Lore Q&A entry.'));
        return;
      }

      setLorePosts((prev) => prev.filter((item) => item.id !== post.id));
      setConfirmDeleteId(null);
      setNoticeBanner(`Removed "${post.headline}" from Lore Q&A.`);
    } catch (err) {
      console.error('[SafetyDeskPanel] lore delete failed:', err);
      setErrorBanner('Network error while removing Lore Q&A entry.');
    } finally {
      setDeletingPostId(null);
    }
  };

  return (
    <div className="space-y-3 sm:space-y-6">
      <header className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 shadow-[0_1px_2px_rgba(25,24,23,0.03)] sm:p-6">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#57534E] sm:gap-2 sm:text-[11px]">
          <span
            className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
            aria-hidden="true"
          />
          <span>Trust &amp; Safety</span>
        </div>
        <h1 className="mt-0.5 font-serif text-xl font-normal leading-tight tracking-tight text-[#191817] sm:mt-2 sm:text-3xl">
          Safety &amp; Moderation Desk
        </h1>
        <p className="mt-1.5 hidden max-w-2xl text-sm text-[#57534E] sm:block">
          Manage series publication takedowns, restore cleared works, moderate
          community Lore Q&amp;A threads, and monitor the media screening adapter.
        </p>

        <dl className="mt-2.5 grid min-w-0 grid-cols-3 gap-1.5 border-t border-[#E2DFD7] pt-2.5 sm:mt-5 sm:gap-3 sm:pt-4">
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-1.5 sm:px-3.5 sm:py-2.5">
            <dt className="truncate text-[10px] font-medium text-[#57534E] sm:text-[11px]">
              <span className="sm:hidden">Published</span>
              <span className="hidden sm:inline">Published Series</span>
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-[#3B6E5C] tabular-nums sm:text-xl">
              {publishedCount}
            </dd>
          </div>
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-1.5 sm:px-3.5 sm:py-2.5">
            <dt className="truncate text-[10px] font-medium text-[#57534E] sm:text-[11px]">
              Unpublished
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-[#A63A22] tabular-nums sm:text-xl">
              {unpublishedCount}
            </dd>
          </div>
          <div className="min-w-0 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-1.5 sm:px-3.5 sm:py-2.5">
            <dt className="truncate text-[10px] font-medium text-[#57534E] sm:text-[11px]">
              <span className="sm:hidden">Lore Q&amp;A</span>
              <span className="hidden sm:inline">Lore Q&amp;A Entries</span>
            </dt>
            <dd className="mt-0.5 text-sm font-semibold text-[#191817] tabular-nums sm:text-xl">
              {lorePosts.length}
            </dd>
          </div>
        </dl>
      </header>

      {isReadOnly && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-2xl border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-2.5 text-xs text-[#191817] sm:gap-3 sm:px-4 sm:py-3.5 sm:text-sm"
        >
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-[#57534E]" aria-hidden="true" />
          <div>
            <p className="font-semibold">Read-Only Assist Mode</p>
            <p className="mt-0.5 text-[#57534E]">
              Your account can review publication statuses and Lore Q&amp;A
              reports, while takedown and removal actions remain disabled.
            </p>
          </div>
        </div>
      )}

      {noticeBanner && (
        <div
          role="status"
          className="flex items-center gap-2.5 rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-2.5 text-sm text-[#3B6E5C] sm:px-4 sm:py-3"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{noticeBanner}</span>
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-2xl border border-[#C84B31]/25 bg-[#FBF1EE] px-3 py-2.5 text-sm text-[#A63A22] sm:px-4 sm:py-3"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{errorBanner}</span>
        </div>
      )}

      {/* Series Publication Takedown / Restore */}
      <section
        data-primary-work-stage="true"
        aria-label="Series publication controls"
        className="space-y-3 sm:space-y-4"
      >
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-serif text-lg font-normal text-[#191817] sm:text-2xl">
              Series Publication Takedown &amp; Restore
            </h2>
            <p className="mt-0.5 hidden text-sm text-[#57534E] sm:block">
              Unpublished series are immediately removed from public catalog and
              discovery feeds.
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-4">
          <div className="relative min-w-0 flex-1">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#57534E]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
              placeholder="Search series title or creator @handle..."
              aria-label="Search series for publication moderation"
              className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] pl-10 pr-4 text-base text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none sm:text-sm"
            />
          </div>

          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'published', label: 'Published' },
                { id: 'unpublished', label: 'Unpublished' },
              ] as const
            ).map((item) => {
              const active = pubFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setPubFilter(item.id)}
                  className={`min-h-[44px] shrink-0 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold leading-none transition-colors ${
                    active
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {filteredSeries.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-8 text-center text-sm text-[#6E6A63]">
            No series match your current publication filter.
          </div>
        ) : (
          <div className="grid min-w-0 grid-cols-1 gap-3">
            {filteredSeries.map((series) => {
              const isBusy = busySeriesId === series.id;
              return (
                <article
                  key={series.id}
                  className="flex min-w-0 flex-col gap-4 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-4 shadow-[0_1px_2px_rgba(25,24,23,0.03)] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3.5">
                    <div className="h-14 w-24 shrink-0 overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#ECE9E1]">
                      <SafeImage
                        src={series.poster_url}
                        alt={series.title}
                        className="h-full w-full object-cover"
                        fallback={
                          <div className="flex h-full w-full items-center justify-center text-[11px] font-medium text-[#57534E]">
                            No Poster
                          </div>
                        }
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link
                          href={`/series/${series.slug}`}
                          className="inline-flex min-h-[44px] items-center gap-1 font-serif text-lg text-[#191817] hover:underline"
                        >
                          <span>{series.title}</span>
                          <ExternalLink
                            className="h-3.5 w-3.5 shrink-0 text-[#57534E]"
                            aria-hidden="true"
                          />
                        </Link>
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                            series.is_published
                              ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                              : 'border-[#C84B31]/25 bg-[#F9ECE8] text-[#A63A22]'
                          }`}
                        >
                          {series.is_published ? 'Published' : 'Unpublished'}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-[#6E6A63] tabular-nums">
                        @{series.creator_handle} · {series.episode_count}{' '}
                        {series.episode_count === 1 ? 'episode' : 'episodes'} ·
                        Updated {formatShortDate(series.updated_at)}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={!canTogglePublish || isBusy}
                    onClick={() => void handleTogglePublish(series)}
                    className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      series.is_published
                        ? 'border-[#C84B31]/30 bg-[#FBF1EE] text-[#A63A22] hover:bg-[#F9ECE8]'
                        : 'border-[#191817] bg-[#191817] text-[#FAF9F6] hover:bg-[#2F2D2A]'
                    }`}
                  >
                    {series.is_published ? (
                      <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {isBusy
                        ? 'Updating...'
                        : series.is_published
                          ? 'Unpublish'
                          : 'Restore'}
                    </span>
                  </button>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Community & Lore Q&A Moderation */}
      <section aria-label="Community and Lore Q&A moderation" className="space-y-4">
        <div>
          <h2 className="font-serif text-2xl font-normal text-[#191817]">
            Community &amp; Lore Q&amp;A Moderation
          </h2>
          <p className="mt-0.5 text-sm text-[#57534E]">
            Review recent viewer threads, technical questions, and continuity
            notes across published series.
          </p>
        </div>

        {!schema0010Applied ? (
          <div className="flex flex-col gap-3 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-6 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <MessageSquare
                className="mt-0.5 h-5 w-5 shrink-0 text-[#6E6A63]"
                aria-hidden="true"
              />
              <div>
                <p className="text-sm font-semibold text-[#191817]">
                  Lore Q&amp;A Table Not Yet Active
                </p>
                <p className="mt-1 text-sm text-[#6E6A63]">
                  Migration 0010 has not been applied in this environment, so no
                  live community threads are queued for moderation yet.
                </p>
              </div>
            </div>
            {session.canViewSchemaNotices && (
              <Link
                href="/curator/system"
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-medium text-[#FAF9F6] hover:bg-[#2F2D2A]"
              >
                <span>Check Migrations</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>
        ) : lorePosts.length === 0 ? (
          <div className="rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-8 text-center">
            <p className="font-serif text-xl text-[#191817]">Queue Clear</p>
            <p className="mt-1.5 text-sm text-[#6E6A63]">
              There are currently no Lore Q&amp;A posts awaiting review.
            </p>
          </div>
        ) : (
          <div className="grid min-w-0 grid-cols-1 gap-3">
            {lorePosts.map((post) => {
              const isArmed = confirmDeleteId === post.id;
              const isDeleting = deletingPostId === post.id;
              const kindLabel = LORE_KIND_LABELS[post.entry_kind] ?? post.entry_kind;

              return (
                <article
                  key={post.id}
                  className="min-w-0 rounded-2xl border border-[#E2DFD7] bg-[#FFFFFF] p-5 shadow-[0_1px_2px_rgba(25,24,23,0.03)]"
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-semibold text-[#191817]">
                          {kindLabel}
                        </span>
                        {post.is_canonized && (
                          <span className="inline-flex items-center rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                            Canonized
                          </span>
                        )}
                        <Link
                          href={`/series/${post.series_slug}`}
                          className="inline-flex min-h-[44px] items-center gap-1 text-xs font-medium text-[#57534E] hover:text-[#191817] hover:underline"
                        >
                          <span>{post.series_title}</span>
                          {post.episode_number !== null && (
                            <span className="tabular-nums">
                              · Ep. {post.episode_number}
                            </span>
                          )}
                          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </Link>
                      </div>

                      <h3 className="font-serif text-xl font-normal text-[#191817]">
                        {post.headline}
                      </h3>

                      <p className="text-sm leading-relaxed text-[#191817]">
                        {post.body}
                      </p>

                      {post.director_reply && (
                        <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5 text-xs text-[#57534E]">
                          <span className="font-semibold text-[#191817]">
                            Director Reply:{' '}
                          </span>
                          <span>{post.director_reply}</span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-[#6E6A63]">
                        <span className="font-medium text-[#191817]">
                          {post.author_display_name}
                        </span>
                        {post.author_handle && <span>@{post.author_handle}</span>}
                        <ClassBadgePill
                          profileClass={toProfileClass(post.author_class)}
                          showLevelNumber={false}
                        />
                        <span className="tabular-nums">
                          {post.helpful_count} helpful
                        </span>
                        <span className="tabular-nums">
                          {formatShortDate(post.created_at)}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {!isArmed ? (
                        <button
                          type="button"
                          disabled={!canModerateCommunity}
                          onClick={() => setConfirmDeleteId(post.id)}
                          className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#C84B31]/30 bg-[#FBF1EE] px-4 text-xs font-semibold text-[#A63A22] transition-colors hover:bg-[#F9ECE8] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Remove</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={!canModerateCommunity || isDeleting}
                            onClick={() => void handleDeleteLorePost(post)}
                            className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-[#C84B31]/45 bg-[#F9ECE8] px-4 text-xs font-semibold text-[#A63A22] transition-colors hover:bg-[#F3DDD6] disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {isDeleting ? 'Removing...' : 'Confirm Remove'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7]"
                          >
                            Cancel
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Ready Plug-In Card: Sovereign Media & C2PA Quarantine Queue */}
      <section
        data-slot="MediaQuarantineSlot"
        aria-label="Sovereign Media and C2PA Quarantine Queue"
        className="rounded-2xl border border-dashed border-[#DCD9D0] bg-[#FFFFFF] p-4 sm:p-6"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-serif text-xl font-normal text-[#191817]">
                  Ready Plug-In · Sovereign Media &amp; C2PA Quarantine Queue
                </h2>
                <span className="inline-flex items-center rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#57534E]">
                  Adapter Slot Ready · Standby
                </span>
              </div>
              <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#6E6A63]">
                Reserved intake surface for upcoming automated perceptual hash
                screening, external link safety checks, and C2PA content
                credentials verification before catalog promotion.
              </p>
            </div>
          </div>

          <span className="inline-flex shrink-0 items-center rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3 py-1 text-xs font-medium text-[#57534E]">
            {canQuarantine
              ? 'Quarantine Capability Active'
              : 'Read-Only Slot'}
          </span>
        </div>
      </section>
    </div>
  );
}
