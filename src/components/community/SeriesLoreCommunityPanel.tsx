'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  BarChart3,
  ChevronDown,
  ChevronUp,
  MessageSquare,
  Plus,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import type {
  LoreEntryKind,
  SeriesLoreCommunityPanelProps,
  SeriesLorePost,
  SeriesPlotPollWithTallies,
} from '@/lib/types/phase10-community-pilots-hooks.types';
import { formatTimecode } from '@/lib/xray/timeline-cue-engine';

const ENTRY_KIND_META: Record<
  LoreEntryKind,
  { label: string; shortLabel: string; badgeClass: string }
> = {
  technical_qa: {
    label: 'Technical Q&A',
    shortLabel: 'Tech Q&A',
    badgeClass: 'border-[#DCD9D0] bg-[#ECE9E1] text-[#191817]',
  },
  lore_theory: {
    label: 'Lore Theory',
    shortLabel: 'Lore',
    badgeClass: 'border-[#C84B31]/25 bg-[#F9ECE8] text-[#C84B31]',
  },
  continuity_spot: {
    label: 'Continuity Spot',
    shortLabel: 'Continuity',
    badgeClass: 'border-[#3B6E5C]/25 bg-[#E6EFEA] text-[#3B6E5C]',
  },
};

function parseTimestampInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d+$/.test(trimmed)) {
    const val = Number.parseInt(trimmed, 10);
    return Number.isFinite(val) && val >= 0 ? val : null;
  }
  const match = /^(\d{1,3}):(\d{1,2})$/.exec(trimmed);
  if (match) {
    const mins = Number.parseInt(match[1], 10);
    const secs = Number.parseInt(match[2], 10);
    if (secs >= 0 && secs < 60 && mins >= 0) {
      return mins * 60 + secs;
    }
  }
  return null;
}

function recalculatePollTallies(
  poll: SeriesPlotPollWithTallies,
  nextOptionId: string
): SeriesPlotPollWithTallies {
  const prevOptionId = poll.viewerVoteOptionId;
  if (prevOptionId === nextOptionId) return poll;

  const updatedCounts = poll.options.map((opt) => {
    let votes = opt.votes;
    if (opt.id === prevOptionId) votes = Math.max(0, votes - 1);
    if (opt.id === nextOptionId) votes += 1;
    return { ...opt, votes };
  });

  const totalVotes = updatedCounts.reduce((acc, opt) => acc + opt.votes, 0);
  return {
    ...poll,
    viewerVoteOptionId: nextOptionId,
    totalVotes,
    options: updatedCounts.map((opt) => ({
      ...opt,
      percentage: totalVotes > 0 ? Math.round((opt.votes / totalVotes) * 100) : 0,
    })),
  };
}

export function SeriesLoreCommunityPanel({
  seriesSlug,
  seriesTitle,
  activeEpisodeNumber,
  initialLorePosts,
  initialPolls,
  isAuthenticated,
  isSeriesOwnerOrCurator,
  isCurator = false,
  schema0010Applied,
  onSeekToSeconds,
}: SeriesLoreCommunityPanelProps) {
  const [polls, setPolls] = useState<SeriesPlotPollWithTallies[]>(initialPolls);
  const [selectedPollId, setSelectedPollId] = useState<string | null>(
    initialPolls[0]?.id ?? null
  );
  const [votingOptionId, setVotingOptionId] = useState<string | null>(null);
  const [pollBuilderOpen, setPollBuilderOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollEpisodeNum, setPollEpisodeNum] = useState(String(activeEpisodeNumber + 1));
  const [pollDraftOptions, setPollDraftOptions] = useState<string[]>(['', '']);
  const [pollSubmitting, setPollSubmitting] = useState(false);

  const [posts, setPosts] = useState<SeriesLorePost[]>(initialLorePosts);
  const [activeFilter, setActiveFilter] = useState<'all' | LoreEntryKind>('all');
  const [composerOpen, setComposerOpen] = useState(false);
  const [entryKind, setEntryKind] = useState<LoreEntryKind>('technical_qa');
  const [postEpisodeNum, setPostEpisodeNum] = useState(String(activeEpisodeNumber));
  const [timestampInput, setTimestampInput] = useState('');
  const [headline, setHeadline] = useState('');
  const [body, setBody] = useState('');
  const [postSubmitting, setPostSubmitting] = useState(false);

  const [openReplyPostId, setOpenReplyPostId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [actionBusyPostId, setActionBusyPostId] = useState<string | null>(null);

  const [notice, setNotice] = useState<{
    tone: 'auth' | 'neutral' | 'success' | 'error';
    text: string;
  } | null>(null);

  const loginHref = `/login?next=${encodeURIComponent(`/series/${seriesSlug}`)}`;

  const activePoll = useMemo(() => {
    if (polls.length === 0) return null;
    return polls.find((poll) => poll.id === selectedPollId) ?? polls[0];
  }, [polls, selectedPollId]);

  const leadingVotes = useMemo(() => {
    if (!activePoll) return 0;
    return activePoll.options.reduce((max, opt) => Math.max(max, opt.votes), 0);
  }, [activePoll]);

  const filteredPosts = useMemo(() => {
    if (activeFilter === 'all') return posts;
    return posts.filter((post) => post.entry_kind === activeFilter);
  }, [posts, activeFilter]);

  const filterCounts = useMemo(() => {
    const counts: Record<'all' | LoreEntryKind, number> = {
      all: posts.length,
      technical_qa: 0,
      lore_theory: 0,
      continuity_spot: 0,
    };
    for (const post of posts) {
      counts[post.entry_kind] += 1;
    }
    return counts;
  }, [posts]);

  const handleVotePoll = async (poll: SeriesPlotPollWithTallies, optionId: string) => {
    if (!poll.is_open || votingOptionId !== null) return;
    if (!isAuthenticated) {
      setNotice({
        tone: 'auth',
        text: 'Sign in to vote in the next-episode plot poll.',
      });
      return;
    }

    const previousPolls = polls;
    setVotingOptionId(optionId);
    setNotice(null);
    setPolls((prev) =>
      prev.map((item) =>
        item.id === poll.id ? recalculatePollTallies(item, optionId) : item
      )
    );

    try {
      const res = await fetch(
        `/api/series/${encodeURIComponent(seriesSlug)}/community`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'vote_plot_poll',
            pollId: poll.id,
            optionId,
          }),
        }
      );

      if (res.status === 401) {
        setPolls(previousPolls);
        setNotice({
          tone: 'auth',
          text: 'Sign in to vote in the next-episode plot poll.',
        });
        return;
      }

      const payload: unknown = await res.json().catch(() => null);
      const rec =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : null;

      if (!res.ok) {
        setPolls(previousPolls);
        setNotice({
          tone: 'error',
          text:
            typeof rec?.error === 'string' && rec.error.trim()
              ? rec.error
              : 'Could not record your vote right now.',
        });
        return;
      }

      if (rec?.migration0010Required === true) {
        setNotice({
          tone: 'neutral',
          text: isCurator
            ? 'Vote previewed locally — apply migration 0010 to save poll tallies.'
            : 'Vote previewed locally for this session.',
        });
        return;
      }

      if (rec?.poll && typeof rec.poll === 'object' && !Array.isArray(rec.poll)) {
        const updated = rec.poll as SeriesPlotPollWithTallies;
        setPolls((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      }
    } catch (err) {
      console.warn('[SeriesLoreCommunityPanel] vote error:', err);
      setPolls(previousPolls);
      setNotice({
        tone: 'error',
        text: 'Network error while casting your vote.',
      });
    } finally {
      setVotingOptionId(null);
    }
  };

  const handleCreatePoll = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pollSubmitting) return;

    const cleanQuestion = pollQuestion.trim();
    const cleanOptions = pollDraftOptions.map((opt) => opt.trim()).filter(Boolean);
    const episodeNum = Number.parseInt(pollEpisodeNum, 10);

    if (cleanQuestion.length < 5) {
      setNotice({
        tone: 'error',
        text: 'Enter a poll question (at least 5 characters).',
      });
      return;
    }
    if (cleanOptions.length < 2 || cleanOptions.length > 5) {
      setNotice({
        tone: 'error',
        text: 'Include between 2 and 5 plot poll choices.',
      });
      return;
    }

    setPollSubmitting(true);
    setNotice(null);

    try {
      const formattedOptions = cleanOptions.map((label, idx) => ({
        id: `opt_${idx + 1}`,
        label,
      }));
      const res = await fetch(
        `/api/series/${encodeURIComponent(seriesSlug)}/community`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'create_plot_poll',
            episodeNumber:
              Number.isInteger(episodeNum) && episodeNum > 0
                ? episodeNum
                : activeEpisodeNumber + 1,
            question: cleanQuestion,
            options: formattedOptions,
          }),
        }
      );

      const payload: unknown = await res.json().catch(() => null);
      const rec =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : null;

      if (!res.ok) {
        setNotice({
          tone: 'error',
          text:
            typeof rec?.error === 'string' && rec.error.trim()
              ? rec.error
              : 'Could not create plot poll.',
        });
        return;
      }

      if (rec?.migration0010Required === true) {
        setNotice({
          tone: 'neutral',
          text: isCurator
            ? 'Plot polls activate once migration 0010 is applied.'
            : 'Plot poll publishing is temporarily in preview mode.',
        });
        return;
      }

      if (rec?.poll && typeof rec.poll === 'object' && !Array.isArray(rec.poll)) {
        const created = rec.poll as SeriesPlotPollWithTallies;
        setPolls((prev) => [created, ...prev]);
        setSelectedPollId(created.id);
      }
      setPollQuestion('');
      setPollDraftOptions(['', '']);
      setPollBuilderOpen(false);
      setNotice({
        tone: 'success',
        text: 'Next-episode plot poll published.',
      });
    } catch (err) {
      console.warn('[SeriesLoreCommunityPanel] create poll error:', err);
      setNotice({
        tone: 'error',
        text: 'Network error while creating plot poll.',
      });
    } finally {
      setPollSubmitting(false);
    }
  };

  const handleSubmitLorePost = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (postSubmitting) return;
    if (!isAuthenticated) {
      setNotice({
        tone: 'auth',
        text: 'Sign in to post a technical question or lore note.',
      });
      return;
    }

    const cleanHeadline = headline.trim();
    const cleanBody = body.trim();
    if (cleanHeadline.length < 3 || cleanBody.length < 8) {
      setNotice({
        tone: 'error',
        text: 'Provide a concise headline and at least a short explanation.',
      });
      return;
    }

    const parsedTimestamp = parseTimestampInput(timestampInput);
    if (timestampInput.trim().length > 0 && parsedTimestamp === null) {
      setNotice({
        tone: 'error',
        text: 'Enter shot timestamp as MM:SS (e.g. 00:14) or whole seconds.',
      });
      return;
    }

    const parsedEp = Number.parseInt(postEpisodeNum, 10);
    setPostSubmitting(true);
    setNotice(null);

    try {
      const res = await fetch(
        `/api/series/${encodeURIComponent(seriesSlug)}/community`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'create_lore_post',
            entryKind,
            episodeNumber:
              Number.isInteger(parsedEp) && parsedEp > 0 ? parsedEp : null,
            shotTimestampSeconds: parsedTimestamp,
            headline: cleanHeadline,
            body: cleanBody,
          }),
        }
      );

      if (res.status === 401) {
        setNotice({
          tone: 'auth',
          text: 'Sign in to post in the Lore & Technical Q&A ledger.',
        });
        return;
      }

      const payload: unknown = await res.json().catch(() => null);
      const rec =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : null;

      if (!res.ok) {
        setNotice({
          tone: 'error',
          text:
            typeof rec?.error === 'string' && rec.error.trim()
              ? rec.error
              : 'Could not publish your note right now.',
        });
        return;
      }

      if (rec?.migration0010Required === true) {
        setNotice({
          tone: 'neutral',
          text: isCurator
            ? 'Lore Q&A persistence activates once migration 0010 is applied.'
            : 'Lore notes are temporarily in preview mode.',
        });
        return;
      }

      if (rec?.post && typeof rec.post === 'object' && !Array.isArray(rec.post)) {
        const created = rec.post as SeriesLorePost;
        setPosts((prev) => [created, ...prev]);
      }

      setHeadline('');
      setBody('');
      setTimestampInput('');
      setComposerOpen(false);
      setNotice({
        tone: 'success',
        text: 'Added to the Lore & Technical Q&A ledger.',
      });
    } catch (err) {
      console.warn('[SeriesLoreCommunityPanel] submit lore post error:', err);
      setNotice({
        tone: 'error',
        text: 'Network error while posting to the ledger.',
      });
    } finally {
      setPostSubmitting(false);
    }
  };

  const handleDirectorPatch = async (
    post: SeriesLorePost,
    update: { directorReply?: string; isCanonized?: boolean }
  ) => {
    if (!isSeriesOwnerOrCurator || actionBusyPostId !== null) return;

    const previousPosts = posts;
    setActionBusyPostId(post.id);
    setNotice(null);

    setPosts((prev) =>
      prev.map((item) =>
        item.id === post.id
          ? {
              ...item,
              director_reply:
                update.directorReply !== undefined
                  ? update.directorReply
                  : item.director_reply,
              director_replied_at:
                update.directorReply !== undefined
                  ? new Date().toISOString()
                  : item.director_replied_at,
              is_canonized:
                update.isCanonized !== undefined
                  ? update.isCanonized
                  : item.is_canonized,
            }
          : item
      )
    );

    try {
      const res = await fetch(
        `/api/series/${encodeURIComponent(seriesSlug)}/community`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            postId: post.id,
            directorReply: update.directorReply,
            isCanonized: update.isCanonized,
          }),
        }
      );

      const payload: unknown = await res.json().catch(() => null);
      const rec =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : null;

      if (!res.ok) {
        setPosts(previousPosts);
        setNotice({
          tone: 'error',
          text:
            typeof rec?.error === 'string' && rec.error.trim()
              ? rec.error
              : 'Could not update director response.',
        });
        return;
      }

      if (rec?.migration0010Required === true) {
        setNotice({
          tone: 'neutral',
          text: isCurator
            ? 'Changes previewed locally — migration 0010 pending.'
            : 'Changes previewed locally for this session.',
        });
        return;
      }

      if (rec?.post && typeof rec.post === 'object' && !Array.isArray(rec.post)) {
        const updated = rec.post as SeriesLorePost;
        setPosts((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item))
        );
      }

      if (update.directorReply !== undefined) {
        setOpenReplyPostId(null);
      }
      setNotice({
        tone: 'success',
        text:
          update.isCanonized !== undefined
            ? update.isCanonized
              ? 'Entry sealed as Canonized Lore.'
              : 'Canonized Lore seal removed.'
            : 'Director Answer published.',
      });
    } catch (err) {
      console.warn('[SeriesLoreCommunityPanel] director patch error:', err);
      setPosts(previousPosts);
      setNotice({
        tone: 'error',
        text: 'Network error while saving director response.',
      });
    } finally {
      setActionBusyPostId(null);
    }
  };

  return (
    <section
      aria-label="Series Lore Community and Plot Polls"
      className="px-4 md:px-0 pt-2 space-y-6"
    >
      {/* Section Header */}
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#E2DFD7] pb-4">
        <div className="min-w-0 space-y-1">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#C84B31]">
            Community Screening Room
          </p>
          <h2 className="font-serif text-2xl font-medium tracking-[-0.015em] text-[#191817]">
            Plot Polls &amp; Lore Ledger
          </h2>
          <p className="text-sm text-[#6E6A63]">
            Shape what happens next in {seriesTitle}, ask technical craft questions, and anchor continuity notes to exact timestamps.
          </p>
        </div>

        {!schema0010Applied && isCurator && (
          <span className="inline-flex shrink-0 items-center rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 py-1 text-[11px] font-medium text-[#6E6A63]">
            Preview mode · Migration 0010 pending
          </span>
        )}
      </div>

      {notice && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
            notice.tone === 'error'
              ? 'border-[#C84B31]/35 bg-[#C84B31]/10 text-[#191817]'
              : notice.tone === 'success'
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#E2DFD7] bg-[#F1EFEA] text-[#191817]'
          }`}
        >
          <span className="min-w-0">{notice.text}</span>
          {notice.tone === 'auth' && (
            <Link
              href={loginHref}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6]"
            >
              Sign In
            </Link>
          )}
        </div>
      )}

      {/* Active Next-Episode Plot Poll Card */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-4 shadow-[0_4px_24px_rgba(25,24,23,0.04)]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ECE9E1] text-[#191817]">
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#6E6A63]">
                Active Next-Episode Plot Poll
              </p>
              {activePoll && (
                <p className="text-xs text-[#6E6A63] tabular-nums">
                  For Ep {activePoll.episode_number} · {activePoll.totalVotes}{' '}
                  {activePoll.totalVotes === 1 ? 'vote' : 'votes'} ·{' '}
                  {activePoll.is_open ? 'Open for voting' : 'Closed'}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {polls.length > 1 && (
              <div className="flex items-center gap-1 rounded-full bg-[#F1EFEA] p-1">
                {polls.slice(0, 3).map((poll) => (
                  <button
                    key={poll.id}
                    type="button"
                    onClick={() => setSelectedPollId(poll.id)}
                    className={`min-h-[44px] min-w-[44px] rounded-full px-3 text-xs font-medium tabular-nums transition-colors ${
                      activePoll?.id === poll.id
                        ? 'bg-[#191817] text-[#FAF9F6]'
                        : 'text-[#6E6A63] hover:text-[#191817]'
                    }`}
                  >
                    Ep {poll.episode_number}
                  </button>
                ))}
              </div>
            )}

            {isSeriesOwnerOrCurator && (
              <button
                type="button"
                onClick={() => setPollBuilderOpen((prev) => !prev)}
                aria-expanded={pollBuilderOpen}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Create Plot Poll</span>
                {pollBuilderOpen ? (
                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Collapsible Director Poll Builder */}
        {isSeriesOwnerOrCurator && pollBuilderOpen && (
          <form
            onSubmit={(event) => void handleCreatePoll(event)}
            className="rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-3 min-w-0">
                <label
                  htmlFor="plot-poll-question"
                  className="mb-1 block text-xs font-semibold text-[#191817]"
                >
                  Poll Question
                </label>
                <input
                  id="plot-poll-question"
                  type="text"
                  value={pollQuestion}
                  onChange={(event) => setPollQuestion(event.target.value)}
                  placeholder="Should Kaelen destroy the recovered tape or broadcast it?"
                  maxLength={180}
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:outline-none"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="plot-poll-ep"
                  className="mb-1 block text-xs font-semibold text-[#191817]"
                >
                  Target Ep #
                </label>
                <input
                  id="plot-poll-ep"
                  type="number"
                  min={1}
                  max={999}
                  value={pollEpisodeNum}
                  onChange={(event) => setPollEpisodeNum(event.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#191817]">
                Options (2–5)
              </p>
              {pollDraftOptions.map((val, idx) => (
                <div key={`draft-opt-${idx}`} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={val}
                    onChange={(event) => {
                      const next = [...pollDraftOptions];
                      next[idx] = event.target.value;
                      setPollDraftOptions(next);
                    }}
                    placeholder={`Choice ${idx + 1}`}
                    maxLength={100}
                    className="min-h-[44px] flex-1 min-w-0 rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:outline-none"
                  />
                  {pollDraftOptions.length > 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setPollDraftOptions((prev) =>
                          prev.filter((_, i) => i !== idx)
                        )
                      }
                      aria-label={`Remove choice ${idx + 1}`}
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl border border-[#E2DFD7] bg-white text-[#6E6A63] hover:text-[#C84B31]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ))}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                {pollDraftOptions.length < 5 ? (
                  <button
                    type="button"
                    onClick={() => setPollDraftOptions((prev) => [...prev, ''])}
                    className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Add Option</span>
                  </button>
                ) : (
                  <span className="text-xs text-[#6E6A63]">Maximum 5 options</span>
                )}

                <button
                  type="submit"
                  disabled={pollSubmitting}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:opacity-60"
                >
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{pollSubmitting ? 'Publishing...' : 'Publish Poll'}</span>
                </button>
              </div>
            </div>
          </form>
        )}

        {activePoll ? (
          <div className="space-y-3">
            <h3 className="font-serif text-xl font-medium text-[#191817] text-balance">
              {activePoll.question}
            </h3>

            <div className="grid grid-cols-1 gap-2.5">
              {activePoll.options.map((opt) => {
                const isViewerChoice = activePoll.viewerVoteOptionId === opt.id;
                const isLeading =
                  leadingVotes > 0 && opt.votes === leadingVotes && !isViewerChoice;
                const barFillClass = isViewerChoice
                  ? 'bg-[#C84B31]/18'
                  : isLeading
                    ? 'bg-[#191817]/10'
                    : 'bg-[#ECE9E1]/80';
                const meterClass = isViewerChoice
                  ? 'bg-[#C84B31]'
                  : isLeading
                    ? 'bg-[#191817]'
                    : 'bg-[#DCD9D0]';

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!activePoll.is_open || votingOptionId !== null}
                    onClick={() => void handleVotePoll(activePoll, opt.id)}
                    aria-pressed={isViewerChoice}
                    className={`relative min-h-[52px] w-full overflow-hidden rounded-xl border text-left transition-colors ${
                      isViewerChoice
                        ? 'border-[#C84B31]'
                        : isLeading
                          ? 'border-[#191817]/40'
                          : 'border-[#E2DFD7] hover:border-[#191817]/40'
                    } bg-[#F6F4EF]/50 disabled:opacity-70`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute inset-y-0 left-0 transition-all duration-300 ${barFillClass}`}
                      style={{ width: `${Math.max(0, Math.min(100, opt.percentage))}%` }}
                    />
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute bottom-0 left-0 h-0.5 transition-all duration-300 ${meterClass}`}
                      style={{ width: `${Math.max(0, Math.min(100, opt.percentage))}%` }}
                    />

                    <div className="relative flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                      <div className="flex items-center gap-2 min-w-0">
                        {isViewerChoice && (
                          <span
                            className="h-2 w-2 shrink-0 rounded-full bg-[#C84B31]"
                            aria-hidden="true"
                          />
                        )}
                        <span className="text-sm font-medium text-[#191817] min-w-0">
                          {opt.label}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 text-xs font-semibold tabular-nums text-[#191817]">
                        <span className="text-[#6E6A63] font-medium">
                          {opt.votes}
                        </span>
                        <span
                          className={
                            isViewerChoice ? 'text-[#C84B31]' : 'text-[#191817]'
                          }
                        >
                          {opt.percentage}%
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <p className="rounded-xl bg-[#F1EFEA] px-4 py-3 text-sm text-[#6E6A63]">
            No active plot poll for this series yet.
            {isSeriesOwnerOrCurator
              ? ' Use "+ Create Plot Poll" above to let viewers vote on the next episode direction.'
              : ' Check back when the director opens voting for the next chapter.'}
          </p>
        )}
      </div>

      {/* Structured Lore & Technical Q&A Ledger */}
      <div className="rounded-2xl border border-[#E2DFD7] bg-white p-5 space-y-5 shadow-[0_4px_24px_rgba(25,24,23,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Filter Pills */}
          <div
            role="tablist"
            aria-label="Filter lore ledger entries"
            className="flex flex-wrap items-center gap-2"
          >
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'technical_qa', label: 'Technical Q&A' },
                { key: 'lore_theory', label: 'Lore Theory' },
                { key: 'continuity_spot', label: 'Continuity Spot' },
              ] as const
            ).map(({ key, label }) => {
              const active = activeFilter === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveFilter(key)}
                  className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium tabular-nums transition-colors ${
                    active
                      ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                      : 'border-[#E2DFD7] bg-[#F1EFEA]/70 text-[#191817] hover:bg-[#ECE9E1]'
                  }`}
                >
                  <span>{label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold ${
                      active
                        ? 'bg-[#FAF9F6]/15 text-[#FAF9F6]'
                        : 'bg-white text-[#6E6A63]'
                    }`}
                  >
                    {filterCounts[key]}
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setComposerOpen((prev) => !prev)}
            aria-expanded={composerOpen}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
          >
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{composerOpen ? 'Close Composer' : 'Post Note / Q&A'}</span>
          </button>
        </div>

        {/* Composer Form */}
        {composerOpen && (
          <form
            onSubmit={(event) => void handleSubmitLorePost(event)}
            className="rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-5 min-w-0">
                <label
                  htmlFor="lore-kind"
                  className="mb-1 block text-xs font-semibold text-[#191817]"
                >
                  Entry Type
                </label>
                <select
                  id="lore-kind"
                  value={entryKind}
                  onChange={(event) =>
                    setEntryKind(event.target.value as LoreEntryKind)
                  }
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3 text-sm text-[#191817] focus:border-[#191817] focus:outline-none"
                >
                  <option value="technical_qa">Technical Q&amp;A</option>
                  <option value="lore_theory">Lore Theory</option>
                  <option value="continuity_spot">Continuity Spot</option>
                </select>
              </div>

              <div className="sm:col-span-3 min-w-0">
                <label
                  htmlFor="lore-episode"
                  className="mb-1 block text-xs font-semibold text-[#191817]"
                >
                  Episode # (opt.)
                </label>
                <input
                  id="lore-episode"
                  type="number"
                  min={1}
                  max={999}
                  value={postEpisodeNum}
                  onChange={(event) => setPostEpisodeNum(event.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3 text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-4 min-w-0">
                <label
                  htmlFor="lore-timestamp"
                  className="mb-1 block text-xs font-semibold text-[#191817]"
                >
                  Shot Timestamp (opt.)
                </label>
                <input
                  id="lore-timestamp"
                  type="text"
                  value={timestampInput}
                  onChange={(event) => setTimestampInput(event.target.value)}
                  placeholder="00:14 or 14"
                  className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3 text-sm text-[#191817] tabular-nums placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="lore-headline"
                className="mb-1 block text-xs font-semibold text-[#191817]"
              >
                Headline
              </label>
              <input
                id="lore-headline"
                type="text"
                value={headline}
                onChange={(event) => setHeadline(event.target.value)}
                placeholder="How did you keep the sodium streetlight reflections steady?"
                maxLength={140}
                className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="lore-body"
                className="mb-1 block text-xs font-semibold text-[#191817]"
              >
                Details
              </label>
              <textarea
                id="lore-body"
                rows={3}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                placeholder="Share your question, canon theory, or continuity observation..."
                maxLength={1200}
                className="w-full rounded-xl border border-[#E2DFD7] bg-white px-3.5 py-2.5 text-sm text-[#191817] placeholder:text-[#6E6A63]/70 focus:border-[#191817] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              {!isAuthenticated ? (
                <Link
                  href={loginHref}
                  className="inline-flex min-h-[44px] items-center text-xs font-semibold text-[#C84B31] underline underline-offset-2"
                >
                  Sign in required to post
                </Link>
              ) : (
                <span className="text-xs text-[#6E6A63]">
                  Timestamps become clickable jump links to the cinema stage.
                </span>
              )}

              <button
                type="submit"
                disabled={postSubmitting}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:opacity-60"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{postSubmitting ? 'Posting...' : 'Publish Entry'}</span>
              </button>
            </div>
          </form>
        )}

        {/* Ledger Entries List */}
        {filteredPosts.length === 0 ? (
          <div className="rounded-xl bg-[#F6F4EF] px-4 py-8 text-center space-y-1.5">
            <p className="font-serif text-lg text-[#191817]">
              No entries in this ledger yet.
            </p>
            <p className="text-xs text-[#6E6A63]">
              Start a technical craft question, drop a lore theory, or pin a shot timestamp.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2DFD7]">
            {filteredPosts.map((post) => {
              const kindMeta = ENTRY_KIND_META[post.entry_kind];
              const isReplyOpen = openReplyPostId === post.id;
              const isBusy = actionBusyPostId === post.id;

              return (
                <article key={post.id} className="py-5 first:pt-1 last:pb-1 space-y-3">
                  {/* Top Metadata Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${kindMeta.badgeClass}`}
                      >
                        {kindMeta.label}
                      </span>

                      <ClassBadgePill
                        profileClass={post.author_class}
                        makerLevel={post.author_maker_level}
                        size="sm"
                        showLevelNumber={false}
                      />

                      <span className="text-xs font-semibold text-[#191817] truncate">
                        {post.author_display_name}
                      </span>
                      {post.author_handle && (
                        <span className="text-xs text-[#6E6A63]">
                          @{post.author_handle}
                        </span>
                      )}

                      {post.episode_number !== null && (
                        <span className="rounded-full bg-[#F1EFEA] px-2 py-0.5 text-[11px] font-medium text-[#6E6A63] tabular-nums">
                          Ep {post.episode_number}
                        </span>
                      )}

                      {post.is_canonized && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-2.5 py-0.5 text-[11px] font-semibold text-[#3B6E5C]">
                          <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                          <span>Canonized Lore</span>
                        </span>
                      )}
                    </div>

                    {post.shot_timestamp_seconds !== null && (
                      <button
                        type="button"
                        onClick={() =>
                          onSeekToSeconds?.(post.shot_timestamp_seconds ?? 0)
                        }
                        className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#F1EFEA] px-3 text-xs font-semibold text-[#191817] tabular-nums hover:border-[#C84B31] hover:text-[#C84B31] transition-colors"
                      >
                        <span>{formatTimecode(post.shot_timestamp_seconds)}</span>
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {/* Entry Copy */}
                  <div className="space-y-1">
                    <h3 className="font-serif text-lg font-medium text-[#191817]">
                      {post.headline}
                    </h3>
                    <p className="text-sm leading-relaxed text-[#6E6A63] whitespace-pre-line">
                      {post.body}
                    </p>
                  </div>

                  {/* Official Director Answer Inset Card */}
                  {post.director_reply && (
                    <div className="rounded-xl border border-[#3B6E5C]/25 border-l-4 border-l-[#3B6E5C] bg-[#F1EFEA] p-3.5 space-y-1">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#3B6E5C]">
                        Director Answer
                      </p>
                      <p className="text-sm leading-relaxed text-[#191817] whitespace-pre-line">
                        {post.director_reply}
                      </p>
                    </div>
                  )}

                  {/* Director / Curator Controls */}
                  {isSeriesOwnerOrCurator && (
                    <div className="space-y-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (isReplyOpen) {
                              setOpenReplyPostId(null);
                            } else {
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [post.id]: prev[post.id] ?? post.director_reply ?? '',
                              }));
                              setOpenReplyPostId(post.id);
                            }
                          }}
                          disabled={isBusy}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1]"
                        >
                          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {post.director_reply ? 'Edit Director Answer' : 'Reply as Director'}
                          </span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void handleDirectorPatch(post, {
                              isCanonized: !post.is_canonized,
                            })
                          }
                          aria-pressed={post.is_canonized}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors ${
                            post.is_canonized
                              ? 'border-[#3B6E5C] bg-[#3B6E5C] text-[#FAF9F6]'
                              : 'border-[#3B6E5C]/35 bg-[#E6EFEA] text-[#3B6E5C] hover:bg-[#3B6E5C]/15'
                          }`}
                        >
                          <Star
                            className={`h-3.5 w-3.5 ${post.is_canonized ? 'fill-current' : ''}`}
                            aria-hidden="true"
                          />
                          <span>
                            {post.is_canonized ? 'Canonized' : 'Canonize'}
                          </span>
                        </button>
                      </div>

                      {isReplyOpen && (
                        <div className="rounded-xl border border-[#DCD9D0] bg-[#F6F4EF] p-3 space-y-2">
                          <textarea
                            rows={2}
                            value={replyDrafts[post.id] ?? ''}
                            onChange={(event) =>
                              setReplyDrafts((prev) => ({
                                ...prev,
                                [post.id]: event.target.value,
                              }))
                            }
                            placeholder="Write the official Director Answer..."
                            maxLength={1200}
                            className="w-full rounded-xl border border-[#E2DFD7] bg-white px-3 py-2 text-sm text-[#191817] focus:border-[#191817] focus:outline-none"
                          />
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setOpenReplyPostId(null)}
                              className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-medium text-[#6E6A63]"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={
                                isBusy ||
                                !(replyDrafts[post.id] ?? '').trim()
                              }
                              onClick={() =>
                                void handleDirectorPatch(post, {
                                  directorReply: (replyDrafts[post.id] ?? '').trim(),
                                })
                              }
                              className="inline-flex min-h-[44px] items-center rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] disabled:opacity-60"
                            >
                              Save Answer
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
