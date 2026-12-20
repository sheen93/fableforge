'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Film,
  ShieldCheck,
} from 'lucide-react';
import type {
  Episode,
  SeriesRatingSummary,
  ShowBible,
} from '@/lib/types/database.types';
import type {
  EpisodeXRayCue,
  PlayerSeekCommand,
  XRayEpisodeTimeline,
} from '@/lib/types/phase7-comfy-xray.types';
import type {
  EndorsementCategory,
  SeriesLorePost,
  SeriesPlotPollWithTallies,
  StoryboardPilotFrame,
} from '@/lib/types/phase10-community-pilots-hooks.types';
import {
  findActiveXRayCueAtTime,
  formatTimecode,
  resolveEpisodeXRayTimeline,
} from '@/lib/xray/timeline-cue-engine';
import type { MakerLevel, ProfileClass } from '@/lib/constants/classes';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SequentialPlayer } from '@/components/player/SequentialPlayer';
import {
  ShowBibleTabs,
  type ShowBibleTabKey,
} from '@/components/showbible/ShowBibleTabs';
import { XRayStageOverlayBar } from '@/components/theater/XRayStageOverlayBar';
import { BookmarkButton } from '@/components/social/BookmarkButton';
import { SeriesRatingControl } from '@/components/social/SeriesRatingControl';
import { SafeImage } from '@/components/ui/SafeImage';
import { recordWatchProgress } from '@/lib/storage/watch-progress';
import {
  isEpisodeSaved,
  toggleSavedEpisode,
} from '@/lib/storage/vault-storage';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';

const StoryboardPilotStage = dynamic(
  () =>
    import('@/components/player/StoryboardPilotStage').then(
      (mod) => mod.StoryboardPilotStage
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[280px] w-full items-center justify-center rounded-2xl bg-[#161514] text-xs font-medium text-[#FAF9F6]/70">
        Loading Storyboard Pilot stage…
      </div>
    ),
  }
);

const CraftEndorsementBar = dynamic(
  () =>
    import('@/components/hooked/CraftEndorsementBar').then(
      (mod) => mod.CraftEndorsementBar
    ),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-[68px] w-full rounded-2xl border border-[#E2DFD7] bg-white/80" />
    ),
  }
);

const SeriesLoreCommunityPanel = dynamic(
  () =>
    import('@/components/community/SeriesLoreCommunityPanel').then(
      (mod) => mod.SeriesLoreCommunityPanel
    ),
  {
    ssr: false,
    loading: () => (
      <div className="min-h-[160px] w-full rounded-2xl border border-[#E2DFD7] bg-white/80" />
    ),
  }
);

interface SeriesTheaterProps {
  seriesId: string;
  seriesSlug: string;
  seriesTitle: string;
  seriesLogline: string;
  seriesSynopsis: string | null;
  seriesPosterUrl: string | null;
  genreTags: string[];
  endorsements: {
    consistency: number;
    lore: number;
    sound: number;
  };
  creatorHandle: string;
  creatorName: string;
  creatorAvatarUrl: string | null;
  creatorClass?: ProfileClass;
  creatorMakerLevel?: MakerLevel;
  creatorMakerBadgeActive?: boolean;
  uscoVerified: boolean;
  episodes: Episode[];
  showBibles: ShowBible[];
  initialXRayCues?: EpisodeXRayCue[];
  initialEpisodeIndex: number;
  initialTab?: ShowBibleTabKey;
  ratingSummary: SeriesRatingSummary;
  initialBookmarked: boolean;
  isAuthenticated: boolean;
  initialLorePosts?: SeriesLorePost[];
  initialPlotPolls?: SeriesPlotPollWithTallies[];
  initialEndorsedCategories?: EndorsementCategory[];
  initialStackSaved?: boolean;
  initialSubscribed?: boolean;
  initialGreenlitEpisodeIds?: string[];
  isSeriesOwnerOrCurator?: boolean;
  isCurator?: boolean;
  schema0010Applied?: boolean;
}

const VAULT_EVENT_NAME = 'ff-vault-change';

function subscribeVaultChange(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('storage', callback);
  window.addEventListener(VAULT_EVENT_NAME, callback);
  return () => {
    window.removeEventListener('storage', callback);
    window.removeEventListener(VAULT_EVENT_NAME, callback);
  };
}

export function SeriesTheater({
  seriesId,
  seriesSlug,
  seriesTitle,
  seriesLogline,
  seriesSynopsis,
  seriesPosterUrl,
  genreTags,
  endorsements,
  creatorHandle,
  creatorName,
  creatorAvatarUrl,
  creatorClass,
  creatorMakerLevel,
  creatorMakerBadgeActive,
  uscoVerified,
  episodes,
  showBibles,
  initialXRayCues = [],
  initialEpisodeIndex,
  initialTab,
  ratingSummary,
  initialBookmarked,
  isAuthenticated,
  initialLorePosts = [],
  initialPlotPolls = [],
  initialEndorsedCategories = [],
  initialStackSaved = false,
  initialSubscribed = false,
  initialGreenlitEpisodeIds = [],
  isSeriesOwnerOrCurator = false,
  isCurator = false,
  schema0010Applied = false,
}: SeriesTheaterProps) {
  const safeInitialIndex =
    initialEpisodeIndex >= 0 && initialEpisodeIndex < episodes.length
      ? initialEpisodeIndex
      : 0;

  const [currentIndex, setCurrentIndex] = useState(safeInitialIndex);
  const [seekCommand, setSeekCommand] = useState<PlayerSeekCommand | null>(null);
  const [mobileBibleOpen, setMobileBibleOpen] = useState(() => Boolean(initialTab));
  const [greenlitMap, setGreenlitMap] = useState<
    Record<string, { count: number; greenlit: boolean }>
  >(() => {
    const initialSet = new Set(initialGreenlitEpisodeIds);
    const map: Record<string, { count: number; greenlit: boolean }> = {};
    for (const ep of episodes) {
      map[ep.id] = {
        count: Math.max(0, Number(ep.pilot_greenlight_count ?? 0)),
        greenlit: initialSet.has(ep.id),
      };
    }
    return map;
  });

  const seekNonceRef = useRef<number>(0);
  const cinemaStageRef = useRef<HTMLDivElement | null>(null);
  const mobileBibleRef = useRef<HTMLDivElement | null>(null);
  const desktopBibleRef = useRef<HTMLDivElement | null>(null);

  // Auto-expand mobile Show Bible when navigated directly to #show-bible
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.hash === '#show-bible') {
      const rafId = window.requestAnimationFrame(() => {
        setMobileBibleOpen(true);
        mobileBibleRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return () => window.cancelAnimationFrame(rafId);
    }
    return undefined;
  }, []);

  const activeEpisode = episodes[currentIndex];
  const episodeSpecificBible = activeEpisode
    ? showBibles.find((b) => b.episode_id === activeEpisode.id)
    : undefined;
  const seriesDefaultBible =
    showBibles.find((b) => b.episode_id === null) ?? showBibles[0] ?? null;
  const activeShowBible = episodeSpecificBible ?? seriesDefaultBible;

  const [bibleTab, setBibleTab] = useState<ShowBibleTabKey>(
    () =>
      initialTab ??
      (activeShowBible && activeShowBible.prompt_ledger.length > 0 ? 'prompts' : 'stack')
  );
  const [activeShotIndex, setActiveShotIndex] = useState<number | null>(() =>
    activeShowBible && activeShowBible.prompt_ledger.length > 0 ? 0 : null
  );

  const xrayTimeline = useMemo<XRayEpisodeTimeline | null>(() => {
    if (!activeEpisode) return null;
    return resolveEpisodeXRayTimeline({
      episode: activeEpisode,
      dbCues: initialXRayCues,
      showBible: activeShowBible,
    });
  }, [activeEpisode, initialXRayCues, activeShowBible]);

  const xrayCuesRef = useRef<EpisodeXRayCue[]>([]);
  useEffect(() => {
    xrayCuesRef.current = xrayTimeline?.cues ?? [];
  }, [xrayTimeline]);

  const activeEpisodeIdRef = useRef<string | null>(activeEpisode?.id ?? null);
  useEffect(() => {
    activeEpisodeIdRef.current = activeEpisode?.id ?? null;
  }, [activeEpisode?.id]);

  const [playbackState, setPlaybackState] = useState<{
    episodeId: string | null;
    intSeconds: number;
    exactSeconds: number;
    isPlaying: boolean;
    shotNumber: number | null;
  }>({
    episodeId: activeEpisode?.id ?? null,
    intSeconds: 0,
    exactSeconds: 0,
    isPlaying: false,
    shotNumber: null,
  });

  const currentTimeSeconds =
    activeEpisode && playbackState.episodeId === activeEpisode.id
      ? playbackState.intSeconds
      : 0;
  const effectiveExactSeconds =
    activeEpisode && playbackState.episodeId === activeEpisode.id
      ? playbackState.exactSeconds
      : 0;
  const isPlaying = Boolean(
    activeEpisode &&
      playbackState.episodeId === activeEpisode.id &&
      playbackState.isPlaying
  );

  const activeCue = useMemo<EpisodeXRayCue | null>(() => {
    if (!xrayTimeline || xrayTimeline.cues.length === 0) return null;
    return findActiveXRayCueAtTime(xrayTimeline.cues, effectiveExactSeconds);
  }, [xrayTimeline, effectiveExactSeconds]);

  const handlePlaybackTimeChange = useCallback(
    (seconds: number, playing: boolean) => {
      const episodeId = activeEpisodeIdRef.current;
      if (!episodeId) return;
      const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      const nextIntSeconds = Math.floor(safeSeconds);
      const nextCue = findActiveXRayCueAtTime(xrayCuesRef.current, safeSeconds);
      const nextShotNumber = nextCue?.shot_number ?? null;

      setPlaybackState((prev) => {
        if (
          prev.episodeId === episodeId &&
          prev.intSeconds === nextIntSeconds &&
          prev.shotNumber === nextShotNumber &&
          prev.isPlaying === playing
        ) {
          return prev;
        }
        return {
          episodeId,
          intSeconds: nextIntSeconds,
          exactSeconds: safeSeconds,
          isPlaying: playing,
          shotNumber: nextShotNumber,
        };
      });
    },
    []
  );

  const savedCurrentEpisode = useSyncExternalStore(
    subscribeVaultChange,
    () => (activeEpisode ? isEpisodeSaved(activeEpisode.id) : false),
    () => false
  );

  useEffect(() => {
    if (!activeEpisode) return;

    if (typeof window !== 'undefined') {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('ep', String(activeEpisode.episode_number));
      window.history.replaceState(null, '', nextUrl.toString());
    }

    void recordWatchProgress(
      {
        seriesId,
        seriesSlug,
        seriesTitle,
        seriesPosterUrl,
        creatorHandle,
        episodeId: activeEpisode.id,
        episodeNumber: activeEpisode.episode_number,
        seasonNumber: activeEpisode.season_number,
        episodeTitle: activeEpisode.title,
        videoProvider: activeEpisode.video_provider,
        videoExternalId: activeEpisode.video_external_id,
        aspectRatio: activeEpisode.aspect_ratio,
        thumbnailUrl: getEpisodeThumbnailUrl(activeEpisode),
        lastPositionSeconds: 0,
        durationSeconds: activeEpisode.duration_seconds,
        updatedAt: new Date().toISOString(),
      },
      isAuthenticated
    );
  }, [
    activeEpisode,
    creatorHandle,
    isAuthenticated,
    seriesId,
    seriesPosterUrl,
    seriesSlug,
    seriesTitle,
  ]);

  const issueSeekCommand = useCallback(
    (seconds: number) => {
      const safeSeconds = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
      seekNonceRef.current += 1;
      setSeekCommand({ seconds: safeSeconds, nonce: seekNonceRef.current });

      if (activeEpisode) {
        const nextInt = Math.floor(safeSeconds);
        const nextCue = findActiveXRayCueAtTime(xrayCuesRef.current, safeSeconds);
        setPlaybackState((prev) => ({
          episodeId: activeEpisode.id,
          intSeconds: nextInt,
          exactSeconds: safeSeconds,
          isPlaying: prev.episodeId === activeEpisode.id ? prev.isPlaying : false,
          shotNumber: nextCue?.shot_number ?? null,
        }));
      }
    },
    [activeEpisode]
  );

  const handleSelectEpisodeIndex = (nextIdx: number) => {
    setCurrentIndex(nextIdx);
    setSeekCommand(null);
    const nextEp = episodes[nextIdx];
    const nextBible =
      (nextEp ? showBibles.find((b) => b.episode_id === nextEp.id) : undefined) ??
      seriesDefaultBible;
    setActiveShotIndex(nextBible && nextBible.prompt_ledger.length > 0 ? 0 : null);
  };

  const handleSeekToTimestamp = useCallback(
    (seconds: number) => {
      issueSeekCommand(seconds);
    },
    [issueSeekCommand]
  );

  const handleSeekPromptShot = useCallback(
    (seconds: number, shotIndex: number) => {
      setActiveShotIndex(shotIndex);
      setBibleTab('prompts');
      issueSeekCommand(seconds);
    },
    [issueSeekCommand]
  );

  const handleSelectShotFromBible = useCallback(
    (seconds: number, shotIndex: number) => {
      setActiveShotIndex(shotIndex);
      issueSeekCommand(seconds);
    },
    [issueSeekCommand]
  );

  const handleInspectActiveShot = useCallback(
    (cue: EpisodeXRayCue) => {
      setBibleTab('prompts');
      setMobileBibleOpen(true);

      if (activeShowBible && activeShowBible.prompt_ledger.length > 0) {
        const ledger = activeShowBible.prompt_ledger;
        const epNum = activeEpisode?.episode_number ?? cue.episode_number;
        const hasScoped = ledger.some((item) => item.episode_number === epNum);
        let scopedCounter = 0;

        for (let i = 0; i < ledger.length; i += 1) {
          const item = ledger[i];
          const belongs = !hasScoped || item.episode_number === epNum;
          if (belongs) scopedCounter += 1;
          const shotNum = item.shot_number ?? (belongs ? scopedCounter : i + 1);
          if (belongs && shotNum === cue.shot_number) {
            setActiveShotIndex(i);
            break;
          }
        }
      }

      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => {
          const isDesktop = window.matchMedia('(min-width: 1024px)').matches;
          const target = isDesktop ? desktopBibleRef.current : mobileBibleRef.current;
          target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }
    },
    [activeShowBible, activeEpisode?.episode_number]
  );

  const handleToggleSaveEpisode = () => {
    if (!activeEpisode) return;
    toggleSavedEpisode({
      episodeId: activeEpisode.id,
      seriesId,
      seriesSlug,
      seriesTitle,
      creatorHandle,
      episodeNumber: activeEpisode.episode_number,
      title: activeEpisode.title,
      aspectRatio: activeEpisode.aspect_ratio,
      durationSeconds: activeEpisode.duration_seconds,
      thumbnailUrl: getEpisodeThumbnailUrl(activeEpisode) ?? seriesPosterUrl,
      genreTags,
      savedAt: new Date().toISOString(),
    });
    window.dispatchEvent(new Event(VAULT_EVENT_NAME));
  };

  const handleCommunitySeekToSeconds = useCallback(
    (seconds: number) => {
      issueSeekCommand(seconds);
      if (typeof window !== 'undefined') {
        cinemaStageRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }
    },
    [issueSeekCommand]
  );

  const handleCompleteActiveEpisode = useCallback(() => {
    setCurrentIndex((prev) => {
      if (prev + 1 < episodes.length) {
        return prev + 1;
      }
      return prev;
    });
  }, [episodes.length]);

  const handlePilotGreenlightChange = useCallback(
    (episodeId: string, count: number, greenlit: boolean) => {
      setGreenlitMap((prev) => ({
        ...prev,
        [episodeId]: { count, greenlit },
      }));
    },
    []
  );

  const directorsNote =
    activeShowBible?.human_authorship_log.compositing_notes ||
    seriesSynopsis ||
    seriesLogline;

  const creatorInitials = (creatorName || creatorHandle || 'FF').slice(0, 2).toUpperCase();
  const activeThumbUrl = activeEpisode
    ? getEpisodeThumbnailUrl(activeEpisode) ?? seriesPosterUrl
    : seriesPosterUrl;

  const resolvedActiveShotIndex = useMemo(() => {
    if (activeCue && activeShowBible && activeShowBible.prompt_ledger.length > 0) {
      const ledger = activeShowBible.prompt_ledger;
      const epNum = activeEpisode?.episode_number ?? null;
      const hasScoped =
        epNum !== null && ledger.some((item) => item.episode_number === epNum);
      let scopedCounter = 0;

      for (let i = 0; i < ledger.length; i += 1) {
        const item = ledger[i];
        const belongs =
          epNum === null || !hasScoped ? true : item.episode_number === epNum;
        if (belongs) scopedCounter += 1;
        const shotNum = item.shot_number ?? (belongs ? scopedCounter : i + 1);
        if (belongs && shotNum === activeCue.shot_number) {
          return i;
        }
      }
    }
    return activeShotIndex;
  }, [activeCue, activeShowBible, activeEpisode?.episode_number, activeShotIndex]);

  const activeShotTimestamp =
    activeShowBible &&
    resolvedActiveShotIndex !== null &&
    resolvedActiveShotIndex >= 0 &&
    resolvedActiveShotIndex < activeShowBible.prompt_ledger.length
      ? activeShowBible.prompt_ledger[resolvedActiveShotIndex].shot_timestamp
      : null;

  const activePilotFrames = useMemo<StoryboardPilotFrame[]>(() => {
    if (
      activeEpisode?.is_storyboard_pilot &&
      Array.isArray(activeEpisode.storyboard_pilot_frames) &&
      activeEpisode.storyboard_pilot_frames.length > 0
    ) {
      return activeEpisode.storyboard_pilot_frames;
    }
    return [];
  }, [activeEpisode]);

  const isActiveStoryboardPilot = activePilotFrames.length > 0;
  const highestEpisodeNumber = useMemo(
    () => episodes.reduce((max, ep) => Math.max(max, ep.episode_number), 0),
    [episodes]
  );
  const nextEpisodeNumber = Math.max(1, highestEpisodeNumber + 1);
  const activeGreenlightState = activeEpisode
    ? (greenlitMap[activeEpisode.id] ?? {
        count: Math.max(0, Number(activeEpisode.pilot_greenlight_count ?? 0)),
        greenlit: false,
      })
    : { count: 0, greenlit: false };

  const hasXRayCues = Boolean(xrayTimeline && xrayTimeline.cues.length > 0);

  const compactSeriesHeader = (
    <header className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between border-b border-[#E2DFD7] pb-3.5">
      <div className="min-w-0 space-y-1.5">
        <h1 className="font-serif text-[24px] sm:text-[28px] font-medium leading-tight tracking-[-0.02em] text-[#191817] text-balance">
          {seriesTitle}
        </h1>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E6A63]">
          <Link
            href={`/creator/${creatorHandle}`}
            className="inline-flex min-h-[44px] sm:min-h-[32px] items-center gap-2 hover:text-[#191817] group"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] text-[11px] font-semibold text-[#191817]">
              <SafeImage
                src={creatorAvatarUrl}
                alt={creatorName}
                className="h-full w-full object-cover"
                fallback={<span>{creatorInitials}</span>}
              />
            </span>
            <span className="font-medium text-[#191817] group-hover:underline">
              {creatorName}
            </span>
            <span className="text-[#6E6A63]">@{creatorHandle}</span>
          </Link>

          {(uscoVerified || creatorMakerBadgeActive || creatorClass === 'patron') && (
            <ClassBadgePill
              profileClass={creatorClass ?? (uscoVerified ? 'maker' : 'collector')}
              makerLevel={creatorMakerLevel ?? (uscoVerified ? 2 : 1)}
              makerBadgeActive={creatorMakerBadgeActive ?? uscoVerified}
              showLevelNumber={Boolean(creatorMakerLevel)}
            />
          )}

          {uscoVerified && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#3B6E5C]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>USCO Verified</span>
            </span>
          )}
        </div>
      </div>

      {/* Primary Save Series / Save Episode control right above the fold */}
      <div
        role="group"
        aria-label="Save to Vault options"
        className="flex shrink-0 flex-wrap items-center gap-1.5 self-start rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/60 p-1"
      >
        <BookmarkButton
          seriesId={seriesId}
          initialBookmarked={initialBookmarked}
          isAuthenticated={isAuthenticated}
          variant="pill"
        />

        {activeEpisode && (
          <button
            type="button"
            onClick={handleToggleSaveEpisode}
            aria-pressed={savedCurrentEpisode}
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors duration-150 ${
              savedCurrentEpisode
                ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
            }`}
          >
            {savedCurrentEpisode ? (
              <BookmarkCheck className="h-3.5 w-3.5 text-[#C84B31]" aria-hidden="true" />
            ) : (
              <BookmarkPlus className="h-3.5 w-3.5 text-[#6E6A63]" aria-hidden="true" />
            )}
            <span className="tabular-nums">
              {savedCurrentEpisode
                ? `Saved Ep ${activeEpisode.episode_number}`
                : `Save Ep ${activeEpisode.episode_number}`}
            </span>
          </button>
        )}
      </div>
    </header>
  );

  const xRayBelowFrameSlot = (
    <div className="space-y-3">
      {compactSeriesHeader}
      {activeEpisode && xrayTimeline && (
        <XRayStageOverlayBar
          seriesId={seriesId}
          seriesSlug={seriesSlug}
          creatorHandle={creatorHandle}
          episodeTitle={activeEpisode.title}
          episodeNumber={activeEpisode.episode_number}
          timeline={xrayTimeline}
          playbackSeconds={currentTimeSeconds}
          isPlaying={isPlaying}
          activeCue={activeCue}
          onSeekToSeconds={handleSeekToTimestamp}
          onInspectShotInBible={handleInspectActiveShot}
        />
      )}
    </div>
  );

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (~70%): Selective Cinema Stage, Reel & Editorial Proof Block */}
        <div className="lg:col-span-8 space-y-6 min-w-0">
          <div ref={cinemaStageRef} className="scroll-mt-20 space-y-3">
            {isActiveStoryboardPilot && activeEpisode ? (
              <>
                <StoryboardPilotStage
                  episodeId={activeEpisode.id}
                  seriesId={seriesId}
                  seriesSlug={seriesSlug}
                  episodeTitle={activeEpisode.title}
                  episodeNumber={activeEpisode.episode_number}
                  frames={activePilotFrames}
                  roomTonePreset={activeEpisode.pilot_room_tone}
                  initialGreenlightCount={activeGreenlightState.count}
                  initialViewerGreenlit={activeGreenlightState.greenlit}
                  isAuthenticated={isAuthenticated}
                  seekCommand={seekCommand}
                  onPlaybackTimeChange={handlePlaybackTimeChange}
                  onCompleteEpisode={handleCompleteActiveEpisode}
                  onGreenlightChange={(count, greenlit) =>
                    handlePilotGreenlightChange(activeEpisode.id, count, greenlit)
                  }
                  belowFrameSlot={xRayBelowFrameSlot}
                />

                {episodes.length > 1 && (
                  <div className="flex flex-wrap items-center gap-2 px-4 md:px-0">
                    {episodes.map((ep, idx) => {
                      const selected = idx === currentIndex;
                      const isPilot =
                        Boolean(ep.is_storyboard_pilot) &&
                        Array.isArray(ep.storyboard_pilot_frames) &&
                        ep.storyboard_pilot_frames.length > 0;
                      return (
                        <button
                          key={ep.id}
                          type="button"
                          onClick={() => handleSelectEpisodeIndex(idx)}
                          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium tabular-nums transition-colors ${
                            selected
                              ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                              : 'border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                          }`}
                        >
                          {isPilot && (
                            <Film
                              className={`h-3 w-3 shrink-0 ${
                                selected ? 'text-[#C84B31]' : 'text-[#6E6A63]'
                              }`}
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            Ep {ep.episode_number} · {ep.title}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </>
            ) : (
              <SequentialPlayer
                episodes={episodes}
                currentIndex={currentIndex}
                onSelectIndex={handleSelectEpisodeIndex}
                seekRequest={seekCommand}
                seekCommand={seekCommand}
                onPlaybackTimeChange={handlePlaybackTimeChange}
                promptLedger={activeShowBible?.prompt_ledger ?? []}
                onSeekPromptShot={handleSeekPromptShot}
                activeShotIndex={resolvedActiveShotIndex}
                hideChapterTrack={hasXRayCues}
                belowFrameSlot={xRayBelowFrameSlot}
              />
            )}
          </div>

        {/* Editorial Details & Human Proof Block */}
        <section aria-label="Series Editorial Details" className="px-4 md:px-0 space-y-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-[#6E6A63]">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Feed</span>
            </Link>

            {genreTags.length > 0 && (
              <p className="text-xs font-medium text-[#6E6A63]">
                {genreTags.slice(0, 4).join(' · ')}
              </p>
            )}
          </div>

          <p className="max-w-3xl text-sm text-[#6E6A63] leading-relaxed text-pretty">
            {seriesLogline}
          </p>

          {/* Secondary Action Row: Rating + USCO Dossier */}
          <div className="flex flex-wrap items-center gap-2.5">
            <SeriesRatingControl
              seriesId={seriesId}
              initialSummary={ratingSummary}
              isAuthenticated={isAuthenticated}
            />

            <Link
              href={`/series/${seriesSlug}/certificate`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <FileText className="h-3.5 w-3.5 text-[#3B6E5C]" aria-hidden="true" />
              <span>USCO Dossier</span>
            </Link>
          </div>

          {/* Pinned Director's Note Card */}
          <div className="bg-[#ECE9E1] rounded-xl p-3.5 sm:p-4 flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#DCD9D0] bg-white text-xs font-semibold text-[#191817]">
              <SafeImage
                src={creatorAvatarUrl}
                alt={creatorName}
                className="h-full w-full object-cover"
                fallback={<span>{creatorInitials}</span>}
              />
            </div>
            <p className="text-xs sm:text-sm text-[#191817] leading-relaxed text-pretty">
              <span className="font-semibold">Director&apos;s Note:</span> {directorsNote}
            </p>
          </div>

          {/* Phase 10 Craft Endorsement Pills + Tool Stack Save + Episode Drop Bell */}
          <CraftEndorsementBar
            seriesId={seriesId}
            seriesSlug={seriesSlug}
            nextEpisodeNumber={nextEpisodeNumber}
            showBible={activeShowBible}
            initialEndorsements={{
              consistency: endorsements.consistency,
              lore: endorsements.lore,
              sound: endorsements.sound,
              viewerEndorsedCategories: initialEndorsedCategories,
            }}
            initialStackSaved={initialStackSaved}
            initialSubscribed={initialSubscribed}
            isAuthenticated={isAuthenticated}
            isCurator={isCurator}
            schema0010Applied={schema0010Applied}
          />
        </section>
      </div>

      {/* Mobile Collapsible Behind the Shot Panel */}
      <div id="show-bible" ref={mobileBibleRef} className="lg:hidden px-4 space-y-3 scroll-mt-24">
        <button
          type="button"
          onClick={() => setMobileBibleOpen((prev) => !prev)}
          aria-expanded={mobileBibleOpen}
          className="flex min-h-[48px] w-full items-center justify-between gap-3 rounded-2xl border border-[#E2DFD7] bg-white px-4 py-3 text-left shadow-[0_4px_24px_rgba(25,24,23,0.05)]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="h-2 w-2 rounded-full bg-[#C84B31] shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <span className="block font-serif text-base font-medium text-[#191817]">
                Behind the Shot
              </span>
              <span className="block text-[11px] font-medium text-[#6E6A63] tabular-nums">
                {activeCue
                  ? `Shot ${String(activeCue.shot_number).padStart(2, '0')} · ${formatTimecode(currentTimeSeconds)} · Prompts, Tools & USCO`
                  : activeShotTimestamp
                    ? `Synced to ${activeShotTimestamp} · Prompts, Tools & USCO`
                    : 'Inspect prompts, tools & USCO provenance'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {uscoVerified && (
              <ShieldCheck className="h-4 w-4 text-[#3B6E5C]" aria-label="USCO Verified" />
            )}
            {mobileBibleOpen ? (
              <ChevronUp className="h-4 w-4 text-[#6E6A63]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#6E6A63]" />
            )}
          </div>
        </button>

        {mobileBibleOpen && (
          <ShowBibleTabs
            showBible={activeShowBible}
            seriesSlug={seriesSlug}
            creatorHandle={creatorHandle}
            uscoVerified={uscoVerified}
            onSeekToTimestamp={handleSeekToTimestamp}
            onSeekToSeconds={handleSeekToTimestamp}
            initialTab={initialTab}
            activeTab={bibleTab}
            onTabChange={setBibleTab}
            activeShotIndex={resolvedActiveShotIndex}
            activeXRayShotNumber={activeCue?.shot_number ?? null}
            activeEpisodeNumber={activeEpisode?.episode_number ?? null}
            onSelectShot={handleSelectShotFromBible}
            seriesId={seriesId}
            seriesTitle={seriesTitle}
            thumbnailUrl={activeThumbUrl}
            genreTags={genreTags}
            creatorDisplayName={creatorName}
          />
        )}
      </div>

      {/* Desktop Sticky Behind the Shot Panel (~30%) */}
      <div
        ref={desktopBibleRef}
        className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20 scroll-mt-24"
      >
        <ShowBibleTabs
          showBible={activeShowBible}
          seriesSlug={seriesSlug}
          creatorHandle={creatorHandle}
          uscoVerified={uscoVerified}
          onSeekToTimestamp={handleSeekToTimestamp}
          onSeekToSeconds={handleSeekToTimestamp}
          initialTab={initialTab}
          activeTab={bibleTab}
          onTabChange={setBibleTab}
          activeShotIndex={resolvedActiveShotIndex}
          activeXRayShotNumber={activeCue?.shot_number ?? null}
          activeEpisodeNumber={activeEpisode?.episode_number ?? null}
          onSelectShot={handleSelectShotFromBible}
          seriesId={seriesId}
          seriesTitle={seriesTitle}
          thumbnailUrl={activeThumbUrl}
          genreTags={genreTags}
          creatorDisplayName={creatorName}
        />
      </div>
      </div>

      {/* Phase 10 Community Screening Room: Plot Polls & Lore Q&A Ledger */}
      <SeriesLoreCommunityPanel
        seriesId={seriesId}
        seriesSlug={seriesSlug}
        seriesTitle={seriesTitle}
        activeEpisodeNumber={activeEpisode?.episode_number ?? 1}
        initialLorePosts={initialLorePosts}
        initialPolls={initialPlotPolls}
        isAuthenticated={isAuthenticated}
        isSeriesOwnerOrCurator={isSeriesOwnerOrCurator}
        isCurator={isCurator}
        schema0010Applied={schema0010Applied}
        onSeekToSeconds={handleCommunitySeekToSeconds}
      />
    </div>
  );
}
