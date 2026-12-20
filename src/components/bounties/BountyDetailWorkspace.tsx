'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Database,
  ExternalLink,
  Film,
  Layers,
  Lock,
  LogIn,
  Play,
  ShieldCheck,
  Sparkles,
  Star,
  Tv,
  Video,
} from 'lucide-react';
import type { AspectRatio } from '@/lib/types/database.types';
import type {
  BountyReviewPayload,
  BountySubmissionPayload,
  CanonBountyDetailSnapshot,
  CanonBountySubmission,
  CanonBountySubmissionStatus,
  CanonCharacterSeedLock,
} from '@/lib/types/phase4-bounties-maker.types';
import {
  formatDuration,
  getEpisodeThumbnailUrl,
  getPreviewEmbedUrl,
  parseVideoUrl,
} from '@/lib/video/providers';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { AspectRatioFrame } from '@/components/player/AspectRatioFrame';
import { SafeImage } from '@/components/ui/SafeImage';

interface BountyDetailWorkspaceProps {
  snapshot: CanonBountyDetailSnapshot;
  isShowcaseFallback: boolean;
  isAuthenticated: boolean;
  isCurator?: boolean;
}

const SUBMISSION_ASPECT_RATIOS: AspectRatio[] = ['2.35:1', '16:9', '4:3', '9:16', '1:1'];

const PRESET_TOOLS = [
  'Kling 1.6 Pro',
  'Midjourney v7',
  'Runway Gen-3',
  'Google Veo 3',
  'Luma Dream Machine',
  'ComfyUI',
  'ElevenLabs',
  'DaVinci Resolve',
] as const;

const STATUS_SORT_RANK: Record<CanonBountySubmissionStatus, number> = {
  accepted_canon: 0,
  shortlisted: 1,
  submitted: 2,
  archived: 3,
};

function sortSubmissionsForScreening(list: CanonBountySubmission[]): CanonBountySubmission[] {
  return [...list].sort((a, b) => {
    const rankDiff = STATUS_SORT_RANK[a.status] - STATUS_SORT_RANK[b.status];
    if (rankDiff !== 0) return rankDiff;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

function renderWorldRuleLines(markdown: string): string[] {
  return markdown
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^[-*]\s+/, ''));
}

function getSubmissionStatusPill(status: CanonBountySubmissionStatus): {
  label: string;
  className: string;
} {
  switch (status) {
    case 'accepted_canon':
      return {
        label: 'Accepted Canon',
        className: 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]',
      };
    case 'shortlisted':
      return {
        label: 'Shortlisted',
        className: 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]',
      };
    case 'archived':
      return {
        label: 'Archived',
        className: 'border-[#DCD9D0] bg-[#F1EFEA] text-[#6E6A63]',
      };
    default:
      return {
        label: 'Submitted',
        className: 'border-[#E2DFD7] bg-[#ECE9E1] text-[#191817]',
      };
  }
}

export function BountyDetailWorkspace({
  snapshot,
  isShowcaseFallback,
  isAuthenticated,
  isCurator = false,
}: BountyDetailWorkspaceProps) {
  const router = useRouter();
  const { bounty, schema0004Applied, canJudge, viewerUserId } = snapshot;

  const [submissions, setSubmissions] = useState<CanonBountySubmission[]>(() =>
    sortSubmissionsForScreening(snapshot.submissions)
  );
  const [viewerSubmission, setViewerSubmission] = useState<CanonBountySubmission | null>(
    snapshot.viewerSubmission
  );

  // Screening Room selection & playback state
  const [activeSubmissionId, setActiveSubmissionId] = useState<string | null>(
    () => sortSubmissionsForScreening(snapshot.submissions)[0]?.id ?? null
  );
  const [isScreeningPlaying, setIsScreeningPlaying] = useState(false);

  // Copy seed feedback state
  const [copiedSeedIndex, setCopiedSeedIndex] = useState<number | null>(null);

  // Submission Form state
  const initialFormRatio: AspectRatio =
    viewerSubmission?.aspect_ratio ??
    (bounty.required_aspect_ratio !== 'mixed'
      ? (bounty.required_aspect_ratio as AspectRatio)
      : '16:9');

  const [sceneTitle, setSceneTitle] = useState(viewerSubmission?.title ?? '');
  const [videoUrlInput, setVideoUrlInput] = useState(() => {
    if (!viewerSubmission) return '';
    if (viewerSubmission.video_provider === 'youtube') {
      return `https://www.youtube.com/watch?v=${viewerSubmission.video_external_id}`;
    }
    if (viewerSubmission.video_provider === 'vimeo') {
      return `https://vimeo.com/${viewerSubmission.video_external_id}`;
    }
    return '';
  });
  const [sceneAspectRatio, setSceneAspectRatio] = useState<AspectRatio>(initialFormRatio);
  const [sceneDuration, setSceneDuration] = useState<string>(
    String(viewerSubmission?.duration_seconds ?? bounty.target_duration_seconds)
  );
  const [selectedTools, setSelectedTools] = useState<string[]>(
    viewerSubmission?.tools_used ?? ['Kling 1.6 Pro', 'Midjourney v7']
  );
  const [customToolInput, setCustomToolInput] = useState('');
  const [directorNotes, setDirectorNotes] = useState(viewerSubmission?.director_notes ?? '');
  const [showLiveEmbedPreview, setShowLiveEmbedPreview] = useState(false);
  const [submittingScene, setSubmittingScene] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  // Host Judging Controls state
  const [feedbackBySubId, setFeedbackBySubId] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const sub of snapshot.submissions) {
      initial[sub.id] = sub.feedback_notes ?? '';
    }
    return initial;
  });
  const [appendEpisodeBySubId, setAppendEpisodeBySubId] = useState<Record<string, boolean>>(
    () => {
      const initial: Record<string, boolean> = {};
      for (const sub of snapshot.submissions) {
        initial[sub.id] = Boolean(bounty.series_id);
      }
      return initial;
    }
  );
  const [reviewingSubId, setReviewingSubId] = useState<string | null>(null);
  const [reviewNotice, setReviewNotice] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    const sorted = sortSubmissionsForScreening(snapshot.submissions);
    setSubmissions(sorted);
    setViewerSubmission(snapshot.viewerSubmission);
    setActiveSubmissionId((prev) =>
      prev && sorted.some((item) => item.id === prev) ? prev : (sorted[0]?.id ?? null)
    );
  }, [snapshot.submissions, snapshot.viewerSubmission]);

  const parsedVideoPreview = useMemo(() => parseVideoUrl(videoUrlInput), [videoUrlInput]);
  const previewThumbUrl = useMemo(() => {
    if (!parsedVideoPreview) return null;
    return getEpisodeThumbnailUrl({
      video_provider: parsedVideoPreview.provider,
      video_external_id: parsedVideoPreview.externalId,
    });
  }, [parsedVideoPreview]);

  const activeSubmission = useMemo(() => {
    if (submissions.length === 0) return null;
    return (
      submissions.find((sub) => sub.id === activeSubmissionId) ?? submissions[0] ?? null
    );
  }, [submissions, activeSubmissionId]);

  const worldRuleLines = useMemo(
    () => renderWorldRuleLines(bounty.world_rules_markdown || ''),
    [bounty.world_rules_markdown]
  );

  const handleCopySeed = async (seedLock: CanonCharacterSeedLock, index: number) => {
    const parts = [
      `Character: ${seedLock.name}`,
      `Seed: ${seedLock.seed}`,
      seedLock.sref_code ? `Style Ref: ${seedLock.sref_code}` : null,
      seedLock.style_notes ? `Notes: ${seedLock.style_notes}` : null,
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(parts.join(' | '));
      setCopiedSeedIndex(index);
      window.setTimeout(() => {
        setCopiedSeedIndex((curr) => (curr === index ? null : curr));
      }, 2000);
    } catch (err) {
      console.warn('[BountyDetailWorkspace] clipboard copy failed:', err);
    }
  };

  const toggleToolPill = (toolName: string) => {
    setSelectedTools((prev) => {
      const exists = prev.some((t) => t.toLowerCase() === toolName.toLowerCase());
      if (exists) {
        return prev.filter((t) => t.toLowerCase() !== toolName.toLowerCase());
      }
      if (prev.length >= 15) return prev;
      return [...prev, toolName];
    });
  };

  const handleAddCustomTool = () => {
    const cleaned = customToolInput.trim().slice(0, 60);
    if (!cleaned) return;
    if (!selectedTools.some((t) => t.toLowerCase() === cleaned.toLowerCase())) {
      setSelectedTools((prev) => (prev.length < 15 ? [...prev, cleaned] : prev));
    }
    setCustomToolInput('');
  };

  const handleSubmissionFormSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);

    if (sceneTitle.trim().length < 2) {
      setSubmitError('Enter a scene title (at least 2 characters).');
      return;
    }

    if (!parsedVideoPreview) {
      setSubmitError(
        'Paste a valid external YouTube or Vimeo video URL. Raw MP4/MOV uploads are disabled.'
      );
      return;
    }

    const durationNum = Number.parseInt(sceneDuration, 10);
    if (!Number.isFinite(durationNum) || durationNum < 5 || durationNum > 600) {
      setSubmitError('Runtime must be between 5 and 600 seconds.');
      return;
    }

    const payload: BountySubmissionPayload = {
      title: sceneTitle.trim(),
      video_url: videoUrlInput.trim(),
      aspect_ratio: sceneAspectRatio,
      duration_seconds: durationNum,
      tools_used: selectedTools,
      director_notes: directorNotes.trim(),
    };

    setSubmittingScene(true);
    try {
      const response = await fetch(`/api/bounties/${bounty.id}/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as {
        error?: string;
        submission?: CanonBountySubmission;
      };

      if (!response.ok || !data.submission) {
        setSubmitError(data.error ?? 'Unable to submit scene entry.');
        return;
      }

      const savedSub: CanonBountySubmission = {
        ...data.submission,
        submitterCreator: viewerSubmission?.submitterCreator ?? {
          id: data.submission.submitter_creator_id,
          handle: 'you',
          display_name: 'Your Channel',
          bio: null,
          avatar_url: null,
          profile_class: 'maker',
          maker_level: 1,
          maker_badge_active: false,
        },
      };

      setViewerSubmission(savedSub);
      setSubmissions((prev) =>
        sortSubmissionsForScreening([
          savedSub,
          ...prev.filter((item) => item.id !== savedSub.id && item.submitter_user_id !== viewerUserId),
        ])
      );
      setActiveSubmissionId(savedSub.id);
      setSubmitSuccess(
        'Scene entry saved to the Screening Room! The host will review it for Official Canon.'
      );
      router.refresh();
    } catch (err) {
      console.error('[BountyDetailWorkspace] submission error:', err);
      setSubmitError('Network error while submitting your scene. Please try again.');
    } finally {
      setSubmittingScene(false);
    }
  };

  const handleReviewAction = async (
    sub: CanonBountySubmission,
    nextStatus: 'shortlisted' | 'accepted_canon' | 'archived'
  ) => {
    setReviewNotice(null);
    setReviewingSubId(sub.id);

    const feedbackVal = (feedbackBySubId[sub.id] ?? '').trim();
    const shouldAppendEpisode =
      nextStatus === 'accepted_canon' &&
      Boolean(bounty.series_id) &&
      (appendEpisodeBySubId[sub.id] ?? true);

    const payload: BountyReviewPayload = {
      submissionId: sub.id,
      status: nextStatus,
      feedback_notes: feedbackVal || null,
      appendAsEpisode: shouldAppendEpisode,
    };

    try {
      const response = await fetch(`/api/bounties/${bounty.id}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as {
        error?: string;
        submission?: Partial<CanonBountySubmission>;
        episodeAppended?: boolean;
        badgePromoted?: boolean;
      };

      if (!response.ok) {
        setReviewNotice({
          type: 'error',
          message: data.error ?? 'Unable to record judging decision.',
        });
        return;
      }

      setSubmissions((prev) =>
        sortSubmissionsForScreening(
          prev.map((item) =>
            item.id === sub.id
              ? {
                  ...item,
                  status: nextStatus,
                  feedback_notes: feedbackVal || null,
                  promoted_episode_id:
                    data.submission?.promoted_episode_id ?? item.promoted_episode_id,
                  submitterCreator:
                    nextStatus === 'accepted_canon' && bounty.grants_artisan_badge
                      ? {
                          ...item.submitterCreator,
                          profile_class: 'maker',
                          maker_level:
                            item.submitterCreator.maker_level &&
                            item.submitterCreator.maker_level >= 2
                              ? item.submitterCreator.maker_level
                              : 2,
                          maker_badge_active: true,
                        }
                      : item.submitterCreator,
                }
              : item
          )
        )
      );

      const summaryParts: string[] = [];
      if (nextStatus === 'accepted_canon') {
        summaryParts.push(`"${sub.title}" accepted into Official Canon.`);
        if (data.episodeAppended) summaryParts.push('Appended as next episode in parent Series.');
        if (data.badgePromoted) summaryParts.push('Submitter promoted to Lv. 2 Artisan Maker Badge.');
      } else if (nextStatus === 'shortlisted') {
        summaryParts.push(`"${sub.title}" moved to Shortlist.`);
      } else {
        summaryParts.push(`"${sub.title}" archived.`);
      }

      setReviewNotice({
        type: 'success',
        message: summaryParts.join(' '),
      });
      router.refresh();
    } catch (err) {
      console.error('[BountyDetailWorkspace] review error:', err);
      setReviewNotice({
        type: 'error',
        message: 'Network error while updating judging review.',
      });
    } finally {
      setReviewingSubId(null);
    }
  };

  return (
    <div className="px-4 sm:px-5 md:px-0 pt-5 md:pt-0 space-y-6">
      {/* Back Navigation + Header Card */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/bounties"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Back to Open-Canon Arena</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            {isShowcaseFallback && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#C84B31]/30 bg-[#F9ECE8] px-3 py-1 text-[11px] font-semibold text-[#C84B31]">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Showcase Preview</span>
              </span>
            )}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold ${
                bounty.status === 'open'
                  ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                  : bounty.status === 'judging'
                    ? 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
                    : 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
              }`}
            >
              <span>
                {bounty.status === 'open'
                  ? 'Open for Scenes'
                  : bounty.status === 'judging'
                    ? 'Judging Active'
                    : 'Canonized & Closed'}
              </span>
            </span>
          </div>
        </div>

        {/* Calm Pre-0004 or Showcase Notice */}
        {(isShowcaseFallback || !schema0004Applied) && (
          <div
            role="status"
            className="rounded-2xl border border-[#C84B31]/30 bg-[#FCF9F6] p-4 sm:p-5 flex items-start gap-3"
          >
            <Database className="h-4 w-4 text-[#C84B31] mt-0.5 shrink-0" aria-hidden="true" />
            <div className="space-y-1 text-xs text-[#6E6A63]">
              <p className="font-semibold text-[#191817]">
                {isCurator && !schema0004Applied
                  ? 'Showcase Trial Mode — Migration 0004 Pending'
                  : 'Viewing Showcase Canon Brief'}
              </p>
              <p className="leading-relaxed">
                {isCurator ? (
                  <>
                    This Open-Canon World Kit is ready for exploration. Apply{' '}
                    <span className="font-semibold text-[#191817]">
                      supabase/migrations/0004_maker_hub_and_canon_bounties.sql
                    </span>{' '}
                    in Supabase SQL Editor to persist live Apprentice scene entries and canon reviews.
                  </>
                ) : (
                  'This Open-Canon World Kit is displayed as a showcase preview. Explore the locked seeds, framing ratio, and rules below.'
                )}
              </p>
            </div>
          </div>
        )}

        {/* Title & Host Metadata Folio */}
        <section className="rounded-2xl border border-[#E2DFD7] bg-white p-6 sm:p-8 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-5">
            <div className="space-y-3 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6A63]">
                <span className="rounded-full bg-[#F1EFEA] px-3 py-1 font-medium text-[#191817]">
                  {bounty.genre_tag}
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Film className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Required Frame: {bounty.required_aspect_ratio}</span>
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Target: {formatDuration(bounty.target_duration_seconds)}</span>
                </span>
              </div>

              <h1 className="font-serif text-3xl sm:text-4xl font-medium tracking-[-0.02em] text-[#191817]">
                {bounty.title}
              </h1>

              {/* Host & ClassBadgePill */}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={`/creator/${bounty.hostCreator.handle}`}
                  className="inline-flex min-h-[44px] items-center gap-2.5 rounded-full border border-[#E2DFD7] bg-[#F6F4EF] pl-1.5 pr-3.5 py-1 hover:bg-[#ECE9E1] transition-colors"
                >
                  <span className="flex h-7 w-7 items-center justify-center overflow-hidden rounded-full bg-white text-[11px] font-semibold text-[#191817]">
                    <SafeImage
                      src={bounty.hostCreator.avatar_url}
                      alt={bounty.hostCreator.display_name}
                      className="h-full w-full object-cover"
                      fallback={
                        <span>
                          {(bounty.hostCreator.display_name || 'FF').slice(0, 2).toUpperCase()}
                        </span>
                      }
                    />
                  </span>
                  <span className="text-xs font-semibold text-[#191817]">
                    {bounty.hostCreator.display_name}
                  </span>
                  <span className="text-xs text-[#6E6A63]">@{bounty.hostCreator.handle}</span>
                </Link>

                <ClassBadgePill creator={bounty.hostCreator} size="md" />
              </div>
            </div>

            {/* Reward Seal & Parent Series Card */}
            <div className="w-full lg:w-80 shrink-0 space-y-3">
              <div className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/70 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#3B6E5C]">
                    Canon Reward Seal
                  </span>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-[#191817] tabular-nums border border-[#3B6E5C]/20">
                    +{bounty.xp_reward} XP
                  </span>
                </div>
                {bounty.grants_artisan_badge ? (
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-[#3B6E5C]">
                    <Award className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Grants Lv. 2 Artisan Maker Badge</span>
                  </p>
                ) : (
                  <p className="text-xs font-medium text-[#191817]">
                    Official Anthology Credit &amp; Guild XP
                  </p>
                )}
              </div>

              {bounty.parentSeries && (
                <Link
                  href={`/series/${bounty.parentSeries.slug}`}
                  className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-4 py-3 hover:bg-[#ECE9E1] transition-colors group"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                      <Layers className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                      <span>Parent Canon Universe</span>
                    </p>
                    <p className="truncate font-serif text-base font-medium text-[#191817] group-hover:text-[#C84B31] transition-colors">
                      {bounty.parentSeries.title}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[#6E6A63] shrink-0" aria-hidden="true" />
                </Link>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Main 2-Column Workspace: Locked World Canon Kit + Submission Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (7 cols): Locked World Canon Kit */}
        <div className="lg:col-span-7 space-y-6">
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-5">
            <div className="flex items-center justify-between gap-3 border-b border-[#E2DFD7] pb-3.5">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  Locked World Canon Kit
                </h2>
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63] tabular-nums">
                {bounty.locked_character_seeds.length} Character{' '}
                {bounty.locked_character_seeds.length === 1 ? 'Lock' : 'Locks'}
              </span>
            </div>

            {/* Narrative Prompt Brief */}
            <div className="space-y-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                Narrative Prompt Brief
              </h3>
              <p className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/75 p-4 text-sm leading-relaxed text-[#191817]">
                {bounty.prompt_brief}
              </p>
            </div>

            {/* World & Cinematography Rules */}
            {worldRuleLines.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                  World &amp; Cinematography Rules
                </h3>
                <ul className="space-y-2 rounded-xl border border-[#E2DFD7] bg-white p-4">
                  {worldRuleLines.map((rule, idx) => (
                    <li
                      key={idx}
                      className="flex items-start gap-2.5 text-xs sm:text-sm leading-relaxed text-[#191817]"
                    >
                      <span
                        aria-hidden="true"
                        className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-[#C84B31]"
                      />
                      <span>{rule}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Locked Character Seed Cards */}
            <div className="space-y-3">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]">
                Locked Character Seeds &amp; --sref Anchors
              </h3>

              {bounty.locked_character_seeds.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#DCD9D0] bg-[#F1EFEA]/60 p-4 text-xs text-[#6E6A63]">
                  Open character casting — match the World &amp; Cinematography Rules above.
                </p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {bounty.locked_character_seeds.map((seedLock, idx) => {
                    const isCopied = copiedSeedIndex === idx;
                    return (
                      <article
                        key={`${seedLock.name}-${idx}`}
                        className="min-w-0 rounded-xl border border-[#DCD9D0] bg-[#ECEAE4] p-1"
                      >
                        <div className="flex h-full flex-col justify-between gap-3 rounded-lg bg-white p-4">
                          <div className="space-y-2">
                            <div className="flex items-start justify-between gap-2">
                              <h4 className="font-serif text-base font-medium text-[#191817]">
                                {seedLock.name}
                              </h4>
                              <Lock
                                className="h-3.5 w-3.5 text-[#3B6E5C] shrink-0 mt-1"
                                aria-hidden="true"
                              />
                            </div>

                            <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
                              <span className="rounded-md bg-[#ECE9E1] px-2 py-0.5 font-semibold text-[#191817]">
                                Seed: {seedLock.seed}
                              </span>
                              {seedLock.sref_code && (
                                <span className="rounded-md border border-[#E2DFD7] bg-[#F6F4EF] px-2 py-0.5 font-medium text-[#191817]">
                                  {seedLock.sref_code}
                                </span>
                              )}
                            </div>

                            {seedLock.style_notes && (
                              <p className="text-xs leading-relaxed text-[#6E6A63]">
                                {seedLock.style_notes}
                              </p>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => handleCopySeed(seedLock, idx)}
                            className={`inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full border text-xs font-semibold transition-colors ${
                              isCopied
                                ? 'border-[#3B6E5C] bg-[#E6EFEA] text-[#3B6E5C]'
                                : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                            }`}
                          >
                            {isCopied ? (
                              <>
                                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Copied Seed Lock</span>
                              </>
                            ) : (
                              <>
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Copy Seed</span>
                              </>
                            )}
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </div>

        {/* Right Column (5 cols): Apprentice Scene Submission Form */}
        <div className="lg:col-span-5">
          <section className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-4">
            <div className="flex items-center justify-between gap-2 border-b border-[#E2DFD7] pb-3.5">
              <div className="flex items-center gap-2">
                <Video className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                <h2 className="font-serif text-xl font-medium text-[#191817]">
                  Submit Apprentice Scene
                </h2>
              </div>
              <span className="text-[11px] font-medium text-[#6E6A63]">External Embed Only</span>
            </div>

            {bounty.status !== 'open' ? (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-5 space-y-2">
                <p className="font-serif text-lg font-medium text-[#191817]">
                  Submissions Closed for This Trial
                </p>
                <p className="text-xs leading-relaxed text-[#6E6A63]">
                  This bounty is currently in{' '}
                  <strong className="text-[#191817]">{bounty.status}</strong> phase. Screen the
                  submitted entries below or browse other open trials in the Arena.
                </p>
                <Link
                  href="/bounties"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6]"
                >
                  <span>Browse Open Bounties</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
            ) : !isAuthenticated ? (
              <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/85 p-5 space-y-4">
                <div className="space-y-1.5">
                  <p className="font-serif text-lg font-medium text-[#191817]">
                    Ready to direct this scene?
                  </p>
                  <p className="text-xs leading-relaxed text-[#6E6A63]">
                    Sign in to submit your YouTube or Vimeo scene entry, compete for Official
                    Canon, and unlock your Lv. 2 Artisan Maker Badge.
                  </p>
                </div>
                <Link
                  href={`/login?next=${encodeURIComponent(`/bounties/${bounty.slug}`)}`}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 transition-opacity"
                >
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>Sign in to Submit Scene</span>
                </Link>
              </div>
            ) : viewerSubmission && viewerSubmission.status !== 'submitted' ? (
              <div className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/65 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[#3B6E5C]">
                    Your Entry Status
                  </span>
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      getSubmissionStatusPill(viewerSubmission.status).className
                    }`}
                  >
                    {getSubmissionStatusPill(viewerSubmission.status).label}
                  </span>
                </div>
                <p className="font-serif text-lg font-medium text-[#191817]">
                  {viewerSubmission.title}
                </p>
                {viewerSubmission.feedback_notes && (
                  <p className="rounded-lg border border-[#E2DFD7] bg-white p-3 text-xs text-[#6E6A63] leading-relaxed">
                    <strong className="text-[#191817]">Host Feedback:</strong>{' '}
                    {viewerSubmission.feedback_notes}
                  </p>
                )}
              </div>
            ) : (
              <form onSubmit={handleSubmissionFormSubmit} className="space-y-4">
                {(!schema0004Applied || isShowcaseFallback) && (
                  <div className="rounded-xl border border-[#C84B31]/30 bg-[#FCF9F6] p-3 text-xs text-[#6E6A63] leading-relaxed">
                    {isCurator ? (
                      <>
                        Live submission persistence unlocks once migration{' '}
                        <strong className="text-[#191817]">0004</strong> is applied in Supabase.
                      </>
                    ) : (
                      'Showcase preview — submissions are not persisted for this sample brief.'
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="sub-video-url"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    YouTube or Vimeo URL
                  </label>
                  <input
                    id="sub-video-url"
                    type="text"
                    required
                    value={videoUrlInput}
                    onChange={(e) => {
                      setVideoUrlInput(e.target.value);
                      setShowLiveEmbedPreview(false);
                    }}
                    placeholder="https://www.youtube.com/watch?v=... or https://vimeo.com/..."
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-xs sm:text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                  <p className="text-[11px] text-[#6E6A63]">
                    External YouTube or Vimeo links only.
                  </p>
                </div>

                {/* Live Thumbnail / Embed Check */}
                {videoUrlInput.trim().length > 0 && (
                  <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 space-y-2.5">
                    {parsedVideoPreview ? (
                      <>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#3B6E5C]">
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              Detected {parsedVideoPreview.provider.toUpperCase()} ·{' '}
                              <span className="tabular-nums">{parsedVideoPreview.externalId}</span>
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowLiveEmbedPreview((prev) => !prev)}
                            className="inline-flex min-h-[44px] items-center rounded-full border border-[#E2DFD7] bg-white px-3 text-[11px] font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                          >
                            {showLiveEmbedPreview ? 'Show Thumbnail' : 'Test Embed'}
                          </button>
                        </div>

                        <div className="overflow-hidden rounded-lg bg-[#161514] aspect-video">
                          {showLiveEmbedPreview ? (
                            <iframe
                              src={getPreviewEmbedUrl(
                                parsedVideoPreview.provider,
                                parsedVideoPreview.externalId,
                                true
                              )}
                              title="Scene submission embed preview"
                              className="h-full w-full border-0"
                              allow="autoplay; fullscreen; picture-in-picture"
                              allowFullScreen
                            />
                          ) : previewThumbUrl ? (
                            <SafeImage
                              src={previewThumbUrl}
                              alt="Video thumbnail preview"
                              className="h-full w-full object-cover"
                              fallback={
                                <div className="flex h-full items-center justify-center text-xs text-[#FAF9F6]/70">
                                  External embed ready
                                </div>
                              }
                            />
                          ) : (
                            <div className="flex h-full items-center justify-center gap-2 text-xs text-[#FAF9F6]/80">
                              <Play className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                              <span>Vimeo embed verified — click Test Embed to preview</span>
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <p className="flex items-center gap-1.5 text-xs font-medium text-[#C84B31]">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>Unrecognized video URL. Paste a standard YouTube or Vimeo link.</span>
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label
                    htmlFor="sub-title"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Scene Title
                  </label>
                  <input
                    id="sub-title"
                    type="text"
                    required
                    value={sceneTitle}
                    onChange={(e) => setSceneTitle(e.target.value)}
                    placeholder="e.g. Alley Drop 03:15 AM"
                    className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="sub-ratio"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      Aspect Ratio
                    </label>
                    <select
                      id="sub-ratio"
                      value={sceneAspectRatio}
                      onChange={(e) => setSceneAspectRatio(e.target.value as AspectRatio)}
                      className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                    >
                      {SUBMISSION_ASPECT_RATIOS.map((ratio) => (
                        <option key={ratio} value={ratio}>
                          {ratio}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="sub-duration"
                      className="block text-xs font-semibold text-[#191817]"
                    >
                      Runtime (sec)
                    </label>
                    <input
                      id="sub-duration"
                      type="number"
                      min={5}
                      max={600}
                      required
                      value={sceneDuration}
                      onChange={(e) => setSceneDuration(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-sm text-[#191817] tabular-nums focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {/* Tools Used Pills */}
                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-[#191817]">
                    AI Tools Used
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {PRESET_TOOLS.map((tool) => {
                      const active = selectedTools.some(
                        (item) => item.toLowerCase() === tool.toLowerCase()
                      );
                      return (
                        <button
                          key={tool}
                          type="button"
                          onClick={() => toggleToolPill(tool)}
                          className={`inline-flex min-h-[44px] items-center rounded-full border px-3 text-xs font-medium transition-colors ${
                            active
                              ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                              : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                          }`}
                        >
                          {tool}
                        </button>
                      );
                    })}
                    {selectedTools
                      .filter(
                        (tool) =>
                          !PRESET_TOOLS.some((p) => p.toLowerCase() === tool.toLowerCase())
                      )
                      .map((customTool) => (
                        <button
                          key={customTool}
                          type="button"
                          onClick={() => toggleToolPill(customTool)}
                          className="inline-flex min-h-[44px] items-center gap-1 rounded-full border border-[#191817] bg-[#191817] px-3 text-xs font-medium text-[#FAF9F6]"
                        >
                          <span>{customTool}</span>
                          <span aria-hidden="true">×</span>
                        </button>
                      ))}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={customToolInput}
                      onChange={(e) => setCustomToolInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCustomTool();
                        }
                      }}
                      placeholder="Add another tool (e.g. Kling 2.0)..."
                      aria-label="Add custom AI tool"
                      className="min-h-[44px] flex-1 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomTool}
                      className="inline-flex min-h-[44px] items-center rounded-xl border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1]"
                    >
                      Add
                    </button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="sub-notes"
                    className="block text-xs font-semibold text-[#191817]"
                  >
                    Director Notes &amp; Seed Compliance
                  </label>
                  <textarea
                    id="sub-notes"
                    rows={3}
                    value={directorNotes}
                    onChange={(e) => setDirectorNotes(e.target.value)}
                    placeholder="Explain how you locked the character seed, pacing, and lighting continuity..."
                    className="w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3 text-xs sm:text-sm text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </div>

                {submitError && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#C84B31]/30 bg-[#F9ECE8] px-3.5 py-2.5 text-xs font-medium text-[#C84B31]"
                  >
                    {submitError}
                  </div>
                )}

                {submitSuccess && (
                  <div
                    role="status"
                    className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 py-2.5 text-xs font-medium text-[#3B6E5C]"
                  >
                    {submitSuccess}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submittingScene}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-60 transition-opacity"
                >
                  <Sparkles className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
                  <span>
                    {submittingScene
                      ? 'Submitting Scene Entry...'
                      : viewerSubmission
                        ? 'Update My Scene Entry'
                        : 'Submit Scene to Screening Room'}
                  </span>
                </button>
              </form>
            )}
          </section>
        </div>
      </div>

      {/* Screening Room & Judging Controls */}
      <section
        aria-label="Screening Room and Judging Controls"
        className="rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-7 shadow-[0_6px_24px_rgba(25,24,23,0.06)] space-y-6"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Tv className="h-4 w-4 text-[#C84B31]" aria-hidden="true" />
              <h2 className="font-serif text-2xl font-medium text-[#191817]">
                Screening Room &amp; Canon Review
              </h2>
            </div>
            <p className="text-xs text-[#6E6A63]">
              Accepted Canon scenes appear first with Sage provenance seals.
              {canJudge && ' Host & Curator judging controls are unlocked below.'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {canJudge && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#191817] bg-[#191817] px-3 py-1 text-[11px] font-semibold text-[#FAF9F6]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
                <span>Judging Unlocked</span>
              </span>
            )}
            <span className="rounded-full bg-[#ECE9E1] px-3 py-1 text-xs font-semibold text-[#191817] tabular-nums">
              {submissions.length} {submissions.length === 1 ? 'Entry' : 'Entries'}
            </span>
          </div>
        </div>

        {reviewNotice && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-3 text-xs font-medium ${
              reviewNotice.type === 'success'
                ? 'border-[#3B6E5C]/30 bg-[#E6EFEA] text-[#3B6E5C]'
                : 'border-[#C84B31]/30 bg-[#F9ECE8] text-[#C84B31]'
            }`}
          >
            {reviewNotice.message}
          </div>
        )}

        {submissions.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#DCD9D0] bg-[#F1EFEA]/65 p-8 text-center space-y-2">
            <p className="font-serif text-xl font-medium text-[#191817]">
              The Screening Room is waiting for the first cut
            </p>
            <p className="text-xs text-[#6E6A63] max-w-md mx-auto leading-relaxed">
              Once an Apprentice links a YouTube or Vimeo scene matching the Locked World Canon
              Kit, it screens here on the theater screening stage for judging.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {/* Active Cinema Stage (#161514) */}
            {activeSubmission && (
              <div className="space-y-3">
                <AspectRatioFrame ratio={activeSubmission.aspect_ratio}>
                  {isScreeningPlaying ? (
                    <iframe
                      src={getPreviewEmbedUrl(
                        activeSubmission.video_provider,
                        activeSubmission.video_external_id,
                        false
                      )}
                      title={activeSubmission.title}
                      className="h-full w-full border-0"
                      allow="accelerometer; gyroscope; autoplay; fullscreen; encrypted-media; picture-in-picture"
                      allowFullScreen
                    />
                  ) : (
                    <div className="relative flex h-full w-full items-center justify-center bg-[#161514]">
                      {getEpisodeThumbnailUrl({
                        video_provider: activeSubmission.video_provider,
                        video_external_id: activeSubmission.video_external_id,
                      }) && (
                        <SafeImage
                          src={getEpisodeThumbnailUrl({
                            video_provider: activeSubmission.video_provider,
                            video_external_id: activeSubmission.video_external_id,
                          })}
                          alt={activeSubmission.title}
                          className="h-full w-full object-cover opacity-80"
                          fallback={null}
                        />
                      )}
                      <div className="absolute inset-0 bg-gradient-to-t from-[#161514]/85 via-[#161514]/30 to-transparent" />
                      <button
                        type="button"
                        onClick={() => setIsScreeningPlaying(true)}
                        className="relative z-10 inline-flex min-h-[48px] items-center gap-2.5 rounded-full bg-[#FAF9F6] px-6 text-xs font-semibold text-[#191817] shadow-xl hover:bg-white transition-colors"
                      >
                        <Play className="h-4 w-4 fill-current text-[#C84B31]" aria-hidden="true" />
                        <span>Screen Entry: {activeSubmission.title}</span>
                      </button>
                    </div>
                  )}
                </AspectRatioFrame>

                {/* Active Entry Strip */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-4 py-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                          getSubmissionStatusPill(activeSubmission.status).className
                        }`}
                      >
                        {activeSubmission.status === 'accepted_canon' && (
                          <Award className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{getSubmissionStatusPill(activeSubmission.status).label}</span>
                      </span>
                      <span className="text-xs text-[#6E6A63] tabular-nums">
                        {activeSubmission.aspect_ratio} ·{' '}
                        {formatDuration(activeSubmission.duration_seconds)}
                      </span>
                    </div>
                    <h3 className="font-serif text-lg font-medium text-[#191817]">
                      {activeSubmission.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/creator/${activeSubmission.submitterCreator.handle}`}
                      className="text-xs font-semibold text-[#191817] hover:text-[#C84B31]"
                    >
                      @{activeSubmission.submitterCreator.handle}
                    </Link>
                    <ClassBadgePill creator={activeSubmission.submitterCreator} size="sm" />
                    {activeSubmission.promoted_episode_id && bounty.parentSeries && (
                      <Link
                        href={`/series/${bounty.parentSeries.slug}`}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#3B6E5C] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
                      >
                        <span>Watch in Series</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Submissions Queue + Host Judging Deck */}
            <div className="grid gap-4 md:grid-cols-2">
              {submissions.map((sub) => {
                const statusInfo = getSubmissionStatusPill(sub.status);
                const isSelected = activeSubmission?.id === sub.id;
                const isReviewingThis = reviewingSubId === sub.id;
                const initials = (
                  sub.submitterCreator.display_name ||
                  sub.submitterCreator.handle ||
                  'AP'
                )
                  .slice(0, 2)
                  .toUpperCase();

                return (
                  <article
                    key={sub.id}
                    className={`min-w-0 rounded-xl border p-4 sm:p-5 space-y-4 transition-colors ${
                      sub.status === 'accepted_canon'
                        ? 'border-[#3B6E5C]/40 bg-[#E6EFEA]/30'
                        : isSelected
                          ? 'border-[#191817] bg-[#F6F4EF]/75'
                          : 'border-[#E2DFD7] bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#ECE9E1] text-[11px] font-semibold text-[#191817]">
                          <SafeImage
                            src={sub.submitterCreator.avatar_url}
                            alt={sub.submitterCreator.display_name}
                            className="h-full w-full object-cover"
                            fallback={<span>{initials}</span>}
                          />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#191817]">
                            {sub.submitterCreator.display_name}
                          </p>
                          <p className="truncate text-[11px] text-[#6E6A63]">
                            @{sub.submitterCreator.handle}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <ClassBadgePill creator={sub.submitterCreator} size="sm" />
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusInfo.className}`}
                        >
                          {sub.status === 'accepted_canon' && (
                            <Award className="h-3 w-3" aria-hidden="true" />
                          )}
                          <span>{statusInfo.label}</span>
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <h3 className="font-serif text-lg font-medium text-[#191817]">{sub.title}</h3>
                      <p className="text-[11px] text-[#6E6A63] tabular-nums">
                        {sub.video_provider.toUpperCase()} · {sub.aspect_ratio} ·{' '}
                        {formatDuration(sub.duration_seconds)}
                      </p>
                      {sub.director_notes && (
                        <p className="text-xs leading-relaxed text-[#6E6A63]">
                          {sub.director_notes}
                        </p>
                      )}
                    </div>

                    {sub.tools_used.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {sub.tools_used.map((tool) => (
                          <span
                            key={tool}
                            className="rounded-full bg-[#ECE9E1] px-2.5 py-0.5 text-[11px] font-medium text-[#191817]"
                          >
                            {tool}
                          </span>
                        ))}
                      </div>
                    )}

                    {sub.feedback_notes && (
                      <div className="rounded-lg border border-[#E2DFD7] bg-white px-3 py-2 text-xs text-[#6E6A63]">
                        <strong className="text-[#191817]">Host Notes:</strong> {sub.feedback_notes}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveSubmissionId(sub.id);
                          setIsScreeningPlaying(true);
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                        <span>{isSelected && isScreeningPlaying ? 'Screening Now' : 'Screen Entry'}</span>
                      </button>

                      {sub.promoted_episode_id && bounty.parentSeries && (
                        <Link
                          href={`/series/${bounty.parentSeries.slug}`}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 text-xs font-semibold text-[#3B6E5C]"
                        >
                          <span>Promoted Canon Episode</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      )}
                    </div>

                    {/* Host / Curator Judging Controls */}
                    {canJudge && (
                      <div className="border-t border-[#E2DFD7] pt-3.5 space-y-3">
                        <div className="space-y-1">
                          <label
                            htmlFor={`feedback-${sub.id}`}
                            className="block text-[11px] font-semibold uppercase tracking-wider text-[#6E6A63]"
                          >
                            Host Review Notes
                          </label>
                          <input
                            id={`feedback-${sub.id}`}
                            type="text"
                            value={feedbackBySubId[sub.id] ?? ''}
                            onChange={(e) =>
                              setFeedbackBySubId((prev) => ({
                                ...prev,
                                [sub.id]: e.target.value,
                              }))
                            }
                            placeholder="Optional continuity feedback or canon citation..."
                            className="min-h-[44px] w-full rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3 text-xs text-[#191817] placeholder:text-[#6E6A63] focus:border-[#191817] focus:bg-white focus:outline-none"
                          />
                        </div>

                        {bounty.series_id && bounty.parentSeries && !sub.promoted_episode_id && (
                          <label className="flex min-h-[44px] items-center gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF]/80 px-3 py-2 text-xs text-[#191817] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={appendEpisodeBySubId[sub.id] ?? true}
                              onChange={(e) =>
                                setAppendEpisodeBySubId((prev) => ({
                                  ...prev,
                                  [sub.id]: e.target.checked,
                                }))
                              }
                              className="h-4 w-4 accent-[#3B6E5C]"
                            />
                            <span>
                              Append directly as next episode in{' '}
                              <strong className="font-semibold">
                                {bounty.parentSeries.title}
                              </strong>
                            </span>
                          </label>
                        )}

                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isReviewingThis}
                            onClick={() => handleReviewAction(sub, 'shortlisted')}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#191817] px-3.5 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
                          >
                            <Star className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Shortlist</span>
                          </button>

                          <button
                            type="button"
                            disabled={isReviewingThis}
                            onClick={() => handleReviewAction(sub, 'accepted_canon')}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full bg-[#3B6E5C] px-4 text-xs font-semibold text-[#FAF9F6] hover:opacity-90 disabled:opacity-50 transition-opacity"
                          >
                            <Award className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              {isReviewingThis ? 'Recording...' : 'Accept Into Official Canon'}
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={isReviewingThis}
                            onClick={() => handleReviewAction(sub, 'archived')}
                            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#6E6A63] hover:text-[#191817] hover:bg-[#ECE9E1] disabled:opacity-50 transition-colors"
                          >
                            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Archive</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
