'use client';

import {
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  FileImage,
  Film,
  KeyRound,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { AFFILIATE_TOOLS } from '@/lib/affiliate-config';
import { parseComfyPngFile, type ParsedPngMetadata } from '@/lib/comfy-png-parser';
import {
  MAKER_LEVEL_NUMBERS,
  MAKER_LEVELS,
  PROFILE_CLASS_META,
  type MakerLevel,
  type ProfileClass,
} from '@/lib/constants/classes';
import { GENRE_GROUPS } from '@/lib/constants/genres';
import type {
  AspectRatio,
  CharacterSheetItem,
  CreatorTier,
  GenerationStackItem,
  PromptLedgerItem,
  SeriesAspectRatio,
  SeriesFormat,
} from '@/lib/types/database.types';
import type {
  ApiErrorResponse,
  ConciergeCreatorDraft,
  ConciergeExistingCreatorOption,
  ConciergeIngestPayload,
  ConciergeIngestResponse,
} from '@/lib/types/phase1-admin-claim.types';
import {
  formatDuration,
  getEpisodeThumbnailUrl,
  isSafeExternalHttpUrl,
  parseVideoUrl,
  sanitizeHandle,
  slugifyTitle,
  type ParsedVideoSource,
} from '@/lib/video/providers';
import { ClassBadgePill } from '@/components/maker/ClassBadgePill';
import { SafeImage } from '@/components/ui/SafeImage';

interface ConciergeIngestionStudioProps {
  existingCreators: ConciergeExistingCreatorOption[];
  curatorEmail?: string;
  adminEmail?: string;
  canonicalOrigin: string;
  readOnly?: boolean;
}

type ExtendedConciergeCreator = ConciergeCreatorDraft & {
  profile_class?: ProfileClass;
  maker_level?: MakerLevel;
  maker_badge_active?: boolean;
};

type ExtendedConciergeIngestPayload = Omit<ConciergeIngestPayload, 'creator'> & {
  creator: ExtendedConciergeCreator;
};

interface EpisodeFormRow {
  localId: string;
  season_number: number;
  episode_number: number;
  title: string;
  synopsis: string;
  video_url: string;
  aspect_ratio: AspectRatio;
  duration_input: string;
  thumbnail_url: string;
  is_published: boolean;
}

interface LastParsedPngNotice {
  fileName: string;
  metadata: ParsedPngMetadata;
}

const PROFILE_CLASS_OPTIONS: ProfileClass[] = ['maker', 'collector', 'patron'];

const CREATOR_TIERS: Array<{ value: CreatorTier; label: string; hint: string }> = [
  { value: 'founding_15', label: 'Founding 15', hint: 'Priority launch cohort' },
  { value: 'free', label: 'Free', hint: 'Standard creator' },
  { value: 'pro_auteur', label: 'Pro Auteur', hint: 'Custom affiliate codes' },
  { value: 'studio', label: 'Studio', hint: 'Multi-series imprint' },
];

const SERIES_FORMATS: Array<{ value: SeriesFormat; label: string }> = [
  { value: 'serialized', label: 'Serialized' },
  { value: 'anthology', label: 'Anthology' },
  { value: 'character_hub', label: 'Character Hub' },
];

const SERIES_ASPECT_RATIOS: SeriesAspectRatio[] = [
  '2.35:1',
  '16:9',
  '9:16',
  '4:3',
  '1:1',
  'mixed',
];

const EPISODE_ASPECT_RATIOS: AspectRatio[] = ['2.35:1', '16:9', '9:16', '4:3', '1:1'];

const TOOL_ROLE_OPTIONS = [
  'Video Motion',
  'Keyframes',
  'Voice & Foley',
  'Sound & Music',
  'Editing / NLE',
  'Post & VFX',
  'AI Pipeline',
];

const CLAIM_EXPIRY_OPTIONS = [14, 30, 60, 90] as const;

function parseConciergeVideoUrlClient(rawUrl: string): ParsedVideoSource | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (/\.(mp4|mov|webm|mkv|avi)(?:[?#].*)?$/i.test(trimmed)) {
    return null;
  }

  const standard = parseVideoUrl(trimmed);
  if (standard) return standard;

  if (trimmed.toLowerCase().startsWith('bunny:')) {
    const externalId = trimmed.slice('bunny:'.length).trim().replace(/^\/+|\/+$/g, '');
    if (/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+$/.test(externalId)) {
      return { provider: 'bunny_stream', externalId };
    }
    return null;
  }

  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (
      host === 'iframe.mediadelivery.net' &&
      (segments[0] === 'embed' || segments[0] === 'play') &&
      segments[1] &&
      segments[2]
    ) {
      return {
        provider: 'bunny_stream',
        externalId: `${segments[1]}/${segments[2]}`,
      };
    }
  } catch (err) {
    console.warn('[ConciergeIngestionStudio] Bunny URL check skipped:', err);
  }

  return null;
}

function parseDurationInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return 120;

  const mmssMatch = trimmed.match(/^(\d+):([0-5]?\d)$/);
  if (mmssMatch) {
    const mins = Number.parseInt(mmssMatch[1], 10);
    const secs = Number.parseInt(mmssMatch[2], 10);
    const total = mins * 60 + secs;
    return total > 0 ? total : null;
  }

  if (/^\d+$/.test(trimmed)) {
    const secs = Number.parseInt(trimmed, 10);
    return secs > 0 ? secs : null;
  }

  return null;
}

function createBlankEpisode(index: number, defaultRatio: AspectRatio = '2.35:1'): EpisodeFormRow {
  return {
    localId: `ep-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
    season_number: 1,
    episode_number: index + 1,
    title: '',
    synopsis: '',
    video_url: '',
    aspect_ratio: defaultRatio,
    duration_input: '2:00',
    thumbnail_url: '',
    is_published: true,
  };
}

export function ConciergeIngestionStudio({
  existingCreators,
  curatorEmail,
  adminEmail,
  canonicalOrigin,
  readOnly = false,
}: ConciergeIngestionStudioProps) {
  const operatorEmail = curatorEmail ?? adminEmail ?? '';
  const allAffiliateTools = useMemo(() => Object.values(AFFILIATE_TOOLS), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  /* ---------------------------------------------------------------------- */
  /* Section 1: Creator Profile & Outreach Coordinates                      */
  /* ---------------------------------------------------------------------- */
  const [creatorMode, setCreatorMode] = useState<'new' | 'existing'>('new');
  const [existingCreatorId, setExistingCreatorId] = useState<string>(
    existingCreators[0]?.id ?? ''
  );
  const [handleInput, setHandleInput] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [tier, setTier] = useState<CreatorTier>('founding_15');
  const [profileClass, setProfileClass] = useState<ProfileClass>('maker');
  const [makerLevel, setMakerLevel] = useState<MakerLevel>(2);
  const [makerBadgeActive, setMakerBadgeActive] = useState(true);
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [xHandle, setXHandle] = useState('');
  const [redditHandle, setRedditHandle] = useState('');
  const [youtubeChannelUrl, setYoutubeChannelUrl] = useState('');
  const [uscoVerified, setUscoVerified] = useState(true);

  /* ---------------------------------------------------------------------- */
  /* Section 2: Series Folio Metadata                                       */
  /* ---------------------------------------------------------------------- */
  const [seriesTitle, setSeriesTitle] = useState('');
  const [seriesSlug, setSeriesSlug] = useState('');
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(false);
  const [formatType, setFormatType] = useState<SeriesFormat>('serialized');
  const [primaryAspectRatio, setPrimaryAspectRatio] = useState<SeriesAspectRatio>('2.35:1');
  const [genreTags, setGenreTags] = useState<string[]>(['Sci-Fi']);
  const [logline, setLogline] = useState('');
  const [synopsis, setSynopsis] = useState('');
  const [posterUrl, setPosterUrl] = useState('');
  const [isPublished, setIsPublished] = useState(true);
  const [isFeatured, setIsFeatured] = useState(false);

  /* ---------------------------------------------------------------------- */
  /* Section 3: Episode Embed Queue                                         */
  /* ---------------------------------------------------------------------- */
  const [episodes, setEpisodes] = useState<EpisodeFormRow[]>([createBlankEpisode(0, '2.35:1')]);

  /* ---------------------------------------------------------------------- */
  /* Section 4: Show Bible, Production Stack & ComfyUI PNG Inspector        */
  /* ---------------------------------------------------------------------- */
  const [generationStack, setGenerationStack] = useState<GenerationStackItem[]>([]);
  const [characterSheets, setCharacterSheets] = useState<CharacterSheetItem[]>([]);
  const [promptLedger, setPromptLedger] = useState<PromptLedgerItem[]>([]);
  const [isDraggingPng, setIsDraggingPng] = useState(false);
  const [parsingPng, setParsingPng] = useState(false);
  const [pngError, setPngError] = useState<string | null>(null);
  const [lastParsedPng, setLastParsedPng] = useState<LastParsedPngNotice | null>(null);

  // Human Authorship Log (USCO Provenance)
  const [scriptOriginalChecked, setScriptOriginalChecked] = useState(true);
  const [scriptAuthor, setScriptAuthor] = useState('');
  const [uscoRegNumber, setUscoRegNumber] = useState('');
  const [voiceProvenance, setVoiceProvenance] = useState('');
  const [nleEditor, setNleEditor] = useState('');
  const [manualEditingHours, setManualEditingHours] = useState('');
  const [compositingNotes, setCompositingNotes] = useState('');

  /* ---------------------------------------------------------------------- */
  /* Launch & Submission State                                              */
  /* ---------------------------------------------------------------------- */
  const [mintClaimToken, setMintClaimToken] = useState(true);
  const [claimExpiresInDays, setClaimExpiresInDays] = useState<number>(30);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [ingestResult, setIngestResult] = useState<ConciergeIngestResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<'claimUrl' | 'dm' | null>(null);
  const [mobileStep, setMobileStep] = useState<'creator' | 'series' | 'episodes' | 'bible'>('creator');

  const selectedExistingCreator = useMemo(
    () => existingCreators.find((c) => c.id === existingCreatorId) ?? null,
    [existingCreators, existingCreatorId]
  );

  const sanitizedHandle = useMemo(() => sanitizeHandle(handleInput), [handleInput]);
  const isNewHandleValid = /^[a-z0-9_]{2,32}$/.test(sanitizedHandle);
  const effectiveSlug = useMemo(() => {
    if (slugManuallyEdited) {
      return slugifyTitle(seriesSlug || seriesTitle);
    }
    return seriesTitle.trim() ? slugifyTitle(seriesTitle) : '';
  }, [seriesSlug, seriesTitle, slugManuallyEdited]);

  const effectiveCreatorIsClaimed =
    creatorMode === 'existing' ? Boolean(selectedExistingCreator?.is_claimed) : false;

  const canMintClaimLink = mintClaimToken && !effectiveCreatorIsClaimed;

  const episodeValidationSummary = useMemo(() => {
    const pairCounts = new Map<string, number>();
    const parsedRows = episodes.map((ep) => {
      const pairKey = `${ep.season_number}:${ep.episode_number}`;
      pairCounts.set(pairKey, (pairCounts.get(pairKey) ?? 0) + 1);
      const parsedVideo = parseConciergeVideoUrlClient(ep.video_url);
      const durationSeconds = parseDurationInput(ep.duration_input);
      const thumbPreview = parsedVideo
        ? getEpisodeThumbnailUrl({
            thumbnail_url: isSafeExternalHttpUrl(ep.thumbnail_url) ? ep.thumbnail_url.trim() : null,
            video_provider: parsedVideo.provider,
            video_external_id: parsedVideo.externalId,
          })
        : isSafeExternalHttpUrl(ep.thumbnail_url)
          ? ep.thumbnail_url.trim()
          : null;

      return {
        localId: ep.localId,
        parsedVideo,
        durationSeconds,
        thumbPreview,
        pairKey,
      };
    });

    const allValid =
      parsedRows.length > 0 &&
      parsedRows.every((row, idx) => {
        const ep = episodes[idx];
        return (
          Boolean(ep.title.trim()) &&
          row.parsedVideo !== null &&
          row.durationSeconds !== null &&
          (pairCounts.get(row.pairKey) ?? 0) === 1
        );
      });

    return { parsedRows, pairCounts, allValid };
  }, [episodes]);

  const creatorReady =
    creatorMode === 'existing'
      ? Boolean(selectedExistingCreator)
      : isNewHandleValid && displayName.trim().length >= 2;
  const seriesReady =
    seriesTitle.trim().length >= 2 &&
    /^[a-z0-9-]{3,80}$/.test(effectiveSlug) &&
    logline.trim().length >= 5 &&
    genreTags.length > 0;
  const episodesReady = episodeValidationSummary.allValid;
  const showBibleHasContent =
    generationStack.length > 0 ||
    characterSheets.length > 0 ||
    promptLedger.length > 0 ||
    Boolean(scriptAuthor.trim() || nleEditor.trim() || compositingNotes.trim());

  const handleTitleChange = (nextTitle: string) => {
    setSeriesTitle(nextTitle);
    if (!slugManuallyEdited) {
      setSeriesSlug(nextTitle.trim() ? slugifyTitle(nextTitle) : '');
    }
  };

  const toggleGenre = (genre: string) => {
    setGenreTags((prev) =>
      prev.includes(genre) ? prev.filter((item) => item !== genre) : [...prev, genre]
    );
  };

  const toggleTool = (slug: string, name: string) => {
    setGenerationStack((prev) => {
      const exists = prev.some((item) => item.tool_slug === slug);
      if (exists) {
        return prev.filter((item) => item.tool_slug !== slug);
      }
      const defaultCategory =
        slug === 'elevenlabs'
          ? 'Voice & Foley'
          : slug === 'midjourney'
            ? 'Keyframes'
            : slug === 'curious-refuge'
              ? 'Education'
              : 'Video Motion';
      return [...prev, { category: defaultCategory, tool_slug: slug, tool_name: name, notes: '' }];
    });
  };

  const updateToolField = (slug: string, patch: Partial<GenerationStackItem>) => {
    setGenerationStack((prev) =>
      prev.map((item) => (item.tool_slug === slug ? { ...item, ...patch } : item))
    );
  };

  const addEpisodeRow = () => {
    const maxEpisodeInS1 = episodes.reduce(
      (max, ep) => (ep.season_number === 1 ? Math.max(max, ep.episode_number) : max),
      0
    );
    const fallbackRatio: AspectRatio =
      primaryAspectRatio === 'mixed' ? '16:9' : (primaryAspectRatio as AspectRatio);
    setEpisodes((prev) => [
      ...prev,
      {
        ...createBlankEpisode(prev.length, fallbackRatio),
        season_number: 1,
        episode_number: maxEpisodeInS1 + 1,
      },
    ]);
  };

  const updateEpisodeRow = (localId: string, patch: Partial<EpisodeFormRow>) => {
    setEpisodes((prev) =>
      prev.map((ep) => {
        if (ep.localId !== localId) return ep;
        const next = { ...ep, ...patch };
        if (patch.video_url !== undefined) {
          const parsed = parseConciergeVideoUrlClient(patch.video_url);
          if (parsed?.suggestedAspectRatio) {
            next.aspect_ratio = parsed.suggestedAspectRatio;
          }
        }
        return next;
      })
    );
  };

  const removeEpisodeRow = (localId: string) => {
    setEpisodes((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((ep) => ep.localId !== localId);
    });
  };

  const handlePngFiles = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;

    setPngError(null);
    if (!file.name.toLowerCase().endsWith('.png') && file.type !== 'image/png') {
      setPngError(
        `Skipped "${file.name}". Please drop a raw .png exported from ComfyUI or Automatic1111/Forge (JPEG/WebP strip metadata chunks).`
      );
      return;
    }

    setParsingPng(true);
    try {
      const metadata = await parseComfyPngFile(file);
      if (!metadata) {
        setPngError(
          `No ComfyUI or Automatic1111 metadata chunks detected in "${file.name}". You can still add prompt ledger shots manually below.`
        );
        return;
      }

      setLastParsedPng({ fileName: file.name, metadata });

      const nextSeconds = promptLedger.length * 12;
      const timestamp = `${String(Math.floor(nextSeconds / 60)).padStart(2, '0')}:${String(
        nextSeconds % 60
      ).padStart(2, '0')}`;

      const samplerParts = [
        metadata.sampler,
        metadata.steps ? `${metadata.steps} steps` : undefined,
        metadata.model,
      ].filter((part): part is string => Boolean(part && part.trim()));

      setPromptLedger((prev) => [
        ...prev,
        {
          shot_timestamp: timestamp,
          positive_prompt:
            metadata.positivePrompt || `Frame metadata imported locally from ${file.name}`,
          negative_prompt: metadata.negativePrompt,
          sampler: samplerParts.length > 0 ? samplerParts.join(' · ') : undefined,
          cfg: metadata.cfg,
        },
      ]);
    } catch (err) {
      console.error('[ConciergeIngestionStudio] PNG parsing failed:', err);
      setPngError('Unable to inspect PNG metadata locally in browser.');
    } finally {
      setParsingPng(false);
    }
  };

  const handlePngDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingPng(false);
    void handlePngFiles(e.dataTransfer.files);
  };

  const addSeedFromParsedPng = () => {
    if (!lastParsedPng?.metadata.seed) return;
    const baseName =
      lastParsedPng.fileName.replace(/\.png$/i, '').slice(0, 36) || 'Extracted Cast Frame';
    setCharacterSheets((prev) => [
      ...prev,
      {
        name: baseName,
        seed: lastParsedPng.metadata.seed ?? '',
        sref_code: lastParsedPng.metadata.model
          ? `Model: ${lastParsedPng.metadata.model}`
          : undefined,
      },
    ]);
  };

  const fillDemoSample = () => {
    setSubmitError(null);
    setCreatorMode('new');
    const uniqueSuffix = Math.floor(10 + Math.random() * 89);
    setHandleInput(`mira_solis_${uniqueSuffix}`);
    setDisplayName('Mira Solis');
    setTier('founding_15');
    setProfileClass('maker');
    setMakerLevel(2);
    setMakerBadgeActive(true);
    setBio(
      'Independent synthetic filmmaker crafting 2.35:1 speculative chamber dramas with ComfyUI, Kling 1.6, and human voice direction.'
    );
    setAvatarUrl('');
    setXHandle('@mirasolisfilm');
    setRedditHandle('u/mirasolis_ai');
    setYoutubeChannelUrl('https://www.youtube.com/@blender');
    setUscoVerified(true);

    const demoTitle = `Glass Meridian ${uniqueSuffix}`;
    setSeriesTitle(demoTitle);
    setSeriesSlug(slugifyTitle(demoTitle));
    setSlugManuallyEdited(false);
    setFormatType('serialized');
    setPrimaryAspectRatio('2.35:1');
    setGenreTags(['Sci-Fi', 'Neo-Noir']);
    setLogline(
      'A deep-sea cartographer recovers synthetic sonar broadcasts from a sunken orbital observatory.'
    );
    setSynopsis(
      'Across three anamorphic reels, Mira Solis pairs locked Midjourney --sref keyframes with live-recorded hydrophone foley and DaVinci Resolve film emulation.'
    );
    setPosterUrl('https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg');
    setIsPublished(true);
    setIsFeatured(false);

    setEpisodes([
      {
        localId: `demo-ep-1-${Date.now()}`,
        season_number: 1,
        episode_number: 1,
        title: 'Reel 01 · Signal at 4,200 Meters',
        synopsis: 'Anamorphic establishing descent into the Mariana Trench array.',
        video_url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
        aspect_ratio: '2.35:1',
        duration_input: '9:56',
        thumbnail_url: '',
        is_published: true,
      },
      {
        localId: `demo-ep-2-${Date.now()}`,
        season_number: 1,
        episode_number: 2,
        title: 'Reel 02 · The Memory Buoy',
        synopsis: 'Recovered 4:3 archival telemetry exposes the missing crew.',
        video_url: 'https://www.youtube.com/watch?v=eRsGyueVLvQ',
        aspect_ratio: '4:3',
        duration_input: '14:48',
        thumbnail_url: '',
        is_published: true,
      },
    ]);

    setGenerationStack([
      {
        category: 'Video Motion',
        tool_slug: 'kling-1-6',
        tool_name: 'Kling AI',
        notes: 'Kling 1.6 Pro · Elements lock for dive suit continuity',
      },
      {
        category: 'Keyframes',
        tool_slug: 'midjourney',
        tool_name: 'Midjourney',
        notes: 'v6.1 anamorphic 35mm base plates (--sref 7710421)',
      },
      {
        category: 'Voice & Foley',
        tool_slug: 'elevenlabs',
        tool_name: 'ElevenLabs',
        notes: 'Live actor narration processed via Speech-to-Speech',
      },
    ]);

    setCharacterSheets([
      {
        name: 'Dr. Elena Vance',
        seed: '771042190',
        sref_code: '--sref 7710421',
        turnaround_img: '',
        lora_url: '',
      },
    ]);

    setPromptLedger([
      {
        shot_timestamp: '00:18',
        positive_prompt:
          '35mm anamorphic wide shot inside pressurized bathysphere, warm tungsten instrument glow, deep cobalt water outside viewport --sref 7710421',
        negative_prompt: 'warped glass, plastic skin, extra fingers, motion blur',
        sampler: 'DPM++ 2M Karras · 28 steps',
        cfg: 6.5,
      },
    ]);

    setScriptOriginalChecked(true);
    setScriptAuthor('Mira Solis (Original Screenplay & Direction)');
    setUscoRegNumber('PAu-4-882-910');
    setVoiceProvenance('Live human dialogue recorded on Neumann TLM 103 + STS timbre shift.');
    setNleEditor('DaVinci Resolve Studio 19');
    setManualEditingHours('11.5');
    setCompositingNotes(
      'Manual rotoscoping of HUD glass reflections across 24 cuts, custom 35mm halation LUT, and hand-edited sonar sound bed.'
    );
    setMintClaimToken(true);
    setClaimExpiresInDays(30);
  };

  const resetForm = () => {
    setIngestResult(null);
    setSubmitError(null);
    setCopiedKey(null);
    setCreatorMode('new');
    setHandleInput('');
    setDisplayName('');
    setTier('founding_15');
    setProfileClass('maker');
    setMakerLevel(2);
    setMakerBadgeActive(true);
    setBio('');
    setAvatarUrl('');
    setXHandle('');
    setRedditHandle('');
    setYoutubeChannelUrl('');
    setUscoVerified(true);

    setSeriesTitle('');
    setSeriesSlug('');
    setSlugManuallyEdited(false);
    setFormatType('serialized');
    setPrimaryAspectRatio('2.35:1');
    setGenreTags(['Sci-Fi']);
    setLogline('');
    setSynopsis('');
    setPosterUrl('');
    setIsPublished(true);
    setIsFeatured(false);

    setEpisodes([createBlankEpisode(0, '2.35:1')]);
    setGenerationStack([]);
    setCharacterSheets([]);
    setPromptLedger([]);
    setLastParsedPng(null);
    setPngError(null);

    setScriptOriginalChecked(true);
    setScriptAuthor('');
    setUscoRegNumber('');
    setVoiceProvenance('');
    setNleEditor('');
    setManualEditingHours('');
    setCompositingNotes('');
    setMintClaimToken(true);
    setClaimExpiresInDays(30);
  };

  const copyToClipboard = async (value: string, key: 'claimUrl' | 'dm') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch (err) {
      console.warn('[ConciergeIngestionStudio] Clipboard copy failed:', err);
      setSubmitError('Clipboard access was blocked by your browser. Copy the text directly below.');
    }
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitError(null);

    if (readOnly) {
      setSubmitError(
        'Read-only assist mode is active. Publishing new seeded channels requires Guild Curator permission.'
      );
      return;
    }

    if (!creatorReady) {
      setMobileStep('creator');
      setSubmitError(
        creatorMode === 'existing'
          ? 'Please select an existing creator channel in Section 1.'
          : 'Creator handle (2–32 lowercase letters/numbers/underscores) and display name are required in Section 1.'
      );
      return;
    }

    if (!seriesReady) {
      setMobileStep('series');
      setSubmitError(
        'Series title, valid slug (3–80 chars), logline (min 5 chars), and at least 1 genre tag are required in Section 2.'
      );
      return;
    }

    if (!episodesReady) {
      setMobileStep('episodes');
      setSubmitError(
        'Every episode in Section 3 needs a title, unique S/E number, valid duration, and a YouTube, Vimeo, or Bunny Stream URL.'
      );
      return;
    }

    const composedScriptAuthor = (() => {
      const base =
        scriptAuthor.trim() ||
        (scriptOriginalChecked
          ? `Original Human Script (${
              creatorMode === 'existing'
                ? selectedExistingCreator?.display_name ?? 'Creator'
                : displayName.trim()
            })`
          : '');
      const reg = uscoRegNumber.trim();
      if (!reg) return base || undefined;
      if (base.toLowerCase().includes(reg.toLowerCase())) return base;
      return base ? `${base} · USCO #${reg}` : `USCO Reg #${reg}`;
    })();

    const parsedManualHours = manualEditingHours.trim()
      ? Number.parseFloat(manualEditingHours)
      : Number.NaN;

    const payload: ExtendedConciergeIngestPayload = {
      creator:
        creatorMode === 'existing' && selectedExistingCreator
          ? {
              mode: 'existing',
              existingCreatorId: selectedExistingCreator.id,
              handle: selectedExistingCreator.handle,
              display_name: selectedExistingCreator.display_name,
              tier: selectedExistingCreator.tier,
              usco_verified: uscoVerified,
            }
          : {
              mode: 'new',
              existingCreatorId: null,
              handle: sanitizedHandle,
              display_name: displayName.trim(),
              bio: bio.trim() || undefined,
              avatar_url: avatarUrl.trim() || null,
              tier,
              profile_class: profileClass,
              maker_level: profileClass === 'maker' ? makerLevel : 1,
              maker_badge_active: profileClass === 'maker' ? makerBadgeActive : false,
              x_handle: xHandle.trim() || null,
              reddit_handle: redditHandle.trim() || null,
              youtube_channel_url: youtubeChannelUrl.trim() || null,
              usco_verified: uscoVerified,
            },
      series: {
        title: seriesTitle.trim(),
        slug: effectiveSlug,
        logline: logline.trim(),
        synopsis: synopsis.trim() || undefined,
        format_type: formatType,
        primary_aspect_ratio: primaryAspectRatio,
        genre_tags: genreTags,
        poster_url: posterUrl.trim() || null,
        is_published: isPublished,
        is_featured: isFeatured,
      },
      episodes: episodes.map((ep, idx) => {
        const parsedDur = parseDurationInput(ep.duration_input) ?? 120;
        const parsedVideo = episodeValidationSummary.parsedRows[idx]?.parsedVideo;
        const derivedThumb =
          ep.thumbnail_url.trim() ||
          (parsedVideo
            ? getEpisodeThumbnailUrl({
                thumbnail_url: null,
                video_provider: parsedVideo.provider,
                video_external_id: parsedVideo.externalId,
              })
            : null);

        return {
          season_number: ep.season_number,
          episode_number: ep.episode_number,
          title: ep.title.trim(),
          synopsis: ep.synopsis.trim() || undefined,
          video_url: ep.video_url.trim(),
          aspect_ratio: ep.aspect_ratio,
          duration_seconds: parsedDur,
          thumbnail_url: derivedThumb,
          is_published: ep.is_published,
        };
      }),
      showBible: {
        generation_stack: generationStack,
        character_sheets: characterSheets.filter((c) => c.name.trim().length > 0),
        prompt_ledger: promptLedger.filter((p) => p.positive_prompt.trim().length > 0),
        human_authorship_log: {
          script_author: composedScriptAuthor,
          manual_inpainting_hours: Number.isFinite(parsedManualHours)
            ? Math.max(0, parsedManualHours)
            : undefined,
          nle_editor: nleEditor.trim() || undefined,
          compositing_notes: compositingNotes.trim() || undefined,
          voice_provenance: voiceProvenance.trim() || undefined,
        },
      },
      mintClaimToken: canMintClaimLink,
      claimExpiresInDays,
    };

    setSubmitting(true);
    try {
      const response = await fetch('/api/admin/concierge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = (await response.json()) as ConciergeIngestResponse | ApiErrorResponse;
      if (!response.ok || !data.ok) {
        const message =
          'error' in data && data.error
            ? data.error
            : `Ingestion failed with status ${response.status}.`;
        setSubmitError(message);
        return;
      }

      setIngestResult(data);
    } catch (err) {
      console.error('[ConciergeIngestionStudio] Submit error:', err);
      setSubmitError('Network error submitting concierge ingestion payload.');
    } finally {
      setSubmitting(false);
    }
  };

  /* ---------------------------------------------------------------------- */
  /* Launch Receipt Card (Success State)                                    */
  /* ---------------------------------------------------------------------- */
  if (ingestResult) {
    const absoluteSeriesUrl = `${canonicalOrigin}${ingestResult.seriesUrl}`;
    const outreachDm = [
      `Hey! Huge fan of "${seriesTitle.trim()}" — we just featured your work in a museum-grade screening folio on FableForge (zero video re-uploads; embeds directly to your channel + full Show Bible credit):`,
      '',
      `Theater Folio: ${absoluteSeriesUrl}`,
      ingestResult.claimUrl
        ? `1-Click Channel Claim (${claimExpiresInDays} days): ${ingestResult.claimUrl}`
        : `Creator Hub: ${canonicalOrigin}/creator/${ingestResult.creatorHandle}`,
      '',
      'Claiming takes ~10 seconds with Google or Email and unlocks full control of your Show Bible, referral links, and episode sequence. Would love to keep featuring your next drops!',
    ].join('\n');

    return (
      <div className="px-0 pt-0 space-y-4 sm:space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
          <Link
            href="/curator"
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Curator Console</span>
          </Link>
          <span className="inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-4 text-xs font-semibold text-[#3B6E5C]">
            <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="truncate max-w-[220px]">{operatorEmail}</span>
          </span>
        </div>

        <section className="mx-auto max-w-3xl rounded-2xl border border-[#E2DFD7] bg-white p-5 sm:p-8 shadow-[0_10px_32px_rgba(25,24,23,0.07)] space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#E2DFD7] pb-5">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-xs font-semibold text-[#3B6E5C]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Concierge Ingestion Published</span>
              </div>
              <h1 className="font-serif text-2xl sm:text-3xl font-medium tracking-[-0.02em] text-[#191817]">
                {seriesTitle}
              </h1>
              <p className="text-xs text-[#57534E] tabular-nums">
                @{ingestResult.creatorHandle} · {ingestResult.episodeCount}{' '}
                {ingestResult.episodeCount === 1 ? 'episode' : 'episodes'} · Show Bible{' '}
                {ingestResult.showBibleId.slice(0, 8)}
              </p>
            </div>

            <button
              type="button"
              onClick={resetForm}
              className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Ingest Another Series</span>
            </button>
          </div>

          {/* Primary Action Links */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Link
              href={ingestResult.seriesUrl}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
            >
              <Film className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Open Series Theater</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Link>

            {ingestResult.claimUrl ? (
              <Link
                href={ingestResult.claimUrl}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#191817] bg-white px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <KeyRound className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <span>Preview Claim Page</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </Link>
            ) : (
              <Link
                href={`/creator/${ingestResult.creatorHandle}`}
                className="inline-flex min-h-[48px] items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#F6F4EF] px-5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">Open Creator Hub (@{ingestResult.creatorHandle})</span>
              </Link>
            )}
          </div>

          {/* Claim URL Copy Box */}
          {ingestResult.claimUrl ? (
            <div className="rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/70 p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#3B6E5C]">
                  <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>1-Click Creator Claim Link Minted</span>
                </div>
                {ingestResult.claimExpiresAt && (
                  <span className="text-[11px] font-medium text-[#3B6E5C] tabular-nums">
                    Expires {new Date(ingestResult.claimExpiresAt).toLocaleDateString()}
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <input
                  type="text"
                  readOnly
                  value={ingestResult.claimUrl}
                  aria-label="Creator claim URL"
                  className="min-h-[44px] flex-1 rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] focus:outline-none tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => copyToClipboard(ingestResult.claimUrl!, 'claimUrl')}
                  className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
                >
                  {copiedKey === 'claimUrl' ? (
                    <>
                      <Check className="h-4 w-4 shrink-0 text-[#E6EFEA]" aria-hidden="true" />
                      <span>Copied Claim URL</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>Copy Claim URL</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 text-xs text-[#57534E]">
              No new claim link was minted (either the creator profile is already claimed or claim
              minting was toggled off).
            </div>
          )}

          {/* Pre-written Warm Outreach DM */}
          <div className="rounded-2xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <h2 className="font-serif text-base font-medium text-[#191817]">
                  Ready-to-Send Creator Outreach DM
                </h2>
              </div>
              <button
                type="button"
                onClick={() => copyToClipboard(outreachDm, 'dm')}
                className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                {copiedKey === 'dm' ? (
                  <>
                    <Check className="h-4 w-4 shrink-0 text-[#3B6E5C]" aria-hidden="true" />
                    <span className="text-[#3B6E5C]">Copied DM!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4 shrink-0 text-[#57534E]" aria-hidden="true" />
                    <span>Copy Outreach DM</span>
                  </>
                )}
              </button>
            </div>

            <pre className="whitespace-pre-wrap rounded-xl border border-[#E2DFD7] bg-white p-3.5 font-sans text-xs leading-relaxed text-[#191817]">
              {outreachDm}
            </pre>
          </div>
        </section>
      </div>
    );
  }

  /* ---------------------------------------------------------------------- */
  /* Main 4-Step Studio Workspace                                           */
  /* ---------------------------------------------------------------------- */
  const firstEpisode = episodes[0] ?? null;
  const firstEpisodeValidation = episodeValidationSummary.parsedRows[0] ?? null;
  const firstEpisodeUrlEntered = Boolean(firstEpisode?.video_url.trim());
  const mobileSteps: Array<{
    id: 'creator' | 'series' | 'episodes' | 'bible';
    label: string;
    ready: boolean;
  }> = [
    { id: 'creator', label: '01 Creator', ready: creatorReady },
    { id: 'series', label: '02 Series', ready: seriesReady },
    { id: 'episodes', label: '03 Episodes', ready: episodesReady },
    { id: 'bible', label: '04 Bible', ready: showBibleHasContent },
  ];

  return (
    <div className="px-0 pt-0 space-y-3 sm:space-y-6">
      {/* Studio Masthead */}
      <header className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-2 sm:gap-4 border-b border-[#E2DFD7] pb-2.5 sm:pb-5">
        <div className="space-y-1.5 sm:space-y-2.5 min-w-0">
          <div className="flex items-center justify-between gap-1.5 sm:justify-start sm:flex-wrap sm:gap-2">
            <Link
              href="/curator"
              className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-white px-3 sm:px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
            >
              <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="sm:hidden">Curator</span>
              <span className="hidden sm:inline">Curator Console</span>
            </Link>

            <span className="hidden sm:inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3.5 text-xs font-medium text-[#3B6E5C]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate max-w-[220px]">{operatorEmail}</span>
            </span>

            <div className="flex items-center gap-1.5 sm:hidden shrink-0">
              <button
                type="button"
                onClick={fillDemoSample}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-3 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
              >
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <span>Fill Demo</span>
              </button>

              <button
                type="button"
                onClick={resetForm}
                className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3 text-xs font-medium text-[#191817] hover:bg-[#E2DFD7] transition-colors"
              >
                <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <h1 className="font-serif text-xl sm:text-3xl font-medium tracking-[-0.02em] leading-tight text-[#191817]">
              <span className="sm:hidden">Concierge Studio</span>
              <span className="hidden sm:inline">3-Minute Concierge Ingestion Studio</span>
            </h1>
            <span className="h-2 w-2 rounded-full bg-[#C84B31] shrink-0" aria-hidden="true" />
          </div>

          <p className="hidden sm:block max-w-2xl text-xs sm:text-sm text-[#57534E] leading-relaxed">
            Seed a curated creator channel, attach external YouTube / Vimeo / Bunny streams ($0/mo
            zero-storage), inspect ComfyUI PNG metadata locally, and mint a 1-click claim URL.
          </p>
        </div>

        <div className="hidden sm:flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={fillDemoSample}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full border border-[#DCD9D0] bg-white px-4 text-xs font-semibold text-[#191817] hover:bg-[#ECE9E1] transition-colors"
          >
            <Sparkles className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
            <span>Fill Demo Sample</span>
          </button>

          <button
            type="button"
            onClick={resetForm}
            className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-4 text-xs font-medium text-[#191817] hover:bg-[#E2DFD7] transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Reset</span>
          </button>
        </div>
      </header>

      {/* Stage-First Mobile Quick Video Paste & Live Preview Card */}
      {firstEpisode && (
        <section
          aria-label="Quick episode 1 video embed"
          data-primary-work-stage="true"
          className="lg:hidden rounded-2xl border border-[#E2DFD7] bg-white p-2.5 sm:p-3 shadow-[0_4px_16px_rgba(25,24,23,0.05)]"
        >
          <div className="flex items-center gap-2.5">
            <div className="w-[116px] sm:w-[152px] shrink-0 overflow-hidden rounded-xl border border-[#DCD9D0] bg-[#161514] aspect-video max-h-[150px] flex items-center justify-center">
              {firstEpisodeValidation?.thumbPreview ? (
                <SafeImage
                  src={firstEpisodeValidation.thumbPreview}
                  alt={firstEpisode.title || 'Episode 1 preview'}
                  className="h-full w-full object-cover"
                  fallback={
                    <span className="px-1.5 text-center text-[10px] font-semibold uppercase tracking-wide text-[#FAF9F6]/90">
                      {firstEpisodeValidation.parsedVideo
                        ? `${firstEpisodeValidation.parsedVideo.provider.replace('_', ' ')} READY`
                        : 'PREVIEW'}
                    </span>
                  }
                />
              ) : (
                <span className="px-1.5 text-center text-[10px] font-semibold uppercase tracking-wide text-[#FAF9F6]/90">
                  {firstEpisodeValidation?.parsedVideo
                    ? `${firstEpisodeValidation.parsedVideo.provider.replace('_', ' ')} READY`
                    : 'EP 1 PREVIEW'}
                </span>
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <span className="truncate text-[11px] font-semibold text-[#191817]">
                  Ep 1 Embed URL
                </span>
                {firstEpisodeValidation?.parsedVideo ? (
                  <span className="shrink-0 text-[10px] font-semibold uppercase text-[#3B6E5C]">
                    {firstEpisodeValidation.parsedVideo.provider.replace('_', ' ')}
                  </span>
                ) : firstEpisodeUrlEntered ? (
                  <span className="shrink-0 text-[10px] font-semibold text-[#A63A22]">
                    Unsupported
                  </span>
                ) : (
                  <span className="shrink-0 text-[10px] font-medium text-[#57534E]">
                    $0/mo
                  </span>
                )}
              </div>
              <input
                type="text"
                value={firstEpisode.video_url}
                onChange={(e) =>
                  updateEpisodeRow(firstEpisode.localId, { video_url: e.target.value })
                }
                onFocus={(e) => e.currentTarget.scrollIntoView({ block: 'nearest' })}
                placeholder="Paste YouTube, Vimeo, or Bunny URL..."
                aria-label="Quick paste episode 1 video URL"
                className="h-11 min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </div>
          </div>
        </section>
      )}

      {/* Mobile 4-Step Switcher */}
      <nav
        aria-label="Concierge studio steps"
        className="lg:hidden no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5"
      >
        {mobileSteps.map((step) => {
          const active = mobileStep === step.id;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => setMobileStep(step.id)}
              aria-pressed={active}
              className={`inline-flex min-h-[44px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-xs font-semibold transition-colors tabular-nums ${
                active
                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                  : 'border-[#E2DFD7] bg-white text-[#57534E] hover:bg-[#ECE9E1] hover:text-[#191817]'
              }`}
            >
              {step.ready && (
                <Check
                  className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#E6EFEA]' : 'text-[#3B6E5C]'}`}
                  aria-hidden="true"
                />
              )}
              <span>{step.label}</span>
            </button>
          );
        })}
      </nav>

      {readOnly && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-2xl border border-[#C84B31]/30 bg-[#FBF1EE] px-4 py-3.5 text-xs sm:text-sm text-[#191817]"
        >
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
          <div className="space-y-0.5 min-w-0">
            <p className="font-semibold text-[#191817]">Read-Only Assist Mode</p>
            <p className="text-xs leading-relaxed text-[#57534E]">
              You are viewing the Concierge Desk in read-only assist mode. Publishing new seeded
              channels requires Guild Curator permission.
            </p>
          </div>
        </div>
      )}

      <form
        noValidate
        onSubmit={handleSubmit}
        className="grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 items-start"
      >
        {/* Left 8 Columns: 4 Editorial Steps */}
        <div className="lg:col-span-8 space-y-5 sm:space-y-6">
          {/* ============================================================== */}
          {/* SECTION 1: Creator Profile & Outreach Coordinates              */}
          {/* ============================================================== */}
          <section
            className={`${
              mobileStep === 'creator' ? 'block' : 'hidden lg:block'
            } rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#191817] text-xs font-semibold text-[#FAF9F6] tabular-nums">
                  01
                </span>
                <div>
                  <h2 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
                    Creator Profile &amp; Outreach Coordinates
                  </h2>
                  <p className="text-xs text-[#57534E]">
                    Seed a new unclaimed concierge profile or attach a new series to an existing
                    creator.
                  </p>
                </div>
              </div>

              {creatorReady && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Ready
                </span>
              )}
            </div>

            {/* Mode Toggle */}
            <div
              role="group"
              aria-label="Creator selection mode"
              className="grid grid-cols-2 gap-1.5 sm:gap-2.5 rounded-2xl bg-[#F1EFEA] p-1.5 border border-[#E2DFD7]"
            >
              <button
                type="button"
                onClick={() => setCreatorMode('new')}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap rounded-xl px-2.5 sm:px-4 text-xs font-semibold transition-all ${
                  creatorMode === 'new'
                    ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                    : 'text-[#57534E] hover:text-[#191817]'
                }`}
              >
                <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="xl:hidden">New Creator</span>
                <span className="hidden xl:inline">New Unclaimed Concierge Creator</span>
              </button>

              <button
                type="button"
                onClick={() => setCreatorMode('existing')}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 sm:gap-2 whitespace-nowrap rounded-xl px-2.5 sm:px-4 text-xs font-semibold transition-all ${
                  creatorMode === 'existing'
                    ? 'bg-[#191817] text-[#FAF9F6] shadow-sm'
                    : 'text-[#57534E] hover:text-[#191817]'
                }`}
              >
                <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="xl:hidden">Existing ({existingCreators.length})</span>
                <span className="hidden xl:inline">
                  Add Series to Existing Creator ({existingCreators.length})
                </span>
              </button>
            </div>

            {creatorMode === 'existing' ? (
              existingCreators.length === 0 ? (
                <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-5 text-center space-y-3">
                  <p className="text-xs font-medium text-[#191817]">
                    No existing creators found in the database yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setCreatorMode('new')}
                    className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6]"
                  >
                    <UserPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Create First Concierge Creator</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="block space-y-1.5">
                    <span className="text-xs font-semibold text-[#191817]">
                      Select Existing Creator Channel
                    </span>
                    <select
                      value={existingCreatorId}
                      onChange={(e) => setExistingCreatorId(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] focus:border-[#191817] focus:bg-white focus:outline-none"
                    >
                      {existingCreators.map((creator) => (
                        <option key={creator.id} value={creator.id}>
                          @{creator.handle} — {creator.display_name} (
                          {creator.is_claimed ? 'Claimed' : 'Unclaimed'} · {creator.tier})
                        </option>
                      ))}
                    </select>
                  </label>

                  {selectedExistingCreator && (
                    <div className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="space-y-1 min-w-0">
                        <p className="font-semibold text-[#191817]">
                          {selectedExistingCreator.display_name}{' '}
                          <span className="font-normal text-[#57534E]">
                            @{selectedExistingCreator.handle}
                          </span>
                        </p>
                        <p className="text-[11px] text-[#57534E]">
                          Tier: {selectedExistingCreator.tier}
                          {selectedExistingCreator.x_handle
                            ? ` · X: @${selectedExistingCreator.x_handle}`
                            : ''}
                          {selectedExistingCreator.reddit_handle
                            ? ` · Reddit: u/${selectedExistingCreator.reddit_handle}`
                            : ''}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-3 py-1 text-[11px] font-semibold whitespace-nowrap ${
                          selectedExistingCreator.is_claimed
                            ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                            : 'bg-[#ECE9E1] text-[#191817]'
                        }`}
                      >
                        {selectedExistingCreator.is_claimed
                          ? 'Already Claimed'
                          : 'Unclaimed · Claimable'}
                      </span>
                    </div>
                  )}
                </div>
              )
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="block space-y-1.5">
                    <span className="flex items-center justify-between gap-2 text-xs font-semibold text-[#191817]">
                      <span>Handle *</span>
                      <span
                        className={`truncate text-[11px] font-medium ${
                          handleInput.trim() === ''
                            ? 'text-[#57534E]'
                            : isNewHandleValid
                              ? 'text-[#3B6E5C]'
                              : 'text-[#A63A22]'
                        }`}
                      >
                        @{sanitizedHandle || 'handle'}
                      </span>
                    </span>
                    <input
                      type="text"
                      value={handleInput}
                      onChange={(e) => setHandleInput(e.target.value)}
                      placeholder="e.g. kaelen_voss"
                      required={creatorMode === 'new'}
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-xs font-semibold text-[#191817]">
                      Display Name *
                    </span>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Kaelen Voss"
                      required={creatorMode === 'new'}
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </label>
                </div>

                {/* Tier Pills */}
                <div className="space-y-2">
                  <span className="block text-xs font-semibold text-[#191817]">Creator Tier</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {CREATOR_TIERS.map((option) => {
                      const active = tier === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          onClick={() => setTier(option.value)}
                          aria-pressed={active}
                          className={`flex min-h-[44px] flex-col justify-center rounded-xl border px-3.5 py-2 text-left transition-colors ${
                            active
                              ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                              : 'border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                          }`}
                        >
                          <span className="block whitespace-nowrap text-xs font-semibold">
                            {option.label}
                          </span>
                          <span
                            className={`hidden sm:block truncate text-[10px] ${
                              active ? 'text-[#FAF9F6]/85' : 'text-[#57534E]'
                            }`}
                          >
                            {option.hint}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Initial Class & Maker Rank (Phase 3 Governance) */}
                <div className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 sm:p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="block text-xs font-semibold text-[#191817]">
                        Initial Profile Class &amp; Maker Rank
                      </span>
                      <span className="block text-[11px] text-[#57534E]">
                        Defaults to Maker Lv. 2 (Artisan) with verified provenance badge.
                      </span>
                    </div>
                    <ClassBadgePill
                      profileClass={profileClass}
                      makerLevel={makerLevel}
                      makerBadgeActive={profileClass === 'maker' ? makerBadgeActive : false}
                      size="md"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {PROFILE_CLASS_OPTIONS.map((cls) => {
                      const meta = PROFILE_CLASS_META[cls];
                      const active = profileClass === cls;
                      return (
                        <button
                          key={cls}
                          type="button"
                          onClick={() => {
                            setProfileClass(cls);
                            if (cls === 'maker') {
                              const nextLevel: MakerLevel = makerLevel < 2 ? 2 : makerLevel;
                              setMakerLevel(nextLevel);
                              setMakerBadgeActive(nextLevel >= 2);
                            } else {
                              setMakerLevel(1);
                              setMakerBadgeActive(false);
                            }
                          }}
                          aria-pressed={active}
                          className={`flex min-h-[44px] flex-col justify-center rounded-xl border px-3.5 py-2 text-left transition-colors last:sm:col-span-2 ${
                            active
                              ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                              : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                          }`}
                        >
                          <span className="block whitespace-nowrap text-xs font-semibold">
                            {meta.label}
                          </span>
                          <span
                            className={`hidden sm:block truncate text-[10px] ${
                              active ? 'text-[#FAF9F6]/85' : 'text-[#57534E]'
                            }`}
                          >
                            {meta.tagline}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {profileClass === 'maker' && (
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                        {MAKER_LEVEL_NUMBERS.map((lvl) => {
                          const levelMeta = MAKER_LEVELS[lvl];
                          const active = makerLevel === lvl;
                          return (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => {
                                setMakerLevel(lvl);
                                setMakerBadgeActive(lvl >= 2);
                              }}
                              aria-pressed={active}
                              className={`flex min-h-[44px] flex-col justify-center rounded-xl border px-2.5 py-1.5 text-left transition-colors ${
                                active
                                  ? 'border-[#191817] bg-[#191817] text-[#FAF9F6]'
                                  : 'border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                              }`}
                            >
                              <span className="block whitespace-nowrap text-xs font-semibold tabular-nums">
                                Lv. {lvl}
                              </span>
                              <span
                                className={`block truncate whitespace-nowrap text-[10px] ${
                                  active ? 'text-[#FAF9F6]/85' : 'text-[#57534E]'
                                }`}
                              >
                                {levelMeta.shortLabel}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-[#DCD9D0] bg-white px-3.5 py-2 cursor-pointer">
                        <div className="min-w-0">
                          <span className="block text-xs font-semibold text-[#191817]">
                            Grant Maker Badge Active
                          </span>
                          <span className="block text-[11px] text-[#57534E]">
                            Activates Sage Maker crest &amp; Advanced Show Bible access on claim
                          </span>
                        </div>
                        <input
                          type="checkbox"
                          checked={makerBadgeActive}
                          onChange={(e) => setMakerBadgeActive(e.target.checked)}
                          className="h-5 w-5 shrink-0 text-base accent-[#3B6E5C]"
                        />
                      </label>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                  <label className="sm:col-span-8 block space-y-1.5">
                    <span className="block text-xs font-semibold text-[#191817]">
                      Creator Bio (Optional)
                    </span>
                    <textarea
                      rows={2}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      placeholder="Synthetic director & visual artist..."
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] p-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </label>

                  <div className="sm:col-span-4 space-y-1.5">
                    <span className="block text-xs font-semibold text-[#191817]">
                      Avatar URL (Optional)
                    </span>
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#DCD9D0] bg-[#ECE9E1] font-serif text-sm font-medium text-[#191817]">
                        <SafeImage
                          src={avatarUrl}
                          alt={displayName || 'Avatar preview'}
                          className="h-full w-full object-cover"
                          fallback={
                            <span>{(displayName || sanitizedHandle || 'FF').slice(0, 2).toUpperCase()}</span>
                          }
                        />
                      </div>
                      <input
                        type="url"
                        value={avatarUrl}
                        onChange={(e) => setAvatarUrl(e.target.value)}
                        placeholder="https://..."
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                </div>

                {/* Outreach Coordinates */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <label className="block space-y-1.5">
                    <span className="block text-xs font-medium text-[#57534E]">X / Twitter</span>
                    <input
                      type="text"
                      value={xHandle}
                      onChange={(e) => setXHandle(e.target.value)}
                      placeholder="@creator"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-xs font-medium text-[#57534E]">Reddit</span>
                    <input
                      type="text"
                      value={redditHandle}
                      onChange={(e) => setRedditHandle(e.target.value)}
                      placeholder="u/creator"
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="block text-xs font-medium text-[#57534E]">
                      YouTube Channel URL
                    </span>
                    <input
                      type="url"
                      value={youtubeChannelUrl}
                      onChange={(e) => setYoutubeChannelUrl(e.target.value)}
                      placeholder="https://youtube.com/@..."
                      className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                    />
                  </label>
                </div>

                <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-[#3B6E5C]/25 bg-[#E6EFEA]/65 px-4 py-2.5 cursor-pointer">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <ShieldCheck className="h-4 w-4 text-[#3B6E5C] shrink-0" aria-hidden="true" />
                    <div className="min-w-0">
                      <span className="block text-xs font-semibold text-[#191817]">
                        Mark USCO Human Authorship Provenance Verified
                      </span>
                      <span className="block text-[11px] text-[#57534E]">
                        Displays the Sage Green provenance shield across Series Theater and
                        certificate.
                      </span>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={uscoVerified}
                    onChange={(e) => setUscoVerified(e.target.checked)}
                    className="h-5 w-5 shrink-0 text-base accent-[#3B6E5C]"
                  />
                </label>
              </div>
            )}
          </section>

          {/* ============================================================== */}
          {/* SECTION 2: Series Folio Metadata                               */}
          {/* ============================================================== */}
          <section
            className={`${
              mobileStep === 'series' ? 'block' : 'hidden lg:block'
            } rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#191817] text-xs font-semibold text-[#FAF9F6] tabular-nums">
                  02
                </span>
                <div>
                  <h2 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
                    Series Folio Metadata
                  </h2>
                  <p className="text-xs text-[#57534E]">
                    Title, canonical slug, format classification, aspect geometry, and genres.
                  </p>
                </div>
              </div>

              {seriesReady && (
                <span className="inline-flex items-center gap-1 rounded-full bg-[#E6EFEA] px-2.5 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Ready
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="block text-xs font-semibold text-[#191817]">Series Title *</span>
                <input
                  type="text"
                  value={seriesTitle}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  placeholder="e.g. Chronicles of Synthetica"
                  required
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#191817]">Series Slug *</span>
                  {slugManuallyEdited && (
                    <button
                      type="button"
                      onClick={() => {
                        setSlugManuallyEdited(false);
                        setSeriesSlug(seriesTitle.trim() ? slugifyTitle(seriesTitle) : '');
                      }}
                      className="inline-flex min-h-[44px] items-center whitespace-nowrap px-2 text-[11px] font-semibold text-[#A63A22] hover:underline"
                    >
                      Sync from title
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={slugManuallyEdited ? seriesSlug : effectiveSlug}
                  onChange={(e) => {
                    setSlugManuallyEdited(true);
                    setSeriesSlug(e.target.value);
                  }}
                  placeholder="chronicles-of-synthetica"
                  required
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
                {effectiveSlug && (
                  <p className="text-[11px] text-[#57534E] break-all">/series/{effectiveSlug}</p>
                )}
              </div>
            </div>

            {/* Format & Aspect Ratio */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-[#191817]">Format Type</span>
                <div className="flex flex-wrap gap-2">
                  {SERIES_FORMATS.map((fmt) => {
                    const active = formatType === fmt.value;
                    return (
                      <button
                        key={fmt.value}
                        type="button"
                        onClick={() => setFormatType(fmt.value)}
                        aria-pressed={active}
                        className={`min-h-[44px] whitespace-nowrap rounded-full px-4 text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#191817] text-[#FAF9F6]'
                            : 'border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        {fmt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-semibold text-[#191817]">
                  Primary Aspect Ratio
                </span>
                <div className="flex flex-wrap gap-2">
                  {SERIES_ASPECT_RATIOS.map((ratio) => {
                    const active = primaryAspectRatio === ratio;
                    return (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => setPrimaryAspectRatio(ratio)}
                        aria-pressed={active}
                        className={`min-h-[44px] whitespace-nowrap rounded-full px-3.5 text-xs font-semibold transition-colors tabular-nums ${
                          active
                            ? 'bg-[#191817] text-[#FAF9F6]'
                            : 'border border-[#E2DFD7] bg-[#F6F4EF] text-[#191817] hover:bg-[#ECE9E1]'
                        }`}
                      >
                        {ratio}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Genre Tag Selector (Grouped: Fiction & Cinema + Non-Fiction & Craft) */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#191817] tabular-nums">
                  Genre Tags * ({genreTags.length} selected)
                </span>
                {genreTags.length === 0 && (
                  <span className="text-[11px] font-medium text-[#A63A22]">
                    Select at least 1 genre
                  </span>
                )}
              </div>

              <div className="space-y-4">
                {GENRE_GROUPS.map((group) => (
                  <div
                    key={group.id}
                    className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 sm:p-4 space-y-2.5"
                  >
                    <div>
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#191817]">
                        {group.label}
                      </h3>
                      <p className="text-[11px] text-[#57534E]">{group.description}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {group.genres.map((genre) => {
                        const selected = genreTags.includes(genre);
                        return (
                          <button
                            key={genre}
                            type="button"
                            onClick={() => toggleGenre(genre)}
                            aria-pressed={selected}
                            className={`inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-xs font-semibold transition-colors ${
                              selected
                                ? 'bg-[#191817] text-[#FAF9F6]'
                                : 'border border-[#E2DFD7] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                            }`}
                          >
                            {selected && (
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-[#C84B31] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span>{genre}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <label className="block space-y-1.5">
              <span className="flex items-center justify-between text-xs font-semibold text-[#191817]">
                <span>Editorial Logline *</span>
                <span className="text-[11px] text-[#57534E] tabular-nums">
                  {logline.length}/320
                </span>
              </span>
              <input
                type="text"
                value={logline}
                onChange={(e) => setLogline(e.target.value)}
                maxLength={320}
                placeholder="One-sentence hook displayed on discovery storyboards..."
                required
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3.5 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
              <label className="sm:col-span-7 block space-y-1.5">
                <span className="block text-xs font-semibold text-[#191817]">
                  Director&apos;s Synopsis (Optional)
                </span>
                <textarea
                  rows={3}
                  value={synopsis}
                  onChange={(e) => setSynopsis(e.target.value)}
                  placeholder="Extended world premise, production notes, and festival context..."
                  className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] p-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                />
              </label>

              <div className="sm:col-span-5 space-y-2">
                <label className="block space-y-1.5">
                  <span className="block text-xs font-semibold text-[#191817]">
                    Poster URL (Optional)
                  </span>
                  <input
                    type="url"
                    value={posterUrl}
                    onChange={(e) => setPosterUrl(e.target.value)}
                    placeholder="https://..."
                    className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-[#FAF9F6] px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:bg-white focus:outline-none"
                  />
                </label>
                {isSafeExternalHttpUrl(posterUrl) && (
                  <div className="overflow-hidden rounded-xl border border-[#E2DFD7] bg-[#161514] h-24">
                    <SafeImage
                      src={posterUrl}
                      alt="Series poster preview"
                      className="h-full w-full object-cover"
                      fallback={
                        <div className="flex h-full items-center justify-center text-[11px] text-[#FAF9F6]/90">
                          Poster preview unavailable
                        </div>
                      }
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-4 py-2.5 cursor-pointer">
                <div className="min-w-0">
                  <span className="block text-xs font-semibold text-[#191817]">
                    Publish Immediately
                  </span>
                  <span className="block text-[11px] text-[#57534E]">
                    Live in discovery &amp; Series Theater
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                  className="h-5 w-5 shrink-0 text-base accent-[#191817]"
                />
              </label>

              <label className="flex min-h-[44px] items-center justify-between gap-3 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-4 py-2.5 cursor-pointer">
                <div className="min-w-0">
                  <span className="block text-xs font-semibold text-[#191817]">
                    Feature on Homepage
                  </span>
                  <span className="block text-[11px] text-[#57534E]">
                    Pins near top of Living Storyboard folio
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={isFeatured}
                  onChange={(e) => setIsFeatured(e.target.checked)}
                  className="h-5 w-5 shrink-0 text-base accent-[#A63A22]"
                />
              </label>
            </div>
          </section>

          {/* ============================================================== */}
          {/* SECTION 3: Episode Embed Queue ($0/mo Zero-Storage)            */}
          {/* ============================================================== */}
          <section
            className={`${
              mobileStep === 'episodes' ? 'block' : 'hidden lg:block'
            } rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-5`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#191817] text-xs font-semibold text-[#FAF9F6] tabular-nums">
                  03
                </span>
                <div>
                  <h2 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
                    Episode Embed Queue ($0/mo Zero-Storage)
                  </h2>
                  <p className="text-xs text-[#57534E]">
                    Paste YouTube, Vimeo, or Bunny Stream links. Raw video files are never stored.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={addEpisodeRow}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full bg-[#191817] px-4 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Add Episode</span>
              </button>
            </div>

            <div className="space-y-4">
              {episodes.map((ep, idx) => {
                const validation = episodeValidationSummary.parsedRows[idx];
                const isDuplicatePair =
                  (episodeValidationSummary.pairCounts.get(validation.pairKey) ?? 0) > 1;
                const urlEntered = ep.video_url.trim().length > 0;
                const parsedVideo = validation.parsedVideo;
                const durationSeconds = validation.durationSeconds;

                return (
                  <div
                    key={ep.localId}
                    className="rounded-2xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 sm:p-5 space-y-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="inline-flex min-h-[32px] shrink-0 items-center rounded-full bg-[#191817] px-3 text-xs font-semibold text-[#FAF9F6] tabular-nums">
                          S{ep.season_number}·E{String(ep.episode_number).padStart(2, '0')}
                        </span>

                        {parsedVideo ? (
                          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-[#3B6E5C]/30 bg-[#E6EFEA] px-3 py-1 text-[11px] font-semibold text-[#3B6E5C]">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate max-w-[200px] sm:max-w-none">
                              {parsedVideo.provider.toUpperCase()} · {parsedVideo.externalId}
                            </span>
                          </span>
                        ) : urlEntered ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#A63A22]/30 bg-[#FBF1EE] px-3 py-1 text-[11px] font-semibold text-[#A63A22]">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>Unsupported video link</span>
                          </span>
                        ) : null}

                        {isDuplicatePair && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#A63A22] px-2.5 py-1 text-[11px] font-semibold text-[#FAF9F6]">
                            Duplicate S{ep.season_number}E{ep.episode_number}
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => removeEpisodeRow(ep.localId)}
                        disabled={episodes.length <= 1}
                        aria-label={`Remove episode ${idx + 1}`}
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD9D0] bg-white text-[#A63A22] hover:bg-[#FBF1EE] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    {/* Video URL + Live Thumbnail Preview */}
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-start">
                      <div className="md:col-span-8 space-y-1.5">
                        <label className="block text-xs font-semibold text-[#191817]">
                          External Video URL * (YouTube, Vimeo, or Bunny Stream)
                        </label>
                        <input
                          type="text"
                          value={ep.video_url}
                          onChange={(e) =>
                            updateEpisodeRow(ep.localId, { video_url: e.target.value })
                          }
                          placeholder="https://www.youtube.com/watch?v=... or https://vimeo.com/..."
                          required
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3.5 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                        />
                        {urlEntered && !parsedVideo && (
                          <p className="text-[11px] text-[#A63A22]">
                            Only YouTube, Vimeo, or Bunny Stream (`iframe.mediadelivery.net`) URLs
                            are permitted under the $0/mo zero-video-storage policy.
                          </p>
                        )}
                      </div>

                      <div className="md:col-span-4">
                        <div className="overflow-hidden rounded-xl border border-[#DCD9D0] bg-[#161514] aspect-video flex items-center justify-center">
                          {validation.thumbPreview ? (
                            <SafeImage
                              src={validation.thumbPreview}
                              alt={ep.title || `Episode ${idx + 1} preview`}
                              className="h-full w-full object-cover"
                              fallback={
                                <span className="text-[10px] font-medium text-[#FAF9F6]/90 px-2 text-center">
                                  {parsedVideo
                                    ? `${parsedVideo.provider.toUpperCase()} READY`
                                    : 'THUMBNAIL PREVIEW'}
                                </span>
                              }
                            />
                          ) : (
                            <span className="text-[10px] font-medium text-[#FAF9F6]/90 px-2 text-center">
                              {parsedVideo
                                ? `${parsedVideo.provider.toUpperCase()} EMBED READY`
                                : 'PASTE VIDEO URL'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <label className="sm:col-span-6 block space-y-1">
                        <span className="block text-xs font-semibold text-[#191817]">
                          Episode Title *
                        </span>
                        <input
                          type="text"
                          value={ep.title}
                          onChange={(e) => updateEpisodeRow(ep.localId, { title: e.target.value })}
                          placeholder={`Reel ${String(ep.episode_number).padStart(2, '0')} · ...`}
                          required
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-sm text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                        />
                      </label>

                      <label className="sm:col-span-2 block space-y-1">
                        <span className="block text-xs font-medium text-[#57534E]">Season</span>
                        <input
                          type="number"
                          min={1}
                          value={ep.season_number}
                          onChange={(e) =>
                            updateEpisodeRow(ep.localId, {
                              season_number: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                            })
                          }
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] tabular-nums focus:border-[#191817] focus:outline-none"
                        />
                      </label>

                      <label className="sm:col-span-2 block space-y-1">
                        <span className="block text-xs font-medium text-[#57534E]">Episode #</span>
                        <input
                          type="number"
                          min={1}
                          value={ep.episode_number}
                          onChange={(e) =>
                            updateEpisodeRow(ep.localId, {
                              episode_number: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                            })
                          }
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] tabular-nums focus:border-[#191817] focus:outline-none"
                        />
                      </label>

                      <label className="sm:col-span-2 block space-y-1">
                        <span className="block text-xs font-medium text-[#57534E]">Aspect</span>
                        <select
                          value={ep.aspect_ratio}
                          onChange={(e) =>
                            updateEpisodeRow(ep.localId, {
                              aspect_ratio: e.target.value as AspectRatio,
                            })
                          }
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-2.5 text-base sm:text-xs text-[#191817] tabular-nums focus:border-[#191817] focus:outline-none"
                        >
                          {EPISODE_ASPECT_RATIOS.map((ratio) => (
                            <option key={ratio} value={ratio}>
                              {ratio}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
                      <label className="sm:col-span-4 block space-y-1">
                        <span className="flex items-center justify-between gap-2 text-xs font-medium text-[#57534E]">
                          <span>Duration (mm:ss or sec)</span>
                          <span className="text-[11px] font-medium tabular-nums text-[#191817]">
                            {durationSeconds !== null ? formatDuration(durationSeconds) : 'Invalid'}
                          </span>
                        </span>
                        <input
                          type="text"
                          value={ep.duration_input}
                          onChange={(e) =>
                            updateEpisodeRow(ep.localId, { duration_input: e.target.value })
                          }
                          placeholder="2:14 or 134"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] tabular-nums focus:border-[#191817] focus:outline-none"
                        />
                      </label>

                      <label className="sm:col-span-5 block space-y-1">
                        <span className="block text-xs font-medium text-[#57534E]">
                          Custom Thumbnail URL (Optional)
                        </span>
                        <input
                          type="url"
                          value={ep.thumbnail_url}
                          onChange={(e) =>
                            updateEpisodeRow(ep.localId, { thumbnail_url: e.target.value })
                          }
                          placeholder="Auto-derived for YouTube"
                          className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                        />
                      </label>

                      <div className="sm:col-span-3 sm:pt-5">
                        <label className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-[#DCD9D0] bg-white px-3 cursor-pointer">
                          <span className="text-xs font-medium text-[#191817]">Published</span>
                          <input
                            type="checkbox"
                            checked={ep.is_published}
                            onChange={(e) =>
                              updateEpisodeRow(ep.localId, { is_published: e.target.checked })
                            }
                            className="h-5 w-5 shrink-0 text-base accent-[#191817]"
                          />
                        </label>
                      </div>
                    </div>

                    <label className="block space-y-1">
                      <span className="block text-xs font-medium text-[#57534E]">
                        Episode Synopsis (Optional)
                      </span>
                      <textarea
                        rows={2}
                        value={ep.synopsis}
                        onChange={(e) => updateEpisodeRow(ep.localId, { synopsis: e.target.value })}
                        placeholder="Brief director's note or scene description for this episode..."
                        className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white p-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                      />
                    </label>
                  </div>
                );
              })}
            </div>
          </section>

          {/* ============================================================== */}
          {/* SECTION 4: Show Bible, Production Stack & ComfyUI PNG Inspector */}
          {/* ============================================================== */}
          <section
            className={`${
              mobileStep === 'bible' ? 'block' : 'hidden lg:block'
            } rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-6 shadow-[0_6px_24px_rgba(25,24,23,0.05)] space-y-6`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2DFD7] pb-4">
              <div className="flex items-center gap-3">
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#191817] text-xs font-semibold text-[#FAF9F6] tabular-nums">
                  04
                </span>
                <div>
                  <h2 className="font-serif text-lg sm:text-xl font-medium text-[#191817]">
                    Show Bible, Production Stack &amp; ComfyUI PNG Inspector
                  </h2>
                  <p className="text-xs text-[#57534E]">
                    Log tools, cast consistency seeds, local PNG metadata extraction, and USCO
                    provenance.
                  </p>
                </div>
              </div>

              <span className="text-[11px] font-medium text-[#57534E] tabular-nums">
                {generationStack.length} tools · {characterSheets.length} cast ·{' '}
                {promptLedger.length} shots
              </span>
            </div>

            {/* 4A. Affiliate / Production Tool Pills */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#57534E]">
                  4A · Production Stack ({generationStack.length} selected)
                </h3>
              </div>

              <div className="flex flex-wrap gap-2">
                {allAffiliateTools.map((tool) => {
                  const selected = generationStack.some((item) => item.tool_slug === tool.slug);
                  return (
                    <button
                      key={tool.slug}
                      type="button"
                      onClick={() => toggleTool(tool.slug, tool.name)}
                      aria-pressed={selected}
                      className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full px-4 text-xs font-semibold transition-colors ${
                        selected
                          ? 'bg-[#191817] text-[#FAF9F6]'
                          : 'border border-[#E2DFD7] bg-[#ECE9E1] text-[#191817] hover:bg-[#E2DFD7]'
                      }`}
                    >
                      {selected && (
                        <Check className="h-3.5 w-3.5 shrink-0 text-[#E6EFEA]" aria-hidden="true" />
                      )}
                      <span>{tool.name}</span>
                    </button>
                  );
                })}
              </div>

              {generationStack.length > 0 && (
                <div className="space-y-2.5 pt-1">
                  {generationStack.map((item) => (
                    <div
                      key={item.tool_slug}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3"
                    >
                      <div className="sm:col-span-3 min-w-0">
                        <span className="block font-serif text-sm font-medium text-[#191817] truncate">
                          {item.tool_name}
                        </span>
                        <span className="text-[11px] text-[#57534E] break-all">
                          /{item.tool_slug}
                        </span>
                      </div>

                      <div className="sm:col-span-4">
                        <select
                          value={item.category}
                          onChange={(e) =>
                            updateToolField(item.tool_slug, { category: e.target.value })
                          }
                          aria-label={`${item.tool_name} production role`}
                          className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-white px-2.5 text-base sm:text-xs text-[#191817] focus:border-[#191817] focus:outline-none"
                        >
                          {TOOL_ROLE_OPTIONS.map((role) => (
                            <option key={role} value={role}>
                              {role}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-5">
                        <input
                          type="text"
                          value={item.notes ?? ''}
                          onChange={(e) =>
                            updateToolField(item.tool_slug, { notes: e.target.value })
                          }
                          placeholder="Model version & workflow notes..."
                          className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 4B. Client-Side ComfyUI / A1111 PNG Metadata Dropzone + Prompt Ledger */}
            <div className="space-y-3 border-t border-[#E2DFD7] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Terminal className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#57534E]">
                    4B · ComfyUI / A1111 PNG Metadata Dropzone &amp; Prompt Ledger
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setPromptLedger((prev) => [
                      ...prev,
                      {
                        shot_timestamp: `00:${String(prev.length * 12).padStart(2, '0')}`,
                        positive_prompt: '',
                        negative_prompt: '',
                      },
                    ])
                  }
                  className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Add Prompt Shot</span>
                </button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingPng(true);
                }}
                onDragLeave={() => setIsDraggingPng(false)}
                onDrop={handlePngDrop}
                className={`rounded-2xl border-2 border-dashed p-4 sm:p-5 text-center transition-colors ${
                  isDraggingPng
                    ? 'border-[#C84B31] bg-[#FBF1EE]'
                    : 'border-[#DCD9D0] bg-[#F1EFEA]'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,.png"
                  className="hidden"
                  onChange={(e) => {
                    void handlePngFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <div className="mx-auto max-w-lg space-y-2.5">
                  <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#E2DFD7] bg-white text-[#191817]">
                    {parsingPng ? (
                      <Loader2 className="h-5 w-5 animate-spin text-[#C84B31]" aria-hidden="true" />
                    ) : (
                      <FileImage className="h-5 w-5 text-[#C84B31]" aria-hidden="true" />
                    )}
                  </div>
                  <p className="text-xs font-semibold text-[#191817]">
                    Drop a ComfyUI or Automatic1111 `.png` frame to extract prompts locally
                  </p>
                  <p className="text-[11px] text-[#57534E]">
                    Parsed 100% client-side in your browser via `parseComfyPngFile()`. Zero images
                    are ever uploaded.
                  </p>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 transition-colors"
                  >
                    <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Choose Local .PNG File</span>
                  </button>
                </div>
              </div>

              {pngError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#A63A22]/30 bg-[#FBF1EE] p-3 text-xs text-[#A63A22]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{pngError}</span>
                </div>
              )}

              {lastParsedPng && (
                <div className="rounded-xl border border-[#3B6E5C]/30 bg-[#E6EFEA] p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold text-[#3B6E5C] min-w-0">
                      <Sparkles className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">
                        Extracted from {lastParsedPng.fileName} (
                        {lastParsedPng.metadata.source.toUpperCase()})
                      </span>
                    </div>

                    {lastParsedPng.metadata.seed && (
                      <button
                        type="button"
                        onClick={addSeedFromParsedPng}
                        className="inline-flex min-h-[44px] max-w-full items-center gap-1.5 whitespace-nowrap rounded-full border border-[#3B6E5C]/30 bg-white px-3.5 text-[11px] font-semibold text-[#3B6E5C] tabular-nums hover:bg-[#FAF9F6]"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">Add Seed {lastParsedPng.metadata.seed} to Cast</span>
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2 text-[11px] text-[#191817] tabular-nums">
                    {lastParsedPng.metadata.model && (
                      <span className="rounded-full bg-white px-2.5 py-1 border border-[#DCD9D0]">
                        Model: {lastParsedPng.metadata.model}
                      </span>
                    )}
                    {lastParsedPng.metadata.sampler && (
                      <span className="rounded-full bg-white px-2.5 py-1 border border-[#DCD9D0]">
                        Sampler: {lastParsedPng.metadata.sampler}
                      </span>
                    )}
                    {lastParsedPng.metadata.steps !== undefined && (
                      <span className="rounded-full bg-white px-2.5 py-1 border border-[#DCD9D0]">
                        Steps: {lastParsedPng.metadata.steps}
                      </span>
                    )}
                    {lastParsedPng.metadata.cfg !== undefined && (
                      <span className="rounded-full bg-white px-2.5 py-1 border border-[#DCD9D0]">
                        CFG: {lastParsedPng.metadata.cfg}
                      </span>
                    )}
                    {lastParsedPng.metadata.seed && (
                      <span className="rounded-full bg-white px-2.5 py-1 border border-[#DCD9D0]">
                        Seed: {lastParsedPng.metadata.seed}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {promptLedger.length > 0 && (
                <div className="space-y-3">
                  {promptLedger.map((shot, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={shot.shot_timestamp}
                          onChange={(e) =>
                            setPromptLedger((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, shot_timestamp: e.target.value } : item
                              )
                            )
                          }
                          placeholder="00:14"
                          aria-label="Shot timestamp"
                          className="min-h-[44px] w-24 rounded-lg border border-[#DCD9D0] bg-white px-2.5 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] tabular-nums focus:border-[#191817] focus:outline-none"
                        />

                        <input
                          type="text"
                          value={shot.sampler ?? ''}
                          onChange={(e) =>
                            setPromptLedger((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, sampler: e.target.value } : item
                              )
                            )
                          }
                          placeholder="Sampler / Model (optional)"
                          aria-label="Sampler"
                          className="min-h-[44px] flex-1 rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                        />

                        <input
                          type="number"
                          step="0.5"
                          value={shot.cfg ?? ''}
                          onChange={(e) => {
                            const val = e.target.value.trim();
                            const parsed = val ? Number.parseFloat(val) : Number.NaN;
                            setPromptLedger((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, cfg: Number.isFinite(parsed) ? parsed : undefined }
                                  : item
                              )
                            );
                          }}
                          placeholder="CFG"
                          aria-label="CFG scale"
                          className="min-h-[44px] w-20 rounded-lg border border-[#DCD9D0] bg-white px-2.5 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] tabular-nums focus:border-[#191817] focus:outline-none"
                        />

                        <button
                          type="button"
                          onClick={() =>
                            setPromptLedger((prev) => prev.filter((_, i) => i !== idx))
                          }
                          aria-label="Remove prompt shot"
                          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#DCD9D0] bg-white text-[#A63A22] hover:bg-[#FBF1EE]"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>

                      <textarea
                        rows={2}
                        value={shot.positive_prompt}
                        onChange={(e) =>
                          setPromptLedger((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, positive_prompt: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Positive prompt..."
                        className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-white p-2.5 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                      />

                      <input
                        type="text"
                        value={shot.negative_prompt ?? ''}
                        onChange={(e) =>
                          setPromptLedger((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, negative_prompt: e.target.value } : item
                            )
                          )
                        }
                        placeholder="Negative prompt (optional)..."
                        className="min-h-[44px] w-full rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 4C. Character Sheets */}
            <div className="space-y-3 border-t border-[#E2DFD7] pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Users className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#57534E]">
                    4C · Character Sheets &amp; Consistency Locks ({characterSheets.length})
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setCharacterSheets((prev) => [
                      ...prev,
                      { name: '', seed: '', sref_code: '', turnaround_img: '', lora_url: '' },
                    ])
                  }
                  className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E2DFD7] bg-[#ECE9E1] px-3.5 text-xs font-semibold text-[#191817] hover:bg-[#E2DFD7] transition-colors"
                >
                  <Plus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Add Character Sheet</span>
                </button>
              </div>

              {characterSheets.map((char, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] p-3.5 space-y-2.5"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <input
                      type="text"
                      value={char.name}
                      onChange={(e) =>
                        setCharacterSheets((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c))
                        )
                      }
                      placeholder="Character Name"
                      className="sm:col-span-4 min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={char.seed}
                      onChange={(e) =>
                        setCharacterSheets((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, seed: e.target.value } : c))
                        )
                      }
                      placeholder="Role / Seed (e.g. Lead · 384920)"
                      className="sm:col-span-4 min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] tabular-nums focus:border-[#191817] focus:outline-none"
                    />
                    <input
                      type="text"
                      value={char.sref_code ?? ''}
                      onChange={(e) =>
                        setCharacterSheets((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, sref_code: e.target.value } : c))
                        )
                      }
                      placeholder="Prompt Snippet / --sref"
                      className="sm:col-span-3 min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] tabular-nums focus:border-[#191817] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setCharacterSheets((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label="Remove character sheet"
                      className="sm:col-span-1 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#DCD9D0] bg-white text-[#A63A22] hover:bg-[#FBF1EE]"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="url"
                      value={char.turnaround_img ?? ''}
                      onChange={(e) =>
                        setCharacterSheets((prev) =>
                          prev.map((c, i) =>
                            i === idx ? { ...c, turnaround_img: e.target.value } : c
                          )
                        )
                      }
                      placeholder="Reference Image URL (https://...)"
                      className="min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                    <input
                      type="url"
                      value={char.lora_url ?? ''}
                      onChange={(e) =>
                        setCharacterSheets((prev) =>
                          prev.map((c, i) => (i === idx ? { ...c, lora_url: e.target.value } : c))
                        )
                      }
                      placeholder="Optional LoRA / Weights URL (https://...)"
                      className="min-h-[44px] rounded-lg border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* 4D. Human Authorship Declaration (USCO) */}
            <div className="rounded-2xl border border-[#3B6E5C]/30 bg-[#E6EFEA]/65 p-4 sm:p-5 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#3B6E5C]">
                  <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>4D · Human Authorship Declaration (USCO Dossier)</span>
                </div>

                <label className="inline-flex min-h-[44px] items-center gap-2 text-[#191817] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={scriptOriginalChecked}
                    onChange={(e) => setScriptOriginalChecked(e.target.checked)}
                    className="h-5 w-5 shrink-0 text-base accent-[#3B6E5C]"
                  />
                  <span className="text-xs font-medium">Original Human Screenplay</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={scriptAuthor}
                  onChange={(e) => setScriptAuthor(e.target.value)}
                  placeholder="Script Author & Director (e.g. Mira Solis)"
                  className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                />
                <input
                  type="text"
                  value={uscoRegNumber}
                  onChange={(e) => setUscoRegNumber(e.target.value)}
                  placeholder="USCO Reg # (optional, e.g. PAu-4-882-910)"
                  className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] tabular-nums focus:border-[#191817] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  value={nleEditor}
                  onChange={(e) => setNleEditor(e.target.value)}
                  placeholder="Manual Editing / NLE (e.g. DaVinci Resolve)"
                  className="sm:col-span-2 min-h-[44px] rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
                />
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={manualEditingHours}
                  onChange={(e) => setManualEditingHours(e.target.value)}
                  placeholder="Manual Edit Hours"
                  className="min-h-[44px] rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] tabular-nums focus:border-[#191817] focus:outline-none"
                />
              </div>

              <input
                type="text"
                value={voiceProvenance}
                onChange={(e) => setVoiceProvenance(e.target.value)}
                placeholder="Voice Direction & Audio Provenance (e.g. Live human vocal cast + STS)"
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white px-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
              />

              <textarea
                rows={2}
                value={compositingNotes}
                onChange={(e) => setCompositingNotes(e.target.value)}
                placeholder="Editorial Statement — detail manual frame selection, rotoscoping, color grading, and arrangement..."
                className="min-h-[44px] w-full rounded-xl border border-[#DCD9D0] bg-white p-3 text-base sm:text-xs text-[#191817] placeholder:text-[#57534E] focus:border-[#191817] focus:outline-none"
              />
            </div>
          </section>
        </div>

        {/* Right 4 Columns: Sticky Launch Summary & Claim Mint Rail */}
        <aside className="lg:col-span-4 lg:sticky lg:top-24 space-y-4">
          <div className="rounded-2xl border border-[#E2DFD7] bg-white p-4 sm:p-6 shadow-[0_8px_28px_rgba(25,24,23,0.06)] space-y-5">
            <div className="border-b border-[#E2DFD7] pb-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#57534E]">
                Concierge Launch Checklist
              </p>
              <h2 className="mt-1 font-serif text-xl font-medium text-[#191817]">
                Publish &amp; Mint Claim Link
              </h2>
            </div>

            {/* Readiness Items */}
            <ul className="space-y-2.5 text-xs">
              {[
                {
                  label: '01 · Creator Profile',
                  ready: creatorReady,
                  detail:
                    creatorMode === 'existing'
                      ? selectedExistingCreator
                        ? `@${selectedExistingCreator.handle}`
                        : 'Select creator'
                      : isNewHandleValid
                        ? `@${sanitizedHandle}`
                        : 'Handle & name required',
                },
                {
                  label: '02 · Series Folio',
                  ready: seriesReady,
                  detail: effectiveSlug ? `/series/${effectiveSlug}` : 'Title, slug & logline',
                },
                {
                  label: '03 · Episode Embeds',
                  ready: episodesReady,
                  detail: `${episodes.length} ${episodes.length === 1 ? 'episode' : 'episodes'} queued`,
                },
                {
                  label: '04 · Show Bible',
                  ready: showBibleHasContent,
                  detail: `${generationStack.length} tools · ${promptLedger.length} prompts`,
                  optional: true,
                },
              ].map((step) => (
                <li
                  key={step.label}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#E2DFD7] bg-[#F6F4EF] px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <span className="block font-semibold text-[#191817]">{step.label}</span>
                    <span className="block truncate text-[11px] text-[#57534E] tabular-nums">
                      {step.detail}
                    </span>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-semibold whitespace-nowrap ${
                      step.ready
                        ? 'bg-[#E6EFEA] text-[#3B6E5C]'
                        : step.optional
                          ? 'bg-[#ECE9E1] text-[#57534E]'
                          : 'bg-[#FBF1EE] text-[#A63A22]'
                    }`}
                  >
                    {step.ready ? 'READY' : step.optional ? 'OPTIONAL' : 'REQUIRED'}
                  </span>
                </li>
              ))}
            </ul>

            {/* 1-Click Claim Token Mint Control */}
            <div className="rounded-xl border border-[#E2DFD7] bg-[#FAF9F6] p-4 space-y-3">
              <label className="flex min-h-[44px] items-start justify-between gap-3 cursor-pointer">
                <div className="space-y-0.5 min-w-0">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#191817]">
                    <KeyRound className="h-3.5 w-3.5 shrink-0 text-[#C84B31]" aria-hidden="true" />
                    <span>Mint 1-Click Creator Claim Link</span>
                  </span>
                  <span className="block text-[11px] text-[#57534E]">
                    {effectiveCreatorIsClaimed
                      ? 'Disabled — selected creator is already claimed.'
                      : `Generates a single-use /claim/[token] URL (${claimExpiresInDays} days).`}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={canMintClaimLink}
                  disabled={effectiveCreatorIsClaimed || readOnly}
                  onChange={(e) => setMintClaimToken(e.target.checked)}
                  className="mt-1 h-5 w-5 shrink-0 text-base accent-[#191817] disabled:opacity-40"
                />
              </label>

              {canMintClaimLink && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#57534E] mr-1">
                    Expiry:
                  </span>
                  {CLAIM_EXPIRY_OPTIONS.map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setClaimExpiresInDays(days)}
                      aria-pressed={claimExpiresInDays === days}
                      className={`min-h-[44px] min-w-[44px] whitespace-nowrap rounded-full px-3.5 text-[11px] font-semibold tabular-nums transition-colors ${
                        claimExpiresInDays === days
                          ? 'bg-[#191817] text-[#FAF9F6]'
                          : 'border border-[#DCD9D0] bg-white text-[#191817] hover:bg-[#ECE9E1]'
                      }`}
                    >
                      {days}d
                    </button>
                  ))}
                </div>
              )}
            </div>

            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#A63A22]/35 bg-[#FBF1EE] p-3.5 text-xs text-[#A63A22]"
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{submitError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || readOnly}
              aria-disabled={submitting || readOnly}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[#191817] px-5 text-xs font-semibold text-[#FAF9F6] hover:bg-[#191817]/90 disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
                  <span>Publishing Folio...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4 shrink-0 text-[#C84B31]" aria-hidden="true" />
                  <span>
                    {canMintClaimLink
                      ? 'Publish Series & Mint Claim Link'
                      : 'Publish Series to Creator Channel'}
                  </span>
                </>
              )}
            </button>
          </div>
        </aside>
      </form>
    </div>
  );
}
