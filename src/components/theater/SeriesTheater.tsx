'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import type {
  Episode,
  SeriesRatingSummary,
  ShowBible,
} from '@/lib/types/database.types';
import type { MakerLevel, ProfileClass } from '@/lib/constants/classes';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import {
  SequentialPlayer,
  type SeekRequest,
} from '@/components/player/SequentialPlayer';
import {
  ShowBibleTabs,
  type ShowBibleTabKey,
} from '@/components/showbible/ShowBibleTabs';
import { BookmarkButton } from '@/components/social/BookmarkButton';
import { SeriesRatingControl } from '@/components/social/SeriesRatingControl';
import { SafeImage } from '@/components/ui/SafeImage';
import { recordWatchProgress } from '@/lib/storage/watch-progress';
import {
  isEpisodeSaved,
  toggleEndorsement,
  toggleSavedEpisode,
  type EndorsementKind,
} from '@/lib/storage/vault-storage';
import { getEpisodeThumbnailUrl } from '@/lib/video/providers';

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
  initialEpisodeIndex: number;
  initialTab?: ShowBibleTabKey;
  ratingSummary: SeriesRatingSummary;
  initialBookmarked: boolean;
  isAuthenticated: boolean;
}

const ENDORSEMENTS_STORAGE_KEY = 'fableforge_series_endorsements_v1';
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

function getEndorsementsRawSnapshot(): string {
  if (typeof window === 'undefined') return '{}';
  try {
    return window.localStorage.getItem(ENDORSEMENTS_STORAGE_KEY) ?? '{}';
  } catch (err) {
    console.warn('[SeriesTheater] unable to read endorsements:', err);
    return '{}';
  }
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
  initialEpisodeIndex,
  initialTab,
  ratingSummary,
  initialBookmarked,
  isAuthenticated,
}: SeriesTheaterProps) {
  const safeInitialIndex =
    initialEpisodeIndex >= 0 && initialEpisodeIndex < episodes.length
      ? initialEpisodeIndex
      : 0;

  const [currentIndex, setCurrentIndex] = useState(safeInitialIndex);
  const [seekRequest, setSeekRequest] = useState<SeekRequest | null>(null);
  const [mobileBibleOpen, setMobileBibleOpen] = useState(true);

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

  const endorsementsRaw = useSyncExternalStore(
    subscribeVaultChange,
    getEndorsementsRawSnapshot,
    () => '{}'
  );

  const endorsed = useMemo<Record<EndorsementKind, boolean>>(() => {
    try {
      const parsed: unknown = JSON.parse(endorsementsRaw);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const entry = (parsed as Record<string, unknown>)[seriesId];
        if (typeof entry === 'object' && entry !== null && !Array.isArray(entry)) {
          const rec = entry as Record<string, unknown>;
          return {
            consistency: Boolean(rec.consistency),
            lore: Boolean(rec.lore),
            sound: Boolean(rec.sound),
          };
        }
      }
    } catch (err) {
      console.warn('[SeriesTheater] failed parsing endorsements JSON:', err);
    }
    return { consistency: false, lore: false, sound: false };
  }, [endorsementsRaw, seriesId]);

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

  const handleSelectEpisodeIndex = (nextIdx: number) => {
    setCurrentIndex(nextIdx);
    setSeekRequest(null);
    const nextEp = episodes[nextIdx];
    const nextBible =
      (nextEp ? showBibles.find((b) => b.episode_id === nextEp.id) : undefined) ??
      seriesDefaultBible;
    setActiveShotIndex(nextBible && nextBible.prompt_ledger.length > 0 ? 0 : null);
  };

  const handleSeekToTimestamp = (seconds: number) => {
    setSeekRequest({ seconds, nonce: Date.now() });
  };

  const handleSeekPromptShot = (seconds: number, shotIndex: number) => {
    setActiveShotIndex(shotIndex);
    setBibleTab('prompts');
    setSeekRequest({ seconds, nonce: Date.now() });
  };

  const handleSelectShotFromBible = (seconds: number, shotIndex: number) => {
    setActiveShotIndex(shotIndex);
    setSeekRequest({ seconds, nonce: Date.now() });
  };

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

  const handleToggleEndorsement = (kind: EndorsementKind) => {
    toggleEndorsement(seriesId, kind);
    window.dispatchEvent(new Event(VAULT_EVENT_NAME));
  };

  const directorsNote =
    activeShowBible?.human_authorship_log.compositing_notes ||
    seriesSynopsis ||
    seriesLogline;

  const creatorInitials = (creatorName || creatorHandle || 'FF').slice(0, 2).toUpperCase();
  const activeThumbUrl = activeEpisode
    ? getEpisodeThumbnailUrl(activeEpisode) ?? seriesPosterUrl
    : seriesPosterUrl;

  const activeShotTimestamp =
    activeShowBible &&
    activeShotIndex !== null &&
    activeShotIndex >= 0 &&
    activeShotIndex < activeShowBible.prompt_ledger.length
      ? activeShowBible.prompt_ledger[activeShotIndex].shot_timestamp
      : null;

  const craftPills: Array<{
    kind: EndorsementKind;
    label: string;
    baseCount: number;
  }> = [
    { kind: 'consistency', label: 'Character Lock', baseCount: endorsements.consistency },
    { kind: 'lore', label: 'World Lore', baseCount: endorsements.lore },
    { kind: 'sound', label: 'Sound Design', baseCount: endorsements.sound },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column (~70%): Selective Cinema Stage, Reel & Editorial Proof Block */}
      <div className="lg:col-span-8 space-y-6">
        <SequentialPlayer
          episodes={episodes}
          currentIndex={currentIndex}
          onSelectIndex={handleSelectEpisodeIndex}
          seekRequest={seekRequest}
          promptLedger={activeShowBible?.prompt_ledger ?? []}
          onSeekPromptShot={handleSeekPromptShot}
          activeShotIndex={activeShotIndex}
        />

        {/* Editorial Details & Human Proof Block */}
        <section aria-label="Series Editorial Details" className="px-4 md:px-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Feed</span>
            </Link>

            {genreTags.slice(0, 4).map((tag) => (
              <span
                key={tag}
                className="inline-flex min-h-[32px] items-center rounded-full bg-[#ECE9E1] px-3 text-xs font-medium text-[#6E6A63]"
              >
                {tag}
              </span>
            ))}
          </div>

          <div className="space-y-2">
            <h1 className="font-serif text-[26px] sm:text-3xl font-medium tracking-[-0.02em] text-[#191817] text-balance">
              {seriesTitle}
            </h1>

            <div className="flex flex-wrap items-center gap-2.5">
              <Link
                href={`/creator/${creatorHandle}`}
                className="inline-flex min-h-[44px] items-center gap-2 text-sm text-[#6E6A63] hover:text-[#191817] group"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E2DFD7] bg-[#ECE9E1] text-[11px] font-semibold text-[#191817]">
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
                <span className="text-xs text-[#6E6A63]">@{creatorHandle}</span>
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
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] border border-[#3B6E5C]/25 px-2.5 py-1 text-xs font-medium text-[#3B6E5C]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>USCO Verified</span>
                </span>
              )}
            </div>

            <p className="max-w-3xl text-sm text-[#6E6A63] leading-relaxed text-pretty">
              {seriesLogline}
            </p>
          </div>

          {/* Action Row: Rating + Save to Vault Split Control + USCO Dossier Pill */}
          <div className="flex flex-wrap items-center gap-2.5">
            <SeriesRatingControl
              seriesId={seriesId}
              initialSummary={ratingSummary}
              isAuthenticated={isAuthenticated}
            />

            {/* Save to Vault split-option control */}
            <div
              role="group"
              aria-label="Save to Vault options"
              className="inline-flex flex-wrap items-center gap-1 rounded-full border border-[#E2DFD7] bg-[#ECE9E1]/60 p-1"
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
                    <BookmarkCheck className="h-3.5 w-3.5 text-[#C84B31]" />
                  ) : (
                    <BookmarkPlus className="h-3.5 w-3.5 text-[#6E6A63]" />
                  )}
                  <span className="tabular-nums">
                    {savedCurrentEpisode
                      ? `Saved Ep ${activeEpisode.episode_number}`
                      : `Save Ep ${activeEpisode.episode_number}`}
                  </span>
                </button>
              )}
            </div>

            <Link
              href={`/series/${seriesSlug}/certificate`}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-[#E2DFD7] bg-white px-3.5 text-xs font-medium text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <FileText className="h-3.5 w-3.5 text-[#3B6E5C]" />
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

          {/* 3 Tactile Craft Endorsement Pills */}
          <div
            role="group"
            aria-label="Craft endorsements"
            className="flex flex-wrap items-center gap-2"
          >
            {craftPills.map(({ kind, label, baseCount }) => {
              const isActive = endorsed[kind];
              const displayCount = baseCount + (isActive ? 1 : 0);

              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => handleToggleEndorsement(kind)}
                  aria-pressed={isActive}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-medium tabular-nums transition-colors duration-150 ${
                    isActive
                      ? 'bg-[#191817] text-[#FAF9F6] border-[#191817]'
                      : 'bg-white text-[#191817] border-[#E2DFD7] hover:bg-[#ECE9E1]'
                  }`}
                >
                  {isActive && (
                    <span
                      className="h-1.5 w-1.5 rounded-full bg-[#C84B31] shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <span>
                    {label} · {displayCount}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Mobile Collapsible Behind the Shot Panel */}
      <div className="lg:hidden px-4 space-y-3">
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
                {activeShotTimestamp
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
            initialTab={initialTab}
            activeTab={bibleTab}
            onTabChange={setBibleTab}
            activeShotIndex={activeShotIndex}
            onSelectShot={handleSelectShotFromBible}
            seriesId={seriesId}
            seriesTitle={seriesTitle}
            thumbnailUrl={activeThumbUrl}
            genreTags={genreTags}
          />
        )}
      </div>

      {/* Desktop Sticky Behind the Shot Panel (~30%) */}
      <div className="hidden lg:block lg:col-span-4 lg:sticky lg:top-20">
        <ShowBibleTabs
          showBible={activeShowBible}
          seriesSlug={seriesSlug}
          creatorHandle={creatorHandle}
          uscoVerified={uscoVerified}
          onSeekToTimestamp={handleSeekToTimestamp}
          initialTab={initialTab}
          activeTab={bibleTab}
          onTabChange={setBibleTab}
          activeShotIndex={activeShotIndex}
          onSelectShot={handleSelectShotFromBible}
          seriesId={seriesId}
          seriesTitle={seriesTitle}
          thumbnailUrl={activeThumbUrl}
          genreTags={genreTags}
        />
      </div>
    </div>
  );
}
